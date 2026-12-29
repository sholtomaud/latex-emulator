import type { Range } from '../latex/source.ts';
import type { Run } from './sources.ts';

/**
 * A minimal, pure description of the DOM the renderer wants. Keeping the
 * renderer DOM-free lets it run (and be unit-tested) under Node; `to-dom.ts`
 * turns it into real elements with createElement/textContent/setAttribute only.
 */
export interface HElement {
  tag: string;
  attrs: Record<string, string>;
  children: HChild[];
  /** The source this drew, as a whole (ADR 0043; only when asked for). */
  range?: Range;
  /** For '#text', text with its source: the runs that map it (sources.ts). */
  runs?: Run[];
}

export type HChild = HElement | string;

export function h(
  tag: string,
  attrs: Record<string, string> = {},
  children: HChild[] = []
): HElement {
  return { tag, attrs, children };
}

/** The text in it, without its elements. */
export const textContent = (node: HChild): string =>
  typeof node === 'string' ? node : node.children.map(textContent).join('');

const VOID = new Set(['br', 'hr', 'col', 'wbr', 'img']);

const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** HTML serialisation, for tests and debugging only (never fed to innerHTML). */
export function serialize(node: HChild): string {
  if (typeof node === 'string') return escape(node);
  if (node.tag === '#text') return node.children.map(serialize).join('');
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escape(v)}"`)
    .join('');
  if (VOID.has(node.tag)) return `<${node.tag}${attrs}>`;
  return `<${node.tag}${attrs}>${node.children.map(serialize).join('')}</${node.tag}>`;
}
