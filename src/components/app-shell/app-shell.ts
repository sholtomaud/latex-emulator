import { BaseComponent } from '../../core/base-component.ts';
import '../activity-bar/activity-bar.ts';
import '../assistant-buttons/assistant-buttons.ts';
import '../assistant-panel/assistant-panel.ts';
import '../download-menu/download-menu.ts';
import '../dictation-button/dictation-button.ts';
import '../dictation-status/dictation-status.ts';
import '../document-explorer/document-explorer.ts';
import '../document-name/document-name.ts';
import '../editor-footer/editor-footer.ts';
import '../latex-editor/latex-editor.ts';
import '../latex-preview/latex-preview.ts';
import { importReplyLink } from '../../share/share-service.ts';
import { startLanguageService } from '../../workers/language-service.ts';
import { updateStore } from '../../store/update-store.ts';
import type { UpdateState } from '../../store/update-store.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import {
  startWorkspace,
  workspaceActions,
} from '../../workspace/workspace-service.ts';
import { hosted } from '../../policy/policy-service.ts';
import { changes } from '../../changes/changes-service.ts';
import type { ChangesState } from '../../changes/changes-controller.ts';
import {
  runUiCommand,
  showKeys,
  startShortcuts,
  withKeys,
} from '../../palette/palette-service.ts';
import '../command-list/command-list.ts';
import '../zotero-search/zotero-search.ts';
import {
  SIDE_BAR_MAX,
  SIDE_BAR_MIN,
  clampShare,
  clampSideBar,
  layoutPanes,
  shareByKey,
  sideBarByKey,
} from '../../util/pane-layout.ts';
import type { PaneLayout } from '../../util/pane-layout.ts';
import { editorRequests } from '../../store/editor-bridge.ts';
import { startSync } from '../../sync/sync-service.ts';
import template from './app-shell.html?raw';
import style from './app-shell.css?raw';

/** Report where the pointer is while it drags a handle. */
function onDrag(handle: HTMLElement, move: (x: number) => void) {
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const drag = new AbortController();
    const { signal } = drag;
    handle.addEventListener('pointermove', (ev) => move(ev.clientX), {
      signal,
    });
    for (const end of ['pointerup', 'pointercancel'])
      handle.addEventListener(end, () => drag.abort(), { signal });
  });
}

/**
 * Top-level layout: toolbar, then activity bar | side bar | editor |
 * preview | assistant (ADR 0022).
 */
export class AppShellComponent extends BaseComponent {
  static tagName = 'app-shell';

  constructor() {
    super(template, style);
  }

