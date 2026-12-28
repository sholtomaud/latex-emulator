import type { CommandNode, Node } from '../../latex/ast/nodes.ts';
import { keyText } from '../../latex/ast/to-latex.ts';
import { authorColumns, takeThanks } from '../../latex/classes/ieeetran.ts';
import { walk } from '../../render/bibliography.ts';
import {
  addNotes,
  comments,
  emptyFront,
  environment,
  mandatory,
  newAuthor,
  notesOf,
  optional,
  split,
  thanksOf,
  theoremsAt,
  urlPackage,
  without,
  withoutThanks,
} from './front.ts';
import type { Author, ClassFormat, Doc } from './front.ts';

/** IEEE's journals and conferences (ADR 0076). Pure. */
export const IEEETRAN_FORMAT: ClassFormat = {
  class: 'IEEEtran',
  // 10pt is the class's own size, and what IEEE prints.
  options: (kept) => ['journal', ...kept.filter((o) => o.endsWith('paper'))],
  natbib: 'numbers',
  bibliographyStyle: () => 'IEEEtran',

  read(doc) {
    const front = emptyFront();
    for (const t of doc.commands('title')) {
      const { kept, thanks } = withoutThanks(doc, mandatory(t));
      front.title = kept;
      front.titleNotes = thanks;
      doc.edit.cut(t.range);
    }
    for (const a of doc.commands('author')) {
      const columns = authorColumns(mandatory(a)).filter((c) => c.length);
      front.authors.push(
        ...(columns.length
          ? columns.flatMap((c) => readColumn(doc, c))
          : readLine(doc, mandatory(a)))
      );
      doc.edit.cut(a.range);
    }
    for (const name of [
      'markboth',
      'IEEEoverridecommandlockouts',
      'IEEEpeerreviewmaketitle',
    ])
      doc.commands(name).forEach((c) => doc.edit.cut(c.range));

    const abstract = environment(doc.document.children, 'abstract');
    if (abstract) {
      front.abstract = doc.src(abstract.children);
      doc.edit.cut(abstract.range);
    }
    const keywords = environment(doc.document.children, 'IEEEkeywords');
    if (keywords) {
      front.keywords = doc
        .src(keywords.children)
        .replace(/\.$/, '')
        .split(/\s*[,;]\s*/)
        .filter(Boolean);
      doc.edit.cut(keywords.range);
    }
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const out: string[] = [];
    if (front.title !== null)
      out.push(
        `\\title{${front.title}${front.titleNotes.map(thanksOf).join('')}}`
      );
    if (front.authors.length) out.push(writeAuthors(front.authors));
    out.push('\\maketitle');
    if (front.abstract !== null)
      out.push('', '\\begin{abstract}', front.abstract, '\\end{abstract}');
    if (front.keywords.length)
      out.push(
        '',
        '\\begin{IEEEkeywords}',
        `${front.keywords.join(', ')}.`,
        '\\end{IEEEkeywords}'
      );
    if (front.highlights !== null)
      front.rest.push({ name: 'highlights', text: front.highlights });
    out.push(...comments(front, doc, 'IEEEtran'));
    return { preamble: urlPackage(front, doc), body: out.join('\n') };
  },

  leave(doc) {
    let proofs = false;
    walk(doc.document.children, (n) => {
      if (n.kind === 'environment' && n.name === 'IEEEproof') {
        proofs = true;
        const [begin, end] = ['\\begin{IEEEproof}', '\\end{IEEEproof}'];
        doc.edit.replace(
          { start: n.range.start, end: n.range.start + begin.length },
          '\\begin{proof}'
        );
        doc.edit.replace(
          { start: n.range.end - end.length, end: n.range.end },
          '\\end{proof}'
        );
      }
      if (n.kind !== 'command') return;
      if (n.name === 'appendices') doc.edit.replace(n.range, '\\appendix');
      else if (n.name === 'appendix')
        doc.edit.replace(
          n.range,
          `\\appendix\n\\section{${doc.src(optional(n))}}`
        );
      else if (n.name === 'IEEEPARstart') {
        const [first, rest] = n.args.map((a) => doc.src(a.children));
        doc.edit.replace(n.range, `${first}${rest ?? ''}`);
      }
    });
    // llncs has a proof of its own.
    if (proofs && doc.to !== 'llncs')
      doc.edit.insert(theoremsAt(doc), '\\usepackage{amsthm}\n');
    for (const n of doc.document.children)
      if (n.kind === 'environment' && n.name.startsWith('IEEEbiography')) {
        doc.edit.cut(n.range);
        doc.note(
          'warning',
          'biography',
          'IEEE prints the authors’ biographies, and other formats don’t, so they were taken out.'
        );
      }
  },

  /** \appendix is a heading here; \appendices starts numbered ones. */
  join(doc) {
    for (const c of doc.commands('appendix'))
      doc.edit.replace(c.range, '\\appendices');
  },
};

