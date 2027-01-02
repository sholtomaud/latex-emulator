/**
 * This device's copy of every document, kept the same as other devices'
 * (ADR 0103). It knows nothing of how messages travel or where documents
 * are stored: a paired device, a cloud drive or a test passes those in.
 * Work happens one message at a time.
 */
import { History } from './history.ts';
import type { HistoryState } from './history.ts';
import { isSha, makeRevision, parseRevision, sameContent } from './content.ts';
import type { Content, Revision } from './content.ts';
import { mergeRevisions } from './merge.ts';

/** A document as it is stored here. */
export interface LocalDocument {
  content: Content;
  /** The app's own example, never edited: nobody's work, so not sent. */
  starter: boolean;
}

/** The documents on this device. */
export interface Local {
  list(): Promise<string[]>;
  read(doc: string): Promise<LocalDocument | null>;
  /**
   * Put `content` (null: nothing) in the document's place, if it is still
   * `expected`; false when the author has changed it meanwhile.
   */
  apply(
    doc: string,
    content: Content | null,
    expected: Content | null
  ): Promise<boolean>;
  /** Saved versions never change, so they only have to be copied. */
  versionIds(): Promise<string[]>;
  versions(ids: string[]): Promise<unknown[]>;
  addVersions(records: unknown[]): Promise<void>;
  hasImage(sha256: string): Promise<boolean>;
  /** An image's bytes, as base64. */
  image(sha256: string): Promise<string | null>;
  /** Keep an image, under its name in each document that has it. */
  addImage(
    sha256: string,
    data: string,
    uses: { doc: string; name: string }[]
  ): Promise<void>;
}

export interface SyncState extends HistoryState {
  /** Images documents here have whose bytes haven't come yet. */
  waiting: string[];
}

export interface SyncStore {
  load(): Promise<SyncState | null>;
  /** One document's revisions, and everything but the other documents'. */
  save(
    doc: string | null,
    revisions: Revision[],
    rest: Omit<SyncState, 'revisions'>
  ): Promise<void>;
}

export type Message =
  | {
      t: 'state';
      docs: Record<string, { head: string; has: string[]; whole: string[] }>;
      versions: string[];
    }
  | { t: 'revisions'; doc: string; head: string; list: Revision[] }
  | { t: 'at'; doc: string; head: string }
  | { t: 'versions'; list: unknown[] }
  | { t: 'want'; images: string[] }
  | { t: 'image'; sha256: string; data: string };

interface Peer {
  send: (m: Message) => void;
  /** Revisions it has, and those it has had with their content. */
  has: Set<string>;
  whole: Set<string>;
  versions: Set<string>;
  /** It has said what it has. */
  ready: boolean;
}

export interface ReplicaOptions {
  local: Local;
  store: SyncStore;
  now: () => number;
  /** This device's name, and every device it is paired with. */
  name: string;
  devices: () => string[];
  /** Documents here now have another device's work. */
  received?: () => void;
  failed?: (error: unknown) => void;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const shas = (v: unknown) => (Array.isArray(v) ? v.filter(isSha) : []);
/** The author typed each time a merge was ready: wait for the next pause. */
const MAX_TRIES = 20;

export class Replica {
  private history = new History();
  private waiting = new Set<string>();
  /** The revision being merged: kept whole until it is. */
  private arriving: string | undefined;
  private peers = new Map<string, Peer>();
  private queue: Promise<void>;
  private options: ReplicaOptions;

  constructor(options: ReplicaOptions) {
    this.options = options;
    this.queue = Promise.resolve();
    void this.run(async () => {
      const state = await options.store.load();
      if (!state) return;
      this.history = new History(state);
      this.waiting = new Set(state.waiting);
    });
  }

  /** Resolves once everything asked for so far is done. */
  idle(): Promise<void> {
    return this.queue;
  }

  /** Messages can now reach this device. */
  connect(device: string, send: (m: Message) => void): Promise<void> {
    return this.run(async () => {
      this.peers.set(device, {
        send,
        has: new Set(),
        whole: new Set(),
        versions: new Set(),
        ready: false,
      });
      await this.scan();
      const docs: (Message & { t: 'state' })['docs'] = {};
      for (const [doc, head] of Object.entries(this.history.heads)) {
        const revisions = this.history.ofDoc(doc);
        docs[doc] = {
          head,
          has: revisions.map((r) => r.id),
          whole: revisions
            .filter((r) => r.content !== undefined)
            .map((r) => r.id),
        };
      }
      const versions = await this.options.local.versionIds();
      send({ t: 'state', docs, versions });
      if (this.waiting.size) send({ t: 'want', images: [...this.waiting] });
    });
  }

