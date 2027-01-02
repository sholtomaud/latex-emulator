/**
 * What the interface can be told to do (#218, ADR 0082): the command list,
 * the shortcuts and the tooltips all read this one table. These are for the
 * person at the keyboard; what agents and extensions may call is
 * src/commands/ (ADR 0053). Pure: palette-service.ts carries them out.
 */
import type { SideView } from '../util/side-views.ts';
import { ROLE_NAMES } from '../assistant/roles.ts';
import type { PaneView } from '../util/pane-layout.ts';

export interface PaletteState {
  explorerOpen: boolean;
  sideView: SideView;
  assistantOpen: boolean;
  assistantPinned: boolean;
  /** The comments and changes show, beside the text or in the side bar. */
  reviewOpen: boolean;
  view: PaneView;
  previewPinned: boolean;
  /** The preview is in a window of its own (#306). */
  previewOut: boolean;
  tracking: boolean;
  /** Something is selected in the editor. */
  selection: boolean;
}

/** A place in the app: what to open, and the control to use there. */
export interface Place {
  view?: SideView;
  assistant?: true;
  /** A <details> to unfold. */
  unfold?: string;
  focus?: string;
  /** Press this control: the command is what it does. */
  click?: string;
}

export interface UiCommand {
  id: string;
  title: string | ((s: PaletteState) => string);
  /** Shown beside the title, and searched. */
  group: string;
  /** Other words people look for it by. */
  words?: string;
  keys?: readonly string[];
  /** The editor handles its keys itself, while it has the focus. */
  inEditor?: true;
  when?: (s: PaletteState) => boolean;
  /** Where it is done; without one, palette-service.ts does it. */
  place?: Place;
}

/** One row of the list. */
export interface ListedCommand {
  id: string;
  title: string;
  group: string;
  words: string;
  keys: readonly string[];
}

type OwnView = Exclude<SideView, `ext:${string}`>;

const VIEWS: Record<OwnView, { name: string; key: string; words: string }> = {
  explorer: { name: 'Explorer', key: 'E', words: 'documents images files' },
  versions: { name: 'Versions', key: 'V', words: 'history ai use' },
  plan: {
    name: ROLE_NAMES.plan,
    key: 'P',
    words: 'outline sections structure approve suggest article',
  },
  references: {
    name: 'References',
    key: 'R',
    words: 'bibliography bib doi zotero citations',
  },
  zettels: { name: 'Zettels', key: 'Z', words: 'notes graph' },
  storage: { name: 'Storage', key: 'S', words: 'backup restore folder' },
  comments: {
    name: 'Comments',
    key: 'C',
    words: 'review checks readiness share feedback',
  },
  career: { name: 'Career', key: 'W', words: 'submissions funding cv work' },
  assistant: {
    name: 'Assistant setup',
    key: 'A',
    words: 'settings provider api key model claude gemini agents',
  },
  extensions: { name: 'Extensions', key: 'X', words: 'plugins add-ons' },
};

const viewCommand = (view: OwnView) => `view-${view}`;
const VIEW_IDS = Object.keys(VIEWS) as OwnView[];

/** The command that opens each side bar view. */
export const VIEW_COMMANDS = Object.fromEntries(
  VIEW_IDS.map((v) => [v, viewCommand(v)])
) as Record<OwnView, string>;

const openClose = (open: boolean, what: string) =>
  `${open ? 'Close' : 'Open'} ${what}`;

const download = (
  action: string,
  title: string,
  words = '',
  keys?: string[]
): UiCommand => ({
  id: `download-${action}`,
  title,
  group: 'Download',
  words: `export save ${words}`,
  keys,
  place: { click: `.download-item[data-action="${action}"]` },
});

