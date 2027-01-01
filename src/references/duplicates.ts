/**
 * Works a .bib file has more than once, and making one entry of them
 * (ADR 0100). Only within a file: another document may list just one of
 * two files. The entry that stays gains the fields it lacked and the old
 * keys (old-keys.ts). Everything else is kept byte for byte. Pure.
 */
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import type { BibEntry } from '../latex/bibtex/bib-parser.ts';
import { citeKeyRanges } from './cite-check.ts';
import { oldKeys, oldKeysOf } from './old-keys.ts';
import { mainTitle, maybeSameWork, sameWork, workOf } from './same-work.ts';

type Work = ReturnType<typeof workOf>;

export interface DuplicateGroup {
  keep: BibEntry;
  drop: BibEntry[];
}

const lower = (e: BibEntry) => e.key.toLowerCase();

/** Entries others take fields from with crossref. */
const parentsIn = (entries: BibEntry[]) =>
  new Set(
    entries.flatMap((e) => e.fields.get('crossref')?.toLowerCase() ?? [])
  );

/**
 * The groups of entries that are surely one work. The key the document
 * cites most stays; the first of equals. An entry others refer to with
 * crossref is never dropped.
 */
export function findDuplicates(text: string, source = ''): DuplicateGroup[] {
  const { entries, repeated } = parseBibCached(text);
  const groups: { works: Work[]; entries: BibEntry[] }[] = [];
  // Only entries that share one of these can be one work.
  const near = new Map<string, Set<(typeof groups)[number]>>();
  for (const e of entries) {
    const w = workOf(e);
    const clues = [
      w.doi && `doi ${w.doi}`,
      w.url && `url ${w.url}`,
      w.title && `title ${w.year} ${mainTitle(w.title)}`,
    ].filter(Boolean);
    let group = clues
      .flatMap((c) => [...(near.get(c) ?? [])])
      .find((g) => g.works.every((x) => sameWork(x, w)));
    if (group) {
      group.works.push(w);
      group.entries.push(e);
    } else groups.push((group = { works: [w], entries: [e] }));
    for (const c of clues) near.set(c, (near.get(c) ?? new Set()).add(group));
  }

  const uses = new Map<string, number>();
  if (groups.some((g) => g.entries.length > 1))
    for (const { key } of citeKeyRanges(source))
      uses.set(key.toLowerCase(), (uses.get(key.toLowerCase()) ?? 0) + 1);
  const parents = parentsIn(entries);
  const rank = (e: BibEntry) =>
    parents.has(lower(e)) ? Infinity : (uses.get(lower(e)) ?? 0);
  return groups.flatMap(({ entries: same }) => {
    const keep = same.reduce((a, b) => (rank(b) > rank(a) ? b : a));
    const drop = [
      ...same.filter((e) => e !== keep && !parents.has(lower(e))),
      // BibTeX reads only the first entry with a key.
      ...repeated.filter((r) =>
        same.some(
          (e) => lower(e) === lower(r) && sameWork(workOf(e), workOf(r))
        )
      ),
    ];
    return drop.length ? [{ keep, drop }] : [];
  });
}

/** Two entries to merge because someone says they are one work, or why not. */
export function pairOf(
  text: string,
  keep: string,
  drop: string
): DuplicateGroup | string {
  const { entries } = parseBibCached(text);
  const [a, b] = [keep, drop].map((k) =>
    entries.find((e) => lower(e) === k.toLowerCase())
  );
  if (!a || !b) return `The file doesn’t have ${a ? drop : keep}.`;
  if (a === b) return 'Those are the same entry.';
  if (parentsIn(entries).has(lower(b)))
    return `Other entries take fields from ${b.key} (crossref), so it has to stay.`;
  if (!maybeSameWork(workOf(a), workOf(b)))
    return `${a.key} and ${b.key} have different titles or first authors, so they look like two works.`;
  return { keep: a, drop: [b] };
}

/** Has the field, and not empty. By its text: a style defines `may`. */
const says = (e: BibEntry, name: string) =>
  !/^(\{\s*\}|"\s*")?$/.test(e.raw.get(name) ?? '');

