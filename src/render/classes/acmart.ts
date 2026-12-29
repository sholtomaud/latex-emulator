import type { Node } from '../../latex/ast/nodes.ts';
import {
  acmFront,
  acmIssue,
  andify,
  authorGroups,
  copyrightOwner,
  lineText,
  permission,
} from '../../latex/classes/acmart.ts';
import type {
  AcmAuthor,
  AcmFront,
  AcmIssue,
  AcmOptions,
  Affiliation,
} from '../../latex/classes/acmart.ts';
import { h, textContent } from '../hnode.ts';
import type { HChild, HElement } from '../hnode.ts';
import type { PageText } from '../page-text.ts';
import { typesetText } from '../typeset-text.ts';
import { authorMark } from './ieeetran.ts';

export interface AcmRender {
  inline(nodes: Node[]): HChild[];
  blocks(nodes: Node[]): HElement[];
  /** The body of a figure, whose \caption counts as one. */
  figure(nodes: Node[]): HElement[];
}

const line = (cls: string, children: HChild[]) =>
  h('div', { class: `fm-line ${cls}` }, children);
const joined = (parts: HChild[][], sep: (i: number) => string): HChild[] =>
  parts.flatMap((p, i) => {
    const s = sep(i);
    return s ? [s, ...p] : p;
  });
/** Has a letter that goes below the line, which the next box starts under. */
const deep = (children: HChild[]) =>
  /[gjpqyQJ,;()]/.test(textContent(h('p', {}, children)));

/** \maketitle: the title, the authors, the abstract, and what comes after. */
export function acmTitle(
  nodes: Node[],
  options: AcmOptions,
  today: Date,
  render: AcmRender
): { blocks: HElement[]; notes: HElement[] } {
  const front = acmFront(nodes);
  const { format, flags } = options;
  const issue = acmIssue(front, format, today);
  const conference = format === 'sigconf';
  const anonymous = flags.has('anonymous');
  const notes: HElement[] = [];
  let count = 0;
  const mark = (n: number) => h('sup', {}, [authorMark(String(n))]);
  const note = (text: Node[]): HElement => {
    notes.push(
      h('p', { class: 'thanks' }, [mark(++count), ...render.inline(text)])
    );
    return mark(count);
  };

  const { subtitle } = front;
  const title = [
    ...render.inline(front.title),
    ...front.titleNotes.map((n) => note(anonymous ? [] : n)),
  ];
  const below = subtitle ? render.inline(subtitle) : title;
  const groups = anonymous ? [] : authorGroups(front.authors);
  const nameOf = (a: AcmAuthor): HChild[] => [
    ...render.inline(a.name),
    ...a.notes.map((n) => (typeof n === 'number' ? mark(n) : note(n))),
  ];
  const header = h('header', { class: 'maketitle' }, [
    line('acm-title', title),
    ...(subtitle ? [line('acm-subtitle', below)] : []),
    h(
      'div',
      {
        class: `acm-authors${deep(below) ? '' : ' level'}${conference ? ` groups-${Math.min(groups.length, 5)}` : ''}`,
      },
      anonymous
        ? [
            line(
              conference ? 'acm-name' : 'acm-author',
              conference
                ? ['Anonymous Author(s)']
                : [name([['Anonymous Author(s)']])]
            ),
          ]
        : groups.map((g) =>
            conference
              ? h('div', { class: 'acm-box' }, box(g, nameOf, render))
              : line('acm-author', authorLine(g, nameOf, render))
          )
    ),
    ...front.teasers.map((t) =>
      h('div', { class: 'float figure teaser' }, render.figure(t))
    ),
  ]);

  const blocks: HElement[] = [];
  /** \@specialsection: a heading, or words run into small type. */
  const special = (heading: string, content: HElement[]) =>
    conference
      ? blocks.push(h('h2', { class: 'section' }, [heading]), ...content)
      : blocks.push(
          ...content.map((p) => ({
            ...p,
            attrs: { class: 'acm-topmatter' },
            children: [`${heading}: `, ...p.children],
          }))
        );
  if (front.abstract) {
    const body = render.blocks(front.abstract);
    if (conference) special('Abstract', body);
    else blocks.push(h('div', { class: 'abstract' }, body));
  }
  const plain = (children: HChild[]) => [
    h('p', { class: 'noindent' }, children),
  ];
  if (front.concepts.length && front.topmatter.printccs !== 'false')
    special('CCS Concepts', plain(concepts(front)));
  const keywords = render.inline(front.keywords);
  if (keywords.length)
    special(
      conference ? 'Keywords' : 'Additional Key Words and Phrases',
      plain(keywords)
    );
  const printref = front.topmatter.printacmref ?? !flags.has('nonacm');
  if (String(printref) === 'true')
    blocks.push(
      h('p', { class: 'acm-topmatter' }, [
        h('span', { class: 'bf' }, ['ACM Reference Format:']),
      ]),
      h(
        'p',
        { class: 'acm-reference' },
        reference(front, issue, options, render)
      )
    );
  const last = blocks.at(-1) ?? header;
  last.attrs.class = `${last.attrs.class ?? ''} acm-last`.trim();

  if (!anonymous) {
    notes.push(
      ...front.thanks.map((t) => h('p', { class: 'thanks' }, render.inline(t)))
    );
    if (!conference && front.authors.length)
      notes.push(
        h(
          'p',
          { class: 'thanks' },
          front.addresses
            ? render.inline(front.addresses)
            : addresses(front, groups, render)
        )
      );
  }
  if (!flags.has('nonacm'))
    notes.push(...rights(issue, options).map((t) => h('p', {}, [t])));
  return { blocks: [header, ...blocks], notes };
}

