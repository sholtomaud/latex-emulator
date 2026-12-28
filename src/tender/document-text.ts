import { unzip } from '../util/zip.ts';

/**
 * The text of a tender's document (ADR 0072), a paragraph to a line with a
 * blank line after it, and a table row on one line. Only text comes out, so
 * nothing in the file can run. Numbers that Word makes itself aren't in the
 * file's text. Pure.
 */
export async function documentText(
  name: string,
  bytes: Uint8Array
): Promise<string> {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  if (extension === 'pdf')
    throw new Error(
      `This app can’t read the text in a PDF. Open ${name}, select all its text, and paste it here.`
    );
  if (extension === 'docx') return wordText(name, bytes);
  if (['txt', 'md', 'csv', 'text'].includes(extension))
    return new TextDecoder().decode(bytes);
  throw new Error(
    `This app can’t read ${name}. Use a .docx or .txt file, or paste the text.`
  );
}

async function wordText(name: string, bytes: Uint8Array): Promise<string> {
  let files;
  try {
    files = await unzip(bytes);
  } catch {
    throw new Error(`${name} can’t be opened: it may be damaged.`);
  }
  const main = files.find((f) => f.path === 'word/document.xml');
  if (!main) throw new Error(`${name} isn’t a Word document.`);
  const xml = new TextDecoder().decode(main.bytes);
  let out = '';
  let cells = 0;
  let inText = false;
  for (const [, tag, text] of xml.matchAll(/<([^>]*)>([^<]*)/g)) {
    const element = /^\/?[\w:]+/.exec(tag)?.[0];
    const empty = tag.endsWith('/');
    if (element === 'w:t') inText = !empty;
    else if (element === '/w:t') inText = false;
    else if (element === 'w:tab' || element === 'w:br') out += ' ';
    else if (element === 'w:tc') cells++;
    else if (element === '/w:tc') cells--;
    else if (element === '/w:tr') out = `${out.trimEnd()}\n\n`;
    else if (element === '/w:p' || (element === 'w:p' && empty))
      out += cells ? ' ' : '\n\n';
    if (inText) out += unescape(text);
  }
  return out;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const unescape = (text: string) =>
  text.replace(/&(?:#(x?)([\da-f]+)|(\w+));/gi, (whole, hex, code, name) =>
    code
      ? String.fromCodePoint(parseInt(code, hex ? 16 : 10))
      : (NAMED[name] ?? whole)
  );
