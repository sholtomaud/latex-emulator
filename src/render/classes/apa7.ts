import type { Node } from '../../latex/ast/nodes.ts';
import { apaFront, markText } from '../../latex/classes/apa7.ts';
import type { ApaOptions } from '../../latex/classes/apa7.ts';
import { plainText } from '../../latex/document/structure.ts';
import { h } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';
import type { PageText } from '../page-text.ts';

export interface ApaRender {
  inline(nodes: Node[]): HChild[];
  /** The first paragraph is indented after 'par', not after 'block'. */
  blocks(nodes: Node[], after: 'par' | 'block'): HElement[];
}

const line = (cls: string, children: HChild[]) =>
  h('div', { class: `fm-line ${cls}` }, children);
const newPage = () => h('div', { class: 'pagebreak' });

/** \displayauthors: "A", "A and B", "A, B, and C". */
const before = (i: number, n: number) =>
  i === 0 ? '' : i < n - 1 ? ', ' : n > 2 ? ', and ' : ' and ';

/**
 * apa7.cls \maketitle: the title page, with the author note at its foot, the
 * abstract's page, and the title again over the text.
 */
export function apaTitle(
  nodes: Node[],
  options: ApaOptions,
  { inline, blocks }: ApaRender
): HElement[] {
  const front = apaFront(nodes);
  const { authors, affiliations, abstract, authorNote } = front;
  const numbered = authors.some((a) => a.marks);
  const names = options.mask
    ? []
    : [
        line(
          'apa-authors',
          authors.flatMap(({ name, marks }, i) => [
            before(i, authors.length),
            ...inline(name),
            ...(marks ? [h('sup', {}, [markText(marks)])] : []),
          ])
        ),
        ...affiliations.map((a, i) =>
          line('apa-affiliation', [
            ...(numbered ? [h('sup', {}, [String(i + 1)])] : []),
            ...inline(a),
          ])
        ),
      ];
  return [
    h('header', { class: 'maketitle apa-page' }, [
      line('apa-title', inline(front.title)),
      ...names,
      ...(options.student
        ? front.course.map((c) => line('apa-course', inline(c)))
        : []),
      ...(front.note && !options.mask
        ? [line('apa-note', inline(front.note))]
        : []),
      ...(authorNote && !options.mask
        ? [
            h('div', { class: 'apa-author-note' }, [
              line('apa-heading', ['Author Note']),
              ...blocks(authorNote, 'par'),
            ]),
          ]
        : []),
    ]),
    newPage(),
    ...(abstract
      ? [
          h('div', { class: 'abstract' }, [
            line('apa-heading', ['Abstract']),
            ...blocks(abstract, 'block'),
            ...(front.keywords
              ? [
                  h('p', {}, [
                    h('span', { class: 'it' }, ['Keywords:']),
                    ' ',
                    ...inline(front.keywords),
                  ]),
                ]
              : []),
          ]),
          newPage(),
        ]
      : []),
    ...(options.repeatTitle
      ? [h('h2', { class: 'section' }, inline(front.title))]
      : []),
  ];
}

/** The short title in capitals, and the page number, on every page. */
export function apaHeads(nodes: Node[], options: ApaOptions): PageText[] {
  const { shortTitle } = apaFront(nodes);
  const text = shortTitle
    ? plainText(shortTitle).replace(/\s+/g, ' ').trim().toUpperCase()
    : options.student
      ? ''
      : 'INSERT SHORTTITLE COMMAND IN PREAMBLE';
  return (['all', 'first'] as const).flatMap((on): PageText[] => {
    const head = { on, size: 'normalsize', baseline: 'head' } as const;
    return [
      ...(text ? [{ ...head, slot: 'top-left' as const, text }] : []),
      { ...head, slot: 'top-right', folio: true },
    ];
  });
}
