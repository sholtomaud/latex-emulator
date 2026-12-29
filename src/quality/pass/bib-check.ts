/**
 * The cited references, checked (#111, ADR 0064): DOIs that lead nowhere or
 * to another work, with the right one when Crossref has it, and one work
 * cited under two keys. doi.org gets each cited DOI; Crossref gets the
 * title and first author of those whose DOI is wrong. Pure: fetch is
 * passed in.
 */
import { parseBibCached } from '../../latex/bibtex/bib-cache.ts';
import type { FlatEdit } from '../repair.ts';
import { crossref } from '../../literature/indexes.ts';
import { bareTitle, plainText } from '../../literature/paper.ts';
import { citeKeyRanges } from '../../references/cite-check.ts';
import { workFor } from '../../references/source-evidence.ts';
import type { Work } from '../../references/source-evidence.ts';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface DoiFix {
  /** The entry's key. */
  key: string;
  from: string;
  to: string;
}

export interface BibFinding {
  message: string;
  /** Where the work is first cited. */
  range: { start: number; end: number };
  /** The right DOI, for the author to accept. */
  fix?: DoiFix;
}

/** Two titles of one work: the same, or one with a subtitle more. */
export function sameTitle(a: string, b: string): boolean {
  const [x, y] = [bareTitle(a), bareTitle(b)].sort(
    (p, q) => p.length - q.length
  );
  if (!x) return true; // Nothing to compare.
  if (x === y || (x.length > 15 && y.includes(x))) return true;
  // Publishers write dashes, symbols and spellings their own way.
  const words = (s: string) =>
    new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const [p, q] = [words(a), words(b)];
  const shared = [...p].filter((w) => q.has(w)).length;
  return shared / Math.max(1, new Set([...p, ...q]).size) >= 0.6;
}

const CSL = 'application/vnd.citationstyles.csl+json';

type Doi =
  | { state: 'ok' }
  | { state: 'dead' }
  | { state: 'failed' }
  | { state: 'other'; title: string };

/** Where a DOI leads: to this work, to another, nowhere. */
async function follow(
  w: Work,
  fetch: Fetch,
  signal: AbortSignal
): Promise<Doi> {
  try {
    const path = w.doi.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`https://doi.org/${path}`, {
      headers: { Accept: CSL },
      signal,
    });
    if (res.status === 404) return { state: 'dead' };
    if (!res.ok) return { state: 'failed' };
    const { title: raw } = (await res.json()) as { title?: unknown };
    const title = plainText(Array.isArray(raw) ? raw[0] : raw);
    return sameTitle(w.title, title)
      ? { state: 'ok' }
      : { state: 'other', title };
  } catch {
    return { state: 'failed' };
  }
}

/** The DOI of the work with this title, from Crossref; '' when it isn't sure. */
async function rightDoi(w: Work, fetch: Fetch, signal: AbortSignal) {
  if (!bareTitle(w.title)) return '';
  try {
    const { url } = crossref.request(
      `${w.title} ${w.authors.split(' ')[0]}`.trim(),
      {}
    );
    const res = await fetch(url, { signal, credentials: 'omit' });
    if (!res.ok) return '';
    const hits = crossref.parse(await res.json()).filter(
      (p) =>
        p.doi &&
        p.doi.toLowerCase() !== w.doi.toLowerCase() &&
        bareTitle(p.title) === bareTitle(w.title) &&
        // The same title in another year is another edition or paper.
        (!w.year || !p.year || Math.abs(+p.year - +w.year) <= 1)
    );
    const found = new Set(hits.map((p) => p.doi.toLowerCase()));
    return found.size === 1 ? hits[0].doi : '';
  } catch {
    return '';
  }
}

export interface BibReport {
  /** Cited works in the library. */
  works: number;
  findings: BibFinding[];
  /** DOIs that couldn't be checked: doi.org didn't answer. */
  unchecked: number;
}

