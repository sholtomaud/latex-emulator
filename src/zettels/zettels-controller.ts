/**
 * The Zettels view's state (ADR 0070): the zettels as Zotero has them, the
 * author's changes to them, and which paragraphs of the open document draw
 * on which. Zotero, storage and time are passed in; zettels-service.ts
 * wires it to the browser.
 */
import { Store } from '../core/store.ts';
import type { PluginResult } from '../references/zotero-plugin.ts';
import { compareIds } from '../../zotero-plugin/src/luhmann.ts';
import { INBOX_TAG } from '../../zotero-plugin/src/protocol.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';
import {
  blockAt,
  findAgain,
  followText,
  linkTo,
  linksAt,
  parseLinks,
} from './links.ts';
import type { ZettelLink } from './links.ts';

/** Where each document's links are kept. */
export interface LinkStore {
  get(documentId: string): Promise<unknown>;
  put(documentId: string, links: ZettelLink[]): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryLinks implements LinkStore {
  private map = new Map<string, ZettelLink[]>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(id: string, links: ZettelLink[]) {
    this.map.set(id, links);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
}

export interface ZettelsDeps {
  list(): Promise<PluginResult>;
  /** One of the plugin's tools. */
  call(name: string, args: Record<string, unknown>): Promise<PluginResult>;
  /** Move an inbox zettel's note to the trash. */
  reject(key: string): Promise<PluginResult>;
  links: LinkStore;
  /** Milliseconds a change to the links waits before it is saved. */
  saveDelay?: number;
}

export interface ZettelsState {
  status: 'idle' | 'loading' | 'ready' | 'failed';
  /** What last went wrong, for the author. */
  message: string;
  /** In Luhmann order. */
  zettels: ZettelNode[];
  documentId: string | null;
  /** The text the links are in. */
  source: string;
  links: ZettelLink[];
}

export class ZettelsController {
  readonly store = new Store<ZettelsState>({
    status: 'idle',
    message: '',
    zettels: [],
    documentId: null,
    source: '',
    links: [],
  });
  private deps: ZettelsDeps;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: ZettelsDeps) {
    this.deps = deps;
  }

  async load(): Promise<void> {
    this.store.setState({ status: 'loading', message: '' });
    const r = await this.deps.list();
    const zettels = r.ok && (r.result as { zettels?: unknown } | null)?.zettels;
    if (Array.isArray(zettels))
      this.store.setState({ status: 'ready', zettels });
    else
      this.store.setState({
        status: 'failed',
        message: r.ok ? 'Zotero’s answer made no sense.' : r.message,
      });
  }

  /** Zettels agents made, waiting for the author. */
  inbox = () =>
    this.store.getState().zettels.filter((z) => z.tags.includes(INBOX_TAG));

  accept = (z: ZettelNode) =>
    this.change(
      this.deps.call('zettel_tag', { id: z.id, remove: [INBOX_TAG] }),
      (all) =>
        all.map((x) =>
          x.key === z.key
            ? { ...x, tags: x.tags.filter((t) => t !== INBOX_TAG) }
            : x
        )
    );

  reject = (z: ZettelNode) =>
    this.change(this.deps.reject(z.key), (all) =>
      all
        .filter((x) => x.key !== z.key)
        .map((x) => ({ ...x, links: x.links.filter((id) => id !== z.id) }))
    );

  /** Link two zettels, or no longer: Zotero's Related works both ways. */
  relate(a: string, b: string, related: boolean) {
    const with_ = (links: string[], id: string) => [
      ...links.filter((x) => x !== id),
      ...(related ? [id] : []),
    ];
    return this.change(
      this.deps.call(related ? 'zettel_link' : 'zettel_unlink', {
        id: a,
        zettel: b,
      }),
      (all) =>
        all.map((x) =>
          x.id === a || x.id === b
            ? {
                ...x,
                links: with_(x.links, x.id === a ? b : a).sort(compareIds),
              }
            : x
        )
    );
  }

  /** Zotero first; what the view shows changes only if it agreed. */
  private async change(
    asked: Promise<PluginResult>,
    then: (all: ZettelNode[]) => ZettelNode[]
  ): Promise<void> {
    const r = await asked;
    this.store.setState(
      r.ok
        ? { message: '', zettels: then(this.store.getState().zettels) }
        : { message: r.message }
    );
  }

  async openDocument(documentId: string, source: string): Promise<void> {
    await this.flush();
    this.store.setState({ documentId, source, links: [] });
    const stored = parseLinks(await this.deps.links.get(documentId));
    const now = this.store.getState();
    if (now.documentId !== documentId) return;
    // Ones made meanwhile are kept too.
    this.store.setState({
      links: [...findAgain(stored, now.source), ...now.links],
    });
  }

  textChanged(documentId: string, source: string) {
    const now = this.store.getState();
    if (documentId !== now.documentId || source === now.source) return;
    const links = followText(now.links, now.source, source);
    this.store.setState({ source, links });
    if (links !== now.links) this.saveSoon();
  }

  /** The links of the paragraph at an offset. */
  linksHere(offset: number): ZettelLink[] {
    const { links, source } = this.store.getState();
    return linksAt(links, blockAt(source, offset));
  }

  /** False when there is no paragraph there. */
  linkParagraph(z: Pick<ZettelNode, 'key' | 'id' | 'title'>, offset: number) {
    const { documentId, links, source } = this.store.getState();
    const block = blockAt(source, offset);
    if (!documentId || !block) return false;
    this.store.setState({ links: linkTo(links, z, block) });
    this.saveSoon();
    return true;
  }

  unlinkParagraph(link: ZettelLink) {
    const { links } = this.store.getState();
    this.store.setState({ links: links.filter((l) => l !== link) });
    this.saveSoon();
  }

  /** The document was deleted. */
  async forget(documentId: string): Promise<void> {
    if (this.store.getState().documentId === documentId) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.store.setState({ documentId: null, source: '', links: [] });
    }
    await this.deps.links.delete(documentId);
  }

  private saveSoon() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(
      () => void this.flush(),
      this.deps.saveDelay ?? 500
    );
  }

  /** Save now what waits. */
  async flush(): Promise<void> {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    const { documentId, links } = this.store.getState();
    if (!documentId) return;
    await (links.length
      ? this.deps.links.put(documentId, links)
      : this.deps.links.delete(documentId));
  }
}
