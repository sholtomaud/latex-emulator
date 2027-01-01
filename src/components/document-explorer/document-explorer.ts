import { BaseComponent } from '../../core/base-component.ts';
import { workspaceStore } from '../../store/workspace-store.ts';
import { uiStore } from '../../store/ui-store.ts';
import type { UiState } from '../../store/ui-store.ts';
import type { WorkspaceStoreState } from '../../store/workspace-store.ts';
import { workspaceActions } from '../../workspace/workspace-service.ts';
import type { DocumentMeta, VersionMeta } from '../../workspace/workspace.ts';
import type { Bump } from '../../workspace/versions.ts';
import { VERSION_LABELS, shortHash } from '../../workspace/versions.ts';
import { documentStore } from '../../store/document-store.ts';
import { documentFiles } from '../../workspace/explorer-tree.ts';
import { debounce } from '../../util/debounce.ts';
import { hostedStore } from '../../store/hosted-store.ts';
import { bibStore } from '../../store/bib-store.ts';
import type { BibStoreState } from '../../store/bib-store.ts';
import type { BibFileMeta } from '../../workspace/bib-library.ts';
import '../bib-duplicates/bib-duplicates.ts';
import '../bib-editor/bib-editor.ts';
import '../image-panel/image-panel.ts';
import '../template-dialog/template-dialog.ts';
import type { TemplateDialogComponent } from '../template-dialog/template-dialog.ts';
import '../storage-panel/storage-panel.ts';
import '../assistant-setup/assistant-setup.ts';
import '../comments-panel/comments-panel.ts';
import '../cv-dialog/cv-dialog.ts';
import '../outreach-dialog/outreach-dialog.ts';
import '../alerts-panel/alerts-panel.ts';
import '../direction-panel/direction-panel.ts';
import '../submissions-panel/submissions-panel.ts';
import '../ai-use-panel/ai-use-panel.ts';
import '../provenance-dialog/provenance-dialog.ts';
import type { ProvenanceDialogComponent } from '../provenance-dialog/provenance-dialog.ts';
import '../cited-links/cited-links.ts';
import '../literature-search/literature-search.ts';
import '../zotero-plugin-panel/zotero-plugin-panel.ts';
import '../plan-panel/plan-panel.ts';
import '../zettels-panel/zettels-panel.ts';
import '../extensions-panel/extensions-panel.ts';
import '../extension-views/extension-views.ts';
import template from './document-explorer.html?raw';
import style from './document-explorer.css?raw';

/** The left-hand document list: open, create, import, rename, download, delete. */
export class DocumentExplorerComponent extends BaseComponent {
  static tagName = 'document-explorer';
  list!: HTMLUListElement;
  itemTemplate!: HTMLTemplateElement;
  renameTemplate!: HTMLTemplateElement;
  versionList!: HTMLUListElement;
  versionTemplate!: HTMLTemplateElement;
  versionsEmpty!: HTMLElement;
  bibList!: HTMLUListElement;
  refFile!: HTMLSelectElement;
  bibTemplate!: HTMLTemplateElement;
  /** Moved into the open document's files on each render. */
  imagePanel!: HTMLElement;
  /** Document being renamed; re-renders leave its input alone. */
  renaming: string | null = null;

  constructor() {
    super(template, style);
  }

