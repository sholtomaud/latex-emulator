/**
 * The quality pipeline in the browser (ADR 0050): the readiness of the open
 * document from every checker's findings, the rules' fixes checked and
 * applied, and the model checks, asking the chat's provider for a document
 * the author let it read.
 */
import { Store } from '../core/store.ts';
import { aiUse } from '../ai-use/ai-use-service.ts';
import type { AiSource } from '../ai-use/provenance.ts';
import { assistant } from '../assistant/assistant-service.ts';
import { PROVIDERS } from '../assistant/providers.ts';
import { MemoryReviewed } from '../assistant/review/review-controller.ts';
import type { ReviewedStore } from '../assistant/review/review-controller.ts';
import { runToolLoop, withHint } from '../assistant/run-tools.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import type { CommentsState } from '../comments/comments-controller.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { diagnosticsFor } from '../store/diagnostics-merge.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { documentStore } from '../store/document-store.ts';
import { styleStore } from '../store/style-store.ts';
import { requestEdits, requestReveal } from '../store/editor-bridge.ts';
import { languageClient } from '../workers/language-service.ts';
import { clarity } from './checks/clarity.ts';
import { houseStyle } from './checks/house-style.ts';
import { notation } from './checks/notation.ts';
import { numbers } from './checks/numbers.ts';
import { ModelChecks } from './model-checks.ts';
import type { ModelCheck } from './model-checks.ts';
import { notationTable } from './notation-table.ts';
import { isCertain } from './repair.ts';
import { readiness } from './readiness.ts';
import type { SectionReadiness } from './readiness.ts';

/** Every model check, in the order they run. */
const MODEL_CHECKS: readonly ModelCheck[] = [numbers, notation, clarity];

export interface QualityState {
  /** null until the document has been analysed (or without a worker). */
  sections: SectionReadiness[] | null;
  /** Findings with a fix that can be applied without a choice. */
  certain: number;
  /** What the last "Fix" did ('' before any). */
  status: string;
}

export const qualityStore = new Store<QualityState>({
  sections: null,
  certain: 0,
  status: '',
});

function refresh() {
  const { source } = documentStore.getState();
  const state = diagnosticsStore.getState();
  if (!state.language) return qualityStore.setState({ sections: null });
  // While the findings are for older text, what is shown stays.
  const diagnostics = diagnosticsFor(state, source);
  if (!diagnostics) return;
  const review = comments.store.getState();
  const tracked = changes.store.getState();
  qualityStore.setState({
    sections: readiness({
      source,
      sections: state.language.sections,
      diagnostics,
      threads: review.source === source ? review.threads : [],
      changes: tracked.source === source ? tracked.changes : [],
    }),
    certain: diagnostics.filter(isCertain).length,
  });
}

/** Many stores change at once with each edit: refresh once after them. */
let due = false;
function refreshSoon() {
  if (due) return;
  due = true;
  queueMicrotask(() => {
    due = false;
    refresh();
  });
}
refreshSoon();
for (const store of [diagnosticsStore, comments.store, changes.store])
  store.addEventListener('change', refreshSoon);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Apply every certain fix that leaves nothing worse, as one undo step. */
export async function fixCertain(): Promise<void> {
  const { source } = documentStore.getState();
  qualityStore.setState({ status: 'Checking the fixes…' });
  const result = await languageClient()?.repair(source);
  const say = (status: string) => qualityStore.setState({ status });
  if (!result) return say('The checks aren’t running, so nothing was changed.');
  if (documentStore.getState().source !== source)
    return say(
      'The text changed meanwhile, so nothing was changed. Try again.'
    );
  if (result.edits.length && !requestEdits(result.edits))
    return say('The document can’t be edited now.');
  const left = result.refused
    ? ` ${plural(result.refused, 'fix')} left out: it would have caused another problem.`
    : '';
  say(`Fixed ${plural(result.fixed, 'problem')}. Undo takes it back.${left}`);
}

/** Insert the notation table, or add what is new to it (ADR 0051). */
export function makeNotationTable(): void {
  const say = (status: string) => qualityStore.setState({ status });
  const { source } = documentStore.getState();
  const table = notationTable(source);
  if (!table)
    return say(
      'The text doesn’t say what any symbol is yet. Write, for example, “where $m$ is the mass”.'
    );
  const { edit, rows, missing } = table;
  if (source.slice(edit.start, edit.end) === edit.text)
    return say('The notation table is up to date.');
  if (!requestEdits([edit])) return say('The document can’t be edited now.');
  requestReveal({ start: edit.start, end: edit.start + edit.text.length });
  const unexplained = missing.map((m) => `$${m}$`).join(', ');
  say(
    `The notation table has ${plural(rows.length, 'symbol')}.${missing.length ? ` The text never explains ${unexplained}.` : ''}`
  );
}

let ready: Promise<ReviewedStore> | null = null;
const settled = () =>
  (ready ??= import('../storage/reviewed-db.ts')
    .then((m) => m.IndexedDbReviewed.open() as Promise<ReviewedStore>)
    .catch(() => new MemoryReviewed()));

const config = () =>
  assistant.config(assistant.store.getState().settings.provider);

/** The model that answered last, for the AI-use record (ADR 0040). */
let answered: AiSource | null = null;

/** The findings for this text, once the checks have caught up with it. */
async function analysed(source: string): Promise<Diagnostic[]> {
  for (let waited = 0; waited < 5000; waited += 100) {
    const found = diagnosticsFor(diagnosticsStore.getState(), source);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return [];
}

export const modelChecks = new ModelChecks({
  checks: () => {
    const { style } = styleStore.getState();
    return style?.guidance
      ? [...MODEL_CHECKS, houseStyle(style)]
      : MODEL_CHECKS;
  },
  document: () => ({
    id: comments.store.getState().documentId ?? '',
    source: documentStore.getState().source,
  }),
  diagnostics: analysed,
  comments,
  suggest: (edit, note) =>
    aiUse.record({ by: answered, via: 'edit' }, () =>
      changes.suggest({ ...edit, note, author: 'assistant' })
    ),
  tryEdits: async (source, edits) =>
    (await languageClient()?.tryEdits(source, edits)) ?? null,
  settled: {
    get: async (id) => (await settled()).get(id),
    put: async (id, keys) => (await settled()).put(id, keys),
    delete: async (id) => (await settled()).delete(id),
  },
  problem: () => {
    const { mayRead, settings } = assistant.store.getState();
    const provider = PROVIDERS[settings.provider];
    if (!mayRead)
      return 'Tick “Let the assistant read this document” in the Assistant pane first.';
    if (provider.needsKey && !config().apiKey)
      return `Add a key for ${provider.name} in Assistant setup first.`;
    return null;
  },
  ask: async (system, history, signal) => {
    const cfg = config();
    const r = await runToolLoop({
      cfg,
      system,
      history,
      tools: null,
      fetch: (url, init) => fetch(url, init),
      signal,
    });
    if (r.error) throw new Error(withHint(r.error));
    const last = r.history.at(-1);
    if (last?.role !== 'assistant') return '';
    answered = { provider: cfg.provider, model: last.model ?? cfg.model };
    return last.content;
  },
});

const follow = (documentId: string | null) => {
  if (!documentId) return;
  modelChecks.documentChanged(documentId);
};
let open = comments.store.getState().documentId;
follow(open);
comments.store.addEventListener('change', ((e: CustomEvent<CommentsState>) => {
  const { documentId } = e.detail;
  if (documentId === open) return;
  open = documentId;
  qualityStore.setState({ status: '' });
  follow(open);
}) as EventListener);
