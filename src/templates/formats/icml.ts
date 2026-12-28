import { plainText } from '../../latex/document/structure.ts';
import { icmlFront } from '../../latex/classes/icml.ts';
import {
  comments,
  emptyFront,
  environment,
  mandatory,
  newAuthor,
  notesOf,
} from './front.ts';
import type { Author, ClassFormat, Doc, Front } from './front.ts';

/**
 * ICML's style file (ADR 0081): a title page of its own commands, inside
 * \twocolumn[…]. Pure.
 */
export const ICML_FORMAT: ClassFormat = {
  class: 'article',
  style: /^icml20\d\d$/,
  options: () => [],
  natbib: 'class',
  bibliographyStyle: () => 'icml2027',

  read(doc) {
    const front = emptyFront();
    const icml = icmlFront(doc.top);
    if (icml.title) front.title = doc.src(mandatory(icml.title));
    const addresses = new Map(
      icml.affiliations.map((a) => [a.key, doc.src(a.text)])
    );
    front.authors = icml.authors.map((a): Author => {
      const author = newAuthor(doc.src(a.name));
      for (const key of a.keys) {
        const address = addresses.get(key);
        if (address) author.addresses.push(address);
        else if (key === 'equal') author.notes.push('Equal contribution');
      }
      const name = plainText(a.name).trim();
      const mail = icml.corresponding.find(
        (c) => plainText(c.name).trim() === name
      );
      if (mail) author.emails.push(doc.src(mail.email));
      return author;
    });
    if (icml.keywords)
      front.keywords = doc
        .src(icml.keywords)
        .split(/\s*[,;]\s*/)
        .filter(Boolean);
    const abstract = environment(doc.document.children, 'abstract');
    if (abstract) {
      front.abstract = doc.src(abstract.children);
      doc.edit.cut(abstract.range);
    }
    for (const name of ['icmltitlerunning', 'printAffiliationsAndNotice'])
      for (const c of doc.commands(name)) doc.edit.cut(c.range);
    // The title page's own; any other \twocolumn stays.
    front.at =
      doc
        .commands('twocolumn')
        .find(
          ({ range }) =>
            icml.title &&
            range.start < icml.title.range.start &&
            icml.title.range.end < range.end
        )?.range ?? null;
    return front;
  },

  write(front, doc) {
    const equal = front.authors.some((a) => notesOf(a).some(isEqual));
    const body = [
      ...titleBlock(front, doc),
      '',
      `\\printAffiliationsAndNotice{${equal ? '\\icmlEqualContribution' : ''}}`,
    ];
    if (front.abstract !== null)
      body.push('', '\\begin{abstract}', front.abstract, '\\end{abstract}');
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    for (const text of [
      ...front.titleNotes,
      ...front.authors.flatMap((a) => notesOf(a).filter((n) => !isEqual(n))),
    ])
      front.rest.push({ name: 'the title page’s notes', text });
    body.push(...comments(front, doc, 'ICML’s style'));
    return {
      preamble: [`\\icmltitlerunning{${front.title ?? ''}}`],
      body: body.join('\n'),
    };
  },
};

const isEqual = (note: string) => /equal(ly)?\b/i.test(note);

function titleBlock(front: Front, doc: Doc): string[] {
  const affiliations = new Map<string, string>();
  const key = (address: string) => {
    if (!affiliations.has(address))
      affiliations.set(address, `inst${affiliations.size + 1}`);
    return affiliations.get(address)!;
  };
  const authors = front.authors.map((a) => {
    // Each author refers to one by its key.
    const at = a.addresses.length
      ? a.addresses
      : ['[Department, University, City, Country]'];
    if (!a.addresses.length)
      doc.note(
        'warning',
        'affiliation',
        `ICML needs an affiliation for ${a.name}: fill in the one in brackets.`
      );
    const keys = [
      ...(notesOf(a).some(isEqual) ? ['equal'] : []),
      ...at.map(key),
    ];
    return `\\icmlauthor{${a.name}}{${keys.join(',')}}`;
  });
  const reachable = front.authors.filter((a) => a.emails.length);
  const people = reachable.length ? reachable : front.authors.slice(0, 1);
  return [
    '\\twocolumn[',
    `\\icmltitle{${front.title ?? ''}}`,
    '\\icmlsetsymbol{equal}{*}',
    '\\begin{icmlauthorlist}',
    ...authors,
    '\\end{icmlauthorlist}',
    ...[...affiliations].map(([a, k]) => `\\icmlaffiliation{${k}}{${a}}`),
    ...people.map(
      (a) =>
        `\\icmlcorrespondingauthor{${a.name}}{${a.emails.join(', ') || '[e-mail]'}}`
    ),
    ...(front.keywords.length
      ? [`\\icmlkeywords{${front.keywords.join(', ')}}`]
      : []),
    '\\vskip 0.3in',
    ']',
  ];
}