  init() {
    this.list = this.querySelector('.doc-list')!;
    this.itemTemplate = this.querySelector('.doc-item-template')!;
    this.imagePanel = this.querySelector('image-panel')!;
    // The open document's files follow its text and the library.
    const refreshFiles = debounce(
      () => this.keepPanelFocus(() => this.renderFiles()),
      300
    );
    documentStore.addEventListener('change', refreshFiles);
    bibStore.addEventListener('change', refreshFiles);
    this.renameTemplate = this.querySelector('.doc-rename-template')!;
    const input = this.querySelector<HTMLInputElement>('.import-input')!;
    this.versionList = this.querySelector('.version-list')!;
    this.versionTemplate = this.querySelector('.version-item-template')!;
    this.versionsEmpty = this.querySelector('.versions-empty')!;
    const bump = this.querySelector<HTMLSelectElement>('.version-bump')!;
    // Suggested statuses; any other text is allowed (ADR 0006).
    this.querySelector('#version-status-options')!.replaceChildren(
      ...VERSION_LABELS.map((label) => {
        const option = document.createElement('option');
        option.value = label;
        return option;
      })
    );
    this.querySelector('.save-version')!.addEventListener('click', () =>
      workspaceActions.saveVersion(bump.value as Bump)
    );

    this.querySelector('.new-doc')!.addEventListener('click', () =>
      workspaceActions.create()
    );
    this.querySelector('.templates-open')!.addEventListener('click', () =>
      this.querySelector<TemplateDialogComponent>('template-dialog')!.open()
    );
    this.querySelector('.import-doc')!.addEventListener('click', () =>
      input.click()
    );
    input.addEventListener('change', async () => {
      for (const file of input.files ?? [])
        await workspaceActions.importFile(file);
      input.value = '';
    });

    this.bibList = this.querySelector('.bib-list')!;
    this.bibTemplate = this.querySelector('.bib-item-template')!;
    const bibInput = this.querySelector<HTMLInputElement>('.import-bib-input')!;
    this.querySelector('.import-bib')!.addEventListener('click', () =>
      bibInput.click()
    );
    bibInput.addEventListener('change', async () => {
      for (const file of bibInput.files ?? [])
        await workspaceActions.importBib(file);
      bibInput.value = '';
    });
    const form = this.querySelector<HTMLFormElement>('.add-reference')!;
    const refInput = form.querySelector<HTMLInputElement>('.reference-input')!;
    this.refFile = form.querySelector<HTMLSelectElement>('.reference-file')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = form.querySelector('button')!;
      button.disabled = true;
      try {
        if (
          await workspaceActions.addReference(
            refInput.value,
            this.refFile.value || 'references'
          )
        )
          refInput.value = '';
      } finally {
        button.disabled = false;
      }
    });
    this.setUpZotero();
    this.renderBib(bibStore.getState());
    bibStore.addEventListener('change', ((e: CustomEvent<BibStoreState>) =>
      this.renderBib(e.detail)) as EventListener);

    // One view at a time (ADR 0022).
    const views = [...this.querySelectorAll<HTMLElement>('.side-view')];
    const showView = ({ sideView }: UiState) => {
      for (const v of views) v.hidden = v.dataset.view !== sideView;
    };
    showView(uiStore.getState());
    uiStore.addEventListener('change', ((e: CustomEvent<UiState>) =>
      showView(e.detail)) as EventListener);

    this.render(workspaceStore.getState());
    workspaceStore.addEventListener('change', ((
      e: CustomEvent<WorkspaceStoreState>
    ) => this.render(e.detail)) as EventListener);
  }

  render({
    documents,
    activeId,
    versions,
    versionStatus,
    importStatus,
  }: WorkspaceStoreState) {
    this.querySelector('.version-status')!.textContent = versionStatus;
    this.querySelector('.import-status')!.textContent = importStatus;
    const items = documents.map((doc) =>
      this.renderItem(doc, doc.id === activeId)
    );
    this.keepPanelFocus(() => {
      this.list.replaceChildren(...items);
      this.renderFiles();
    });
    // Don't rebuild the list under a status being typed (autosave publishes).
    const typing = this.versionList.contains(document.activeElement);
    if (!typing)
      this.versionList.replaceChildren(
        ...versions.map((v) => this.renderVersion(v))
      );
    this.versionsEmpty.hidden = versions.length > 0;
  }

  setUpZotero() {
    const source = this.querySelector<HTMLSelectElement>('.zotero-source')!;
    const user = this.querySelector<HTMLInputElement>('.zotero-user')!;
    const key = this.querySelector<HTMLInputElement>('.zotero-key')!;
    const { zotero } = bibStore.getState();
    source.value = zotero.source;
    user.value = zotero.userId;
    const save = (withKey: boolean) =>
      workspaceActions.setZotero(
        source.value === 'web' ? 'web' : 'local',
        user.value,
        withKey ? key.value : undefined
      );
    // A form (so the password field is in one); there is nothing to submit.
    this.querySelector('.zotero-settings')!.addEventListener('submit', (e) =>
      e.preventDefault()
    );
    const typeahead = this.querySelector<HTMLInputElement>(
      '.zotero-typeahead-input'
    )!;
    typeahead.addEventListener('change', () =>
      workspaceActions.setZoteroTypeahead(typeahead.checked)
    );
    source.addEventListener('change', () => save(false));
    user.addEventListener('change', () => save(false));
    key.addEventListener('change', () => save(true));
    const form = this.querySelector<HTMLFormElement>('.zotero-search')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void workspaceActions.searchZotero(
        form.querySelector<HTMLInputElement>('.zotero-query')!.value
      );
    });
  }

  renderZotero({ zotero, zoteroHits }: BibStoreState) {
    const source = this.querySelector<HTMLSelectElement>('.zotero-source')!;
    if (source.value !== zotero.source) source.value = zotero.source;
    this.querySelector<HTMLInputElement>('.zotero-typeahead-input')!.checked =
      zotero.typeahead;
    // Preferences load after start-up; don't overwrite while it is edited.
    const user = this.querySelector<HTMLInputElement>('.zotero-user')!;
    if (document.activeElement !== user && user.value !== zotero.userId)
      user.value = zotero.userId;
    this.querySelector<HTMLElement>('.zotero-web')!.hidden =
      zotero.source !== 'web';
    // Zotero refuses requests from web pages (ADR 0009): say so while the
    // local library is chosen, and describe the picker with it.
    const local = zotero.source === 'local';
    this.querySelector<HTMLElement>('.zotero-local-note')!.hidden = !local;
    if (local) source.setAttribute('aria-describedby', 'zotero-local-note');
    else source.removeAttribute('aria-describedby');
    const template = this.querySelector<HTMLTemplateElement>(
      '.zotero-hit-template'
    )!;
    this.querySelector('.zotero-hits')!.replaceChildren(
      ...zoteroHits.map((hit, index) => {
        const li = (template.content.cloneNode(true) as DocumentFragment)
          .firstElementChild as HTMLLIElement;
        li.querySelector('.hit-title')!.textContent = hit.title;
        li.querySelector('.hit-meta')!.textContent = [hit.creators, hit.year]
          .filter(Boolean)
          .join(', ');
        const add = li.querySelector<HTMLButtonElement>('.hit-add')!;
        const target = this.refFile.value || 'references';
        add.setAttribute('aria-label', `Add “${hit.title}” to ${target}.bib`);
        add.addEventListener('click', () =>
          workspaceActions.addZoteroHit(
            index,
            this.refFile.value || 'references'
          )
        );
        return li;
      })
    );
  }

  renderBib(state: BibStoreState) {
    const { files, status } = state;
    this.bibList.replaceChildren(...files.map((f) => this.renderBibFile(f)));
    // Target file for new references: keep the choice when it still exists.
    const chosen = this.refFile.value;
    const names = files.length ? files.map((f) => f.name) : ['references'];
    this.refFile.replaceChildren(
      ...names.map((n) => {
        const option = document.createElement('option');
        option.value = n;
        option.textContent = `${n}.bib`;
        return option;
      })
    );
    if (names.includes(chosen)) this.refFile.value = chosen;
    // After the file options, so "Add … to <file>" names the right file.
    this.renderZotero(state);
    this.querySelector<HTMLElement>('.bib-empty')!.hidden = files.length > 0;
    this.querySelector('.bib-status')!.textContent = status;
  }

  renderBibFile(f: BibFileMeta): HTMLLIElement {
    const li = (this.bibTemplate.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLLIElement;
    const fileName = `${f.name}.bib`;
    li.title = `\\bibliography{${f.name}}`;
    li.querySelector('.bib-name')!.textContent = fileName;
    li.querySelector('.bib-meta')!.textContent =
      `${f.entries} ${f.entries === 1 ? 'entry' : 'entries'}`;
    const edit = li.querySelector<HTMLButtonElement>('.bib-edit')!;
    edit.setAttribute('aria-label', `Edit ${fileName}`);
    edit.title = 'Edit';
    edit.addEventListener('click', () => workspaceActions.editBib(f.name));
    const clean = li.querySelector<HTMLButtonElement>('.bib-clean')!;
    clean.setAttribute('aria-label', `Clean ${fileName}`);
    clean.title = 'Clean: tidy layout, fix DOIs, page ranges and months';
    clean.addEventListener('click', () => workspaceActions.cleanBib(f.name));
    const download = li.querySelector<HTMLButtonElement>('.bib-download')!;
    download.setAttribute('aria-label', `Download ${fileName}`);
    download.title = 'Download';
    download.addEventListener('click', () =>
      workspaceActions.downloadBib(f.name)
    );
    const del = li.querySelector<HTMLButtonElement>('.bib-delete')!;
    del.setAttribute('aria-label', `Delete ${fileName}`);
    del.title = 'Delete';
    del.addEventListener('click', () => {
      if (confirm(`Delete ${fileName}? This cannot be undone.`))
        void workspaceActions.deleteBib(f.name);
    });
    return li;
  }

  renderVersion(v: VersionMeta): HTMLLIElement {
    const li = (
      this.versionTemplate.content.cloneNode(true) as DocumentFragment
    ).firstElementChild as HTMLLIElement;
    li.title = `v${v.version} — SHA-256 ${v.sha256}`;
    li.querySelector('.version-label')!.textContent = `v${v.version}`;
    const time = li.querySelector('time')!;
    time.dateTime = new Date(v.createdAt).toISOString();
    time.textContent = new Date(v.createdAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    li.querySelector('.version-hash')!.textContent = shortHash(v.sha256);
    const status = li.querySelector<HTMLInputElement>('.version-tag')!;
    status.value = v.label ?? '';
    status.setAttribute('aria-label', `Status of v${v.version}`);
    status.title =
      'A status such as submitted or published: shown here, in download names and on the preprint stamp';
    status.addEventListener('change', () => {
      status.blur();
      void workspaceActions.setVersionLabel(v.id, status.value);
    });
    status.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        status.value = v.label ?? '';
        status.blur();
      }
    });
    const download = li.querySelector<HTMLButtonElement>('.version-download')!;
    download.setAttribute('aria-label', `Download v${v.version} .tex`);
    download.title = 'Download this version as .tex';
    download.addEventListener('click', () =>
      workspaceActions.downloadVersion(v.id)
    );
    const preprint = li.querySelector<HTMLButtonElement>('.version-preprint')!;
    preprint.setAttribute('aria-label', `Preprint v${v.version}`);
    const proof = li.querySelector<HTMLButtonElement>('.version-proof')!;
    proof.setAttribute('aria-label', `Timestamp or deposit v${v.version}`);
    proof.title = 'Prove when this version existed, or give it a DOI';
    proof.addEventListener('click', () =>
      this.querySelector<ProvenanceDialogComponent>('provenance-dialog')!.open(
        v.id
      )
    );
    preprint.title = 'Download this version as a preprint PDF';
    preprint.addEventListener('click', () => workspaceActions.preprint(v.id));
    const aiUse = li.querySelector<HTMLButtonElement>('.version-ai-use')!;
    aiUse.setAttribute('aria-label', `AI-use report for v${v.version}`);
    aiUse.title = 'Download this version’s AI-use report as a PDF';
    aiUse.addEventListener('click', () => workspaceActions.aiUseReport(v.id));
    return li;
  }

  renderItem(doc: DocumentMeta, active: boolean): HTMLLIElement {
    const li = (this.itemTemplate.content.cloneNode(true) as DocumentFragment)
      .firstElementChild as HTMLLIElement;
    const open = li.querySelector<HTMLButtonElement>('.doc-open')!;
    open.textContent = doc.name;
    open.title = doc.name;
    if (active) {
      open.setAttribute('aria-current', 'true');
      li.classList.add('active');
    }
    open.addEventListener('click', () => workspaceActions.open(doc.id));
    open.addEventListener('dblclick', () => this.startRename(li, doc));

    const label = (button: string, text: string) => {
      const el = li.querySelector<HTMLButtonElement>(button)!;
      el.setAttribute('aria-label', `${text} ${doc.name}`);
      el.title = text;
      return el;
    };
    label('.doc-rename', 'Rename').addEventListener('click', () =>
      this.startRename(li, doc)
    );
    label('.doc-download', 'Download').addEventListener('click', () =>
      workspaceActions.download(doc.id)
    );
    const remove = label('.doc-delete', 'Delete');
    remove.hidden = doc.id === hostedStore.getState().paperId;
    remove.addEventListener('click', () => {
      if (confirm(`Delete “${doc.name}”? This cannot be undone.`))
        void workspaceActions.delete(doc.id);
    });

    if (this.renaming === doc.id) this.startRename(li, doc);
    return li;
  }

  /**
   * Under the open document, the files of its project folder (ADR 0022):
   * its .tex, each .bib its \bibliography lists (generated, ADR 0020), and
   * its images (the image panel, moved here so it keeps its state).
   */
  renderFiles() {
    const { documents, activeId } = workspaceStore.getState();
    const doc = documents.find((d) => d.id === activeId);
    const item = this.list.querySelector<HTMLLIElement>('.doc-item.active');
    const list = item?.querySelector<HTMLUListElement>('.doc-files');
    if (!doc || !list) return;
    const { tex, bibs } = documentFiles(
      doc.name,
      documentStore.getState().source,
      bibStore.getState().sources
    );
    list.hidden = false;
    list.setAttribute('aria-label', `Files in ${doc.name}`);
    const clone = (cls: string) =>
      (
        this.querySelector<HTMLTemplateElement>(cls)!.content.cloneNode(
          true
        ) as DocumentFragment
      ).firstElementChild as HTMLLIElement;
    const texItem = clone('.doc-file-template');
    texItem.querySelector('.doc-file-name')!.textContent = tex;
    const bibItems = bibs.map((b) => {
      const li = clone('.doc-bib-template');
      li.classList.toggle('missing', !b.inLibrary);
      li.querySelector('.doc-file-name')!.textContent = b.file;
      li.querySelector('.doc-file-meta')!.textContent = b.inLibrary
        ? `${b.cited} cited of ${b.total} in the library`
        : 'not in your library';
      const show = li.querySelector<HTMLButtonElement>('.doc-bib-show')!;
      show.setAttribute('aria-label', `Show ${b.file} in References`);
      show.title = 'Generated from your library: open References';
      show.addEventListener('click', () =>
        workspaceActions.showView('references')
      );
      return li;
    });
    let images = list.querySelector<HTMLLIElement>('.doc-file-images');
    if (!images) {
      images = document.createElement('li');
      images.className = 'doc-file-images';
    }
    images.append(this.imagePanel);
    list.replaceChildren(texItem, ...bibItems, images);
  }

  /**
   * Re-rendering the tree moves the image panel to the new row, and
   * Chromium blurs a focused element that is detached, even to be moved:
   * that would finish (or lose) a rename the user is typing. While moving,
   * the panel carries `data-moving` (its fields ignore that blur), and
   * focus and selection go back where they were.
   */
  keepPanelFocus(move: () => void) {
    const active = document.activeElement;
    const inside =
      active instanceof HTMLElement && this.imagePanel.contains(active)
        ? active
        : null;
    const range =
      inside instanceof HTMLInputElement
        ? [inside.selectionStart, inside.selectionEnd]
        : null;
    this.imagePanel.toggleAttribute('data-moving', true);
    try {
      move();
    } finally {
      this.imagePanel.removeAttribute('data-moving');
    }
    if (inside?.isConnected && document.activeElement !== inside) {
      inside.focus();
      if (range && inside instanceof HTMLInputElement)
        inside.setSelectionRange(range[0], range[1]);
    }
  }

  /** Swap the name for an input: Enter or blur saves, Escape cancels. */
  startRename(li: HTMLLIElement, doc: DocumentMeta) {
    this.renaming = doc.id;
    const input = (
      this.renameTemplate.content.cloneNode(true) as DocumentFragment
    ).firstElementChild as HTMLInputElement;
    input.value = doc.name;
    const open = li.querySelector('.doc-open')!;
    open.replaceWith(input);
    li.querySelector<HTMLElement>('.doc-actions')!.hidden = true;
    input.focus();
    input.select();

    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      this.renaming = null;
      if (save) void workspaceActions.rename(doc.id, input.value);
      else this.render(workspaceStore.getState());
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }
}

if (!customElements.get(DocumentExplorerComponent.tagName)) {
  customElements.define(
    DocumentExplorerComponent.tagName,
    DocumentExplorerComponent
  );
}