const name = (names: HChild[][]) =>
  h(
    'span',
    { class: 'acm-name uppercase' },
    joined(names, (i) => andify(i, names.length))
  );

/** A journal's line: ADA LOVELACE, University of the Bay, Australia. */
function authorLine(
  group: AcmAuthor[],
  nameOf: (a: AcmAuthor) => HChild[],
  render: AcmRender
): HChild[] {
  const where = affiliations(group).map((a) =>
    joined(
      [a.institution, a.country].filter((n) => n.length).map(render.inline),
      (i) => (i ? ', ' : '')
    )
  );
  const names = name(group.map(nameOf));
  if (!where.length) return [names];
  names.children.push(',');
  return [names, ' ', ...joined(where, (i) => andify(i, where.length))];
}

const affiliations = (group: AcmAuthor[]): Affiliation[] =>
  group.flatMap((a) =>
    a.after.flatMap((x) => (x.kind === 'affiliation' ? [x.of] : []))
  );

/** A conference's: the names, then each e-mail and affiliation in a line. */
function box(
  group: AcmAuthor[],
  nameOf: (a: AcmAuthor) => HChild[],
  render: AcmRender
): HElement[] {
  return [
    ...group.map((a) => line('acm-name', nameOf(a))),
    ...group.flatMap((a) =>
      a.after.flatMap((x) =>
        (x.kind === 'email'
          ? [render.inline(x.children)]
          : [
              ...[x.of.position, x.of.department, x.of.institution].map(
                render.inline
              ),
              joined(
                [x.of.city, x.of.state, x.of.country]
                  .filter((n) => n.length)
                  .map(render.inline),
                (i) => (i ? ', ' : '')
              ),
            ]
        )
          .filter((l) => l.length)
          .map((l) => line('acm-affiliation', l))
      )
    ),
  ];
}

/** \ccsdesc: • **General** → **Most**; *some*; less relevant. */
function concepts(front: AcmFront): HChild[] {
  const all = front.concepts;
  return all.flatMap(({ general, specific }, i) => [
    h('span', { class: 'acm-bullet' }, ['• ']),
    h('span', { class: 'bf' }, [general]),
    ...(specific.length
      ? [' ', h('span', { class: 'acm-arrow' }, ['→']), ' ']
      : [i === all.length - 1 ? '.' : '; ']),
    ...specific.flatMap(({ name, weight }, j) => [
      weight > 299
        ? h('span', { class: weight > 499 ? 'bf' : 'it' }, [name])
        : name,
      i === all.length - 1 && j === specific.length - 1 ? '.' : '; ',
    ]),
  ]);
}

