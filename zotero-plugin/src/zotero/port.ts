/** ZoteroPort over Zotero's own JavaScript API: the user's library only. */
import { parseSuggestions } from '../config.ts';
import type {
  PortAnnotation,
  PortCreator,
  PortItem,
  PortNote,
  ZoteroPort,
} from '../port.ts';

// Translator IDs (Zotero's translators/ folder; Better BibTeX's own).
const BETTER_BIBTEX = 'ca65189f-8815-4afe-8c8b-8c7c15f0edca';
const BIBTEX = '9cb70025-a888-4a29-a210-93ec52da40d4';

/** toJSON() keys that are not item fields. */
const NOT_FIELDS = new Set([
  'key',
  'version',
  'itemType',
  'creators',
  'tags',
  'collections',
  'relations',
  'dateAdded',
  'dateModified',
  'deleted',
  'inPublications',
]);

const library = () => Zotero.Libraries.userLibraryID;

function citationKey(item: ZoteroItem): string | null {
  const bbt = Zotero.BetterBibTeX?.KeyManager?.get(item.id)?.citationKey;
  if (bbt) return bbt;
  try {
    return item.getField('citationKey') || null;
  } catch {
    return null; // a Zotero without the field
  }
}

function toPortItem(item: ZoteroItem): PortItem {
  const json = item.toJSON();
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(json))
    if (!NOT_FIELDS.has(name) && typeof value === 'string' && value)
      fields[name] = value;
  return {
    key: item.key,
    itemType: item.itemType,
    fields,
    creators: (json.creators as PortCreator[] | undefined) ?? [],
    tags: ((json.tags as { tag: string }[] | undefined) ?? []).map(
      (t) => t.tag
    ),
    citationKey: citationKey(item),
    csl: Zotero.Utilities.Item.itemToCSLJSON(item),
    attachments: Zotero.Items.get(item.getAttachments()).map((a) => ({
      key: a.key,
      title: a.getField('title'),
      contentType: a.attachmentContentType ?? '',
    })),
  };
}

/** The Zettelkasten collection's name (the settings pane can change it). */
export const ZETTEL_COLLECTION = 'extensions.latex-emulator.zettelCollection';
const collectionName = () =>
  String(Zotero.Prefs.get(ZETTEL_COLLECTION, true) ?? '').trim() ||
  'Zettelkasten';

/** The top-level collection of that name; made when `create` and missing. */
async function zettelCollection(
  create: boolean
): Promise<ZoteroCollection | null> {
  const name = collectionName();
  const found = Zotero.Collections.getByLibrary(library()).find(
    (c) => c.name === name && !c.parentID && !c.deleted
  );
  if (found || !create) return found ?? null;
  const made = new Zotero.Collection();
  made.libraryID = library();
  made.name = name;
  await made.saveTx();
  return made;
}

const isZettelNote = (i: ZoteroItem) => i.isNote() && !i.parentKey;

function toPortNote(item: ZoteroItem): PortNote {
  return {
    key: item.key,
    html: item.getNote(),
    tags: item.getTags().map((t) => t.tag),
    related: item.relatedItems,
  };
}

const toPortAnnotation = (a: ZoteroItem): PortAnnotation => ({
  key: a.key,
  type: a.annotationType,
  text: a.annotationText ?? '',
  comment: a.annotationComment ?? '',
  pageLabel: a.annotationPageLabel ?? '',
  tags: a.getTags().map((t) => t.tag),
});

async function anyItem(key: string): Promise<ZoteroItem> {
  const item = await Zotero.Items.getByLibraryAndKeyAsync(library(), key);
  if (!item || item.deleted) throw new Error(`No item ${key}.`);
  return item;
}

async function zettelNote(key: string): Promise<ZoteroItem> {
  const item = await anyItem(key);
  if (!isZettelNote(item)) throw new Error(`${key} is not a standalone note.`);
  return item;
}

async function regularItem(key: string): Promise<ZoteroItem | null> {
  const item = await Zotero.Items.getByLibraryAndKeyAsync(library(), key);
  return item && item.isRegularItem() ? item : null;
}

async function mustBeRegular(key: string): Promise<ZoteroItem> {
  const item = await regularItem(key);
  if (!item || item.deleted) throw new Error(`No item ${key}.`);
  return item;
}

