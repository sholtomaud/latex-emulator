import type { EnvironmentNode, Node } from '../../latex/ast/nodes.ts';
import { keyText } from '../../latex/ast/to-latex.ts';
import { acmFront, acmLayout } from '../../latex/classes/acmart.ts';
import { packageOptions } from '../../latex/document/structure.ts';
import { walk } from '../../render/bibliography.ts';
import {
  addNotes,
  comments,
  emptyFront,
  mandatory,
  newAuthor,
  notesOf,
  theoremsAt,
  theoremsOf,
  without,
} from './front.ts';
import type { Author, ClassFormat, Doc } from './front.ts';

const ORCID = 'https://orcid.org/';
const THEOREMS = acmLayout([]).theorems!;

/** What acmart has before \maketitle, and other classes don't. */
const FRONT = [
  'title',
  'subtitle',
  'titlenote',
  'subtitlenote',
  'author',
  'orcid',
  'email',
  'affiliation',
  'authornote',
  'authornotemark',
  'authorsaddresses',
  'thanks',
  'ccsdesc',
  'keywords',
  'received',
  'acmConference',
  'acmJournal',
  'acmVolume',
  'acmNumber',
  'acmArticle',
  'acmYear',
  'acmMonth',
  'acmBooktitle',
  'acmISBN',
  'acmDOI',
  'acmSubmissionID',
  'acmArticleSeq',
  'setcopyright',
  'setcctype',
  'copyrightyear',
  'settopmatter',
];

/** Packages acmart loads, which a document leaving it has to, if it uses them. */
const PACKAGES: { name: string; uses: RegExp }[] = [
  {
    name: 'amsmath',
    uses: /^(eqref|text|dfrac|tfrac|binom|operatorname|(align|gather|multline)\*?|split|aligned|cases|[pbvBV]?matrix)$/,
  },
  { name: 'graphicx', uses: /^(includegraphics|graphicspath)$/ },
  { name: 'booktabs', uses: /^(top|mid|bottom|cmid)rule$/ },
  { name: 'hyperref', uses: /^(href|url|autoref)$/ },
  { name: 'xcolor', uses: /^(textcolor|color)$/ },
];

/** ACM's journals and proceedings (ADR 0077). Pure. */
export const ACMART_FORMAT: ClassFormat = {
  class: 'acmart',
  // Its journals' own layout, on its own page.
  options: () => ['acmsmall'],
  natbib: 'class',
  bibliographyStyle: () => 'ACM-Reference-Format',

  read(doc) {
    const front = emptyFront();
    const { src } = doc;
    const acm = acmFront(doc.top);
    const title = doc.commands('title').at(-1);
    const isNote = (name: string) => /^((sub)?titlenote|thanks)$/.test(name);
    if (title)
      front.title = without(doc, mandatory(title), (c) => isNote(c.name));
    if (acm.subtitle?.length)
      front.title += `: ${without(doc, acm.subtitle, (c) => isNote(c.name))}`;
    front.titleNotes = [...acm.titleNotes, ...acm.thanks].map(src);

    const notes = acm.authors.flatMap((a) =>
      a.notes.filter((n) => typeof n !== 'number')
    );
    front.authors = acm.authors.map((a) => {
      const author = newAuthor(src(a.name));
      addNotes(
        author,
        a.notes
          .map((n) => (typeof n === 'number' ? notes[n - 1] : n))
          .flatMap((n) => (n ? [src(n)] : []))
      );
      for (const x of a.after)
        if (x.kind === 'email') author.emails.push(src(x.children));
        else {
          const { department, institution, city, state, country } = x.of;
          author.addresses.push(
            [department, institution, city, state, country]
              .map(src)
              .filter(Boolean)
              .join(', ')
          );
        }
      return author;
    });
    // Those before an \affiliation share it.
    front.authors.reduceRight((after: string[], author) => {
      if (!author.addresses.length) author.addresses = [...after];
      return author.addresses;
    }, []);
    const authors = doc.commands('author');
    for (const c of doc.commands('orcid')) {
      const i = authors.findLastIndex((a) => a.range.start < c.range.start);
      front.authors[i]?.urls.push(ORCID + keyText(mandatory(c)).trim());
    }

    front.abstract = acm.abstract && src(acm.abstract);
    front.keywords = src(acm.keywords)
      .split(/\s*[,;]\s*/)
      .filter(Boolean);
    const concepts = doc.commands('ccsdesc');
    if (concepts.length)
      front.rest.push({
        name: 'the CCS concepts',
        text: concepts.map((c) => src([c])).join('\n'),
      });

    for (const name of FRONT)
      doc.commands(name).forEach((c) => doc.edit.cut(c.range));
    for (const c of doc.commands('renewcommand'))
      if (/\\shortauthors\b/.test(src([c]))) doc.edit.cut(c.range);
    for (const n of [...doc.top, ...doc.document.children])
      if (
        (n.kind === 'environment' && n.name === 'abstract') ||
        (n.kind === 'verbatim' && n.env === 'CCSXML')
      )
        doc.edit.cut(n.range);
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const out: string[] = [];
    if (front.title !== null)
      out.push(
        `\\title{${front.title}}`,
        ...front.titleNotes.map((n) => `\\titlenote{${n}}`)
      );
    out.push(...front.authors.flatMap(writeAuthor));
    if (front.abstract !== null)
      out.push('\\begin{abstract}', front.abstract, '\\end{abstract}');
    if (front.keywords.length)
      out.push(`\\keywords{${front.keywords.join(', ')}}`);
    out.push('\\maketitle');
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    out.push(...comments(front, doc, 'acmart'));
    doc.note(
      'warning',
      'ccs-concepts',
      'ACM wants the paper’s CCS concepts: choose them at dl.acm.org/ccs, and paste what it gives you before \\maketitle.'
    );
    doc.note(
      'warning',
      'acm-journal',
      'Name the journal with \\acmJournal{…} in the preamble, or for a conference use the sigconf option and \\acmConference.'
    );
    if (front.authors.some((a) => a.addresses.length))
      doc.note(
        'info',
        'affiliations',
        'Check each \\affiliation: ACM wants the institution, the city and the country apart, and they were told apart by their commas.'
      );
    return { preamble: [], body: out.join('\n') };
  },

  leave(doc) {
    const used = new Set<string>();
    const note = (n: Node) => {
      if (n.kind === 'command' || n.kind === 'environment') used.add(n.name);
      if (n.kind === 'math') walk(n.children, note);
    };
    walk(doc.document.children, (n) => {
      note(n);
      if (n.kind === 'command') {
        if (n.name === 'Description') doc.edit.cut(n.range);
        if (/^(set)?citestyle$/.test(n.name)) doc.edit.cut(n.range);
      } else if (n.kind === 'environment') {
        if (n.name === 'acks') retag(doc, n, '\\section*{Acknowledgments}', '');
        else if (n.name === 'teaserfigure')
          retag(doc, n, '\\begin{figure}', '\\end{figure}');
        else if (/^(anonsuppress|printonly|screenonly)$/.test(n.name))
          retag(doc, n, '', '');
      }
    });
    for (const n of doc.top)
      if (n.kind === 'command' && /^(set)?citestyle$/.test(n.name)) {
        doc.edit.cut(n.range);
        if (/authoryear/.test(keyText(mandatory(n))))
          doc.note(
            'warning',
            'citation-style',
            `\\${n.name} was left out, so citations are numbers. Give natbib the authoryear option for names and years.`
          );
      }
    const lines = PACKAGES.filter(
      ({ name, uses }) =>
        packageOptions(doc.top, name) === null &&
        [...used].some((u) => uses.test(u))
    ).map(({ name }) => `\\usepackage{${name}}`);
    lines.push(...theoremLines(doc, used));
    if (lines.length) doc.edit.insert(theoremsAt(doc), `${lines.join('\n')}\n`);
  },
};