export async function checkDois(
  source: string,
  sources: Record<string, string>,
  { fetch, signal }: { fetch: Fetch; signal: AbortSignal }
): Promise<BibReport> {
  const cited = new Map<string, { start: number; end: number }>();
  for (const { key, start, end } of citeKeyRanges(source))
    if (!cited.has(key.toLowerCase()))
      cited.set(key.toLowerCase(), { start, end });
  const findings: BibFinding[] = [];
  let works = 0;
  let unchecked = 0;
  for (const [key, range] of cited) {
    if (signal.aborted) break;
    const w = workFor(sources, key);
    if (!w) continue;
    works++;
    if (!w.doi) continue;
    const doi = await follow(w, fetch, signal);
    if (doi.state === 'ok') continue;
    if (doi.state === 'failed') {
      unchecked++;
      continue;
    }
    const to = await rightDoi(w, fetch, signal);
    const wrong =
      doi.state === 'dead'
        ? `The DOI of ${w.key} (${w.doi}) doesn’t exist.`
        : `The DOI of ${w.key} (${w.doi}) is another work’s: “${doi.title}”.`;
    findings.push({
      message: `${wrong} ${to ? `Crossref has ${to} for this title.` : 'Look it up and correct it in References.'}`,
      range,
      ...(to ? { fix: { key: w.key, from: w.doi, to } } : {}),
    });
  }
  return { works, findings, unchecked };
}

/**
 * The .bib file with an entry's DOI corrected, wherever the entry has it;
 * null when the entry changed since.
 */
export function withDoi(
  sources: Record<string, string>,
  { key, from, to }: DoiFix
): { file: string; text: string } | null {
  for (const [file, text] of Object.entries(sources)) {
    const entry = parseBibCached(text).entries.find((e) => e.key === key);
    if (!entry) continue;
    const { start, end } = entry.span;
    const old = text.slice(start, end);
    const at = old.toLowerCase().indexOf(from.toLowerCase());
    if (at < 0) return null;
    const pattern = new RegExp(
      from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'gi'
    );
    return {
      file,
      text:
        text.slice(0, start) + old.replace(pattern, () => to) + text.slice(end),
    };
  }
  return null;
}

export interface Duplicate {
  /** The key to keep, and the one to replace. */
  keep: string;
  drop: string;
  edits: FlatEdit[];
}

/** Works cited under two keys, with the edits that leave one. */
export function duplicates(
  source: string,
  sources: Record<string, string>
): Duplicate[] {
  const ranges = citeKeyRanges(source);
  const uses = new Map<string, number>();
  for (const { key } of ranges) uses.set(key, (uses.get(key) ?? 0) + 1);
  const byWork = new Map<string, string[]>();
  // The key cited most often stays; the first of equals.
  for (const key of [...uses.keys()].sort(
    (a, b) => uses.get(b)! - uses.get(a)!
  )) {
    const w = workFor(sources, key);
    const title = w && bareTitle(w.title);
    if (!w || (!w.doi && !title)) continue;
    // The same DOI, or no DOI to tell apart and the same title, author, year.
    const same = [...byWork.entries()].find(([, [first]]) => {
      const o = workFor(sources, first)!;
      return w.doi && o.doi
        ? w.doi.toLowerCase() === o.doi.toLowerCase()
        : !!title &&
            title === bareTitle(o.title) &&
            w.year === o.year &&
            w.authors === o.authors;
    });
    if (same) same[1].push(key);
    else byWork.set(key, [key]);
  }
  return [...byWork.values()].flatMap(([keep, ...rest]) =>
    rest
      // BibTeX reads keys without regard to case: that is one entry.
      .filter((drop) => drop.toLowerCase() !== keep.toLowerCase())
      .map((drop) => ({
        keep,
        drop,
        edits: ranges
          .filter((r) => r.key === drop)
          .map((r) => rename(source, r, keep)),
      }))
  );
}

/** One citation's key replaced, or left out when `keep` is beside it. */
function rename(
  source: string,
  { start, end }: { start: number; end: number },
  keep: string
): FlatEdit {
  const open = source.lastIndexOf('{', start);
  const close = source.indexOf('}', end);
  const beside = source
    .slice(open + 1, close)
    .split(',')
    .map((k) => k.trim());
  if (!beside.includes(keep)) return { start, end, text: keep };
  const after = /^\s*,\s*/.exec(source.slice(end, close));
  if (after) return { start, end: end + after[0].length, text: '' };
  const before = /\s*,\s*$/.exec(source.slice(open + 1, start));
  return { start: start - (before?.[0].length ?? 0), end, text: '' };
}
