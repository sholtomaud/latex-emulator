import type { Node } from '../../latex/ast/nodes.ts';
import type { Range } from '../../latex/source.ts';
import { textOf } from '../../submission/text.ts';
import {
  addNotes,
  comments,
  emptyFront,
  environment,
  joinLines,
  list,
  mandatory,
  newAuthor,
  notesOf,
  optional,
  split,
  thanksOf,
  urlPackage,
  withoutThanks,
} from './front.ts';
import type { Author, ClassFormat, Doc } from './front.ts';

/** article, and the venues whose style file is loaded on top of it. Pure. */
export const ARTICLE_FORMAT: ClassFormat = {
  class: 'article',
  options: (kept) => kept,
  natbib: 'package',
  bibliographyStyle(old, authorYear, natbib) {
    if (/^(splncs04|IEEEtran|ACM-Reference-Format|apsrev4-2)$/.test(old))
      return natbib ? 'plainnat' : 'plain';
    if (!/^(elsarticle|apacite|acl_natbib|icml20)/.test(old)) return old;
    return authorYear ? 'plainnat' : 'unsrtnat';
  },

  read(doc) {
    const front = emptyFront();
    const body = doc.document.children;
    for (const t of doc.commands('title')) {
      const { kept, thanks } = withoutThanks(doc, mandatory(t));
      front.title = kept;
      front.titleNotes = thanks;
      doc.edit.cut(t.range);
    }
    const affil = doc.commands('affil');
    const affiliations = new Map(
      affil.map((a) => [list(optional(a))[0] ?? '', doc.src(mandatory(a))])
    );
    affil.forEach((a) => doc.edit.cut(a.range));
    for (const a of doc.commands('author')) {
      const labels = list(optional(a));
      for (const part of split(mandatory(a), 'and')) {
        const author = readAuthor(doc, part);
        if (!author) continue;
        author.addresses.push(
          ...labels.flatMap((l) => affiliations.get(l) ?? [])
        );
        front.authors.push(author);
      }
      doc.edit.cut(a.range);
    }
    if (front.authors.some((a) => /,|\band\b/.test(a.name)))
      doc.note(
        'warning',
        'authors',
        'An \\author holds several names. The new format wants one \\author for each, or \\and between them, so each can have an address.'
      );
    const abstract = environment(body, 'abstract');
    if (abstract) {
      front.abstract = doc.src(abstract.children);
      doc.edit.cut(abstract.range);
    }
    const keywords = keywordParagraph(doc, body);
    if (keywords) {
      front.keywords = keywords.words;
      doc.edit.cut(keywords.range);
    }
    front.at = doc.commands('maketitle')[0]?.range ?? null;
    return front;
  },

  write(front, doc) {
    const preamble = [
      ...urlPackage(front, doc),
      `\\title{${front.title ?? ''}${front.titleNotes.map(thanksOf).join('')}}`,
      `\\author{${front.authors.map(writeAuthor).join(' \\and ')}}`,
      // article prints today's date without one.
      ...(doc.commands('date').length ? [] : ['\\date{}']),
    ];
    const parts = ['\\maketitle'];
    if (front.abstract !== null)
      parts.push(`\\begin{abstract}\n${front.abstract}\n\\end{abstract}`);
    if (front.keywords.length)
      parts.push(`\\noindent\\textbf{Keywords:} ${front.keywords.join(', ')}`);
    if (front.highlights !== null)
      parts.push(
        `\\section*{Highlights}\n\\begin{itemize}\n${front.highlights}\n\\end{itemize}`
      );
    parts.push(...comments(front, doc, 'article'));
    return { preamble, body: parts.join('\n\n') };
  },
};

/** "Name\thanks{…} \\ Address \\ e-mail". */
function readAuthor(doc: Doc, nodes: Node[]): Author | null {
  const [first, ...lines] = split(nodes, '\\');
  const { kept: name, thanks } = withoutThanks(doc, first);
  if (!name) return null;
  const author = newAuthor(name);
  const address: string[] = [];
  for (const line of lines) {
    const { kept: text, thanks: more } = withoutThanks(doc, line);
    thanks.push(...more);
    const email = /[^\s{}<>,;:]+@[^\s{}<>,;]+/.exec(text);
    if (email) author.emails.push(email[0]);
    else if (text) address.push(text);
  }
  if (address.length) author.addresses.push(address.join(', '));
  addNotes(author, thanks);
  return author;
}

const writeAuthor = (a: Author) =>
  joinLines([
    a.name + notesOf(a).map(thanksOf).join(''),
    ...a.addresses,
    ...a.emails.map((e) => `\\texttt{${e}}`),
    ...a.urls.map((u) => `\\url{${u}}`),
  ]);

function keywordParagraph(
  doc: Doc,
  body: Node[]
): { words: string[]; range: Range } | null {
  let paragraph: Node[] = [];
  const found = () => {
    while (paragraph[0]?.kind === 'space') paragraph.shift();
    return /^key ?words?\b/i.test(textOf(paragraph));
  };
  for (const n of body) {
    if (n.kind === 'command' && /^(sub)*section$/.test(n.name)) break;
    if (n.kind === 'parbreak' || n.kind === 'environment') {
      if (found()) break;
      paragraph = [];
    } else paragraph.push(n);
  }
  if (!found()) return null;
  const words = doc
    .src(paragraph)
    .replace(
      /^[\s\S]*?key ?words?(?: and phrases)?\s*[:.]?\s*\}*\s*[:.]?\s*/i,
      ''
    )
    .replace(/\.$/, '')
    .split(/\s*[,;·]\s*/)
    .filter(Boolean);
  return {
    words,
    range: {
      start: paragraph[0].range.start,
      end: paragraph.at(-1)!.range.end,
    },
  };
}