export const UI_COMMANDS: readonly UiCommand[] = [
  {
    id: 'command-list',
    title: 'Commands',
    group: '',
    keys: ['Mod+Shift+P', 'F1'],
    when: () => false,
  },
  {
    id: 'toggle-side-bar',
    title: (s) => openClose(s.explorerOpen, 'the side bar'),
    group: 'Panels',
    words: 'show hide toggle explorer documents left',
    keys: ['Mod+B'],
  },
  {
    id: 'toggle-preview',
    title: (s) =>
      openClose(s.view !== 'editor' && !s.previewOut, 'the preview'),
    group: 'Panels',
    words: 'show hide toggle rendered page document pdf',
    keys: ['Mod+Alt+V'],
  },
  {
    id: 'preview-window',
    title: (s) =>
      s.previewOut
        ? 'Bring the preview back from its window'
        : 'Open the preview in its own window',
    group: 'Panels',
    words: 'pop out detach second screen monitor display page pdf',
  },
  {
    id: 'toggle-assistant',
    title: (s) => openClose(s.assistantOpen, ROLE_NAMES.chat),
    group: 'Panels',
    words: 'show hide toggle assistant ai right',
    keys: ['Mod+Alt+B'],
  },
  {
    id: 'toggle-review',
    title: (s) => openClose(s.reviewOpen, ROLE_NAMES.review),
    group: 'Panels',
    words: 'show hide toggle comments and changes margin cards',
    keys: ['Mod+K M'],
  },
  {
    id: 'page-only',
    title: (s) =>
      s.view === 'preview' ? 'Show the editor too' : 'Show only the page',
    group: 'Panels',
    words: 'preview full read close hide editor',
    when: (s) => !s.previewOut,
  },
  {
    id: 'pin-preview',
    title: (s) => `${s.previewPinned ? 'Unpin' : 'Pin'} the preview`,
    group: 'Panels',
    words: 'float page',
    when: (s) => !s.previewOut,
  },
  {
    id: 'pin-assistant',
    title: (s) => `${s.assistantPinned ? 'Unpin' : 'Pin'} ${ROLE_NAMES.chat}`,
    group: 'Panels',
    words: 'float assistant',
  },
  {
    id: 'focus-editor',
    title: 'Go to the text',
    group: 'Panels',
    words: 'focus editor source',
    keys: ['Mod+K T'],
  },
  ...VIEW_IDS.map((view): UiCommand => ({
    id: viewCommand(view),
    title: (s) =>
      openClose(s.explorerOpen && s.sideView === view, VIEWS[view].name),
    group: 'Side bar',
    words: `show hide view ${VIEWS[view].words}`,
    keys: [`Mod+K ${VIEWS[view].key}`],
  })),
  {
    id: 'zotero-settings',
    title: 'Zotero settings',
    group: 'Settings',
    words: 'library user id api key typeahead',
    place: {
      view: 'references',
      unfold: 'details.zotero',
      focus: '.zotero-source',
    },
  },
  {
    id: 'zotero-plugin',
    title: 'Zotero plugin: get it, or connect',
    group: 'Settings',
    words: 'settings pair code',
    place: {
      view: 'references',
      unfold: '.zotero-plugin-details',
      focus: '.zotero-plugin-details > summary',
    },
  },
  {
    id: 'assistant-settings',
    title: 'Assistant settings',
    group: 'Settings',
    words: 'provider read document review as i write suggest as i type',
    place: { assistant: true, click: '.assistant-settings-open' },
  },
  {
    id: 'save-document',
    title: 'Save the document',
    group: 'Documents',
    words: 'store now',
    keys: ['Mod+S'],
  },
  {
    id: 'new-document',
    title: 'New document',
    group: 'Documents',
    words: 'create file',
  },
  {
    id: 'rename-document',
    title: 'Rename the document',
    group: 'Documents',
    words: 'name title change',
    place: { click: '.name-button' },
  },
  {
    id: 'templates',
    title: 'Templates and formats…',
    group: 'Documents',
    words: 'journal class venue new start switch',
    place: { view: 'explorer', click: '.templates-open' },
  },
  {
    id: 'import',
    title: 'Import a .tex, .zip or .docx…',
    group: 'Documents',
    words: 'open file overleaf prism word project',
    place: { view: 'explorer', click: '.import-doc' },
  },
  {
    id: 'save-version',
    title: 'Save a version',
    group: 'Documents',
    words: 'snapshot history',
    place: { view: 'versions', click: '.save-version' },
  },
  {
    id: 'backup',
    title: 'Back up all documents',
    group: 'Documents',
    words: 'storage save zip',
    place: { view: 'storage', click: '.backup-all' },
  },
  download('pdf', 'Download PDF', 'print', ['Mod+P']),
  download('preprint', 'Download preprint PDF', 'version stamp'),
  download('word', 'Download Word (.docx)', 'co-authors'),
  download('tex', 'Download LaTeX source (.tex)'),
  download('zip', 'Download project (.zip)', 'pdflatex overleaf'),
  download('arxiv', 'arXiv package (.zip)…', 'submit download journal'),
  download('html', 'Accessible web page (.html)…', 'download screen reader'),
  download('revision', 'Revision…', 'response to reviewers marked-up pdf'),
  {
    id: 'add-reference',
    title: 'Add a reference by DOI or link',
    group: 'References',
    words: 'cite arxiv url',
    place: { view: 'references', focus: '.reference-input' },
  },
  {
    id: 'search-zotero',
    title: 'Search Zotero…',
    group: 'References',
    words: 'find library cite import add bib open item',
  },
  {
    id: 'find-papers',
    title: 'Find papers',
    group: 'References',
    words: 'literature search openalex',
    place: {
      view: 'references',
      unfold: 'details.lit',
      focus: 'details.lit input, details.lit textarea',
    },
  },
  {
    id: 'track-changes',
    title: (s) => (s.tracking ? 'Stop tracking changes' : 'Track changes'),
    group: 'Review',
    words: 'suggesting edits',
    keys: ['Mod+Shift+E'],
  },
  {
    id: 'comment-selection',
    title: 'Comment on the selection',
    group: 'Review',
    words: 'add note',
    keys: ['Mod+Alt+M'],
    inEditor: true,
    when: (s) => s.selection,
  },
  {
    id: 'ask-selection',
    title: 'Ask the assistant about the selection',
    group: 'Assistant',
    words: 'chat ai',
    keys: ['Mod+Shift+A'],
    inEditor: true,
    when: (s) => s.selection,
  },
  {
    // Its title is the extension's, which lists it while it is on.
    id: 'ext:dictation/toggle',
    title: 'Start or stop dictation',
    group: 'Dictation',
    keys: ['Mod+K D'],
    when: () => false,
  },
  {
    id: 'documentation',
    title: 'Documentation',
    group: 'Help',
    words: 'help info about guide readme',
    place: { click: '.docs-link' },
  },
  {
    id: 'report-issue',
    title: 'Report an issue on GitHub',
    group: 'Help',
    words: 'bug problem feature request feedback repository source code',
    place: { click: '.issues-link' },
  },
  {
    id: 'zoom-in',
    title: 'Zoom in the page',
    group: 'Preview',
    words: 'larger bigger',
    place: { click: 'latex-preview .zoom-in' },
  },
  {
    id: 'zoom-out',
    title: 'Zoom out the page',
    group: 'Preview',
    words: 'smaller',
    place: { click: 'latex-preview .zoom-out' },
  },
];

