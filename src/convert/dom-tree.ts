import type { HtmlNode } from './html.ts';

/**
 * Pasted HTML as a plain tree for html.ts (ADR 0030). DOMParser builds a
 * detached, inert document: its scripts don't run and its images don't
 * load, and nothing from it is ever inserted into the page (AGENTS §9).
 */
export function htmlTree(html: string): HtmlNode {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return copy(doc.body) ?? { type: 'text', value: '' };
}

function copy(n: Node): HtmlNode | null {
  if (n.nodeType === Node.TEXT_NODE)
    return { type: 'text', value: n.nodeValue ?? '' };
  if (n.nodeType !== Node.ELEMENT_NODE) return null;
  const e = n as Element;
  const attrs: Record<string, string> = {};
  for (const a of Array.from(e.attributes)) attrs[a.name] = a.value;
  return {
    type: 'element',
    tag: e.nodeName.toLowerCase(),
    attrs,
    children: Array.from(e.childNodes)
      .map(copy)
      .filter((c): c is HtmlNode => c !== null),
  };
}