  init() {
    const explorer = this.querySelector<HTMLElement>('document-explorer')!;
    const toggle = this.querySelector<HTMLButtonElement>('.explorer-toggle')!;

    const panes = this.querySelector<HTMLElement>('.panes')!;
    const showExplorer = ({ explorerOpen }: UiState) => {
      explorer.hidden = !explorerOpen;
      toggle.setAttribute('aria-expanded', String(explorerOpen));
    };
    const assistant = this.querySelector<HTMLElement>('assistant-panel')!;
    const showAssistant = ({ assistantOpen, assistantWidth }: UiState) => {
      assistant.hidden = !assistantOpen;
      panes.style.setProperty('--assistant-width', `${assistantWidth}px`);
    };
    const layOut = this.connectPanes(panes);
    const notice = this.querySelector<HTMLElement>('.app-notice')!;
    const showNotice = ({ notice: text }: UiState) => {
      notice.textContent = text;
      notice.hidden = !text;
    };
    // A release downloaded in the background (ADR 0021): reload on request,
    // after saving (the reload's pagehide flushes the editor).
    const update = this.querySelector<HTMLElement>('.app-update')!;
    const showUpdate = ({ apply }: UpdateState) => {
      update.hidden = !apply;
    };
    this.querySelector('.app-update-button')!.addEventListener('click', () =>
      updateStore.getState().apply?.()
    );
    showUpdate(updateStore.getState());
    updateStore.addEventListener('change', ((e: CustomEvent<UpdateState>) =>
      showUpdate(e.detail)) as EventListener);

    showExplorer(uiStore.getState());
    showAssistant(uiStore.getState());
    layOut();
    showNotice(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) => {
      showExplorer(e.detail);
      showAssistant(e.detail);
      layOut();
      showNotice(e.detail);
    }) as EventListener);

    // Track changes (ADR 0035): recorded per document.
    const track = this.querySelector<HTMLButtonElement>('.track-changes')!;
    const toggleTracking = () =>
      void changes.setTracking(!changes.store.getState().tracking);
    track.addEventListener('click', toggleTracking);
    changes.store.addEventListener('change', ((e: CustomEvent<ChangesState>) =>
      track.setAttribute(
        'aria-pressed',
        String(e.detail.tracking)
      )) as EventListener);

    toggle.addEventListener('click', () => workspaceActions.toggleExplorer());
    this.querySelector('.commands-open')!.addEventListener('click', () =>
      runUiCommand('command-list')
    );

    // The window an installed app has shows its name and logo itself (#244).
    const ownWindow = window.matchMedia(
      '(display-mode: standalone), (display-mode: minimal-ui)'
    );
    const showWindow = () =>
      this.querySelector('.shell')!.classList.toggle(
        'installed',
        ownWindow.matches || hosted !== null
      );
    // In another app there is less room, and that app has its own toolbar.
    this.querySelector('.shell')!.classList.toggle('hosted', hosted !== null);
    showWindow();
    ownWindow.addEventListener('change', showWindow);

    showKeys(this);
    startShortcuts();

    // Opened from a reviewer's reply link: their comments join the document.
    // Then the author's other devices (ADR 0103).
    if (hosted === null)
      void startWorkspace()
        .then(() => importReplyLink())
        .then(() => startSync());
    // In another app, which has the document (ADR 0101).
    else
      void import('../../hosted/hosted-service.ts').then((m) =>
        m.startHosted()
      );
    startLanguageService();
  }

  /**
   * The editor and the preview, and the panels beside them (#217). Returns
   * what lays them out, for each change of state.
   */
  connectPanes(panes: HTMLElement): () => void {
    const $ = <T extends HTMLElement>(s: string) => this.querySelector<T>(s)!;
    const editor = $('.pane-editor');
    const preview = $('.pane-preview');
    const handle = $('.split-handle');
    const sideBar = $('document-explorer');
    const sideHandle = $('.side-bar-handle');
    sideHandle.setAttribute('aria-valuemin', String(SIDE_BAR_MIN));
    sideHandle.setAttribute('aria-valuemax', String(SIDE_BAR_MAX));
    const toggle = $<HTMLButtonElement>('.preview-toggle');
    const only = $<HTMLButtonElement>('.preview-only');
    const pin = $<HTMLButtonElement>('.preview-pin');
    let layout: PaneLayout | null = null;

    const layOut = () => {
      const ui = uiStore.getState();
      layout = layoutPanes(ui, window.innerWidth);
      panes.style.gridTemplateColumns = layout?.columns ?? '';
      for (const [name, px] of [
        ['--side-bar-width', layout?.sideBarWidth],
        ['--preview-width', layout?.previewWidth],
        ['--preview-right', layout?.previewRight],
        ['--assistant-right', layout?.assistantRight],
      ] as const)
        if (px === undefined) panes.style.removeProperty(name);
        else panes.style.setProperty(name, `${px}px`);
      for (const panel of ['explorer', 'assistant', 'preview'] as const)
        panes.classList.toggle(`${panel}-floats`, !!layout?.floating[panel]);
      const shown = ui.previewOut ? 'editor' : ui.view;
      for (const view of ['editor', 'preview'] as const)
        panes.classList.toggle(`view-${view}`, shown === view);

      const open = ui.view !== 'editor' && !ui.previewOut;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.title = withKeys(
        open ? 'Close the preview' : 'Show the preview',
        'toggle-preview'
      );
      const alone = ui.view === 'preview';
      only.setAttribute('aria-pressed', String(alone));
      only.title = alone ? 'Show the editor too' : 'Show only the page';
      pin.setAttribute('aria-pressed', String(ui.previewPinned));
      pin.title = ui.previewPinned
        ? 'Pinned: nothing covers it. Unpin to lay it over the editor.'
        : 'Lying over the editor; it closes when you go back to the editor. Pin it to keep it beside the editor.';
      handle.setAttribute(
        'aria-valuenow',
        String(Math.round(ui.previewShare * 100))
      );
      sideHandle.hidden = !ui.explorerOpen;
      sideHandle.setAttribute(
        'aria-valuenow',
        String(layout?.sideBarWidth ?? ui.sideBarWidth)
      );
    };
    window.addEventListener('resize', layOut);

    toggle.addEventListener('click', () => runUiCommand('toggle-preview'));
    $('.preview-window-open').addEventListener('click', () =>
      runUiCommand('preview-window')
    );
    only.addEventListener('click', () => workspaceActions.togglePageOnly());
    pin.addEventListener('click', () =>
      workspaceActions.setPreviewPinned(!uiStore.getState().previewPinned)
    );
    $('.preview-close').addEventListener('click', () => {
      workspaceActions.setPaneView('editor');
      // Its buttons are gone: give focus to the one that brings it back.
      toggle.focus();
    });

    // What floats over the editor gets out of the way when you go back to
    // it. On a phone the assistant is a drawer, which only does so unpinned.
    editor.addEventListener('focusin', () => {
      const ui = uiStore.getState();
      if (layout ? layout.floating.assistant : !ui.assistantPinned)
        if (ui.assistantOpen) workspaceActions.closeAssistant();
      if (layout?.floating.preview) workspaceActions.setPaneView('editor');
    });
    // A click only: the side bar's own buttons also move to places in the
    // text, and it stays open for the next one.
    editor.addEventListener('pointerdown', () => {
      if (layout?.floating.explorer) workspaceActions.toggleExplorer();
    });
    // Asked for a place in the text while only the page shows. Before the
    // editor handles it, which can't take focus out of sight.
    for (const type of ['reveal', 'insert', 'focus', 'action'])
      editorRequests.addEventListener(
        type,
        () => {
          if (uiStore.getState().view === 'preview')
            workspaceActions.setPaneView('both');
        },
        { capture: true }
      );

    onDrag(handle, (x) => {
      const left = editor.getBoundingClientRect().left;
      const { right } = preview.getBoundingClientRect();
      workspaceActions.setPreviewShare(
        clampShare((right - x) / (right - left))
      );
    });
    onDrag(sideHandle, (x) =>
      workspaceActions.setSideBarWidth(
        clampSideBar(x - sideBar.getBoundingClientRect().left)
      )
    );
    sideHandle.addEventListener('keydown', (e) => {
      // From the width it has: the others may not leave it what was chosen.
      const width = sideBarByKey(
        e.key,
        layout?.sideBarWidth ?? uiStore.getState().sideBarWidth
      );
      if (width === null) return;
      e.preventDefault();
      workspaceActions.setSideBarWidth(width);
    });
    handle.addEventListener('keydown', (e) => {
      const share = shareByKey(e.key, uiStore.getState().previewShare);
      if (share === null) return;
      e.preventDefault();
      workspaceActions.setPreviewShare(share);
    });
    return layOut;
  }
}

if (!customElements.get(AppShellComponent.tagName)) {
  customElements.define(AppShellComponent.tagName, AppShellComponent);
}
