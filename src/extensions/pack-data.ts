/**
 * A submission pack (ADR 0047) in an extension's manifest. The app's own
 * packs match titles with patterns; these list the titles as plain text, so
 * a pack from someone else has nothing to run. Pure.
 */
import type { Severity } from '../submission/finding.ts';
import type {
  PackGroup,
  SectionRule,
  SubmissionPack,
} from '../submission/pack.ts';
import { ManifestError, items, line, record } from './manifest-values.ts';

const GROUPS: readonly PackGroup[] = ['Journals', 'Conferences', 'Grants'];
const SEVERITIES: readonly Severity[] = ['error', 'warning', 'info'];

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** A title that has one of these in it, as whole words, in any case. */
export const titled = (titles: string[]): RegExp =>
  new RegExp(`(?<!\\p{L})(?:${titles.map(literal).join('|')})(?!\\p{L})`, 'iu');
const exactly = (names: string[]) =>
  new RegExp(`^(?:${names.map(literal).join('|')})$`);

function one<T extends string>(
  value: unknown,
  what: string,
  of: readonly T[]
): T {
  const found = of.find((x) => x === value);
  if (!found) throw new ManifestError(`${what} must be ${of.join(' or ')}.`);
  return found;
}

/** A limit: a number above 0, or nothing. */
function limits<K extends string>(
  o: Record<string, unknown>,
  what: string,
  keys: readonly K[]
): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const v = o[key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !(v > 0) || v > 1e6)
      throw new ManifestError(`${what}.${key} must be a number above 0.`);
    out[key] = v;
  }
  return out;
}

const texts = (value: unknown, what: string) =>
  items(value, what, 30).map((v, i) => line(v, `${what}[${i}]`, 200));

function titles(value: unknown, what: string): string[] {
  const found = texts(value, what);
  if (!found.length) throw new ManifestError(`${what} needs a title.`);
  return found;
}

function section(value: unknown, what: string): SectionRule {
  const o = record(value, what);
  return {
    name: line(o.name, `${what}.name`, 100),
    match: titled(titles(o.titles, `${what}.titles`)),
    missing: one(o.missing, `${what}.missing`, SEVERITIES),
    why: line(o.why, `${what}.why`, 500),
    ...(o.text === undefined
      ? {}
      : { text: line(o.text, `${what}.text`, 5000) }),
    ...limits(o, what, [
      'maxWords',
      'maxCharacters',
      'maxSentences',
      'maxPages',
      'maxLines',
    ]),
  };
}

export function readPack(value: unknown, what: string): SubmissionPack {
  const o = record(value, what);
  const id = line(o.id, `${what}.id`, 40);
  if (!/^[a-z][a-z0-9-]*$/.test(id))
    throw new ManifestError(
      `${what}.id must be lower-case letters, digits and hyphens.`
    );
  const pack: SubmissionPack = {
    id,
    name: line(o.name, `${what}.name`, 60),
    group: one(o.group, `${what}.group`, GROUPS),
    upload: line(o.upload, `${what}.upload`, 1000),
    sections: items(o.sections, `${what}.sections`, 50).map((s, i) =>
      section(s, `${what}.sections[${i}]`)
    ),
    coverLetter: o.coverLetter === true,
    anonymous: o.anonymous === true,
    notes: items(o.notes, `${what}.notes`, 20).map((n, i) =>
      line(n, `${what}.notes[${i}]`, 500)
    ),
  };
  if (o.url !== undefined) {
    pack.url = line(o.url, `${what}.url`, 500);
    if (!/^https:\/\/[^\s/]+/.test(pack.url))
      throw new ManifestError(`${what}.url must start with https://.`);
    pack.read = line(o.read, `${what}.read`, 40);
  }
  if (o.style !== undefined) {
    const s = record(o.style, `${what}.style`);
    const name = line(s.package, `${what}.style.package`, 60);
    pack.style = {
      package: name,
      family: exactly([name, ...texts(s.earlier, `${what}.style.earlier`)]),
      reveals: texts(s.reveals, `${what}.style.reveals`),
      ...(s.hides === undefined
        ? {}
        : { hides: line(s.hides, `${what}.style.hides`, 60) }),
    };
  }
  if (o.abstract !== undefined) {
    const a = record(o.abstract, `${what}.abstract`);
    pack.abstract = {
      over: one(a.over ?? 'warning', `${what}.abstract.over`, SEVERITIES),
      why: line(a.why ?? '', `${what}.abstract.why`, 300, true),
      ...limits(a, `${what}.abstract`, ['maxWords']),
    };
  }
  if (o.keywords !== undefined)
    pack.keywords = limits(
      record(o.keywords, `${what}.keywords`),
      `${what}.keywords`,
      ['max']
    );
  if (o.pages !== undefined) {
    const p = record(o.pages, `${what}.pages`);
    const { max } = limits(p, `${what}.pages`, ['max']);
    if (!max) throw new ManifestError(`${what}.pages.max is missing.`);
    const free = texts(p.free, `${what}.pages.free`);
    pack.pages = { max, ...(free.length ? { free: titled(free) } : {}) };
  }
  if (o.figures !== undefined) {
    const { minDpi } = limits(
      record(o.figures, `${what}.figures`),
      `${what}.figures`,
      ['minDpi']
    );
    if (minDpi) pack.figures = { minDpi };
  }
  return pack;
}
