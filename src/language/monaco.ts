/**
 * Our Monaco build: the editor API plus only the editor features we use. Not
 * `editor.main`, which bundles every language and the TS/JSON/CSS/HTML
 * services (AGENTS.md §12). This is the only module that loads Monaco at
 * runtime; <latex-editor> imports it lazily.
 */
import * as monaco from 'monaco-editor/editor/editor.api.js';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';

import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/browser/widget/codeEditor/codeEditorWidget.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/caretOperations/browser/caretOperations.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/codeAction/browser/codeActionContributions.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo.js';
import 'monaco-editor/editor/contrib/dropOrPasteInto/browser/copyPasteContribution.js';
import 'monaco-editor/editor/contrib/find/browser/findController.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/gotoError/browser/gotoError.js';
import 'monaco-editor/editor/contrib/gotoError/browser/markerSelectionStatus.js';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/inlineCompletions/browser/inlineCompletions.contribution.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/links/browser/links.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/smartSelect/browser/smartSelect.js';
import 'monaco-editor/editor/contrib/snippet/browser/snippetController2.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/editor/common/standaloneStrings.js';

import { BIB_LANGUAGE_ID, bibMonarch } from './bib-language.ts';
import type { Diagnostic, TextEdit } from '../latex/diagnostics.ts';
import {
  LATEX_LANGUAGE_ID,
  latexLanguageConfiguration,
  latexMonarch,
} from './latex-language.ts';
import { fixesAt, toMarkers } from './markers.ts';
import { createPositionMap, selectedLines } from './positions.ts';
import { shortcuts } from '../palette/ui-commands.ts';
import { themeStore } from '../theme/theme-service.ts';
import { editorColors } from '../theme/theme.ts';
import { plainMarkdown } from './plain-markdown.ts';
import type { TextEdit as ChangeEdit } from '../changes/changes.ts';
import { latexCompletionsAt } from './latex-completions.ts';
import { graphicContextAt } from './graphic-context.ts';
import { figureReference } from '../embed/figures.ts';
import type { HostFigure } from '../embed/api.ts';
import type { CitationServices } from './cite-services.ts';
import type { ZoteroSuggestion } from '../references/zotero-suggest.ts';

const MARKER_OWNER = 'latex';

self.MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

monaco.languages.register({ id: LATEX_LANGUAGE_ID, extensions: ['.tex'] });
monaco.languages.setMonarchTokensProvider(LATEX_LANGUAGE_ID, latexMonarch);
monaco.languages.setLanguageConfiguration(
  LATEX_LANGUAGE_ID,
  latexLanguageConfiguration
);

monaco.languages.register({ id: BIB_LANGUAGE_ID, extensions: ['.bib'] });
monaco.languages.setMonarchTokensProvider(BIB_LANGUAGE_ID, bibMonarch);
monaco.languages.setLanguageConfiguration(BIB_LANGUAGE_ID, {
  brackets: [['{', '}']],
  autoClosingPairs: [{ open: '{', close: '}' }],
});

/** The app's citation services and the diagnostics on screen (one editor). */
let services: CitationServices | null = null;
let shown: { source: string; diagnostics: Diagnostic[] } = {
  source: '',
  diagnostics: [],
};

const SUGGEST = 'editor.action.triggerSuggest';
const ADD_CITATION = 'latex.addCitationFromZotero';
monaco.editor.registerCommand(
  ADD_CITATION,
  (_accessor, s: ZoteroSuggestion) => {
    void services?.add(s);
  }
);

/** Markdown text with its special characters escaped. */
const md = (s: string) => s.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, '\\$&');