/** \@mkbibcitation. How many pages there are, only the PDF knows. */
function reference(
  front: AcmFront,
  issue: AcmIssue,
  { flags }: AcmOptions,
  render: AcmRender
): HChild[] {
  const names = flags.has('anonymous')
    ? [['Anonymous Author(s)']]
    : front.authors.map((a) => render.inline(a.name));
  const article = issue.article ? `, Article ${issue.article}` : '';
  const title = [
    ...render.inline(front.title),
    ...(front.subtitle ? [': ', ...render.inline(front.subtitle)] : []),
  ];
  const it = (s: string) => h('span', { class: 'it' }, [s]);
  return [
    ...joined(names, (i) => andify(i, names.length)),
    `. ${issue.year}. `,
    ...title,
    '. ',
    ...(flags.has('nonacm')
      ? []
      : issue.conference
        ? [
            'In ',
            it(typesetText(`${issue.booktitle}.`)),
            ` ACM, New York, NY, USA${article}, ?? pages.`,
          ]
        : [
            it(issue.journal),
            ` ${issue.volume}, ${issue.number}${article} (${issue.date}), ?? pages.`,
          ]),
    ...(issue.doi ? [' ', `https://doi.org/${issue.doi}`] : []),
  ];
}

/** \@mkauthorsaddresses */
function addresses(
  front: AcmFront,
  groups: AcmAuthor[][],
  render: AcmRender
): HChild[] {
  const each = front.authors.map((a) =>
    joined(
      [
        a.name,
        ...a.after.flatMap((x) =>
          x.kind === 'email'
            ? [x.children]
            : [
                x.of.department,
                x.of.institution,
                x.of.city,
                x.of.state,
                x.of.country,
              ].filter((n) => n.length)
        ),
      ].map(render.inline),
      (i) => (i ? ', ' : '')
    )
  );
  return [
    `${each.length > 1 ? 'Authors’' : 'Author’s'} ${groups.length > 1 ? 'addresses' : 'address'}: `,
    ...joined(each, (i) => (i ? '; ' : '')),
    '.',
  ];
}

/** The permission block, one string for each of its lines. */
function rights(issue: AcmIssue, { format, flags }: AcmOptions): string[] {
  const { conference: c } = issue;
  const says = flags.has('authorversion') ? '' : permission(issue.copyright);
  const owner = copyrightOwner(issue.copyright);
  const lines = [
    ...(says ? [says] : []),
    ...(c && format !== 'manuscript'
      ? [`${c.short}, ${c.date}, ${c.venue}`]
      : []),
    ...(owner ? [`© ${issue.copyrightYear} ${owner}`] : []),
  ];
  const doi = issue.doi && `https://doi.org/${issue.doi}`;
  if (format === 'manuscript') lines.push('Manuscript submitted to ACM');
  else if (flags.has('authorversion'))
    lines.push(
      `This is the author’s version of the work. It is posted here for your personal use. Not for redistribution. The definitive Version of Record was published in ${c ? issue.booktitle : issue.journal}${doi && `, ${doi}`}.`
    );
  else
    lines.push(
      ...(c
        ? issue.isbn
          ? [`ACM ISBN ${issue.isbn}`]
          : []
        : [
            `ACM ${issue.issn}/${issue.year}/${issue.month}-ART${issue.article}`,
          ]),
      ...(doi ? [doi] : [])
    );
  // With nobody's copyright, the year begins the line after.
  if (!owner) {
    const at = (says ? 1 : 0) + (c && format !== 'manuscript' ? 1 : 0);
    lines[at] = `${issue.copyrightYear}. ${lines[at] ?? ''}`.trim();
  }
  return lines.map((l) => typesetText(l));
}

