/**
 * A small XML reader for the parts of a .docx (ADR 0045), which comes from
 * someone else's computer: no DTDs, so no entities to expand or fetch, and
 * nesting is a list and not the call stack. Pure.
 */

export interface XmlElement {
  /** With its prefix as Word writes it: "w:p". */
  tag: string;
  attrs: Record<string, string>;
  children: (XmlElement | string)[];
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, name: string) => {
    if (name[0] !== '#') return NAMED[name] ?? all;
    const code = /^#x/i.test(name)
      ? parseInt(name.slice(2), 16)
      : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

const MARKUP =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The root element. Throws on what is not well-formed enough to read. */
export function readXml(xml: string): XmlElement {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('A DTD is not allowed here.');
  const top: XmlElement = { tag: '', attrs: {}, children: [] };
  const open = [top];
  let at = 0;
  const addText = (s: string) => {
    if (s) open.at(-1)!.children.push(s);
  };
  for (const m of xml.matchAll(MARKUP)) {
    addText(decode(xml.slice(at, m.index)));
    at = m.index + m[0].length;
    const [, cdata, closing, tag, attrs, empty] = m;
    if (cdata !== undefined) addText(cdata);
    if (!tag) continue;
    if (closing) {
      if (open.length === 1 || open.pop()!.tag !== tag)
        throw new Error(`Unexpected </${tag}>.`);
      continue;
    }
    const el: XmlElement = { tag, attrs: {}, children: [] };
    for (const [, name, a, b] of attrs.matchAll(ATTRIBUTE))
      el.attrs[name] = decode(a ?? b);
    open.at(-1)!.children.push(el);
    if (!empty) open.push(el);
  }
  const root = top.children.find((c) => typeof c !== 'string');
  if (open.length > 1 || !root) throw new Error('The XML is cut short.');
  return root as XmlElement;
}

export const elementsOf = (el: XmlElement): XmlElement[] =>
  el.children.filter((c) => typeof c !== 'string');

export const child = (el: XmlElement | undefined, tag: string) =>
  el && elementsOf(el).find((c) => c.tag === tag);

/** All the text in it. */
export const textIn = (el: XmlElement): string =>
  el.children.map((c) => (typeof c === 'string' ? c : textIn(c))).join('');
