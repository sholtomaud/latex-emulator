/** Devices in memory, with messages between them, for the sync tests. */
import { Replica } from './replica.ts';
import type {
  Local,
  LocalDocument,
  Message,
  SyncState,
  SyncStore,
} from './replica.ts';
import type { Content, Revision } from './content.ts';

export const contentOf = (
  source: string,
  more: Partial<Content> = {}
): Content => ({
  kind: 'tex',
  name: 'Paper',
  source,
  createdAt: 1,
  updatedAt: 1,
  changes: [],
  threads: [],
  images: {},
  labels: {},
  ...more,
});

export class MemoryStore implements SyncStore {
  docs = new Map<string, Revision[]>();
  rest: Omit<SyncState, 'revisions'> | null = null;
  async load() {
    return this.rest
      ? structuredClone({
          ...this.rest,
          revisions: [...this.docs.values()].flat(),
        })
      : null;
  }
  async save(
    doc: string | null,
    revisions: Revision[],
    rest: Omit<SyncState, 'revisions'>
  ) {
    if (doc !== null) this.docs.set(doc, structuredClone(revisions));
    this.rest = structuredClone(rest);
  }
}

interface Version {
  id: string;
  documentId: string;
}

export class Device implements Local {
  docs = new Map<string, LocalDocument>();
  images = new Map<string, string>();
  saved = new Map<string, Version>();
  store = new MemoryStore();
  errors: unknown[] = [];
  paired: string[] = [];
  /** Runs just before a merge is put in place: the author typing. */
  typing: (() => void) | null = null;
  clock = 0;
  name: string;
  replica: Replica;

  constructor(name: string) {
    this.name = name;
    this.replica = this.start();
  }

  /** A fresh app over the same storage. */
  start(): Replica {
    this.replica = new Replica({
      local: this,
      store: this.store,
      now: () => ++this.clock,
      name: this.name,
      devices: () => this.paired,
      failed: (e) => this.errors.push(e),
    });
    return this.replica;
  }

  set(doc: string, source: string, more: Partial<Content> = {}) {
    const old = this.docs.get(doc)?.content;
    this.docs.set(doc, {
      content: { ...contentOf(source), ...old, source, ...more },
      starter: false,
    });
  }
  text(doc: string) {
    return this.docs.get(doc)?.content.source;
  }
  async remove(doc: string) {
    this.docs.delete(doc);
    await this.replica.deleted(doc);
  }

  async list() {
    return [...this.docs.keys()];
  }
  async read(doc: string) {
    return structuredClone(this.docs.get(doc)) ?? null;
  }
  async apply(doc: string, content: Content | null, expected: Content | null) {
    this.typing?.();
    if (this.text(doc) !== expected?.source) return false;
    if (!content) this.docs.delete(doc);
    else {
      const images = Object.fromEntries(
        Object.entries(content.images).filter(([, sha]) => this.images.has(sha))
      );
      const labels = Object.fromEntries(
        Object.entries(content.labels).filter(([id]) => this.saved.has(id))
      );
      this.docs.set(doc, {
        content: { ...structuredClone(content), images, labels },
        starter: false,
      });
    }
    return true;
  }
  async versionIds() {
    return [...this.saved.keys()];
  }
  async versions(ids: string[]) {
    return ids.map((id) => this.saved.get(id)!);
  }
  async addVersions(records: unknown[]) {
    for (const v of records as Version[]) this.saved.set(v.id, v);
  }
  async hasImage(sha256: string) {
    return this.images.has(sha256);
  }
  async image(sha256: string) {
    return this.images.get(sha256) ?? null;
  }
  async addImage(
    sha256: string,
    data: string,
    uses: { doc: string; name: string }[]
  ) {
    this.images.set(sha256, data);
    for (const { doc, name } of uses)
      this.docs.get(doc)!.content.images[name] = sha256;
  }
}

/** Connects two devices; messages go through JSON, as they do for real. */
export async function connect(a: Device, b: Device) {
  let open = true;
  let count = 0;
  const to = (from: Device, d: Device) => (m: Message) => {
    count++;
    const text = JSON.stringify(m);
    queueMicrotask(() => {
      if (open) void d.replica.receive(from.name, JSON.parse(text));
    });
  };
  for (const [x, y] of [
    [a, b],
    [b, a],
  ])
    if (!x.paired.includes(y.name)) x.paired.push(y.name);
  const both = Promise.all([
    a.replica.connect(b.name, to(a, b)),
    b.replica.connect(a.name, to(b, a)),
  ]);
  await both;
  return {
    messages: () => count,
    close() {
      open = false;
      a.replica.disconnect(b.name);
      b.replica.disconnect(a.name);
    },
  };
}

/** Until nothing more is said. */
export async function settle(...devices: Device[]) {
  for (let quiet = 0; quiet < 4; quiet++) {
    for (const d of devices) await d.replica.idle();
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** A repeatable random number generator (mulberry32). */
export function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}