function collectionByKey(key: string): ZoteroCollection {
  const found = Zotero.Collections.getByLibraryAndKey(library(), key);
  if (!found) throw new Error(`No collection ${key}.`);
  return found;
}

const SUGGESTIONS = 'extensions.latex-emulator.suggestions';

/** An attachment kept as a file; null for a linked web page. */
async function fileAttachment(key: string): Promise<ZoteroItem | null> {
  const item = await anyItem(key);
  return item.isFileAttachment() ? item : null;
}

/**
 * Runs `work`, and returns once it is done or these items are in the trash.
 * Zotero's own promise also waits for its window to redraw the trash, which
 * just after it starts sometimes never finishes (found in CI). The event
 * comes only after the change is saved, so there is nothing left to wait for.
 */
async function untilTrashed(ids: number[], work: () => Promise<unknown>) {
  const left = new Set(ids);
  let observer = '';
  const trashed = new Promise<void>((resolve) => {
    observer = Zotero.Notifier.registerObserver(
      {
        notify(event, _type, changed) {
          if (event !== 'trash') return;
          for (const id of changed) left.delete(Number(id));
          if (!left.size) resolve();
        },
      },
      ['item'],
      'latex-emulator'
    );
  });
  try {
    await Promise.race([work(), trashed]);
  } finally {
    Zotero.Notifier.unregisterObserver(observer);
  }
}