/** Citation keys: typeahead from the library, then (optionally) Zotero. */
monaco.languages.registerCompletionItemProvider(LATEX_LANGUAGE_ID, {
  triggerCharacters: ['{', ','],
  async provideCompletionItems(model, position) {
    const text = model.getValue();
    const map = createPositionMap(text);
    const found =
      services && services.lookup(text, map.toOffset(position), 'complete');
    if (!services || !found) return { suggestions: [] };
    const ctx = found.context;
    const a = map.toPosition(ctx.replace.start);
    const b = map.toPosition(ctx.replace.end);
    const range = new monaco.Range(
      a.lineNumber,
      a.column,
      b.lineNumber,
      b.column
    );
    const item = (
      key: string,
      authors: string,
      year: string,
      title: string,
      where: string,
      sort: string
    ): monaco.languages.CompletionItem => ({
      label: { label: key, description: `${authors} ${year}`.trim() },
      kind: monaco.languages.CompletionItemKind.Reference,
      detail: title,
      documentation: where,
      insertText: key,
      // Typing an author, a title word or a year matches too.
      filterText: `${ctx.prefix} ${key} ${authors} ${year} ${title}`,
      sortText: sort,
      range,
    });
    const local = found.entries.map((e, i) =>
      item(
        e.key,
        e.authors,
        e.year,
        e.title,
        `${e.file}.bib`,
        `a${String(i).padStart(4, '0')}`
      )
    );
    const known = new Set(local.map((s) => s.insertText));
    const zotero = (await services.zotero(ctx.prefix))
      .filter((s) => !known.has(s.key))
      .map((s, i) => ({
        ...item(
          s.key,
          s.authors,
          s.year,
          s.title,
          'Zotero: added to the library when chosen',
          `z${String(i).padStart(4, '0')}`
        ),
        label: {
          label: s.key,
          description: `Zotero · ${`${s.authors} ${s.year}`.trim()}`,
        },
        command: { id: ADD_CITATION, title: 'Add from Zotero', arguments: [s] },
      }));
    // Ask again on every keystroke: our ranking (key, then author, title,
    // year), not Monaco's fuzzy re-filtering of an earlier, wider list.
    return {
      suggestions: [...local, ...zotero],
      incomplete: true,
    };
  },
});

/** Commands, environments and labels, from the registry (AGENTS §6). */
monaco.languages.registerCompletionItemProvider(LATEX_LANGUAGE_ID, {
  triggerCharacters: ['\\', '{', ':'],
  provideCompletionItems(model, position) {
    const text = model.getValue();
    const map = createPositionMap(text);
    const found = latexCompletionsAt(text, map.toOffset(position));
    if (!found) return { suggestions: [] };
    const a = map.toPosition(found.replace.start);
    const b = map.toPosition(found.replace.end);
    const range = new monaco.Range(
      a.lineNumber,
      a.column,
      b.lineNumber,
      b.column
    );
    const typed = model.getValueInRange(
      range.setEndPosition(position.lineNumber, position.column)
    );
    const kinds = monaco.languages.CompletionItemKind;
    const label = found.kind === 'label';
    return {
      suggestions: found.items.map((c, i) => ({
        label: c.label,
        detail: c.detail,
        kind: {
          command: kinds.Function,
          environment: kinds.Module,
          label: kinds.Reference,
        }[found.kind],
        insertText: c.insert,
        // Only where needed: with 'smart' Enter, Monaco takes any snippet
        // for a change of text, even a command already typed in full.
        ...(!label && /\$\d/.test(c.insert)
          ? {
              insertTextRules:
                monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            }
          : {}),
        range,
        ...(label
          ? {
              // Our matches in our order, as for citation keys above.
              filterText: `${typed} ${c.label}`,
              sortText: String(i).padStart(4, '0'),
            }
          : {}),
        ...(c.asksKey
          ? {
              command: {
                id: SUGGEST,
                title: 'Suggest',
                arguments: [{ auto: true }],
              },
            }
          : {}),
      })),
      // A label's colon ends a word for Monaco: ask again on each key.
      incomplete: label,
    };
  },
});

/** Each editor's figures from its host page (#123). */
const hostFigures = new WeakMap<monaco.editor.ITextModel, () => HostFigure[]>();