const MARKS = /^(IEEEmembership|IEEEauthorrefmark|textsuperscript)$/;

/** "A~Lovelace, B~Li, and~C~Doe", without marks and membership. */
function names(doc: Doc, nodes: Node[]): Author[] {
  return without(doc, nodes, (c) => MARKS.test(c.name))
    .replace(/%[^\n]*\n?\s*/g, '')
    .replaceAll('~', ' ')
    .split(/,(?:\s*and\b)?|\band\b/)
    .map((name) => name.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map(newAuthor);
}

/** A journal's authors, in a line; \thanks says where each is. */
function readLine(doc: Doc, nodes: Node[]): Author[] {
  const { notes } = takeThanks(nodes);
  const authors = names(
    doc,
    nodes.filter((n) => !(n.kind === 'command' && n.name === 'thanks'))
  );
  for (const note of notes.map(doc.src)) {
    const [author, ...more] = authors.filter((a) =>
      note.includes(a.name.split(' ').at(-1)!)
    );
    const said =
      /^(.+?) is with (?:the )?(.+?)(?: \(e-?mail: (.+)\))?\.?$/s.exec(note);
    if (author && !more.length && said) {
      author.addresses.push(said[2]);
      for (const reach of said[3]?.split(/,\s*/) ?? []) {
        const url = /^(?:\\protect)?\\url\{(.+)\}$/.exec(reach);
        if (url) author.urls.push(url[1]);
        else author.emails.push(reach);
      }
    } else if (authors.length) addNotes(author ?? authors[0], [note]);
  }
  return authors;
}

/** A conference's block of names and what is under it. */
function readColumn(
  doc: Doc,
  column: { kind: string; children: Node[] }[]
): Author[] {
  const authors: Author[] = [];
  // Which \IEEEauthorrefmark each author has.
  const marked = new Map<string, Author[]>();
  for (const { kind, children } of column) {
    if (kind === 'name') {
      for (const part of byComma(children)) {
        const [author] = names(doc, part);
        if (!author) continue;
        authors.push(author);
        for (const m of refmarks(part))
          marked.set(m, [...(marked.get(m) ?? []), author]);
      }
      continue;
    }
    const mark = refmarks(children)[0];
    const whose = marked.get(mark) ?? authors;
    const address: string[] = [];
    for (const line of split(children, '\\')) {
      const text = without(doc, line, (c) => MARKS.test(c.name));
      const emails = text.match(/[^\s{}<>,;:\\]+@[^\s{}<>,;\\]+/g);
      if (emails)
        emails.forEach((e, i) =>
          (whose.length === emails.length ? whose[i] : whose[0])?.emails.push(e)
        );
      else if (text) address.push(text);
    }
    if (address.length)
      for (const a of whose) a.addresses.push(address.join(', '));
  }
  return authors;
}

const refmarks = (nodes: Node[]) =>
  nodes
    .filter(
      (n): n is CommandNode =>
        n.kind === 'command' && n.name === 'IEEEauthorrefmark'
    )
    .map((c) => keyText(mandatory(c)));

/** Names in a list: a comma ends one, within a text node, and so does “and”. */
function byComma(nodes: Node[]): Node[][] {
  const parts: Node[][] = [[]];
  for (const n of nodes) {
    if (n.kind === 'text' && n.value === 'and') {
      parts.push([]);
      continue;
    }
    if (n.kind !== 'text') {
      parts.at(-1)!.push(n);
      continue;
    }
    let at = n.range.start;
    for (const [i, value] of n.value.split(',').entries()) {
      if (i) parts.push([]);
      if (value)
        parts.at(-1)!.push({
          ...n,
          value,
          range: { start: at, end: at + value.length },
        });
      at += value.length + 1;
    }
  }
  return parts;
}

/** Names in a line, and under it where each author is. */
function writeAuthors(authors: Author[]): string {
  const last = authors.length - 1;
  const line = authors
    .map(
      ({ name }, i) =>
        (i === last && i ? 'and ' : '') +
        name +
        (i < last && last > 1 ? ',' : '')
    )
    .join(' ');
  const notes = authors.flatMap((a) => {
    const reach = [
      ...a.emails,
      ...a.urls.map((u) => `\\protect\\url{${u}}`),
    ].join(', ');
    const where = a.addresses.length
      ? `${a.name} is with ${a.addresses.join(' and ')}${reach && ` (e-mail: ${reach})`}.`
      : reach && `${a.name}: ${reach}.`;
    return [...(where ? [where] : []), ...notesOf(a)];
  });
  return `\\author{${[line, ...notes.map(thanksOf)].join('%\n')}}`;
}