export const zoteroPort: ZoteroPort = {
  async search(query, limit) {
    const search = new Zotero.Search();
    search.libraryID = library();
    // The same match as the quick-search box's "Title, Creator, Year" mode.
    search.addCondition('quicksearch-titleCreatorYear', 'contains', query);
    const items = await Zotero.Items.getAsync(await search.search());
    return items
      .filter((i) => i.isRegularItem())
      .slice(0, limit)
      .map(toPortItem);
  },
  async list() {
    return (await Zotero.Items.getAll(library(), true, false))
      .filter((i) => i.isRegularItem())
      .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded))
      .map((i) => ({ key: i.key, title: i.getField('title') }));
  },
  async getItem(key) {
    const item = await regularItem(key);
    return item ? toPortItem(item) : null;
  },
  async bibtex(key) {
    const item = await regularItem(key);
    if (!item) return '';
    // Just after Zotero starts, translators may still be loading; init()
    // returns that load (or its finished promise) rather than starting again.
    await Zotero.Translators.init();
    const exporter = new Zotero.Translate.Export();
    exporter.setItems([item]);
    exporter.setTranslator(Zotero.BetterBibTeX ? BETTER_BIBTEX : BIBTEX);
    await exporter.translate();
    return exporter.string;
  },
  async annotations(attachmentKey) {
    const file = await fileAttachment(attachmentKey);
    return (file?.getAnnotations() ?? []).map(toPortAnnotation);
  },
  async fullText(attachmentKey) {
    const file = await fileAttachment(attachmentKey);
    return (await file?.attachmentText) ?? '';
  },
  async zettelNotes() {
    const collection = await zettelCollection(false);
    return collection
      ? collection
          .getChildItems(false, false)
          .filter(isZettelNote)
          .map(toPortNote)
      : [];
  },
  async createZettelNote(html, tags) {
    const collection = (await zettelCollection(true))!;
    const note = new Zotero.Item('note');
    note.libraryID = library();
    note.setNote(html);
    note.setCollections([collection.id]);
    for (const tag of tags) note.addTag(tag);
    await note.saveTx();
    return note.key;
  },
  async setNoteHtml(key, html) {
    const note = await zettelNote(key);
    note.setNote(html);
    await note.saveTx();
  },
  async relate(a, b, related) {
    const x = await anyItem(a);
    const y = await anyItem(b);
    // Related is stored on each item: change and save both, together.
    if (related) {
      x.addRelatedItem(y);
      y.addRelatedItem(x);
    } else {
      await x.removeRelatedItem(y);
      await y.removeRelatedItem(x);
    }
    await Zotero.DB.executeTransaction(async () => {
      await x.save();
      await y.save();
    });
  },
  async setTags(key, add, remove) {
    const note = await zettelNote(key);
    for (const tag of add) note.addTag(tag);
    for (const tag of remove) note.removeTag(tag);
    await note.saveTx();
  },
  async trashNote(key) {
    const note = await zettelNote(key);
    note.deleted = true;
    await untilTrashed([note.id], () => note.saveTx());
  },
  async findByDoi(doi) {
    const search = new Zotero.Search();
    search.libraryID = library();
    // The field may hold a whole link, in any case.
    search.addCondition('DOI', 'contains', doi);
    const items = await Zotero.Items.getAsync(await search.search());
    const found = items.find(
      (i) =>
        i.isRegularItem() &&
        !i.deleted &&
        i.getField('DOI').toLowerCase().endsWith(doi.toLowerCase())
    );
    return found ? toPortItem(found) : null;
  },
  async hasField(key, field) {
    const item = await mustBeRegular(key);
    const id = Zotero.ItemFields.getID(field);
    return !!id && Zotero.ItemFields.isValidForType(id, item.itemTypeID);
  },
  async setFields(key, fields) {
    const item = await mustBeRegular(key);
    for (const [name, value] of Object.entries(fields))
      item.setField(name, value);
    await item.saveTx();
  },
  async merge(key, others) {
    const keep = await mustBeRegular(key);
    const items = await Promise.all(others.map(mustBeRegular));
    await untilTrashed(
      items.map((i) => i.id),
      // What the Duplicate Items pane calls: it trashes the others.
      () => Zotero.Items.merge(keep, items)
    );
  },
  async tagItem(key, tags) {
    const item = await mustBeRegular(key);
    for (const tag of tags) item.addTag(tag);
    await item.saveTx();
  },
  async addChildNote(parent, html, tags) {
    const note = new Zotero.Item('note');
    note.libraryID = library();
    note.parentKey = (await mustBeRegular(parent)).key;
    note.setNote(html);
    for (const tag of tags) note.addTag(tag);
    await note.saveTx();
    return note.key;
  },
  async childNotes(parent) {
    const item = await mustBeRegular(parent);
    return (await Zotero.Items.getAsync(item.getNotes())).map((n) => ({
      html: n.getNote(),
      tags: n.getTags().map((t) => t.tag),
    }));
  },
  async annotation(key) {
    const item = await Zotero.Items.getByLibraryAndKeyAsync(library(), key);
    if (!item || item.deleted || !item.isAnnotation()) return null;
    const file = await anyItem(String(item.parentKey));
    return {
      ...toPortAnnotation(item),
      attachment: file.key,
      item: file.parentKey || null,
    };
  },
  async collections() {
    return Zotero.Collections.getByLibrary(library(), true)
      .filter((c) => !c.deleted)
      .map((c) => ({ key: c.key, name: c.name, parent: c.parentKey || null }));
  },
  async createCollection(name) {
    const made = new Zotero.Collection();
    made.libraryID = library();
    made.name = name;
    await made.saveTx();
    return made.key;
  },
  async addToCollection(collection, keys) {
    const { id } = collectionByKey(collection);
    const items = await Promise.all(keys.map(mustBeRegular));
    await Zotero.DB.executeTransaction(async () => {
      for (const item of items) {
        item.addToCollection(id);
        await item.save();
      }
    });
  },
  async addFromCsl(csl, tags) {
    const item = new Zotero.Item('document');
    item.libraryID = library();
    // Sets the type, the fields and the creators.
    Zotero.Utilities.Item.itemFromCSLJSON(item, csl);
    for (const tag of tags) item.addTag(tag);
    await item.saveTx();
    return item.key;
  },
  async addByIdentifier(text, tags) {
    const [identifier] = Zotero.Utilities.extractIdentifiers(text);
    if (!identifier) return null;
    await Zotero.Translators.init();
    const lookup = new Zotero.Translate.Search();
    lookup.setIdentifier(identifier);
    const translators = await lookup.getTranslators();
    if (!translators.length) return null;
    lookup.setTranslator(translators);
    const [item] = await lookup
      .translate({ libraryID: library(), saveAttachments: false })
      // It rejects when no translator knows the identifier.
      .catch((e: unknown): ZoteroItem[] => {
        Zotero.logError(e);
        return [];
      });
    if (!item) return null;
    for (const tag of tags) item.addTag(tag);
    await item.saveTx();
    return item.key;
  },
  suggestions: () => parseSuggestions(Zotero.Prefs.get(SUGGESTIONS, true)),
  saveSuggestions(list) {
    Zotero.Prefs.set(SUGGESTIONS, JSON.stringify(list), true);
  },
};