/** The host's figures in \includegraphics{…}. */
monaco.languages.registerCompletionItemProvider(LATEX_LANGUAGE_ID, {
  triggerCharacters: ['{', '/'],
  provideCompletionItems(model, position) {
    const figures = hostFigures.get(model)?.() ?? [];
    if (!figures.length) return { suggestions: [] };
    const text = model.getValue();
    const map = createPositionMap(text);
    const ctx = graphicContextAt(text, map.toOffset(position));
    if (!ctx) return { suggestions: [] };
    const a = map.toPosition(ctx.replace.start);
    const b = map.toPosition(ctx.replace.end);
    const range = new monaco.Range(
      a.lineNumber,
      a.column,
      b.lineNumber,
      b.column
    );
    return {
      suggestions: figures.flatMap((f, i) => {
        let name: string;
        try {
          name = figureReference(f.name);
        } catch {
          return []; // not a name LaTeX can use
        }
        return {
          label: { label: name, description: f.title ?? '' },
          kind: monaco.languages.CompletionItemKind.File,
          detail: f.caption ?? f.title,
          insertText: name,
          filterText: `${name} ${f.title ?? ''}`,
          sortText: String(i).padStart(4, '0'),
          range,
        };
      }),
    };
  },
});

/** Hovering a citation key shows its reference. */
monaco.languages.registerHoverProvider(LATEX_LANGUAGE_ID, {
  provideHover(model, position) {
    const text = model.getValue();
    const map = createPositionMap(text);
    const found =
      services && services.lookup(text, map.toOffset(position), 'hover');
    const e = found?.entries[0];
    if (!found || !e) return null;
    const ctx = found.context;
    const a = map.toPosition(ctx.replace.start);
    const b = map.toPosition(ctx.replace.end);
    return {
      range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
      contents: [
        {
          value: `${md(e.authors)} (${md(e.year)}). ${md(e.title)}. *${md(`${e.file}.bib`)}*`,
        },
      ],
    };
  },
});

/** Quick fixes carried by diagnostics (e.g. add a \\bibliography). */
monaco.languages.registerCodeActionProvider(LATEX_LANGUAGE_ID, {
  async provideCodeActions(model, range, context) {
    const text = model.getValue();
    if (text !== shown.source) return { actions: [], dispose() {} };
    const map = createPositionMap(text);
    const fixes = fixesAt(
      shown.diagnostics,
      text,
      map.toOffset({
        lineNumber: range.startLineNumber,
        column: range.startColumn,
      }),
      map.toOffset({ lineNumber: range.endLineNumber, column: range.endColumn })
    );
    const versionId = model.getVersionId();
    const workspaceEdit = (
      edits: monaco.languages.TextEdit[]
    ): monaco.languages.WorkspaceEdit => ({
      edits: edits.map((textEdit) => ({
        resource: model.uri,
        textEdit,
        versionId,
      })),
    });
    // Undefined citations (ADR 0034): the closest real references. Zotero
    // is asked only when the author opens the fixes, not as the caret moves.
    const start = map.toOffset({
      lineNumber: range.startLineNumber,
      column: range.startColumn,
    });
    const end = map.toOffset({
      lineNumber: range.endLineNumber,
      column: range.endColumn,
    });
    const undefinedHere = shown.diagnostics.filter(
      (d) =>
        d.code === 'ref/undefined-citation' &&
        d.range.end >= start &&
        d.range.start <= end
    );
    const repairs =
      services && undefinedHere.length
        ? await services.repairs(
            text,
            Math.min(...undefinedHere.map((d) => d.range.start)),
            Math.max(...undefinedHere.map((d) => d.range.end)),
            context.trigger === monaco.languages.CodeActionTriggerType.Invoke
          )
        : [];
    return {
      actions: [
        ...fixes.map((f) => ({
          title: f.title,
          kind: 'quickfix',
          isPreferred: true,
          edit: workspaceEdit(f.edits),
        })),
        ...repairs.map((r) => {
          const a = r.edit && map.toPosition(r.edit.start);
          const b = r.edit && map.toPosition(r.edit.end);
          return {
            title: r.title,
            kind: 'quickfix',
            ...(a && b
              ? {
                  edit: workspaceEdit([
                    {
                      range: new monaco.Range(
                        a.lineNumber,
                        a.column,
                        b.lineNumber,
                        b.column
                      ),
                      text: r.edit!.text,
                    },
                  ]),
                }
              : {}),
            ...(r.add
              ? {
                  command: {
                    id: ADD_CITATION,
                    title: r.title,
                    arguments: [r.add],
                  },
                }
              : {}),
          };
        }),
      ],
      dispose() {},
    };
  },
});

