import type { Node } from '../../latex/ast/nodes.ts';
import { splitAt } from '../../latex/classes/llncs.ts';
import { affiliationNumbers } from '../../latex/classes/icml.ts';
import type { IcmlFront } from '../../latex/classes/icml.ts';
import { icmlFront } from '../../latex/classes/icml.ts';
import { plainText } from '../../latex/document/structure.ts';
import type { VenueStyle } from '../../latex/classes/venues.ts';
import { isAnonymous } from '../../latex/classes/venues.ts';
import type { PageText } from '../page-text.ts';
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

type Inline = (nodes: Node[]) => HChild[];

const mark = (children: HChild[]) => h('sup', { class: 'icml-mark' }, children);

/** ICML's title page (ADR 0081): the title between rules, and the names. */
export function icmlTitle(
  front: IcmlFront,
  anonymous: boolean,
  inline: Inline
): HElement {
  const numbers = affiliationNumbers(front);
  const marks = (keys: string[]) => {
    const symbols = keys.filter((k) => front.symbols.has(k));
    const rest = keys.filter((k) => !front.symbols.has(k));
    return mark([
      ...symbols.flatMap((k) => inline(front.symbols.get(k)!)),
      rest.map((k) => numbers.get(k)).join(' '),
    ]);
  };
  const title = front.title?.args[0]?.children ?? [];
  const authors = anonymous
    ? [h('span', { class: 'author' }, ['Anonymous Authors', mark(['1'])])]
    : front.authors.map((a) =>
        h('span', { class: 'author' }, [
          ...inline(a.name),
          ...(a.keys.length ? [marks(a.keys)] : []),
        ])
      );
  return h('header', { class: 'maketitle' }, [
    h('div', { class: 'fm-line venue-title' }, inline(title)),
    h('div', { class: 'icml-authors' }, authors),
  ]);
}

/** \printAffiliationsAndNotice: at the foot of the first column. */
export function icmlNotes(
  front: IcmlFront,
  style: VenueStyle,
  extra: Node[],
  inline: Inline
): HElement[] {
  const year = Number(style.package.slice(4));
  if (isAnonymous(style))
    return [
      h('p', { class: 'thanks' }, [
        mark(['1']),
        'Anonymous Institution. Correspondence to: Anonymous Author.',
      ]),
      h('p', { class: 'thanks icml-notice' }, [
        'Preliminary work. Under review by the International Conference on Machine Learning (ICML). Do not distribute.',
      ]),
    ];
  const equal = extra.some(
    (n) => n.kind === 'command' && n.name === 'icmlEqualContribution'
  );
  const texts = new Map(front.affiliations.map((a) => [a.key, a.text]));
  const people = front.corresponding.flatMap((c, i) => [
    i ? ', ' : ' Correspondence to: ',
    ...inline(c.name),
    ' <',
    ...inline(c.email),
    '>',
  ]);
  return [
    h('p', { class: 'thanks' }, [
      ...(equal ? [mark(['*']), 'Equal contribution '] : []),
      ...inline(extra),
      ...[...affiliationNumbers(front)].flatMap(([key, n], i) => [
        ...(i ? [' '] : []),
        mark([`${n}`]),
        ...(texts.has(key) ? inline(texts.get(key)!) : ['??']),
      ]),
      '.',
      ...people,
      ...(people.length ? ['.'] : []),
    ]),
    // The 42nd was in 2025. The style adds the city and PMLR's volume.
    h('p', { class: 'thanks icml-notice' }, [
      h('span', { class: 'it' }, [
        `Proceedings of the ${ordinal(year - 1983)} International Conference on Machine Learning`,
      ]),
      `, PMLR, ${year}. Copyright ${year} by the author(s).`,
    ]),
  ];
}

const ordinal = (n: number) =>
  `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** "The title of the paper as running head on each page except the first". */
export function icmlHeads(nodes: Node[], width: number): PageText[] {
  const front = icmlFront(nodes);
  const text = plainText(front.running ?? front.title?.args[0]?.children ?? [])
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return [];
  return [
    {
      on: 'all',
      slot: 'top-center',
      text,
      width,
      size: 'small',
      baseline: 'head',
      bold: true,
      rule: true,
    },
  ];
}
