import type { EnvironmentNode } from '../../latex/ast/nodes.ts';
import { revtexFront } from '../../latex/classes/revtex.ts';
import { packageOptions } from '../../latex/document/structure.ts';
import { walk } from '../../render/bibliography.ts';
import {
  addNotes,
  comments,
  emptyFront,
  list,
  newAuthor,
  notesOf,
  optional,
  theoremsAt,
} from './front.ts';
import type { ClassFormat, Doc } from './front.ts';

/** What REVTeX has before \maketitle. */
const FRONT = [
  'title',
  'author',
  'email',
  'homepage',
  'thanks',
  'altaffiliation',
  'affiliation',
  'noaffiliation',
  'collaboration',
  'received',
  'revised',
  'accepted',
  'published',
  'keywords',
  'pacs',
  'preprint',
];

/** The American Physical Society's journals (ADR 0078). Pure. */
export const REVTEX_FORMAT: ClassFormat = {
  class: 'revtex4-2',
  options: (kept) => [
    'aps',
    'prb',
    'reprint',
    'superscriptaddress',
    ...kept.filter((o) => o.endsWith('paper')),
  ],
  natbib: 'class',
  bibliographyStyle: () => 'apsrev4-2',

  read(doc) {
    const front = emptyFront();
    const { src } = doc;
    const aps = revtexFront(doc.top);
    if (doc.commands('title').length) front.title = src(aps.title);
    front.authors = aps.groups.flatMap((g) =>
      g.authors.map((a) => {
        const author = newAuthor(src(a.text));
        author.addresses = g.affiliations.map((x) => src(x.text));
        for (const { name, before, text } of a.notes) {
          const said = src(text);
          if (name === 'email') author.emails.push(said);
          else if (name === 'homepage') author.urls.push(said);
          else
            addNotes(author, [[src(before), said].filter(Boolean).join(' ')]);
        }
        return author;
      })
    );
    front.abstract = aps.abstract && src(aps.abstract);
    front.keywords = src(aps.keywords ?? [])
      .split(/\s*[,;]\s*/)
      .filter(Boolean);
    const rest = ['collaboration', 'pacs', 'preprint'].flatMap(doc.commands);
    if (rest.length)
      front.rest.push({
        name: rest.map((c) => `\\${c.name}`).join(', '),
        text: rest.map((c) => src([c])).join('\n'),
      });
    for (const name of FRONT)
      doc.commands(name).forEach((c) => doc.edit.cut(c.range));
    for (const n of [...doc.top, ...doc.document.children])
      if (n.kind === 'environment' && n.name === 'abstract')
        doc.edit.cut(n.range);
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const out: string[] = [];
    if (front.title !== null) out.push(`\\title{${front.title}}`);
    for (const a of front.authors)
      out.push(
        `\\author{${a.name}}`,
        ...a.emails.map((e) => `\\email{${e}}`),
        ...a.urls.map((u) => `\\homepage{${u}}`),
        ...notesOf(a).map((n) => `\\thanks{${n}}`),
        ...(a.addresses.length
          ? a.addresses.map((x) => `\\affiliation{${x}}`)
          : ['\\noaffiliation'])
      );
    if (front.abstract !== null)
      out.push('\\begin{abstract}', front.abstract, '\\end{abstract}');
    if (front.keywords.length)
      out.push(`\\keywords{${front.keywords.join(', ')}}`);
    out.push('\\maketitle');
    if (front.titleNotes.length)
      front.rest.push({
        name: 'notes on the title',
        text: front.titleNotes.join('\n'),
      });
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    out.push(...comments(front, doc, 'revtex4-2'));
    doc.note(
      'warning',
      'aps-journal',
      'Name the journal in the class’s options: prl, pra, prb, prc, prd, pre, prx and so on, in place of prb.'
    );
    return { preamble: [], body: out.join('\n') };
  },

  leave(doc) {
    walk(doc.document.children, (n) => {
      if (n.kind === 'command') {
        const range = {
          start: n.range.start,
          end: n.range.start + n.name.length + 1,
        };
        if (n.name === 'onlinecite') doc.edit.replace(range, '\\citealp');
        else if (n.name === 'textcite') doc.edit.replace(range, '\\citet');
        else if (n.name === 'squeezetable') doc.edit.cut(n.range);
        else if (n.name === 'appendix' && n.star)
          doc.edit.replace(n.range, '\\appendix');
      } else if (n.kind === 'environment') {
        if (/^acknowledge?ments$/.test(n.name))
          unwrap(doc, n, '\\section*{Acknowledgments}');
        else if (/^(ruledtabular|widetext)$/.test(n.name)) unwrap(doc, n, '');
      }
    });
    // Packages it loads for an option.
    const cls = doc.commands('documentclass')[0];
    const lines = list(optional(cls))
      .filter((o) => /^ams(math|symb|fonts)$/.test(o))
      .filter((o) => packageOptions(doc.top, o) === null)
      .map((o) => `\\usepackage{${o}}`);
    if (lines.length) doc.edit.insert(theoremsAt(doc), `${lines.join('\n')}\n`);
  },
};

/** Keep what is in an environment, under a heading or nothing. */
function unwrap(doc: Doc, n: EnvironmentNode, heading: string) {
  const [begin, end] = [`\\begin{${n.name}}`, `\\end{${n.name}}`];
  const at = { start: n.range.start, end: n.range.start + begin.length };
  if (heading) doc.edit.replace(at, heading);
  else doc.edit.cut(at);
  doc.edit.cut({ start: n.range.end - end.length, end: n.range.end });
}