/** Selected lines (see assistant/context.ts Excerpt). */
export interface SelectedText {
  text: string;
  startLine: number;
  endLine: number;
}

export interface EditorHooks {
  /** The selection changed (null: nothing selected). */
  onSelection?: (selection: SelectedText | null) => void;
  /** "Ask the Assistant about the Selection" (Ctrl/⌘+Shift+A). */
  onAskAboutSelection?: (selection: SelectedText) => void;
  /**
   * The text changed: the edits in the old text's offsets, or `replaced`
   * when it was set wholesale (another document opened). `version` names
   * the text: undoing back to it gives the same one.
   */
  onEdits?: (
    edits: ChangeEdit[],
    how: { replaced: boolean; undoing: boolean; version: number }
  ) => void;
  /** The layout or the length of the text changed: positions moved. */
  onLayout?: () => void;
  /** Scrolled to this many pixels from the top. */
  onScroll?: (top: number) => void;
  /** "Add Comment" (Ctrl/⌘+Alt+M) on the selection, in offsets. */
  onAddComment?: (range: { start: number; end: number }) => void;
  /** The host's figures, offered in \includegraphics{…}. */
  figures?: () => HostFigure[];
  /** The caret moved to this offset. */
  onCaret?: (offset: number) => void;
  /**
   * A paste: LaTeX to paste instead of the plain text, or null to paste
   * as usual (ADR 0030). The plain text is pasted first, so one undo
   * brings it back.
   */
  convertPaste?: (data: DataTransfer) => string | null;
  /**
   * The words to show in grey after the cursor (ADR 0036), or null. Asked
   * after every change; `signal` aborts when the next one comes.
   */
  suggestInline?: (
    text: string,
    offset: number,
    signal: AbortSignal
  ) => Promise<string | null>;
  /** The author dismissed the grey text (Escape). */
  onSuggestionDismissed?: () => void;
}

/** Each editor's own suggestions: embedded editors have none. */
const inlineHooks = new WeakMap<monaco.editor.ITextModel, EditorHooks>();

interface Suggested extends monaco.languages.InlineCompletions {
  model: monaco.editor.ITextModel;
}

/** AI inline suggestions (ADR 0036): grey text that Tab accepts. */
monaco.languages.registerInlineCompletionsProvider(LATEX_LANGUAGE_ID, {
  // The suggester waits for a pause itself, and answers typing along at once.
  debounceDelayMs: 0,
  async provideInlineCompletions(model, position, _context, token) {
    const suggest = inlineHooks.get(model)?.suggestInline;
    if (!suggest) return { model, items: [] };
    const abort = new AbortController();
    const listener = token.onCancellationRequested(() => abort.abort());
    if (token.isCancellationRequested) abort.abort();
    try {
      const text = await suggest(
        model.getValue(),
        model.getOffsetAt(position),
        abort.signal
      );
      return {
        model,
        items: text
          ? [
              {
                insertText: text,
                range: new monaco.Range(
                  position.lineNumber,
                  position.column,
                  position.lineNumber,
                  position.column
                ),
              },
            ]
          : [],
      };
    } finally {
      listener.dispose();
    }
  },
  handleEndOfLifetime(completions, _item, reason) {
    if (
      reason.kind ===
      monaco.languages.InlineCompletionEndOfLifeReasonKind.Rejected
    )
      inlineHooks
        .get((completions as Suggested).model)
        ?.onSuggestionDismissed?.();
  },
  disposeInlineCompletions() {},
});

