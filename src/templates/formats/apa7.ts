import { apaFront, markText } from '../../latex/classes/apa7.ts';
import { packageOptions, plainText } from '../../latex/document/structure.ts';
import { parse } from '../../latex/parser/parser.ts';
import { walk } from '../../render/bibliography.ts';
import {
  addNotes,
  comments,
  emptyFront,
  mandatory,
  newAuthor,
  notesOf,
  theoremsAt,
} from './front.ts';
import type { ClassFormat } from './front.ts';

/** What apa7 has before \maketitle. */
const FRONT = [
  'title',
  'shorttitle',
  'leftheader',
  'author',
  'authorsnames',
  'affiliation',
  'authorsaffiliations',
  'course',
  'professor',
  'duedate',
  'note',
  'authornote',
  'abstract',
  'keywords',
];

/** Packages the class loads, and the commands that need them. */
const LOADED: [string, RegExp][] = [
  ['booktabs', /^((top|mid|bottom|cmid)rule|addlinespace)$/],
  ['graphicx', /^includegraphics$/],
  ['hyperref', /^(href|url|autoref|nolinkurl)$/],
];

/** The Publication Manual's limit, spaces included. */
const RUNNING_HEAD = 50;

/** The American Psychological Association's manuscripts (ADR 0079). Pure. */
export const APA7_FORMAT: ClassFormat = {
  class: 'apa7',
  options: (kept) => ['man', 'natbib', ...kept],
  natbib: 'class',
  bibliographyStyle: () => 'apacite',

  read(doc) {
    const front = emptyFront();
    const { src } = doc;
    const apa = apaFront(doc.top);
    if (doc.commands('title').length) front.title = src(apa.title);
    const places = apa.affiliations.map(src);
    front.authors = apa.authors.map(({ name, marks }) => {
      const author = newAuthor(src(name));
      author.addresses = marks
        ? markText(marks)
            .split(',')
            .flatMap((m) => places[Number(m) - 1] ?? [])
        : [...places];
      return author;
    });
    if (apa.authorNote) {
      const notes = src(apa.authorNote)
        .replace(/\\addORCIDlink\{([^{}]*)\}\{([^{}]*)\}/g, '$1, ORCID $2')
        .split(/\n[ \t]*\n\s*|\\par\b\s*/)
        .filter(Boolean);
      if (front.authors.length) addNotes(front.authors[0], notes);
      else front.rest.push({ name: 'the author note', text: notes.join('\n') });
    }
    front.abstract = apa.abstract && src(apa.abstract);
    front.keywords = src(apa.keywords ?? [])
      .split(/\s*[,;]\s*/)
      .filter(Boolean);
    const rest = ['course', 'professor', 'duedate', 'note'].flatMap(
      doc.commands
    );
    if (rest.length)
      front.rest.push({
        name: rest.map((c) => `\\${c.name}`).join(', '),
        text: rest.map((c) => src([c])).join('\n'),
      });
    for (const name of FRONT)
      doc.commands(name).forEach((c) => doc.edit.cut(c.range));
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const out: string[] = [];
    const title = front.title ?? '[Title]';
    out.push(`\\title{${title}}`);
    const short = plainText(parse(title).root.children).trim();
    if (short.length <= RUNNING_HEAD) out.push(`\\shorttitle{${title}}`);
    else {
      out.push(`\\shorttitle{[Short title]}`);
      doc.note(
        'warning',
        'running-head',
        `The title is longer than the ${RUNNING_HEAD} characters APA allows at the top of each page. Write a shorter one in \\shorttitle.`
      );
    }

    const names = front.authors.map((a) => item(a.name));
    const places = [...new Set(front.authors.flatMap((a) => a.addresses))];
    const marks = front.authors.map((a) =>
      a.addresses.map((x) => places.indexOf(x) + 1)
    );
    const shared = marks.every((m) => m.length === places.length);
    if (names.length)
      out.push(
        `\\authorsnames${shared ? '' : `[${marks.map(mark).join(',')}]`}{${names.join(', ')}}`,
        `\\authorsaffiliations{${places.map(item).join(', ') || '{[Department, University]}'}}`
      );
    const notes = [
      ...front.authors.flatMap((a) => [
        ...notesOf(a),
        ...a.emails.map(
          (e) =>
            `Correspondence concerning this article should be addressed to ${a.name}. Email: ${e}`
        ),
        ...a.urls.map((u) => `${a.name}: \\url{${u}}`),
      ]),
      ...front.titleNotes,
    ];
    if (notes.length) out.push(`\\authornote{${notes.join('\n\n')}}`);
    if (front.abstract !== null) out.push(`\\abstract{${front.abstract}}`);
    if (front.keywords.length)
      out.push(`\\keywords{${front.keywords.join(', ')}}`);
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    return {
      preamble: out,
      body: ['\\maketitle', ...comments(front, doc, 'apa7')].join('\n'),
    };
  },

  // The running head stops pdflatex where there is no \shorttitle.
  join(doc) {
    if (!doc.edit.edits.some((e) => e.text.includes('\\shorttitle{')))
      doc.edit.insert(
        doc.document.range.start,
        '\\title{[Title]}\n\\shorttitle{[Title]}\n\n'
      );
  },

  leave(doc) {
    const used = new Set<string>();
    walk(doc.document.children, (n) => {
      if (n.kind !== 'command') return;
      const from = LOADED.find(([, commands]) => commands.test(n.name));
      if (from) used.add(from[0]);
      if (/^(figure|table)note$/.test(n.name))
        doc.edit.replace(
          n.range,
          `\\par\\noindent\\textit{Note.} ${doc.src(mandatory(n))}`
        );
    });
    const missing = [...used].filter(
      (p) => packageOptions(doc.top, p) === null
    );
    if (missing.length)
      doc.edit.insert(
        theoremsAt(doc),
        `${missing.map((p) => `\\usepackage{${p}}`).join('\n')}\n`
      );
  },
};

/** One of a list with commas between, in braces when it has its own. */
const item = (text: string) => (text.includes(',') ? `{${text}}` : text);

/** An author with no address has a mark too, or the next would take it. */
const mark = (numbers: number[]) =>
  numbers.length > 1 ? `{${numbers.join(',')}}` : `${numbers[0] ?? '{~}'}`;
