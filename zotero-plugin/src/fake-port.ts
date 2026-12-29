import type { Suggestion } from './protocol.ts';
import type {
  PortAnnotation,
  PortCollection,
  PortItem,
  PortNote,
  ZoteroPort,
} from './port.ts';

/**
 * An in-memory Zotero for tests: items by key, search by title words, and
 * the Zettelkasten collection's notes (`notes`; `outside` are notes that
 * exist but aren't in the collection). `files` holds what is in the
 * attachments, by attachment key.
 */
export function fakePort(
  items: PortItem[],
  notes: PortNote[] = [],
  outside: PortNote[] = [],
  files: {
    annotations?: Record<string, PortAnnotation[]>;
    texts?: Record<string, string>;
  } = {}
): ZoteroPort & {
  calls: string[];
  notes: PortNote[];
  addedNotes: { parent: string; html: string; tags: string[] }[];
  shelves: (PortCollection & { items: string[] })[];
} {
  const addedNotes: { parent: string; html: string; tags: string[] }[] = [];
  const shelves: (PortCollection & { items: string[] })[] = [];
  let waiting: Suggestion[] = [];
  const item = (key: string) => {
    const found = items.find((i) => i.key === key);
    if (!found) throw new Error(`no item ${key}`);
    return found;
  };
  const added = (
    title: string,
    fields: Record<string, string>,
    tags: string[]
  ) => {
    const key = `ITEM${String(next++).padStart(4, '0')}`;
    items.push({
      key,
      itemType: 'journalArticle',
      fields: { title, ...fields },
      creators: [],
      tags: [...tags],
      citationKey: null,
      csl: { type: 'article-journal', title },
      attachments: [],
    });
    return key;
  };
  const calls: string[] = [];
  let next = 1;
  const any = (key: string) =>
    notes.find((n) => n.key === key) ??
    outside.find((n) => n.key === key) ??
    items.find((i) => i.key === key);
  return {
    calls,
    notes,
    addedNotes,
    shelves,
    async findByDoi(doi) {
      return (
        items.find((i) => i.fields.DOI?.toLowerCase() === doi.toLowerCase()) ??
        null
      );
    },
    async hasField(_key, field) {
      return ['title', 'date', 'DOI', 'publisher'].includes(field);
    },
    async setFields(key, fields) {
      Object.assign(item(key).fields, fields);
    },
    async merge(key, others) {
      calls.push(`merge ${key} ${others.join(',')}`);
      for (const other of others) items.splice(items.indexOf(item(other)), 1);
    },
    async tagItem(key, tags) {
      const it = item(key);
      it.tags = [...new Set([...it.tags, ...tags])];
    },
    async addChildNote(parent, html, tags) {
      addedNotes.push({ parent, html, tags });
      return `NOTE${String(next++).padStart(4, '0')}`;
    },
    async childNotes(parent) {
      return addedNotes.filter((n) => n.parent === parent);
    },
    async list() {
      return items.map((i) => ({ key: i.key, title: i.fields.title ?? '' }));
    },
    async annotation(key) {
      for (const [attachment, marks] of Object.entries(files.annotations ?? {}))
        for (const mark of marks)
          if (mark.key === key)
            return {
              ...mark,
              attachment,
              item:
                items.find((i) =>
                  i.attachments.some((a) => a.key === attachment)
                )?.key ?? null,
            };
      return null;
    },
    async collections() {
      return shelves.map(({ key, name, parent }) => ({ key, name, parent }));
    },
    async createCollection(name) {
      const key = `COLL${String(next++).padStart(4, '0')}`;
      shelves.push({ key, name, parent: null, items: [] });
      return key;
    },
    async addToCollection(collection, keys) {
      shelves.find((s) => s.key === collection)!.items.push(...keys);
    },
    async addFromCsl(csl, tags) {
      return added(
        String(csl.title),
        csl.DOI ? { DOI: String(csl.DOI) } : {},
        tags
      );
    },
    async addByIdentifier(identifier, tags) {
      return /nothing/.test(identifier)
        ? null
        : added(`Found by ${identifier}`, { DOI: identifier }, tags);
    },
    suggestions: () => structuredClone(waiting),
    saveSuggestions: (list) => {
      waiting = structuredClone(list);
    },
    async zettelNotes() {
      calls.push('zettelNotes');
      return notes.map((n) => ({ ...n, related: [...n.related] }));
    },
    async createZettelNote(html, tags) {
      const key = `NOTE${String(next++).padStart(4, '0')}`;
      calls.push(`create ${key}`);
      notes.push({ key, html, tags: [...tags], related: [] });
      return key;
    },
    async setNoteHtml(key, html) {
      calls.push(`html ${key}`);
      const note = notes.find((n) => n.key === key);
      if (!note) throw new Error(`no note ${key}`);
      note.html = html;
    },
    async relate(a, b, related) {
      calls.push(`${related ? 'relate' : 'unrelate'} ${a} ${b}`);
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const item = any(x);
        if (!item) throw new Error(`no item ${x}`);
        if (!('related' in item)) continue; // regular items: not tracked here
        item.related = item.related.filter((k) => k !== y);
        if (related) item.related.push(y);
      }
    },
    async setTags(key, add, remove) {
      calls.push(`tags ${key} +${add.join(',')} -${remove.join(',')}`);
      const note = notes.find((n) => n.key === key);
      if (!note) throw new Error(`no note ${key}`);
      note.tags = [...new Set([...note.tags, ...add])].filter(
        (t) => !remove.includes(t)
      );
    },
    async trashNote(key) {
      calls.push(`trash ${key}`);
      notes.splice(
        notes.findIndex((n) => n.key === key),
        1
      );
    },
    async search(query, limit) {
      calls.push(`search ${query} ${limit}`);
      const words = query.toLowerCase().split(/\s+/);
      return items
        .filter((i) =>
          words.every((w) =>
            `${i.fields.title ?? ''} ${i.creators.map((c) => c.lastName ?? c.name).join(' ')}`
              .toLowerCase()
              .includes(w)
          )
        )
        .slice(0, limit);
    },
    async getItem(key) {
      calls.push(`get ${key}`);
      return items.find((i) => i.key === key) ?? null;
    },
    async annotations(key) {
      calls.push(`annotations ${key}`);
      return files.annotations?.[key] ?? [];
    },
    async fullText(key) {
      calls.push(`text ${key}`);
      return files.texts?.[key] ?? '';
    },
    async bibtex(key) {
      calls.push(`bibtex ${key}`);
      return `@book{${key},\n}\n`;
    },
  };
}

export const ODUM: PortItem = {
  key: 'ABCD2345',
  itemType: 'book',
  fields: {
    title: 'Environmental Accounting: Emergy and Environmental Decision Making',
    date: '1996',
    publisher: 'Wiley',
  },
  creators: [
    { creatorType: 'author', firstName: 'Howard T.', lastName: 'Odum' },
  ],
  tags: ['emergy'],
  citationKey: null,
  csl: {
    type: 'book',
    title: 'Environmental Accounting: Emergy and Environmental Decision Making',
    author: [{ family: 'Odum', given: 'Howard T.' }],
    issued: { 'date-parts': [[1996]] },
  },
  attachments: [
    { key: 'PDFK2345', title: 'Full Text PDF', contentType: 'application/pdf' },
  ],
};

export const IPCC: PortItem = {
  key: 'WXYZ6789',
  itemType: 'report',
  fields: { title: 'Climate Change 2021', date: 'August 2021' },
  creators: [{ creatorType: 'author', name: 'IPCC' }],
  tags: [],
  citationKey: 'ipcc2021',
  csl: { type: 'report', title: 'Climate Change 2021' },
  attachments: [],
};
