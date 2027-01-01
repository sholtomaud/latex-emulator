/**
 * Check-ins in the browser (ADR 0096): following the open document and the
 * author's switch, asking the model for suggestions, with the limit in this
 * browser's preferences and the records in IndexedDB (in memory when that is
 * unavailable).
 */
import type { AssistantState } from '../assistant/assistant-controller.ts';
import { assistant, assistantKeys } from '../assistant/assistant-service.ts';
import { streamChat } from '../assistant/chat-client.ts';
import { buildChatRequest, replyCap } from '../assistant/providers.ts';
import { comments } from '../comments/comments-service.ts';
import { Store } from '../core/store.ts';
import { focusStore, lookNow } from '../focus/focus-service.ts';
import { documentStore } from '../store/document-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { parseLedger } from './budget.ts';
import type { Ledger } from './budget.ts';
import { CheckInController } from './check-in-controller.ts';
import type { CheckInRecord, CheckInStore } from './check-in-controller.ts';
import { snapshot } from './progress.ts';
import type { Look } from './progress.ts';
import { sinceLine, visited } from './visits.ts';
import type { Visits } from './visits.ts';

export interface CheckInMemory extends CheckInStore {
  visits(documentId: string): Promise<Visits | undefined>;
  putVisits(documentId: string, visits: Visits): Promise<void>;
  forget(documentId: string): Promise<void>;
}

/** When IndexedDB isn't there: until the page closes. */
function inMemory(): CheckInMemory {
  const records = new Map<string, CheckInRecord>();
  const visits = new Map<string, Visits>();
  return {
    get: async (id) => records.get(id),
    put: async (id, r) => void records.set(id, r),
    visits: async (id) => visits.get(id),
    putVisits: async (id, v) => void visits.set(id, v),
    forget: async (id) => {
      records.delete(id);
      visits.delete(id);
    },
  };
}

let ready: Promise<CheckInMemory> | null = null;
const memory = () =>
  (ready ??= import('../storage/check-ins-db.ts')
    .then((m): Promise<CheckInMemory> => m.IndexedDbCheckIns.open())
    .catch(inMemory));

const LEDGER = 'check-in-budget';
const readLedger = () => parseLedger(readPref(LEDGER), new Date());
/** What has been used this month, and the limit. */
export const ledgerStore = new Store<Ledger>(readLedger());
function writeLedger(ledger: Ledger) {
  writePref(LEDGER, JSON.stringify(ledger));
  ledgerStore.setState(readLedger());
}
const lock = async <T>(fn: () => T): Promise<T> =>
  navigator.locks
    ? ((await navigator.locks.request(
        'latex-emulator-check-in-budget',
        async () => fn()
      )) as T)
    : fn();
window.addEventListener('storage', () => ledgerStore.setState(readLedger()));

/** Tokens a month; 0: never ask. */
export async function setLimit(limit: number) {
  await lock(() => writeLedger({ ...readLedger(), limit }));
  // What didn't fit may now.
  checkIns.reset();
}

/** The open document, or null when not all of it is worked out yet. */
function look(): { look: Look; goal: number | null } | null {
  const now = lookNow();
  const { documentId } = comments.store.getState();
  if (!now || documentId !== workspaceStore.getState().activeId) return null;
  const { words, goal, headings } = now.stats;
  return {
    look: {
      source: documentStore.getState().source,
      words,
      sections: headings.map((h) => h.title),
      unwritten: headings.filter((h) => h.empty).map((h) => h.title),
      errors: now.errors,
      items: now.items,
    },
    goal: goal?.words ?? null,
  };
}

const request = (system: string, message: string) =>
  buildChatRequest(
    assistant.suggestConfig(),
    system,
    [{ role: 'user', content: message }],
    [],
    { quick: true, metered: true }
  );

export const checkIns = new CheckInController({
  look,
  problem: () => assistant.suggestProblem(),
  paid: () => assistant.suggestConfig().provider !== 'local',
  replyCap: () => replyCap(request('', '')),
  async ask(system, message, signal) {
    let text = '';
    let tokens: number | null = null;
    for await (const piece of streamChat(
      assistant.suggestConfig().provider,
      request(system, message),
      {
        fetch: (url, init) => fetch(url, init),
        signal,
        onUsage: (n) => (tokens = n),
      }
    ))
      text += piece;
    return { text, tokens };
  },
  records: {
    get: async (id) => (await memory()).get(id),
    put: async (id, record) => (await memory()).put(id, record),
  },
  lock,
  readLedger,
  writeLedger,
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});

const visible = () =>
  checkIns.setVisible(document.visibilityState === 'visible');
visible();
document.addEventListener('visibilitychange', visible);

/** Follow the document and its switch; a new provider or model tries again. */
let following = '';
function follow({ documentId, checkingIn, settings }: AssistantState) {
  if (documentId && documentId !== checkIns.store.getState().documentId)
    void checkIns.openDocument(documentId, checkingIn);
  else checkIns.setOn(checkingIn);
  const now = JSON.stringify([
    settings.provider,
    settings.models,
    settings.suggestModels,
    settings.localBaseUrl,
    settings.azureBaseUrl,
  ]);
  if (following && now !== following) checkIns.reset();
  following = now;
}
follow(assistant.store.getState());
assistant.store.addEventListener('change', ((e: CustomEvent<AssistantState>) =>
  follow(e.detail)) as EventListener);
assistantKeys.addEventListener('change', () => checkIns.reset());

/** What changed since the author was last here; '' when nothing did. */
export const sinceStore = new Store<{ since: string }>({ since: '' });
const TRACK_MS = 3_000;
let timer: ReturnType<typeof setTimeout> | undefined;
async function track() {
  const now = look();
  const id = workspaceStore.getState().activeId;
  if (!now || !id) return;
  const db = await memory();
  const visits = visited(
    await db.visits(id).catch(() => undefined),
    Date.now(),
    snapshot(now.look)
  );
  await db.putVisits(id, visits).catch(() => undefined);
  if (workspaceStore.getState().activeId === id)
    sinceStore.setState({ since: sinceLine(visits) });
}
function changed() {
  checkIns.changed();
  clearTimeout(timer);
  timer = setTimeout(() => void track(), TRACK_MS);
}
focusStore.addEventListener('change', changed);
documentStore.addEventListener('change', () => checkIns.changed());

let active: string | null = null;
let known = new Set<string>();
function followDocuments({ activeId, documents }: WorkspaceStoreState) {
  if (activeId !== active) sinceStore.setState({ since: '' });
  active = activeId;
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known)
    if (!ids.has(id)) void memory().then((m) => m.forget(id));
  known = ids;
}
followDocuments(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => followDocuments(e.detail)) as EventListener);
