/**
 * The web links a document cites (ADR 0061): its \url and \href commands
 * and the `url` fields of the works it cites. Also where a link's archived
 * copy is kept: in the entry, as `archiveurl` and `archivedate`, which
 * bibliography styles ignore. Pure.
 */
import { keyText } from '../latex/ast/to-latex.ts';
import { parseBibCached } from '../latex/bibtex/bib-cache.ts';
import { parse } from '../latex/parser/parser.ts';
import { webUrl } from '../literature/paper.ts';
import { bibliographyFiles, citedKeys, walk } from '../render/bibliography.ts';

export interface CitedEntry {
  /** The .bib file, without its extension. */
  file: string;
  key: string;
  /** The copy the entry names already, or ''. */
  archiveUrl: string;
  /** "2026-12-28", or ''. */
  archiveDate: string;
}

export interface CitedLink {
  url: string;
  /** The entries that give it. */
  entries: CitedEntry[];
  /** A \url or \href in the text gives it. */
  inText: boolean;
}

/** BibTeX and url.sty let these be written with a backslash. */
const plainUrl = (written: string) =>
  written.replace(/\\([%#&_~{}])/g, '$1').trim();

const PRIVATE =
  /^(localhost|.*\.(local|localhost|internal|lan|test)|\d+(\.\d+){3}|\[.*\])$/i;

/**
 * The page to archive, or '' when there is none: DOIs are kept working by
 * their registrar, the Internet Archive's own pages are copies already, and
 * nobody else can reach a private address.
 */
export function archivable(written: string): string {
  const href = webUrl(plainUrl(written));
  if (!href) return '';
  const url = new URL(href);
  const host = url.hostname;
  if (
    /^(dx\.)?doi\.org$/.test(host) ||
    /(^|\.)archive\.org$/.test(host) ||
    PRIVATE.test(host) ||
    !host.includes('.') ||
    url.username ||
    url.password
  )
    return '';
  url.hash = '';
  return url.href;
}

/** A copy in the Wayback Machine, or '': a .bib file is untrusted. */
export const waybackUrl = (v: string): string =>
  /^https?:\/\/web\.archive\.org\/web\/\d{4,14}[a-z_]*\/\S+$/.test(v)
    ? v.replace(/^http:/, 'https:')
    : '';

/** Every link once, in the order it is first met. */
export function citedLinks(
  source: string,
  sources: Record<string, string>
): CitedLink[] {
  const links = new Map<string, CitedLink>();
  const add = (written: string, entry?: CitedEntry) => {
    const url = archivable(written);
    if (!url) return;
    const link = links.get(url) ?? { url, entries: [], inText: false };
    if (entry) link.entries.push(entry);
    else link.inText = true;
    links.set(url, link);
  };
  walk(parse(source).root.children, (n) => {
    if (n.kind === 'command' && (n.name === 'url' || n.name === 'href'))
      add(keyText(n.args.find((a) => !a.optional)?.children ?? []));
  });
  const cited = new Set(citedKeys(source).map((k) => k.toLowerCase()));
  for (const file of bibliographyFiles(source)) {
    if (!Object.hasOwn(sources, file)) continue;
    for (const e of parseBibCached(sources[file]).entries) {
      if (!cited.has('*') && !cited.has(e.key.toLowerCase())) continue;
      add(e.fields.get('url') ?? '', {
        file,
        key: e.key,
        archiveUrl: waybackUrl(plainUrl(e.fields.get('archiveurl') ?? '')),
        archiveDate: e.fields.get('archivedate') ?? '',
      });
    }
  }
  return [...links.values()];
}

/** The .bib text with the entry's fields set; the rest byte for byte. */
export function setBibFields(
  text: string,
  key: string,
  fields: Record<string, string>
): string {
  const entry = parseBibCached(text).entries.find((e) => e.key === key);
  if (!entry) return text;
  let body = text.slice(entry.span.start, entry.span.end);
  const added: string[] = [];
  for (const [name, value] of Object.entries(fields)) {
    const raw = entry.raw.get(name);
    if (raw === undefined) {
      added.push(`  ${name} = {${value}}`);
      continue;
    }
    // From its name to its value as written.
    const at = new RegExp(`([,\\s]${name}\\s*=\\s*)`, 'i').exec(body);
    const start = at ? at.index + at[0].length : -1;
    if (at && body.startsWith(raw, start))
      body =
        body.slice(0, start) + `{${value}}` + body.slice(start + raw.length);
  }
  if (added.length) {
    const close = body.at(-1);
    const head = body.slice(0, -1).replace(/[\s,]+$/, '');
    body = `${head},\n${added.join(',\n')}\n${close}`;
  }
  return text.slice(0, entry.span.start) + body + text.slice(entry.span.end);
}
