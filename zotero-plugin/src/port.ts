/**
 * What the plugin core needs from Zotero. `zotero/port.ts` implements it
 * with Zotero's JavaScript API; tests use `fake-port.ts`. Keeping Zotero
 * behind this keeps the core pure and unit-tested (ADR 0024 §7).
 */
import type { Suggestion } from './protocol.ts';

export interface PortCreator {
  creatorType: string;
  firstName?: string;
  lastName?: string;
  /** A single-field name, such as an institution. */
  name?: string;
}

export interface PortItem {
  key: string;
  itemType: string;
  fields: Record<string, string>;
  creators: PortCreator[];
  tags: string[];
  /** Better BibTeX's key, or Zotero's own citationKey field; null if neither. */
  citationKey: string | null;
  /** The item as CSL-JSON, for our own key when there is none. */
  csl: Record<string, unknown>;
  attachments: { key: string; title: string; contentType: string }[];
}

/** A standalone note in the Zettelkasten collection (ADR 0024 §4). */
export interface PortNote {
  key: string;
  /** The note's HTML, as Zotero stores it. */
  html: string;
  tags: string[];
  /** Keys of its Related items: other notes, or sources. */
  related: string[];
}

/** What the reader marked in an attachment: a highlight, a note, … */
export interface PortAnnotation {
  key: string;
  /** Zotero's type: highlight, underline, note, text, image or ink. */
  type: string;
  /** The marked text; empty for notes, images and ink. */
  text: string;
  /** The reader's own words. */
  comment: string;
  pageLabel: string;
  tags: string[];
}

export interface PortCollection {
  key: string;
  name: string;
  parent: string | null;
}

export interface ZoteroPort {
  /** Regular items (not notes or attachments) in the user's library. */
  search(query: string, limit: number): Promise<PortItem[]>;
  /** Every regular item, not in the trash, newest first. */
  list(): Promise<{ key: string; title: string }[]>;
  getItem(key: string): Promise<PortItem | null>;
  bibtex(key: string): Promise<string>;
  /** An attachment's annotations, in reading order. */
  annotations(attachmentKey: string): Promise<PortAnnotation[]>;
  /**
   * An attachment's text as Zotero extracts it for its own search, empty
   * when there is none (a scan, a file not on this computer).
   */
  fullText(attachmentKey: string): Promise<string>;
  /** Standalone notes in the Zettelkasten collection, not in the trash. */
  zettelNotes(): Promise<PortNote[]>;
  /** A new standalone note in the collection (made if missing); its key. */
  createZettelNote(html: string, tags: string[]): Promise<string>;
  setNoteHtml(key: string, html: string): Promise<void>;
  /** Add or remove a Related link, on both items (it is symmetric). */
  relate(a: string, b: string, related: boolean): Promise<void>;
  setTags(key: string, add: string[], remove: string[]): Promise<void>;
  /** Move a standalone note to the trash. */
  trashNote(key: string): Promise<void>;

  // The library itself (ADR 0024 §8).
  findByDoi(doi: string): Promise<PortItem | null>;
  /** Whether items of this one's type have the field. */
  hasField(key: string, field: string): Promise<boolean>;
  setFields(key: string, fields: Record<string, string>): Promise<void>;
  /** Fold `others` into `key` as Zotero's own Merge does: they are trashed. */
  merge(key: string, others: string[]): Promise<void>;
  /** Add tags to a regular item. */
  tagItem(key: string, tags: string[]): Promise<void>;
  /** A note under a regular item; its key. */
  addChildNote(parent: string, html: string, tags: string[]): Promise<string>;
  /** The notes under a regular item, not in the trash. */
  childNotes(parent: string): Promise<{ html: string; tags: string[] }[]>;
  /** An annotation, with the attachment and the item it is in. */
  annotation(
    key: string
  ): Promise<
    (PortAnnotation & { attachment: string; item: string | null }) | null
  >;
  collections(): Promise<PortCollection[]>;
  /** A new top-level collection; its key. */
  createCollection(name: string): Promise<string>;
  addToCollection(collection: string, items: string[]): Promise<void>;
  /** A new item from a CSL-JSON record; its key. */
  addFromCsl(csl: Record<string, unknown>, tags: string[]): Promise<string>;
  /**
   * What Zotero's "Add Item by Identifier" does, with a DOI, ISBN, arXiv ID
   * or PMID; the new item's key, or null if nothing was found.
   */
  addByIdentifier(identifier: string, tags: string[]): Promise<string | null>;
  suggestions(): Suggestion[];
  saveSuggestions(list: Suggestion[]): void;
}
