/**
 * Documents the author deletes, for the other devices to hear of (ADR
 * 0103). Said at the moment of deleting, never worked out from a document
 * being missing: storage that can't be read must not look like a deletion.
 */
export const deletions = new EventTarget();

export const noteDeletion = (doc: string): void => {
  deletions.dispatchEvent(new CustomEvent<string>('deleted', { detail: doc }));
};

/** A .bib file's id among the documents devices exchange. */
export const bibDoc = (name: string) => `bib:${name}`;
export const bibNameOf = (doc: string): string | null =>
  doc.startsWith('bib:') ? doc.slice(4) : null;
