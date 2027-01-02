/**
 * The interface's commands in the browser (#218, ADR 0082): their shortcuts
 * and what each does. Most press the control that already does it, so the
 * command and the button can't differ.
 */
import { Store } from '../core/store.ts';
import { changes } from '../changes/changes-service.ts';
import { extensions } from '../extensions/extensions-service.ts';
import {
  editorBridge,
  requestEditorAction,
  requestEditorFocus,
} from '../store/editor-bridge.ts';
import type { ZoteroHit } from '../references/zotero.ts';
import { requestPrint } from '../store/print-requests.ts';
import { uiStore } from '../store/ui-store.ts';
import { hosted } from '../policy/policy-service.ts';
import { workspaceActions } from '../workspace/workspace-service.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import {
  closePreviewWindow,
  openPreviewWindow,
  previewDocument,
} from '../preview-window/preview-window.ts';
import { SIDE_VIEWS } from '../util/side-views.ts';
import type { SideView } from '../util/side-views.ts';
import { KeySequence, keyLabel } from './keys.ts';
import { addRecent, parseRecent } from './recent.ts';
import {
  UI_COMMANDS,
  VIEW_COMMANDS,
  extensionEntries,
  listCommands,
  shortcuts,
} from './ui-commands.ts';
import type { ListedCommand, Place } from './ui-commands.ts';

const isMac = /mac|iphone|ipad/i.test(navigator.platform);
const KEYS = shortcuts();
const sequence = new KeySequence(KEYS, isMac);

/** How long what a command said stays on screen, in ms. */
const SAID_MS = 8000;
const SAID_BRIEFLY_MS = 2000;

/** The command list and the Zotero search, open or not, and what a command said. */
export const paletteStore = new Store({
  open: false,
  zotero: false,
  said: '',
  saidFor: SAID_MS,
});

export const keysLabel = (keys: readonly string[]): string =>
  keys.length ? keyLabel(keys[0], isMac) : '';

/** A tooltip with the command's shortcut. */
export const withKeys = (text: string, id: string): string =>
  KEYS[id] ? `${text} (${keysLabel(KEYS[id])})` : text;

/** Put the shortcut in the tooltip of each control with a `data-command`. */
export function showKeys(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-command]'))
    el.title = withKeys(el.title, el.dataset.command!);
}

/**
 * The comments and changes show (#249): as cards beside the text or the page
 * (ADR 0035), or in the Comments view.
 */
export function reviewShown(): { cards: boolean; view: boolean } {
  const { explorerOpen, sideView } = uiStore.getState();
  return {
    cards: [document, previewDocument()]
      .flatMap((d) => [...d.querySelectorAll('review-margin')])
      .some((el) => el.checkVisibility({ visibilityProperty: true })),
    view: explorerOpen && sideView === 'comments',
  };
}

const reviewOpen = () => Object.values(reviewShown()).some(Boolean);

function toggleReview() {
  const { cards, view } = reviewShown();
  if (cards) uiStore.setState({ reviewMargin: false });
  if (view) workspaceActions.toggleExplorer();
  if (cards || view) return;
  uiStore.setState({ reviewMargin: true });
  // No room beside the text, or nothing to put there yet.
  if (!reviewShown().cards) workspaceActions.showView('comments');
}

/** In another app there is no Storage view (ADR 0101). */
const unavailable = (id: string) =>
  hosted !== null &&
  (id === VIEW_COMMANDS.storage ||
    UI_COMMANDS.find((c) => c.id === id)?.place?.view === 'storage');

export function commandsNow(): ListedCommand[] {
  return [
    ...listCommands({
      ...uiStore.getState(),
      reviewOpen: reviewOpen(),
      tracking: changes.store.getState().tracking,
      selection: !!editorBridge.getState().selection,
    }).filter((c) => !unavailable(c.id)),
    ...extensionEntries(extensions.active()),
  ];
}

const RECENT = 'recent-commands';

/** The ids of the last commands used from the list, newest first. */
export const recentCommands = (): string[] => parseRecent(readPref(RECENT));

/** Run a command chosen in the list; those are the ones it remembers. */
export function runFromList(id: string): void {
  writePref(RECENT, JSON.stringify(addRecent(recentCommands(), id)));
  runUiCommand(id);
}

/** The side bar's view goes where the keyboard is. */
function focusView(view: SideView) {
  const panel = document.querySelector<HTMLElement>(
    `#side-view-${CSS.escape(view)}`
  );
  if (!panel) return;
  panel.tabIndex = -1;
  panel.focus();
}

function goTo({ view, assistant, unfold, focus, click }: Place) {
  const ui = uiStore.getState();
  const $ = (selector: string) =>
    document.querySelector<HTMLElement>(selector) ??
    previewDocument().querySelector<HTMLElement>(selector);
  if (view && !(ui.explorerOpen && ui.sideView === view))
    workspaceActions.showView(view);
  if (assistant && !ui.assistantOpen) workspaceActions.toggleAssistant();
  if (unfold) {
    const details = $(unfold);
    if (details instanceof HTMLDetailsElement) details.open = true;
  }
  if (focus) $(focus)?.focus();
  if (click) $(click)?.click();
}

