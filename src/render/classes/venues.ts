import type { Node } from '../../latex/ast/nodes.ts';
import { splitAt } from '../../latex/classes/llncs.ts';
import { takeThanks } from '../../latex/classes/ieeetran.ts';
import { h } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';

/** \And and \and separate authors, and \AND starts a new row of them. */
export function authorRows(author: Node[]): Node[][][] {
  return splitAt(author, 'AND').map((row) =>
    splitAt(row, 'And').flatMap((part) => splitAt(part, 'and'))
  );
}

/** acl.sty's title page: a box above both columns (ADR 0080). */
export function aclTitle(
  title: Node[],
  author: Node[],
  anonymous: boolean,
  inline: (nodes: Node[]) => HChild[]
): { header: HElement; notes: HElement[] } {
  const t = takeThanks(title);
  const a = takeThanks(author);
  const authors = anonymous
    ? [h('p', { class: 'venue-name' }, ['Anonymous ACL submission'])]
    : authorRows(a.rest).map((row) =>
        h(
          'div',
          { class: 'venue-row' },
          row.map((one) =>
            h(
              'div',
              { class: 'author' },
              splitAt(one, '\\').map((l, i) =>
                h('p', { class: i ? 'venue-line' : 'venue-name' }, inline(l))
              )
            )
          )
        )
      );
  return {
    header: h('header', { class: 'maketitle' }, [
      h('div', { class: 'fm-line venue-title' }, inline(t.rest)),
      ...authors,
    ]),
    notes: (anonymous ? [] : [...t.notes, ...a.notes]).map((n) =>
      h('p', { class: 'thanks' }, inline(n))
    ),
  };
}
