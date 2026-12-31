/**
 * Extensions in the browser (ADR 0069): the ones in this build's
 * extensions/ folder and those the author added, their checkers run as the
 * text changes, and their packs, styles and tools given to the parts of the
 * app that use them.
 */
import type { LoopTools } from '../assistant/run-tools.ts';
import { changes } from '../changes/changes-service.ts';
import type { CommandHost } from '../commands/host.ts';
import { appHost } from '../commands/commands-service.ts';
import { policy } from '../policy/policy-service.ts';
import { styles } from '../quality/style-service.ts';
import { diagnosticsStore } from '../store/diagnostics-store.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits, requestReveal } from '../store/editor-bridge.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { packsFrom } from '../submission/packs/index.ts';
import { debounce } from '../util/debounce.ts';
import { extensionView } from '../util/side-views.ts';
import { dictation } from '../dictation/dictation-service.ts';
import { DICTATION_ID, dictationExtension } from './builtin/dictation.ts';
import { NOTATION_TABLE } from './builtin/notation-table.ts';
import { callFor } from './caller.ts';
import { ExtensionsController, MemoryExtensions } from './controller.ts';
import type { ExtensionStore, Shipped } from './controller.ts';
import { openFrame } from './frame.ts';
import type { ExtensionFrame } from './frame.ts';
import type { ExtensionManifest, ExtensionView } from './manifest.ts';
import { withTools } from './tools.ts';

/** Whether extensions may be used at all: off where a policy leaves them out. */
export const extensionsAllowed = (): boolean => !policy || policy.extensions;

/** This build's own (extensions/README.md), updated as the app is. */
const manifests = import.meta.glob<unknown>('/extensions/*/manifest.json', {
  eager: true,
  import: 'default',
});
const mains = import.meta.glob<string>('/extensions/*/main.js', {
  query: '?raw',
  import: 'default',
});
const shipped = (): Shipped[] => [
  NOTATION_TABLE,
  dictationExtension(dictation),
  ...Object.entries(manifests).map(([path, json]) => ({
    json,
    code: mains[path.replace(/manifest\.json$/, 'main.js')] ?? (async () => ''),
  })),
];

let ready: Promise<ExtensionStore> | null = null;
const db = () =>
  (ready ??= import('./extensions-db.ts')
    .then((m): Promise<ExtensionStore> => m.IndexedDbExtensions.open())
    .catch(() => new MemoryExtensions()));

const open = () => appHost.document();

/** Tools running now: what they write may be the model's words. */
let toolsRunning = 0;

/** The app, for an extension: what it writes waits as a tracked change. */
const host: CommandHost = {
  ...appHost,
  suggest(edit, by) {
    if (toolsRunning) return appHost.suggest(edit, by);
    if (uiStore.getState().readOnly) return null;
    const { start, end, text, intent } = edit;
    const made = changes.suggest({
      start,
      end,
      text,
      author: 'assistant',
      note: [by, intent].filter(Boolean).join(': '),
    });
    return made ? changes.store.getState().focus : null;
  },
  edit: (edit, by) =>
    toolsRunning ? appHost.edit(edit, by) : requestEdits([edit]),
};

const call = (m: ExtensionManifest, name: string, args: unknown) =>
  callFor(m, name, args, {
    host,
    openDocumentId: () => workspaceStore.getState().activeId,
    active: (id) => extensions.active().some((x) => x.id === id),
  });

/** Works newly cited must exist, for extensions as for all (ADR 0034). */
async function madeUp(source: string, texts: string[]): Promise<string[]> {
  const { citations } = appHost;
  const known = new Set(citations.keysIn(source));
  const keys = citations.keysIn(texts.join('\n')).filter((k) => !known.has(k));
  const checks = await Promise.all(keys.map((k) => citations.check(k)));
  return checks
    .filter((c) => c.state !== 'library' && c.state !== 'zotero')
    .map((c) => c.key);
}