const ACTIONS: Record<string, () => void> = {
  'command-list': () => {
    // Another dialog keeps the page to itself.
    const { open } = paletteStore.getState();
    if (open || !document.querySelector('dialog:modal'))
      paletteStore.setState({ open: !open });
  },
  'toggle-side-bar': () => workspaceActions.toggleExplorer(),
  'toggle-preview': () =>
    uiStore.getState().previewOut
      ? closePreviewWindow()
      : workspaceActions.togglePreview(),
  'preview-window': () => {
    if (uiStore.getState().previewOut) return closePreviewWindow();
    paletteStore.setState({ said: '' });
    if (!openPreviewWindow())
      paletteStore.setState({
        said: 'Your browser blocked the preview’s window. Allow pop-ups for this site, then try again.',
        saidFor: SAID_MS,
      });
  },
  'toggle-assistant': () => {
    workspaceActions.toggleAssistant();
    if (uiStore.getState().assistantOpen)
      document.querySelector<HTMLElement>('.assistant-input')?.focus();
  },
  'toggle-review': toggleReview,
  'page-only': () => workspaceActions.togglePageOnly(),
  'pin-preview': () =>
    workspaceActions.setPreviewPinned(!uiStore.getState().previewPinned),
  'pin-assistant': () =>
    workspaceActions.setAssistantPinned(!uiStore.getState().assistantPinned),
  'focus-editor': () => requestEditorFocus(),
  'save-document': () => void saveDocument(),
  'new-document': () => void workspaceActions.create(),
  'track-changes': () =>
    void changes.setTracking(!changes.store.getState().tracking),
  'comment-selection': () => requestEditorAction('latex.addComment'),
  'ask-selection': () =>
    requestEditorAction('latex.askAssistantAboutSelection'),
  'download-pdf': () => requestPrint(),
  'search-zotero': () => paletteStore.setState({ zotero: true }),
  ...Object.fromEntries(
    SIDE_VIEWS.map((view) => [
      VIEW_COMMANDS[view],
      () => {
        workspaceActions.showView(view);
        if (uiStore.getState().explorerOpen) focusView(view);
      },
    ])
  ),
};

async function saveDocument() {
  // Cleared first, so that a second save is announced too.
  paletteStore.setState({ said: '' });
  const { text, brief } = await workspaceActions.save();
  paletteStore.setState({
    said: text,
    saidFor: brief ? SAID_BRIEFLY_MS : SAID_MS,
  });
}

/** Add a work found in Zotero to the .bib file, and say so. */
export async function addFromZotero(hit: ZoteroHit): Promise<void> {
  paletteStore.setState({ said: '' });
  const said = await workspaceActions.addFromZotero(hit);
  paletteStore.setState({ said, saidFor: SAID_MS });
}

async function runExtension(id: string) {
  const [, extension, command] = /^ext:([^/]+)\/(.+)$/.exec(id)!;
  paletteStore.setState({ said: '' });
  const said = await extensions.command(extension, command);
  paletteStore.setState({ said, saidFor: SAID_MS });
}

export function runUiCommand(id: string): void {
  if (unavailable(id)) return;
  if (id.startsWith('ext:')) return void runExtension(id);
  const visible = (el: Element | null) =>
    !!el?.checkVisibility({ visibilityProperty: true });
  const before = document.activeElement;
  // The list's own box can keep the focus for a moment after it has closed.
  const inPanel = before !== document.body && visible(before);
  const act = ACTIONS[id];
  if (act) act();
  else {
    const place = UI_COMMANDS.find((c) => c.id === id)?.place;
    if (place) goTo(place);
  }
  // The panel you were in has closed: go back to the text.
  if (inPanel && !visible(before)) requestEditorFocus();
}

/** Handle the app's shortcuts. The page passes its keys on (latex-preview). */
export function startShortcuts(): void {
  const editorHas = (e: Event) =>
    e.target instanceof Element && !!e.target.closest('.monaco-editor');
  // Capture phase: the editor handles (and may swallow) its own key events.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented) return;
      // A .bib file's own editor: Ctrl/⌘+S saves that (ADR 0100).
      if (e.target instanceof Element && e.target.closest('bib-editor')) return;
      const press = sequence.press(e);
      if (!press) return;
      if ('pending' in press) {
        // Not the browser's search bar. The editor sees it too: it has
        // sequences of its own that start the same way.
        e.preventDefault();
        return;
      }
      const command = UI_COMMANDS.find((c) => c.id === press.run)!;
      if (command.inEditor && editorHas(e)) return;
      const { open } = paletteStore.getState();
      e.preventDefault();
      if (open && command.id !== 'command-list') return;
      if (command.keys!.some((k) => k.includes(' '))) {
        // The second stroke ends the editor's own wait for one, and then it
        // takes the focus back: let it, first.
        setTimeout(() => runUiCommand(command.id));
        return;
      }
      e.stopPropagation();
      runUiCommand(command.id);
    },
    { capture: true }
  );
}