  disconnect(device: string): void {
    this.peers.delete(device);
  }

  /** It is no longer paired: keep nothing for it. */
  forget(device: string): Promise<void> {
    this.disconnect(device);
    return this.run(async () => {
      this.history.forgetDevice(device);
      await this.save(null);
    });
  }

  /** The author changed something here. */
  changed(): Promise<void> {
    return this.run(async () => {
      if (!this.peers.size) return;
      await this.scan();
      await this.tellAll();
    });
  }

  /** The author deleted a document: a missing one alone is never taken so. */
  deleted(doc: string): Promise<void> {
    return this.run(async () => {
      if (!this.history.head(doc)?.content) return;
      await this.commit(doc, null);
      await this.tellAll();
    });
  }

  receive(device: string, message: unknown): Promise<void> {
    return this.run(async () => {
      const peer = this.peers.get(device);
      if (!peer || !isObj(message)) return;
      const m = message as Record<string, unknown>;
      const { local } = this.options;
      if (m.t === 'state') await this.hasState(device, peer, m);
      else if (m.t === 'revisions') await this.hasRevisions(device, peer, m);
      else if (m.t === 'at' && typeof m.doc === 'string' && isSha(m.head)) {
        peer.has.add(m.head);
        await this.acknowledge(device, m.doc, m.head);
      } else if (m.t === 'versions' && Array.isArray(m.list)) {
        await local.addVersions(m.list);
        this.options.received?.();
      } else if (m.t === 'want')
        for (const sha256 of shas(m.images)) {
          const data = await local.image(sha256);
          if (data !== null) peer.send({ t: 'image', sha256, data });
        }
      else if (m.t === 'image' && isSha(m.sha256) && typeof m.data === 'string')
        await this.hasImage(m.sha256, m.data);
    });
  }

  // ---------------------------------------------------------------- internals

  private run(work: () => Promise<void>): Promise<void> {
    const done = this.queue.then(work).catch((e) => this.options.failed?.(e));
    this.queue = done;
    return done;
  }

  private async hasState(
    device: string,
    peer: Peer,
    m: Record<string, unknown>
  ) {
    peer.ready = true;
    if (Array.isArray(m.versions))
      for (const id of m.versions) peer.versions.add(String(id));
    for (const [doc, d] of Object.entries(isObj(m.docs) ? m.docs : {})) {
      if (!isObj(d)) continue;
      for (const id of shas(d.has)) peer.has.add(id);
      for (const id of shas(d.whole)) peer.whole.add(id);
      if (isSha(d.head)) await this.acknowledge(device, doc, d.head);
    }
    await this.tell(device, peer);
  }

  private async hasRevisions(
    device: string,
    peer: Peer,
    m: Record<string, unknown>
  ) {
    const { doc, head, list } = m;
    if (typeof doc !== 'string' || !isSha(head) || !Array.isArray(list)) return;
    for (const raw of list) {
      const r = await parseRevision(raw);
      if (!r || r.doc !== doc) continue;
      this.history.add(r);
      peer.has.add(r.id);
      if (r.content !== undefined) peer.whole.add(r.id);
    }
    if (this.history.get(head)?.content === undefined) return;
    this.arriving = head;
    try {
      await this.integrate(doc, head);
    } finally {
      this.arriving = undefined;
    }
    await this.acknowledge(device, doc, head);
    // So it knows it need not keep what came before.
    if (this.history.heads[doc] === head) peer.send({ t: 'at', doc, head });
    await this.tellAll();
  }

  /** The device is at `head`: older revisions may go. */
  private async acknowledge(device: string, doc: string, head: string) {
    if (!this.history.get(head)) return;
    (this.history.acked[device] ??= {})[doc] = head;
    await this.save(doc);
  }

