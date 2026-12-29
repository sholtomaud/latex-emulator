import type { Node } from '../../latex/ast/nodes.ts';
import { noteMark, revtexFront } from '../../latex/classes/revtex.ts';
import type {
  Named,
  RevtexFront,
  RevtexOptions,
} from '../../latex/classes/revtex.ts';
import { plainText } from '../../latex/document/structure.ts';
import { h } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';
import type { PageText } from '../page-text.ts';

export interface RevtexRender {
  inline(nodes: Node[]): HChild[];
  blocks(nodes: Node[]): HElement[];
}

const line = (cls: string, children: HChild[]) =>
  h('div', { class: `fm-line ${cls}` }, children);

/** "A", "A and B", or "A, B, and C": what goes before each name. */
const before = (i: number, n: number) =>
  i === 0 ? '' : i < n - 1 ? ' ' : ' and ';

/**
 * revtex4-2.cls \maketitle: the title, the authors with their affiliations,
 * the dates and the abstract, as wide as the page. The notes about authors go
 * at the end with the others (ADR 0003).
 */
export function revtexTitle(
  nodes: Node[],
  options: RevtexOptions,
  render: RevtexRender
): { header: HElement; notes: HElement[] } {
  const front = revtexFront(nodes);
  const { inline } = render;
  const notes: HElement[] = [];
  const marks = (numbers: number[], { notes: own }: Named): HChild[] => {
    const all: HChild[][] = numbers.map((n) => [String(n)]);
    if (own.length) {
      const mark = noteMark(notes.length + 1);
      all.push([mark]);
      notes.push(
        h('p', { class: 'thanks' }, [
          h('sup', {}, [mark]),
          ' ',
          ...own.flatMap((n, i) => [
            ...(i ? ['; '] : []),
            ...inline(n.before),
            // "Contact author: " keeps its space.
            ...(n.before.at(-1)?.kind === 'space' ? [' '] : []),
            ...inline(n.text),
          ]),
        ])
      );
    }
    return all.length
      ? [
          h(
            'sup',
            {},
            all.flatMap((m, i) => (i ? [',\u202f', ...m] : m))
          ),
        ]
      : [];
  };
  const authors = (list: { named: Named; numbers: number[] }[]) =>
    line(
      'revtex-authors',
      list.flatMap(({ named, numbers }, i) => [
        before(i, list.length),
        ...inline(named.text),
        // The comma goes under the marks.
        ...(list.length > 2 && i < list.length - 1 ? [','] : []),
        ...marks(numbers, named),
      ])
    );
  const collaborations = (list: Named[]) =>
    list.map((c) =>
      line('revtex-collaboration', [
        '(',
        ...inline(c.text),
        ')',
        ...marks([], c),
      ])
    );
  const names = options.superscript
    ? numbered(front, authors, marks, inline, collaborations)
    : front.groups.flatMap((g) => [
        ...(g.authors.length
          ? [authors(g.authors.map((named) => ({ named, numbers: [] })))]
          : []),
        ...lines(g.affiliations, options.runin).map((l) =>
          line(
            'revtex-affiliation',
            l.flatMap((a, i) => [
              ...(i ? [' '] : []),
              ...inline(a.text),
              ...marks([], a),
              ...(a === g.affiliations.at(-1) ? [] : [' and']),
            ])
          )
        ),
        ...collaborations(g.collaborations),
      ]);
  const small = (word: string, nodes: Node[] | null, shown: boolean) =>
    shown && nodes
      ? [h('p', { class: 'noindent' }, [word, ...inline(nodes)])]
      : [];
  const { abstract, dates } = front;
  return {
    header: h('header', { class: 'maketitle' }, [
      line('revtex-title', inline(front.title)),
      ...names,
      ...(dates.length
        ? [
            line('revtex-dates', [
              '(',
              ...dates.flatMap(({ word, text }, i) => [
                ...(i ? ['; '] : []),
                ...(typeof word === 'string' ? [word] : inline(word)),
                ...inline(text),
              ]),
              ')',
            ]),
          ]
        : []),
      ...(abstract
        ? [
            h('div', { class: 'abstract' }, [
              ...(options.preprint
                ? [h('div', { class: 'abstract-title' }, ['Abstract'])]
                : []),
              ...render.blocks(abstract),
              ...small('PACS numbers: ', front.pacs, options.pacs),
              ...small('Keywords: ', front.keywords, options.keywords),
            ]),
          ]
        : []),
    ]),
    notes,
  };
}

/** Each affiliation on a line, or all of a group's on one. */
const lines = (affiliations: Named[], runin: boolean): Named[][] =>
  runin && affiliations.length ? [affiliations] : affiliations.map((a) => [a]);

/** superscriptaddress: all the authors, then each affiliation once. */
function numbered(
  front: RevtexFront,
  authors: (list: { named: Named; numbers: number[] }[]) => HElement,
  marks: (numbers: number[], named: Named) => HChild[],
  inline: (nodes: Node[]) => HChild[],
  collaborations: (list: Named[]) => HElement[]
): HElement[] {
  const order: { key: string; named: Named }[] = [];
  const list = front.groups.flatMap((g) => {
    const numbers = g.affiliations.map((named) => {
      const key = plainText(named.text).replace(/\s+/g, ' ').trim();
      let at = order.findIndex((o) => o.key === key);
      if (at === -1) at = order.push({ key, named }) - 1;
      return at + 1;
    });
    return g.authors.map((named) => ({ named, numbers }));
  });
  return [
    ...(list.length ? [authors(list)] : []),
    ...collaborations(front.groups.flatMap((g) => g.collaborations)),
    ...order.map(({ named }, i) =>
      line('revtex-affiliation', [
        h('sup', {}, [String(i + 1)]),
        ...inline(named.text),
        ...marks([], named),
      ])
    ),
  ];
}

/** ps@article and ps@titlepage: the page number at the top right, not on page 1. */
export function revtexHeads(nodes: Node[], options: RevtexOptions): PageText[] {
  const { preprints } = revtexFront(nodes);
  return [
    ...(options.preprint
      ? []
      : [
          {
            on: 'all' as const,
            slot: 'top-right' as const,
            folio: true,
            size: 'normalsize' as const,
            baseline: 'head' as const,
          },
        ]),
    ...(options.preprintNumbers && preprints.length
      ? [
          {
            on: 'first' as const,
            slot: 'top-right' as const,
            text: preprints.map((p) => plainText(p).trim()).join(', '),
            size: 'normalsize' as const,
            baseline: 'head' as const,
          },
        ]
      : []),
  ];
}
