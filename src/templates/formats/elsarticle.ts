import type { Node } from '../../latex/ast/nodes.ts';
import { keyText } from '../../latex/ast/to-latex.ts';
import { parseKeyval } from '../../latex/keyval.ts';
import {
  comments,
  emptyFront,
  environment,
  list,
  mandatory,
  newAuthor,
  optional,
  split,
} from './front.ts';
import type { ClassFormat, Doc, Front } from './front.ts';

/** Elsevier's elsarticle (ADR 0018). Pure. */
export const ELSARTICLE_FORMAT: ClassFormat = {
  class: 'elsarticle',
  options: (kept, authorYear) => [
    'preprint',
    ...kept,
    ...(authorYear ? ['authoryear'] : []),
  ],
  natbib: 'class',
  bibliographyStyle: (_, authorYear) =>
    authorYear ? 'elsarticle-harv' : 'elsarticle-num',

  read(doc) {
    const env = environment(doc.document.children, 'frontmatter');
    return env
      ? { ...readParts(doc, env.children), at: env.range }
      : emptyFront();
  },

  write(front, doc) {
    doc.note(
      'warning',
      'journal',
      'Name the journal with \\journal{…} in the preamble: it goes in the first page’s footer.'
    );
    return { preamble: [], body: writeFront(front, doc) };
  },

  leave(doc) {
    for (const c of [
      ...doc.commands('journal'),
      ...doc.commands('biboptions'),
    ]) {
      doc.edit.cut(c.range);
      if (c.name === 'biboptions')
        doc.note(
          'warning',
          'biboptions',
          `\\biboptions{${keyText(mandatory(c))}} was left out. Give those options to natbib if you still want them.`
        );
    }
  },
};

function readParts(doc: Doc, nodes: Node[]): Front {
  const { src } = doc;
  const front = emptyFront();
  // Labels are used before the texts they name are given.
  const texts = new Map<string, string>();
  for (const n of nodes) {
    if (n.kind !== 'command') continue;
    const label = list(optional(n))[0] ?? '';
    if (n.name === 'affiliation')
      texts.set(
        `address ${label}`,
        parseKeyval(src(mandatory(n)))
          .flatMap(([, v]) => (v ? [v.replace(/^\{(.*)\}$/s, '$1')] : []))
          .join(', ')
      );
    else if (/^(address|cortext|fntext|tnotetext)$/.test(n.name))
      texts.set(`${n.name} ${label}`, src(mandatory(n)));
  }
  /** A name without its marks, and the texts they point to. */
  const marked = (content: Node[]) => {
    let name = '';
    const marks: Record<string, string[]> = {
      corref: [],
      fnref: [],
      tnoteref: [],
    };
    const text = { corref: 'cortext', fnref: 'fntext', tnoteref: 'tnotetext' };
    for (const n of content)
      if (n.kind === 'command' && Object.hasOwn(marks, n.name))
        marks[n.name].push(
          ...list(mandatory(n)).flatMap(
            (l) => texts.get(`${text[n.name as keyof typeof text]} ${l}`) ?? []
          )
        );
      else name += doc.source.slice(n.range.start, n.range.end);
    return { name: name.trim(), marks };
  };
  for (const n of nodes) {
    if (n.kind === 'environment') {
      if (n.name === 'abstract') front.abstract = src(n.children);
      else if (n.name === 'highlights') front.highlights = src(n.children);
      else if (n.name === 'keyword')
        front.keywords = split(n.children, 'sep').map(src).filter(Boolean);
      else front.rest.push({ name: n.name, text: src([n]) });
      continue;
    }
    if (n.kind !== 'command') continue;
    if (n.name === 'title') {
      const { name, marks } = marked(mandatory(n));
      front.title = name;
      front.titleNotes = marks.tnoteref;
    } else if (n.name === 'author') {
      const { name, marks } = marked(mandatory(n));
      const labels = list(optional(n));
      front.authors.push({
        ...newAuthor(name),
        addresses: (labels.length ? labels : ['']).flatMap(
          (l) => texts.get(`address ${l}`) ?? []
        ),
        notes: marks.fnref,
        corresponding: marks.corref[0] ?? null,
      });
    } else if (n.name === 'ead') {
      const last = front.authors.at(-1);
      const url = list(optional(n))[0] === 'url';
      last?.[url ? 'urls' : 'emails'].push(src(mandatory(n)));
    } else if (
      !/^(address|affiliation|cortext|fntext|tnotetext|date)$/.test(n.name)
    )
      front.rest.push({ name: `\\${n.name}`, text: src([n]) });
  }
  return front;
}

/** a to z, then a27 on: a label, which the class turns into a letter. */
const letter = (i: number) =>
  i < 26 ? String.fromCharCode(97 + i) : `a${i + 1}`;

function writeFront(f: Front, doc: Doc): string {
  const out: string[] = [];
  if (f.title !== null) {
    const labels = f.titleNotes.map((_, i) => `t${i + 1}`);
    out.push(
      `\\title{${f.title}${labels.length ? `\\tnoteref{${labels.join(',')}}` : ''}}`,
      ...f.titleNotes.map((t, i) => `\\tnotetext[${labels[i]}]{${t}}`)
    );
  }
  const addresses = [...new Set(f.authors.flatMap((a) => a.addresses))];
  const cor: string[] = [];
  const fn: string[] = [];
  for (const a of f.authors) {
    let marks = '';
    if (a.corresponding !== null)
      marks += `\\corref{cor${cor.push(a.corresponding)}}`;
    if (a.notes.length)
      marks += `\\fnref{${a.notes.map((n) => `fn${fn.push(n)}`).join(',')}}`;
    const labels = a.addresses.map((x) => letter(addresses.indexOf(x)));
    out.push(
      `\\author${labels.length ? `[${labels.join(',')}]` : ''}{${a.name}${marks}}`,
      ...a.emails.map((e) => `\\ead{${e}}`),
      ...a.urls.map((u) => `\\ead[url]{${u}}`)
    );
  }
  out.push(
    ...cor.map((t, i) => `\\cortext[cor${i + 1}]{${t}}`),
    ...fn.map((t, i) => `\\fntext[fn${i + 1}]{${t}}`),
    ...addresses.map((t, i) => `\\address[${letter(i)}]{${t}}`)
  );
  if (f.abstract !== null)
    out.push('\\begin{abstract}', f.abstract, '\\end{abstract}');
  if (f.highlights !== null)
    out.push('\\begin{highlights}', f.highlights, '\\end{highlights}');
  if (f.keywords.length)
    out.push('\\begin{keyword}', f.keywords.join(' \\sep '), '\\end{keyword}');
  // Nothing to say: no front matter.
  if (!out.length) return '';
  const rest = comments(f, doc, 'elsarticle');
  return ['\\begin{frontmatter}', ...out, '\\end{frontmatter}', ...rest].join(
    '\n'
  );
}