/** A comment thread to underline (ADR 0025). */
export interface CommentMark {
  start: number;
  end: number;
  /** Shown on hover, as plain text. */
  hover: string;
  focused: boolean;
}

/** A tracked change to mark (ADR 0035). */
export interface ChangeMark {
  start: number;
  end: number;
  /** Deleted text, drawn struck through before `start`. */
  old: string;
  /** Shown on hover, as plain text. */
  hover: string;
  author: 'you' | 'assistant' | 'reviewer';
  focused: boolean;
}

/** The most deleted text drawn in the editor; its card has the rest. */
const MAX_DELETED = 300;

export interface LatexEditor {
  getValue(): string;
  setValue(value: string): void;
  setDiagnostics(source: string, diagnostics: Diagnostic[]): void;
  focus(): void;
  /** Run one of its menu's commands, by its id. */
  run(action: string): void;
  setReadOnly(readOnly: boolean): void;
  /** Insert at the cursor, replacing the selection; one undo step. */
  insert(text: string): void;
  /** The offset at a point of the window, or null outside the text. */
  offsetAt(x: number, y: number): number | null;
  /** The cursor's offset. */
  caret(): number;
  /** Make these edits as one undo step and put the cursor at `caret`. */
  applyEdits(edits: TextEdit[], caret: number): void;
  /** Replace a range (offsets), as one undo step, and show it. */
  replace(edit: { start: number; end: number; text: string }): void;
  /** Underline these comment threads. */
  setComments(marks: CommentMark[]): void;
  /** Mark these tracked changes. */
  setChanges(marks: ChangeMark[]): void;
  /** Make these edits as one undo step; false when read-only. */
  edit(edits: ChangeEdit[]): boolean;
  /** Names the current text (see EditorHooks.onEdits). */
  version(): number;
  /** The selection (or the caret, empty), in offsets. */
  selection(): { start: number; end: number };
  /** An offset's line, in pixels from the top of the text. */
  topOf(offset: number): number;
  contentHeight(): number;
  scrollTop(): number;
  setScrollTop(top: number): void;
  /** Select a range and scroll it into view. */
  /** `stay`: without giving the editor the keyboard. */
  reveal(range: { start: number; end: number; stay?: boolean }): void;
  /** Free Monaco's editor and its text; nothing works after this. */
  dispose(): void;
}

/** A command's shortcuts (src/palette/ui-commands.ts), as Monaco has them. */
const keybindings = (command: string): number[] =>
  (shortcuts()[command] ?? []).map((k) =>
    k.split('+').reduce((all, part) => {
      if (part === 'Mod') return all | monaco.KeyMod.CtrlCmd;
      if (part === 'Alt') return all | monaco.KeyMod.Alt;
      if (part === 'Shift') return all | monaco.KeyMod.Shift;
      return all | monaco.KeyCode[`Key${part}` as 'KeyA'];
    }, 0)
  );

/**
 * Keep the list of keys open while one is typed in \cite{…} or \ref{…}.
 * Monaco closes it when nothing matches and at the end of a word, and then
 * a comma or a Backspace doesn't bring it back (#129).
 */
function keepKeyList(editor: monaco.editor.IStandaloneCodeEditor) {
  const suggest = editor.getContribution(
    'editor.contrib.suggestController'
  ) as unknown as { model: { state: number } } | null;
  let timer = 0;
  editor.onDidChangeModelContent((e) => {
    // A newer edit (a chosen key, say) replaces what the last one asked for.
    clearTimeout(timer);
    // Typing or deleting one character; not a paste or a chosen key.
    const [c, ...more] = e.changes;
    if (e.isFlush || e.isUndoing || e.isRedoing || !c || more.length) return;
    if (c.text.length > 1 || c.rangeLength > 1) return;
    timer = window.setTimeout(() => {
      const model = editor.getModel();
      const position = editor.getPosition();
      if (!model || !position || !editor.hasTextFocus()) return;
      if (suggest?.model.state !== 0) return; // open, or on its way
      const line = model
        .getLineContent(position.lineNumber)
        .slice(0, position.column - 1);
      if (
        !/\\(?:[a-zA-Z]*cite[a-z]*|ref|eqref|pageref)\b[^{}]*\{[^}]*$/i.test(
          line
        )
      )
        return;
      editor.trigger('latex', SUGGEST, { auto: true });
    }, 50);
  });
}

