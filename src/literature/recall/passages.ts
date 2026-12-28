/** A text cut into passages to find again (ADR 0057). Pure. */

export interface Passage {
  text: string;
  /** Its page in the file, from 1; null when unknown. */
  page: number | null;
}

/** Characters in a passage, at most: a paragraph or so. */
export const PASSAGE = 1000;

/** Whole sentences together, as many as fit; a longer one is cut. */
export function splitPassages(text: string, page: number | null): Passage[] {
  const out: Passage[] = [];
  let current = '';
  const flush = () => {
    if (current) out.push({ text: current, page });
    current = '';
  };
  const oneLine = text.replace(/\s+/g, ' ').trim();
  for (let s of oneLine.split(
    /(?<=[.!?]["”’)\]]?) (?=["“‘([]?[\p{Lu}\p{N}])/u
  )) {
    if (current && current.length + 1 + s.length > PASSAGE) flush();
    for (; s.length > PASSAGE; s = s.slice(PASSAGE)) {
      flush();
      out.push({ text: s.slice(0, PASSAGE), page });
    }
    if (s) current = current ? `${current} ${s}` : s;
  }
  flush();
  return out;
}

/** The same for a file's text, whose pages a form feed divides. */
export function splitPages(text: string, firstPage: number | null): Passage[] {
  return text
    .split('\f')
    .flatMap((t, i) =>
      splitPassages(t, firstPage === null ? null : firstPage + i)
    );
}