export const extensions: ExtensionsController = new ExtensionsController({
  store: {
    all: async () => (await db()).all(),
    put: async (e) => (await db()).put(e),
    delete: async (id) => (await db()).delete(id),
  },
  shipped: extensionsAllowed() ? shipped() : [],
  start(manifest, code, problem) {
    const { connection, close } = openFrame({
      code,
      problem,
      call: (name, args) => call(manifest, name, args),
    });
    return {
      ready: connection.ready,
      run: (kind, name, input, ms) => connection.run(kind, name, input, ms),
      close,
    };
  },
  document: open,
  async edit(manifest, source, edits) {
    const missing = await madeUp(
      source,
      edits.map((e) => e.text)
    );
    if (missing.length)
      return `Nothing was changed: it cites ${missing.join(', ')}, which isn’t in your references.`;
    if (open()?.source !== source)
      return 'The text changed meanwhile, so nothing was changed. Try again.';
    const may = manifest.permissions.document;
    const [first] = edits;
    let made: boolean;
    if (may === 'edit') {
      made = requestEdits(edits);
      if (made)
        requestReveal({
          start: first.start,
          end: first.start + first.text.length,
        });
    } else if (may === 'propose')
      // Last first, so that the others' places hold.
      made = edits
        .toReversed()
        .map((e) =>
          host.suggest({ ...e, quote: '', intent: '' }, manifest.name)
        )
        .some(Boolean);
    else return 'This extension has no permission to change the document.';
    return made ? '' : 'The document can’t be edited now.';
  },
});

/** The assistant's tools, and those of the extensions that are on. */
export const withExtensionTools = (own: LoopTools, mayRead: () => boolean) =>
  withTools(
    own,
    {
      tools: (may) => extensions.tools(may),
      toolNamed: (name, may) => extensions.toolNamed(name, may),
      async tool(manifest, name, input) {
        toolsRunning++;
        try {
          return await extensions.tool(manifest, name, input);
        } finally {
          toolsRunning--;
        }
      },
    },
    mayRead
  );

/** Show one of an extension's views in `parent`; its text follows the document's. */
export async function showView(
  manifest: ExtensionManifest,
  view: ExtensionView,
  parent: HTMLElement
): Promise<() => void> {
  const code = await extensions.source(manifest.id);
  const frame: ExtensionFrame = openFrame({
    code,
    view: { element: view.element, title: view.title, parent },
    call: (name, args) => call(manifest, name, args),
    problem: (message) => extensions.failed(manifest.id, message),
  });
  if (manifest.permissions.document === 'none') return frame.close;
  const send = () => frame.connection.document(open());
  const later = debounce(send, 300);
  void frame.connection.ready.then(send, () => {});
  documentStore.addEventListener('change', later);
  workspaceStore.addEventListener('change', later);
  return () => {
    documentStore.removeEventListener('change', later);
    workspaceStore.removeEventListener('change', later);
    frame.close();
  };
}

/** The checkers, once typing pauses. A later run replaces an earlier one. */
let run = 0;
async function check() {
  const mine = ++run;
  const document = open();
  const any = extensions.active().some((m) => m.checkers.length);
  if (!any || !document) {
    if (diagnosticsStore.getState().extensions)
      diagnosticsStore.setState({ extensions: null });
    return;
  }
  const diagnostics = await extensions.check(document);
  if (mine === run)
    diagnosticsStore.setState({
      extensions: { source: document.source, diagnostics },
    });
}
const checkSoon = debounce(() => void check(), 400);

let on = '';
/** The author's choices were known before this change, so it is theirs. */
let loaded = false;
function changed() {
  const active = extensions.active();
  const chosen = loaded;
  ({ loaded } = extensions.store.getState());
  if (!active.some((m) => m.id === DICTATION_ID)) dictation.turnOff();
  else void dictation.turnOn(chosen);
  const now = JSON.stringify(active.map((m) => [m.id, m.version]));
  if (now === on) return;
  on = now;
  styles.provide(extensions.styles());
  checkSoon();
  // Its view went with it.
  const { sideView } = uiStore.getState();
  const known = active.flatMap((m) =>
    m.views.map((v) => extensionView(m.id, v.id))
  );
  if (
    extensions.store.getState().loaded &&
    sideView.startsWith('ext:') &&
    !known.includes(sideView)
  )
    uiStore.setState({ sideView: 'extensions' });
}

packsFrom(() => extensions.packs());
extensions.store.addEventListener('change', changed);
changed();
if (extensionsAllowed()) void extensions.load();
documentStore.addEventListener('change', checkSoon);
workspaceStore.addEventListener('change', checkSoon);