/** The text with each group's entries made one. */
export function mergeEntries(text: string, groups: DuplicateGroup[]): string {
  const edits: { start: number; end: number; text: string }[] = [];
  for (const { keep, drop } of groups) {
    const ids = [
      ...new Set([
        ...oldKeysOf(keep),
        ...drop.flatMap((d) =>
          lower(d) === lower(keep) ? oldKeysOf(d) : [d.key, ...oldKeysOf(d)]
        ),
      ]),
    ];
    const added = new Map<string, string>();
    for (const d of drop)
      for (const [name, raw] of d.raw)
        if (
          name !== 'crossref' &&
          says(d, name) &&
          !says(keep, name) &&
          !added.has(name)
        )
          added.set(name, raw);
    if (ids.length) added.set('ids', `{${ids.join(', ')}}`);

    const { start, end } = keep.span;
    const open = text.slice(start, end);
    const fields = [...keep.raw].filter(([name]) => !added.has(name));
    // As written, unless a field it has is replaced.
    const head =
      fields.length === keep.raw.size
        ? open.slice(0, -1).replace(/[\s,]+$/, '')
        : `${/^@[^{(]*[{(]/.exec(open)![0]}${[
            keep.key,
            ...fields.map(([name, raw]) => `  ${name} = ${raw}`),
          ].join(',\n')}`;
    edits.push({
      start,
      end,
      text: `${[head, ...[...added].map(([n, raw]) => `  ${n} = ${raw}`)].join(',\n')}\n${open.at(-1)}`,
    });
    for (const d of drop) {
      // With the blank lines after it.
      const gap = /^[ \t]*(?:\r?\n\s*)?/.exec(text.slice(d.span.end))![0];
      edits.push({
        start: d.span.start,
        end: d.span.end + gap.length,
        text: '',
      });
    }
  }
  let out = text;
  for (const e of edits.sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return `${out.trimEnd()}\n`;
}

/** What a merge did. */
export interface MergedReferences {
  merged: { file: string; keep: string; drop: string[] }[];
  /** Citations in the open document that used a dropped key. */
  citations: number;
}

export interface MergePlan {
  merged: MergedReferences['merged'];
  /** The files that change, with their new text. */
  files: Record<string, string>;
}

/** Merge every sure duplicate, or one pair; why not, in words. */
export function planMerge(
  sources: Record<string, string>,
  source: string,
  pair: { keep: string; drop: string } | null = null
): MergePlan | string {
  const plan: MergePlan = { merged: [], files: {} };
  let problem = pair
    ? `No .bib file has both ${pair.keep} and ${pair.drop}.`
    : 'No .bib file has a work twice.';
  for (const [file, text] of Object.entries(sources)) {
    let groups: DuplicateGroup[];
    if (pair) {
      const keys = new Set(parseBibCached(text).entries.map(lower));
      if (![pair.keep, pair.drop].every((k) => keys.has(k.toLowerCase())))
        continue;
      const found = pairOf(text, pair.keep, pair.drop);
      if (typeof found === 'string') {
        problem = found;
        continue;
      }
      groups = [found];
    } else groups = findDuplicates(text, source);
    if (!groups.length) continue;
    plan.files[file] = mergeEntries(text, groups);
    for (const { keep, drop } of groups)
      plan.merged.push({ file, keep: keep.key, drop: drop.map((e) => e.key) });
  }
  return plan.merged.length ? plan : problem;
}

/** The edits that cite merged works by the keys they have now. */
export function currentKeyEdits(
  source: string,
  sources: Record<string, string>
): { start: number; end: number; text: string }[] {
  const now = new Map<string, string>();
  for (const text of Object.values(sources))
    for (const [old, e] of oldKeys(text)) now.set(old, e.key);
  if (!now.size) return [];
  // An entry of another file may have the key.
  for (const text of Object.values(sources))
    for (const e of parseBibCached(text).entries) now.delete(lower(e));

  const lists = new Map<number, ReturnType<typeof citeKeyRanges>>();
  for (const r of citeKeyRanges(source)) {
    const open = source.lastIndexOf('{', r.start);
    lists.set(open, [...(lists.get(open) ?? []), r]);
  }
  const edits: { start: number; end: number; text: string }[] = [];
  for (const list of lists.values()) {
    const keys = list.map((r) => now.get(r.key.toLowerCase()) ?? r.key);
    if (new Set(keys).size === keys.length)
      for (const [i, { key, start, end }] of list.entries())
        edits.push(...(key === keys[i] ? [] : [{ start, end, text: keys[i] }]));
    // Two keys became one: cite it once.
    else if (list.some((r, i) => r.key !== keys[i]))
      edits.push({
        start: list[0].start,
        end: list.at(-1)!.end,
        text: [...new Set(keys)].join(','),
      });
  }
  return edits;
}
