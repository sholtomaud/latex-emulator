import type { Node } from '../../latex/ast/nodes.ts';
import { authorSeparator, llncsFront } from '../../latex/classes/llncs.ts';
import { HEADLINE_INDENT } from '../../latex/classes/llncs.ts';
import { plainText } from '../../latex/document/structure.ts';
import { h } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';
import type { PageText } from '../page-text.ts';

/** llncs.cls \@maketitle: title, authors, then \institutename in \small. */
export function llncsTitle(
  nodes: Node[],
  inline: (nodes: Node[]) => HChild[]
): HElement {
  const f = llncsFront(nodes);
  const blocks: HElement[] = [
    h('div', { class: 'fm-line llncs-title' }, inline(f.title)),
  ];
  if (f.subtitle)
    blocks.push(
      h('div', { class: 'fm-line llncs-subtitle' }, inline(f.subtitle))
    );
  blocks.push(
    h(
      'div',
      { class: 'fm-line llncs-authors' },
      f.authors.flatMap((a, i) => [
        ...(i ? [authorSeparator(i, f.authors.length)] : []),
        h('span', { class: 'author' }, inline(a)),
      ])
    )
  );
  // \institutename numbers them when there are several.
  const several = f.institutes.length > 1;
  if (f.institutes.length)
    blocks.push(
      h(
        'div',
        { class: 'llncs-institutes' },
        f.institutes.map((x, i) =>
          h('p', {}, [
            ...(several
              ? [h('sup', { class: 'inst-number' }, [String(i + 1)])]
              : []),
            ...inline(x),
          ])
        )
      )
    );
  return h('header', { class: 'maketitle' }, blocks);
}

/**
 * \ps@headings, with the runningheads option: the page number and the
 * authors on left pages, the title and the page number on right ones, and
 * nothing on the first (\thispagestyle{empty}).
 */
export function llncsHeads(nodes: Node[], width: number): PageText[] {
  const f = llncsFront(nodes);
  const text = (n: Node[]) =>
    plainText(
      n.filter(
        (c) =>
          !(
            c.kind === 'command' &&
            ['inst', 'orcidID', 'thanks', 'fnmsep'].includes(c.name)
          )
      )
    )
      .replace(/\s+/g, ' ')
      .trim();
  const authors = f.runningAuthors
    ? text(f.runningAuthors)
    : f.authors
        .map(
          (a, i) => (i ? authorSeparator(i, f.authors.length) : '') + text(a)
        )
        .join('');
  const head = {
    size: 'small',
    baseline: 'head',
  } as const;
  const rest = width - HEADLINE_INDENT;
  return [
    { on: 'left', slot: 'top-left', folio: true, width: HEADLINE_INDENT },
    {
      on: 'left',
      slot: 'top-right',
      text: authors,
      width: rest,
      align: 'left',
    },
    {
      on: 'right',
      slot: 'top-left',
      text: text(f.runningTitle),
      width: rest,
      align: 'right',
    },
    {
      on: 'right',
      slot: 'top-right',
      folio: true,
      width: HEADLINE_INDENT,
      align: 'right',
    },
  ].map((t) => ({ ...head, ...t }) as PageText);
}