/** Put other lines, or none, where \begin and \end are. */
function retag(doc: Doc, n: EnvironmentNode, begin: string, end: string) {
  const [from, to] = [`\\begin{${n.name}}`, `\\end{${n.name}}`];
  const put = (start: number, length: number, text: string) => {
    const range = { start, end: start + length };
    if (text) doc.edit.replace(range, text);
    else doc.edit.cut(range);
  };
  put(n.range.start, from.length, begin);
  put(n.range.end - to.length, to.length, end);
}

/** The theorems the text uses, for a class that has none. */
function theoremLines(doc: Doc, used: Set<string>): string[] {
  const own = theoremsOf(doc.to);
  const defined = new Set(
    doc.commands('newtheorem').map((c) => keyText(mandatory(c)).trim())
  );
  const names = Object.keys(THEOREMS).filter(
    (n) => used.has(n) && !defined.has(n) && !Object.hasOwn(own, n)
  );
  const amsthm = names.length > 0 && packageOptions(doc.top, 'amsthm') === null;
  const lines = amsthm ? ['\\usepackage{amsthm}'] : [];
  const numbered = names.filter((n) => n !== 'proof');
  if (!numbered.length) return lines;
  // They are all counted with the theorems.
  if (!numbered.includes('theorem') && !defined.has('theorem'))
    numbered.unshift('theorem');
  for (const name of numbered) {
    const title = String(THEOREMS[name].title);
    lines.push(
      name === 'theorem'
        ? `\\newtheorem{theorem}{${title}}[section]`
        : `\\newtheorem{${name}}[theorem]{${title}}`
    );
  }
  return lines;
}

function writeAuthor(a: Author): string[] {
  const orcid = a.urls.find((u) => u.startsWith(ORCID));
  const notes = [
    ...notesOf(a),
    ...a.urls.filter((u) => u !== orcid).map((u) => `\\url{${u}}`),
  ];
  return [
    `\\author{${a.name}}`,
    ...notes.map((n) => `\\authornote{${n}}`),
    ...(orcid ? [`\\orcid{${orcid.slice(ORCID.length)}}`] : []),
    ...a.emails.map((e) => `\\email{${e}}`),
    ...a.addresses.map(writeAffiliation),
  ];
}

/** "Department, University, City, Country", from its end. */
function writeAffiliation(address: string): string {
  const parts = address
    // A comma inside braces is part of a name.
    .split(/,\s*(?![^{]*\})/)
    .map((p) => p.trim())
    .filter(Boolean);
  const country = parts.length > 1 ? parts.pop()! : '[Country]';
  const city = parts.length > 1 ? parts.pop()! : '[City]';
  const lines = [
    `\\institution{${parts.join(', ')}}`,
    `\\city{${city}}`,
    `\\country{${country}}`,
  ];
  return `\\affiliation{%\n${lines.map((l) => `  ${l}`).join('\n')}}`;
}