  /** Bring this device's copy to one that has `theirs` in it. */
  private async integrate(doc: string, theirs: string) {
    const { local } = this.options;
    for (let i = 0; i < MAX_TRIES; i++) {
      const now = await this.committed(doc);
      const mine = this.history.head(doc);
      if (mine && this.history.ancestry(mine.id).has(theirs)) return;
      const remote = this.history.get(theirs) as Whole;
      let next = remote;
      if (mine && !this.history.ancestry(theirs).has(mine.id)) {
        next = await mergeRevisions(
          this.history.base(mine.id, theirs),
          mine as Whole,
          remote
        );
        this.history.add(next);
      }
      for (const sha of Object.values(next.content?.images ?? {}))
        if (!this.waiting.has(sha) && !(await local.hasImage(sha))) {
          this.waiting.add(sha);
          for (const p of this.peers.values())
            p.send({ t: 'want', images: [sha] });
        }
      if (!(await local.apply(doc, next.content, now))) continue;
      this.history.heads[doc] = next.id;
      await this.save(doc);
      this.options.received?.();
      return;
    }
  }

  private async hasImage(sha256: string, data: string) {
    if (!this.waiting.has(sha256)) return;
    const uses = Object.keys(this.history.heads).flatMap((doc) =>
      Object.entries(this.history.head(doc)?.content?.images ?? {})
        .filter(([, sha]) => sha === sha256)
        .map(([name]) => ({ doc, name }))
    );
    await this.options.local.addImage(sha256, data, uses);
    // Refused (not the image it was said to be): still on its way.
    if (!(await this.options.local.hasImage(sha256))) return;
    this.waiting.delete(sha256);
    await this.save(null);
    this.options.received?.();
  }

  /** Record what the author has done since the last look. */
  private async scan() {
    for (const doc of await this.options.local.list())
      await this.committed(doc);
  }

  /** The document as it is here, recorded as a revision if it is new. */
  private async committed(doc: string): Promise<Content | null> {
    const found = await this.options.local.read(doc);
    if (!found) return null;
    const head = this.history.head(doc);
    if (!head && found.starter) return found.content;
    const seen = head?.content;
    // What is still on its way here wasn't taken out by the author.
    const content: Content = { ...found.content };
    if (seen) {
      const versions = new Set(await this.options.local.versionIds());
      content.images = { ...content.images };
      for (const [name, sha] of Object.entries(seen.images))
        if (this.waiting.has(sha)) content.images[name] ??= sha;
      content.labels = { ...content.labels };
      for (const [id, label] of Object.entries(seen.labels))
        if (!versions.has(id)) content.labels[id] = label;
    }
    if (!seen || !sameContent(seen, content)) await this.commit(doc, content);
    return found.content;
  }

  private async commit(doc: string, content: Content | null) {
    const head = this.history.heads[doc];
    const r = await makeRevision({
      doc,
      parents: head ? [head] : [],
      at: this.options.now(),
      device: this.options.name,
      content,
    });
    this.history.add(r);
    this.history.heads[doc] = r.id;
    await this.save(doc);
  }

  private async tellAll() {
    for (const [device, peer] of this.peers)
      if (peer.ready) await this.tell(device, peer);
  }

  /** Send a device what it lacks. */
  private async tell(device: string, peer: Peer) {
    for (const [doc, head] of Object.entries(this.history.heads)) {
      if (this.history.acked[device]?.[doc] === head) continue;
      const list = this.history
        .ofDoc(doc)
        .filter(
          (r) =>
            !peer.has.has(r.id) ||
            (r.content !== undefined && !peer.whole.has(r.id))
        );
      if (!list.length) continue;
      for (const r of list) {
        peer.has.add(r.id);
        if (r.content !== undefined) peer.whole.add(r.id);
      }
      peer.send({ t: 'revisions', doc, head, list });
    }
    const missing = (await this.options.local.versionIds()).filter(
      (id) => !peer.versions.has(id)
    );
    for (const id of missing) {
      peer.versions.add(id);
      const list = await this.options.local.versions([id]);
      if (list.length) peer.send({ t: 'versions', list });
    }
  }

  private async save(doc: string | null) {
    const { heads, acked } = this.history;
    const kept =
      doc === null
        ? []
        : this.history.trim(doc, this.options.devices(), this.arriving);
    await this.options.store.save(doc, kept, {
      heads,
      acked,
      waiting: [...this.waiting],
    });
  }
}

type Whole = Revision & { content: Content | null };