/** The keys of every command that has any. */
export function shortcuts(): Record<string, readonly string[]> {
  return Object.fromEntries(
    UI_COMMANDS.filter((c) => c.keys).map((c) => [c.id, c.keys!])
  );
}

/** The commands that can be used now. */
export function listCommands(s: PaletteState): ListedCommand[] {
  return UI_COMMANDS.filter((c) => !c.when || c.when(s)).map((c) => ({
    id: c.id,
    title: typeof c.title === 'string' ? c.title : c.title(s),
    group: c.group,
    words: c.words ?? '',
    keys: c.keys ?? [],
  }));
}

/** The commands of the extensions that are on (ADR 0069). */
export function extensionEntries(
  on: {
    id: string;
    name: string;
    commands: { id: string; title: string; about?: string }[];
  }[]
): ListedCommand[] {
  const keys = shortcuts();
  return on.flatMap((m) =>
    m.commands.map((c) => {
      const id = `ext:${m.id}/${c.id}`;
      return {
        id,
        title: c.title,
        group: m.name,
        words: c.about ?? '',
        keys: keys[id] ?? [],
      };
    })
  );
}

/** Those with every word typed, the closest titles first. */
export function searchCommands(
  commands: ListedCommand[],
  query: string
): ListedCommand[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  const rank = (c: ListedCommand): number | null => {
    const title = c.title.toLowerCase();
    const all = `${title} ${c.group} ${c.words}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return null;
    if (title.startsWith(words.join(' '))) return 0;
    if (words.every((w) => ` ${title}`.includes(` ${w}`))) return 1;
    return words.every((w) => title.includes(w)) ? 2 : 3;
  };
  return commands
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r !== null)
    .sort((a, b) => a.r! - b.r!)
    .map((x) => x.c);
}
