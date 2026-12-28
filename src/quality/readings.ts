/**
 * What the model checks read in a document (ADR 0063): besides findings, a
 * check may keep something about each passage, such as the claims it makes.
 * Shown to the author, and given to the checks after it. Kept with the
 * document's other local data; quotes are its own words.
 */
export interface Reading {
  /** The check's id. */
  check: string;
  /** The task it was read from, as in the settled hashes. */
  hash: string;
  /** What the check's `reading.parse` made of the answer. */
  value: unknown;
}

export interface ReadingStore {
  get(documentId: string): Promise<Reading[] | undefined>;
  put(documentId: string, readings: Reading[]): Promise<void>;
  delete(documentId: string): Promise<void>;
}

export class MemoryReadings implements ReadingStore {
  private map = new Map<string, Reading[]>();
  async get(id: string) {
    return this.map.get(id);
  }
  async put(id: string, readings: Reading[]) {
    this.map.set(id, readings);
  }
  async delete(id: string) {
    this.map.delete(id);
  }
}

/** One check's values, in the order they were read. */
export const valuesOf = <T>(
  readings: readonly Reading[] | undefined,
  check: string
): T[] =>
  (readings ?? []).filter((r) => r.check === check).map((r) => r.value as T);
