/**
 * The app inside another app (#288, ADR 0101): it shows the paper the page
 * around it gives, and tells that page of every change. The page keeps it;
 * only what is the author's own is stored here (boot.ts, ADR 0102). Browser wiring, covered by e2e/embed.
 */
import { aiUse } from '../ai-use/ai-use-service.ts';
import { papers } from '../career/career-service.ts';
import { changes } from '../changes/changes-service.ts';
import { comments } from '../comments/comments-service.ts';
import type {
  LatexHostFigures,
  LatexPaper,
  LatexPaperDetail,
  LatexTheme,
} from '../embed/api.ts';
import { APP } from '../embed/frame-protocol.ts';
import { serve } from '../embed/frame.ts';
import { provenanceRecords } from '../provenance/provenance-service.ts';
import { bibStore } from '../store/bib-store.ts';
import { documentStore } from '../store/document-store.ts';
import { requestEdits, requestInsert } from '../store/editor-bridge.ts';
import { hostFigures, setHostFigures } from '../store/host-figures.ts';
import { hostedStore } from '../store/hosted-store.ts';
import { imageStore } from '../store/image-store.ts';
import { setTheme } from '../theme/theme-service.ts';
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { debounce } from '../util/debounce.ts';
import {
  currentSnapshot,
  refill,
  startWorkspace,
  workspaceActions,
} from '../workspace/workspace-service.ts';
import { loadPaper, showRecords } from './load-paper.ts';
import { fromPaper, toPaper } from './paper.ts';

/** After the last change to what goes with the text. */
const TELL_MS = 600;

const UNREADABLE =
  'The comments, versions and images kept with this paper can’t be read by this version of LaTeX Emulator. They are left as they were, and new ones won’t be kept. Your text is safe.';

const endOfDocument = (source: string) => {
  const at = source.lastIndexOf('\\end{document}');
  return at < 0 ? source.length : at;
};

class HostedApp extends EventTarget {
  #paper: LatexPaper | null = null;
  /** What the host has, so that it hears only of changes. */
  #told = '';
  #source = '';
  /** What came with the paper couldn't be read: the host's copy stays. */
  #textOnly = false;
  #loading: Promise<void> = Promise.resolve();
  #usedEditor = false;

  constructor() {
    super();
    // By the author: the app also gives the editor the focus itself.
    for (const type of ['pointerdown', 'keydown'])
      document.addEventListener(
        type,
        (e) => {
          if (e.target instanceof Element && e.target.closest('latex-editor'))
            this.#usedEditor = true;
        },
        { capture: true }
      );
    hostFigures.addEventListener('open', (e) =>
      this.#send('latex-figure-open', { name: (e as CustomEvent).detail })
    );
  }

  #send(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  open(paper: LatexPaper): Promise<void> {
    return (this.#loading = this.#loading
      .catch(() => {})
      .then(() => this.#open(paper)));
  }

  async #open(paper: LatexPaper) {
    const { backup, problem } = await fromPaper(paper, Date.now());
    const [{ id }] = backup.documents;
    const first = this.#paper === null;
    // Nothing is told while it loads: the store's text is another's.
    this.#paper = null;
    hostedStore.setState({ paperId: id, opening: true });
    const fill = (repo: Parameters<typeof loadPaper>[0]) =>
      loadPaper(repo, backup);
    try {
      if (first) await startWorkspace(fill);
      else await refill(fill);
      await workspaceActions.open(id);
    } finally {
      hostedStore.setState({ opening: false });
    }
    await showRecords(id, paper.source);
    uiStore.setState({ notice: problem ? UNREADABLE : '' });
    this.#textOnly = problem;
    this.#source = paper.source;
    this.#paper = { ...paper, id };
    this.#told = this.#key(paper);
    if (first) this.#watch();
  }

  /** Blobs are named by their hash, so their names say it all. */
  #key = (p: LatexPaperDetail) =>
    JSON.stringify([p.bibFiles, p.workspace, Object.keys(p.images).sort()]);

  #watch() {
    const later = debounce(() => void this.#tell(), TELL_MS);
    documentStore.addEventListener('change', () => this.#tellSource());
    for (const store of [
      documentStore,
      workspaceStore,
      bibStore,
      imageStore,
      comments.store,
      changes.store,
      aiUse.store,
      provenanceRecords.store,
      papers.store,
    ])
      store.addEventListener('change', later);
    // What has no store of its own, and the last of the rest: at once, as
    // the click that took the focus may close this page.
    window.addEventListener('blur', () => void this.#tell());
  }

  /** The text goes at once: the page may be about to close. */
  #tellSource() {
    const { source } = documentStore.getState();
    if (
      !this.#paper ||
      workspaceStore.getState().activeId !== this.#paper.id ||
      source === this.#source
    )
      return;
    this.#source = source;
    this.#send('latex-change', source);
  }

  async #tell(): Promise<LatexPaper | null> {
    const paper = this.#paper;
    if (!paper) return null;
    const snapshot = await currentSnapshot();
    // Another was opened meanwhile.
    if (!snapshot || this.#paper !== paper) return null;
    const now = toPaper(snapshot, paper.id, paper.name);
    if (this.#textOnly) {
      now.workspace = paper.workspace;
      now.images = paper.images;
    }
    const key = this.#key(now);
    if (key !== this.#told) {
      this.#told = key;
      const { bibFiles, workspace, images } = now;
      const detail: LatexPaperDetail = { bibFiles, workspace, images };
      this.#send('latex-paper', detail);
    }
    return now;
  }

  async flush(): Promise<LatexPaper> {
    await this.#loading;
    const paper = await this.#tell();
    if (!paper) throw new Error('No paper is open.');
    return paper;
  }

  /** The host's paper on the screen, and not a letter made from it. */
  async #show(): Promise<void> {
    await this.#loading;
    if (!this.#paper) throw new Error('No paper is open.');
    if (workspaceStore.getState().activeId !== this.#paper.id)
      await workspaceActions.open(this.#paper.id);
  }

  async getSource(): Promise<string> {
    await this.#loading;
    return this.#source;
  }

  async setSource(source: string): Promise<void> {
    await this.#show();
    this.#source = source;
    documentStore.setState({ source });
  }

  async setFigures({ figures, images }: LatexHostFigures): Promise<void> {
    await setHostFigures(figures, images);
  }

  setTheme(theme: LatexTheme): Promise<void> {
    setTheme(theme);
    return Promise.resolve();
  }

  async insert(text: string): Promise<void> {
    await this.#show();
    if (this.#usedEditor) return requestInsert(text, null);
    const { source } = documentStore.getState();
    const at = endOfDocument(source);
    const edit = { start: at, end: at, text: `${text}\n` };
    if (requestEdits([edit])) return;
    // The editor is still loading.
    documentStore.setState({
      source: source.slice(0, at) + edit.text + source.slice(at),
    });
  }
}

export function startHosted(): void {
  // The app has the whole of this page, so only its own site may drive it.
  serve(new HostedApp(), APP, { hosts: [window.location.origin] });
}
