/**
 * A version as an Internet Archive item (ADR 0061). The author uploads it
 * on archive.org's own page, which opens filled in, so the app needs no
 * key and the author sees everything before it is public. The app then
 * looks the item up. Pure.
 */
import type { Details, VersionFacts } from '../provenance/details.ts';
import { ARCHIVE, ask, isoDay } from './wayback.ts';
import type { ArchiveDeps } from './wayback.ts';

/** What a version's record keeps of its item. */
export interface ArchiveItem {
  id: string;
  /** When the app last found it there. */
  at: number;
  /** The names of its files that are the version's own, byte for byte. */
  same: string[];
}

/** https://archive.org/developers/metadata-schema/#identifier */
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{2,99}$/;
export const itemId = (v: unknown): string =>
  typeof v === 'string' && ID.test(v) ? v : '';

export const itemAddress = (id: string) =>
  `${ARCHIVE}/details/${encodeURIComponent(id)}`;

/** An item's name from what the author pasted: its address or its name. */
export function parseItem(text: string): string {
  const t = text.trim();
  const m =
    /^https?:\/\/(?:www\.)?archive\.org\/(?:details|download)\/([^/?#]+)/.exec(
      t
    );
  return itemId(m ? m[1] : t);
}

/** "light-and-growth-v1.0.0-2cf24dba": the hash keeps it from being taken. */
export function suggestedId(title: string, v: VersionFacts): string {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '');
  return `${words || 'paper'}-v${v.version}-${v.sha256.slice(0, 8)}`;
}

const LICENCE_PAGE: Record<string, string> = {
  'cc-by-4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'cc-by-sa-4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'cc-by-nc-4.0': 'https://creativecommons.org/licenses/by-nc/4.0/',
  'cc-by-nc-nd-4.0': 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
  'cc0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An address longer than this may be refused. */
const LONGEST = 6000;

/**
 * archive.org's upload page with the form filled in:
 * https://blog.archive.org/2013/02/08/presetting-metadata-with-the-new-beta-uploader/
 */
export function uploadAddress(
  d: Details,
  v: VersionFacts,
  doi: string
): string {
  const values = (abstract: string): [string, string][] => [
    ['identifier', suggestedId(d.title, v)],
    ['title', `${d.title} (v${v.version})`],
    [
      'description',
      [
        ...(abstract ? [escapeHtml(abstract)] : []),
        `SHA-256 of the .tex file: ${v.sha256}`,
        ...(doi ? [`https://doi.org/${doi}`] : []),
      ].join('<br><br>'),
    ],
    ['creator', d.creators.map((c) => c.name).join('; ')],
    ['date', isoDay(v.createdAt)],
    // It separates subjects at commas.
    ['subject', d.keywords.map((k) => k.replace(/,/g, ' ')).join(',')],
    ['licenseurl', LICENCE_PAGE[d.licence] ?? ''],
  ];
  const address = (abstract: string) =>
    `${ARCHIVE}/upload/?${values(abstract)
      .filter(([, value]) => value)
      .map(([k, value]) => `${k}=${encodeURIComponent(value)}`)
      .join('&')}`;
  const whole = address(d.abstract);
  return whole.length <= LONGEST ? whole : address('');
}

/**
 * Is it there, and which of its files are the version's own? Items appear a
 * few minutes after an upload. `sha1` maps a file's SHA-1, which is what
 * archive.org lists, to its name here.
 */
export async function findItem(
  deps: ArchiveDeps,
  id: string,
  sha1: Map<string, string>
): Promise<string[] | null> {
  const answer = (await ask(
    deps,
    `${ARCHIVE}/metadata/${encodeURIComponent(id)}`
  )) as { metadata?: unknown; files?: unknown } | null;
  if (!answer?.metadata) return null;
  const files = Array.isArray(answer.files) ? answer.files : [];
  return files.flatMap((f: { sha1?: unknown } | null) => {
    const name = sha1.get(String(f?.sha1 ?? ''));
    return name ? [name] : [];
  });
}