/** The host's colours (ADR 0104), or Monaco's own, light or dark. */
function themeNow(): string {
  const { theme } = themeStore.getState();
  const dark = theme
    ? theme.scheme === 'dark'
    : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const base = dark ? 'vs-dark' : 'vs';
  if (!theme) return base;
  monaco.editor.defineTheme('host', {
    base,
    inherit: true,
    rules: [],
    colors: editorColors(theme),
  });
  return 'host';
}
themeStore.addEventListener('change', () => monaco.editor.setTheme(themeNow()));

/** A plain editor for a .bib file (ADR 0100): colours, find and undo. */
export function createBibEditor(
  host: HTMLElement,
  value: string,
  label: string,
  onChange: (value: string) => void
): { focus(): void; dispose(): void } {
  const editor = monaco.editor.create(host, {
    value,
    language: BIB_LANGUAGE_ID,
    ariaLabel: label,
    theme: themeNow(),
    automaticLayout: true,
    minimap: { enabled: false },
    wordWrap: 'on',
    fontSize: 13,
    lineNumbersMinChars: 3,
    scrollBeyondLastLine: false,
    tabSize: 2,
    unicodeHighlight: { ambiguousCharacters: false },
    wordBasedSuggestions: 'off',
  });
  const model = editor.getModel()!;
  editor.onDidChangeModelContent(() => onChange(model.getValue()));
  return {
    focus: () => editor.focus(),
    dispose() {
      editor.dispose();
      model.dispose();
    },
  };
}

