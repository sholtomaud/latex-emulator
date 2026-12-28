import type { Node } from '../../latex/ast/nodes.ts';
import {
  authorColumns,
  runningHeads,
  takeThanks,
} from '../../latex/classes/ieeetran.ts';
import { h } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';
import type { PageText } from '../page-text.ts';

type Inline = (nodes: Node[]) => HChild[];

/**
 * IEEEtran.cls \@maketitle: the title in \Huge, then the authors, in a line
 * or, for a conference, in columns. What \thanks says goes with the notes at
 * the end (ADR 0003), without a mark.
 */
export function ieeeTitle(
  title: Node[],
  author: Node[],
  conference: boolean,
  inline: Inline
): { header: HElement; notes: HElement[] } {
  const t = takeThanks(title);
  const a = takeThanks(author);
  const columns = conference ? authorColumns(a.rest) : [];
  const authors = columns.some((c) => c.length)
    ? h(
        'div',
        { class: 'ieee-columns' },
        columns.map((column) =>
          h(
            'div',
            { class: 'author' },
            column.map(({ kind, children }) =>
              h('p', { class: `ieee-${kind}` }, inline(children))
            )
          )
        )
      )
    : h(
        'div',
        { class: 'fm-line ieee-authors' },
        inline(
          a.rest.map((n) =>
            n.kind === 'command' && n.name === 'and'
              ? { kind: 'text', value: ', ', range: n.range }
              : n
          )
        )
      );
  return {
    header: h('header', { class: 'maketitle' }, [
      h('div', { class: 'fm-line ieee-title' }, inline(t.rest)),
      authors,
    ]),
    notes: [...t.notes, ...a.notes].map((n) =>
      h('p', { class: 'thanks' }, inline(n))
    ),
  };
}

/** \IEEEauthorrefmark: \thanks's symbols (\@fnsymbol), then numbers. */
export const authorMark = (n: string): string =>
  ['∗', '†', '‡', '§', '¶', '‖', '∗∗', '††', '‡‡'][Number(n) - 1] ?? n;

/** \ps@headings and \ps@IEEEtitlepagestyle: none for a conference. */
export function ieeeHeads(nodes: Node[], options: string[]): PageText[] {
  if (options.includes('conference')) return [];
  const { left, right } = runningHeads(nodes);
  const twoside = options.includes('twoside');
  const type = { size: 'scriptsize', baseline: 'head' } as const;
  const out: PageText[] = [
    { ...type, on: 'first', slot: 'top-left', text: left },
    { ...type, on: 'first', slot: 'top-right', folio: true },
  ];
  // One-sided, every page has the first mark.
  if (!twoside)
    return out.concat(out.map((t): PageText => ({ ...t, on: 'all' })));
  return [
    ...out,
    { ...type, on: 'right', slot: 'top-left', text: right },
    { ...type, on: 'right', slot: 'top-right', folio: true },
    { ...type, on: 'left', slot: 'top-left', folio: true },
    { ...type, on: 'left', slot: 'top-right', text: left },
  ];
}