/** \shortauthors: what the document says, or everybody. */
function shortAuthors(front: AcmFront, anonymous: boolean): string {
  if (anonymous)
    return `Anon.${front.values.acmSubmissionID ? ` Submission Id: ${front.values.acmSubmissionID}` : ''}`;
  if (front.shortAuthors) return lineText(front.shortAuthors);
  const names = front.authors.map((a) => lineText(a.short ?? a.name));
  return names.map((n, i) => andify(i, names.length) + n).join('');
}

/** fancyhdr's standardpagestyle and firstpagestyle. */
export const acmHeads = (
  nodes: Node[],
  options: AcmOptions,
  today: Date
): PageText[] =>
  heads(nodes, options, today).map((t) =>
    t.text ? { ...t, text: typesetText(t.text) } : t
  );

function heads(
  nodes: Node[],
  { format, flags }: AcmOptions,
  today: Date
): PageText[] {
  const front = acmFront(nodes);
  const issue = acmIssue(front, format, today);
  const title = lineText(front.shortTitle);
  const authors = shortAuthors(front, flags.has('anonymous'));
  const acm = !flags.has('nonacm');
  const small = { size: 'footnotesize' } as const;
  if (format === 'manuscript') {
    const head = { size: 'normalsize', baseline: 'head' } as const;
    const foot = { ...small, baseline: 'foot' } as const;
    const text = 'Manuscript submitted to ACM';
    return [
      { ...head, on: 'left', slot: 'top-left', folio: true },
      { ...head, on: 'left', slot: 'top-right', text: authors },
      { ...head, on: 'right', slot: 'top-left', text: title },
      { ...head, on: 'right', slot: 'top-right', folio: true },
      {
        size: 'small',
        baseline: 'foot',
        on: 'first',
        slot: 'bottom-right',
        folio: true,
      },
      ...(acm
        ? ([
            { ...foot, on: 'first', slot: 'bottom-left', text },
            { ...foot, on: 'left', slot: 'bottom-left', text },
            { ...foot, on: 'right', slot: 'bottom-right', text },
          ] as const)
        : []),
    ];
  }
  const head = { ...small, baseline: 'head', sans: true } as const;
  if (format === 'sigconf') {
    const c = issue.conference!;
    const where = acm ? `${c.short}, ${c.date}, ${c.venue}` : '';
    return [
      { ...head, on: 'left', slot: 'top-left', text: where },
      { ...head, on: 'left', slot: 'top-right', text: authors },
      { ...head, on: 'right', slot: 'top-left', text: title },
      { ...head, on: 'right', slot: 'top-right', text: where },
      ...(front.topmatter.printfolios === 'true' || flags.has('review')
        ? (['first', 'left', 'right'] as const).map((on): PageText => ({
            ...small,
            baseline: 'foot',
            on,
            slot: 'bottom-center',
            folio: true,
          }))
        : []),
    ];
  }
  const page = issue.article ? `${issue.article}:` : '';
  const foot = {
    ...small,
    baseline: 'foot',
    text: `${issue.journal}, Vol. ${issue.volume}, No. ${issue.number}, Article ${issue.article}. Publication date: ${issue.date}.`,
  } as const;
  return [
    { ...head, on: 'left', slot: 'top-left', text: page, folio: true },
    { ...head, on: 'left', slot: 'top-right', text: authors },
    { ...head, on: 'right', slot: 'top-left', text: title },
    { ...head, on: 'right', slot: 'top-right', text: page, folio: true },
    ...(acm
      ? ([
          { ...foot, on: 'first', slot: 'bottom-right' },
          { ...foot, on: 'left', slot: 'bottom-left' },
          { ...foot, on: 'right', slot: 'bottom-right' },
        ] as const)
      : []),
  ];
}

/** \received, at the end of the document. */
export function acmReceived(
  nodes: Node[],
  inline: AcmRender['inline']
): HElement[] {
  const { received } = acmFront(nodes);
  return received.length
    ? [
        h(
          'p',
          { class: 'acm-received' },
          received.flatMap(({ what, when }, i) => [
            `${i ? '; ' : ''}${what} `,
            ...inline(when),
          ])
        ),
      ]
    : [];
}