export function createLatexEditor(
  host: HTMLElement,
  value: string,
  onChange: (value: string) => void,
  citations?: CitationServices,
  hooks: EditorHooks = {}
): LatexEditor {
  services = citations ?? null;
  const editor = monaco.editor.create(host, {
    value,
    language: LATEX_LANGUAGE_ID,
    ariaLabel: 'LaTeX source',
    theme: themeNow(),
    automaticLayout: true,
    minimap: { enabled: false },
    wordWrap: 'on',
    wrappingIndent: 'same',
    fontSize: 14,
    lineNumbersMinChars: 3,
    scrollBeyondLastLine: false,
    tabSize: 2,
    renderLineHighlight: 'line',
    unicodeHighlight: { ambiguousCharacters: false },
    fixedOverflowWidgets: true,
    // Monaco's default offers the document's own words, a popup that comes
    // and goes in prose (#128).
    wordBasedSuggestions: 'off',
    // Enter after a finished \item is a new line, not a choice.
    acceptSuggestionOnEnter: 'smart',
  });
  const model = editor.getModel()!;
  inlineHooks.set(model, hooks);
  model.setEOL(monaco.editor.EndOfLineSequence.LF);
  if (hooks.figures) hostFigures.set(model, hooks.figures);
  editor.onDidChangeModelContent((e) => {
    hooks.onEdits?.(
      e.changes.map((c) => ({
        start: c.rangeOffset,
        end: c.rangeOffset + c.rangeLength,
        text: c.text,
      })),
      {
        replaced: e.isFlush,
        undoing: e.isUndoing || e.isRedoing,
        version: model.getAlternativeVersionId(),
      }
    );
    onChange(model.getValue());
  });
  editor.onDidLayoutChange(() => hooks.onLayout?.());
  editor.onDidContentSizeChange(() => hooks.onLayout?.());
  editor.onDidScrollChange((e) => {
    if (e.scrollTopChanged) hooks.onScroll?.(e.scrollTop);
  });
  keepKeyList(editor);
  editor.onDidChangeCursorPosition((e) =>
    hooks.onCaret?.(model.getOffsetAt(e.position))
  );
  // Each action is offered only where the host handles it: an embedded
  // editor has no comments or assistant (ADR 0032).
  const { onAddComment, onAskAboutSelection } = hooks;
  if (onAddComment)
    editor.addAction({
      id: 'latex.addComment',
      label: 'Add Comment',
      keybindings: keybindings('comment-selection'),
      precondition: 'editorHasSelection',
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 1,
      run: () => {
        const sel = editor.getSelection();
        if (!sel || sel.isEmpty()) return;
        onAddComment({
          start: model.getOffsetAt(sel.getStartPosition()),
          end: model.getOffsetAt(sel.getEndPosition()),
        });
      },
    });
  const commentDecorations = editor.createDecorationsCollection();
  const changeDecorations = editor.createDecorationsCollection();
  const rangeOf = (start: number, end: number) => {
    const a = model.getPositionAt(start);
    const b = model.getPositionAt(end);
    return new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column);
  };

  const selected = (): SelectedText | null => {
    const sel = editor.getSelection();
    if (!sel || sel.isEmpty()) return null;
    return {
      text: model.getValueInRange(sel),
      ...selectedLines(sel.startLineNumber, sel.endLineNumber, sel.endColumn),
    };
  };
  editor.onDidChangeCursorSelection(() => hooks.onSelection?.(selected()));
  if (onAskAboutSelection)
    editor.addAction({
      id: 'latex.askAssistantAboutSelection',
      label: 'Ask the Assistant about the Selection',
      keybindings: keybindings('ask-selection'),
      precondition: 'editorHasSelection',
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 0,
      run: () => {
        const sel = selected();
        if (sel) onAskAboutSelection(sel);
      },
    });

  // Rich text and Markdown paste as LaTeX (ADR 0030). Capturing on the
  // host runs before Monaco's own paste handler, which this then skips.
  if (hooks.convertPaste) {
    const convert = hooks.convertPaste;
    host.addEventListener(
      'paste',
      (e) => {
        const data = e.clipboardData;
        if (!data || editor.getOption(monaco.editor.EditorOption.readOnly))
          return;
        const latex = convert(data);
        if (latex === null) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const plain = data.getData('text/plain');
        const selection = editor.getSelection() ?? model.getFullModelRange();
        const start = model.getOffsetAt(selection.getStartPosition());
        editor.pushUndoStop();
        editor.executeEdits('paste', [
          { range: selection, text: plain, forceMoveMarkers: true },
        ]);
        editor.pushUndoStop();
        const a = model.getPositionAt(start);
        const b = model.getPositionAt(start + plain.length);
        editor.executeEdits('paste-latex', [
          {
            range: new monaco.Range(
              a.lineNumber,
              a.column,
              b.lineNumber,
              b.column
            ),
            text: latex,
            forceMoveMarkers: true,
          },
        ]);
        editor.pushUndoStop();
        editor.setPosition(model.getPositionAt(start + latex.length));
      },
      true
    );
  }
  return {
    getValue: () => model.getValue(),
    dispose: () => {
      editor.dispose();
      model.dispose();
    },
    setValue: (v) => model.setValue(v),
    focus: () => editor.focus(),
    run: (action) => void editor.getAction(action)?.run(),
    setReadOnly: (readOnly) => editor.updateOptions({ readOnly }),
    setComments(marks) {
      commentDecorations.set(
        marks.map((m) => ({
          range: rangeOf(m.start, m.end),
          options: {
            inlineClassName: m.focused
              ? 'latex-comment latex-comment-focused'
              : 'latex-comment',
            linesDecorationsClassName: 'latex-comment-gutter',
            hoverMessage: { value: plainMarkdown(m.hover) },
            stickiness:
              monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        }))
      );
    },
    setChanges(marks) {
      changeDecorations.set(
        marks.map((m) => {
          const who = `latex-change-${m.author}${m.focused ? ' latex-change-focused' : ''}`;
          // Drawn on one line: ⏎ stands for a deleted line break.
          const old = m.old.replace(/\n/g, '⏎');
          return {
            range: rangeOf(m.start, m.end),
            options: {
              description: 'latex-change',
              showIfCollapsed: true,
              inlineClassName: `latex-inserted ${who}`,
              linesDecorationsClassName: `latex-change-gutter ${who}`,
              hoverMessage: { value: plainMarkdown(m.hover) },
              stickiness:
                monaco.editor.TrackedRangeStickiness
                  .NeverGrowsWhenTypingAtEdges,
              ...(old
                ? {
                    before: {
                      content:
                        old.length > MAX_DELETED
                          ? `${old.slice(0, MAX_DELETED)}…`
                          : old,
                      inlineClassName: `latex-deleted ${who}`,
                      inlineClassNameAffectsLetterSpacing: true,
                      cursorStops: monaco.editor.InjectedTextCursorStops.None,
                    },
                  }
                : {}),
            },
          };
        })
      );
    },
    edit(edits) {
      if (editor.getOption(monaco.editor.EditorOption.readOnly)) return false;
      editor.pushUndoStop();
      const made = editor.executeEdits(
        'review',
        edits.map((e) => ({
          range: rangeOf(e.start, e.end),
          text: e.text,
          forceMoveMarkers: true,
        }))
      );
      editor.pushUndoStop();
      return made;
    },
    version: () => model.getAlternativeVersionId(),
    selection() {
      const s = editor.getSelection() ?? model.getFullModelRange();
      return {
        start: model.getOffsetAt(s.getStartPosition()),
        end: model.getOffsetAt(s.getEndPosition()),
      };
    },
    topOf(offset) {
      const p = model.getPositionAt(offset);
      return editor.getTopForPosition(p.lineNumber, p.column);
    },
    contentHeight: () => editor.getContentHeight(),
    scrollTop: () => editor.getScrollTop(),
    setScrollTop: (top) => editor.setScrollTop(top),
    reveal({ start, end, stay }) {
      const r = rangeOf(start, end);
      editor.setSelection(r);
      editor.revealRangeInCenterIfOutsideViewport(r);
      if (!stay) editor.focus();
    },
    insert(text) {
      if (editor.getOption(monaco.editor.EditorOption.readOnly)) return;
      const range = editor.getSelection() ?? model.getFullModelRange();
      editor.pushUndoStop();
      editor.executeEdits('assistant', [
        { range, text, forceMoveMarkers: true },
      ]);
      editor.pushUndoStop();
      editor.focus();
    },
    offsetAt(x, y) {
      const at = editor.getTargetAtClientPoint(x, y)?.position;
      return at ? model.getOffsetAt(at) : null;
    },
    caret: () => model.getOffsetAt(editor.getPosition()!),
    applyEdits(edits, caret) {
      if (editor.getOption(monaco.editor.EditorOption.readOnly)) return;
      editor.pushUndoStop();
      editor.executeEdits(
        'host',
        edits.map((e) => ({
          range: monaco.Range.fromPositions(
            model.getPositionAt(e.range.start),
            model.getPositionAt(e.range.end)
          ),
          text: e.text,
          forceMoveMarkers: true,
        }))
      );
      editor.pushUndoStop();
      editor.setPosition(model.getPositionAt(caret));
      editor.revealPositionInCenterIfOutsideViewport(editor.getPosition()!);
      editor.focus();
    },
    replace({ start, end, text }) {
      const a = model.getPositionAt(start);
      const b = model.getPositionAt(end);
      editor.pushUndoStop();
      editor.executeEdits('assistant', [
        {
          range: new monaco.Range(
            a.lineNumber,
            a.column,
            b.lineNumber,
            b.column
          ),
          text,
          forceMoveMarkers: true,
        },
      ]);
      editor.pushUndoStop();
      editor.revealPositionInCenterIfOutsideViewport(a);
    },
    setDiagnostics(source, diagnostics) {
      // Stale results (computed for older text) are dropped.
      if (source !== model.getValue()) return;
      shown = { source, diagnostics };
      monaco.editor.setModelMarkers(
        model,
        MARKER_OWNER,
        toMarkers(diagnostics, source)
      );
    },
  };
}
