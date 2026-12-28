import type { TextEdit } from '../changes/changes.ts';
import type { CommandNode, EnvironmentNode, Node } from '../latex/ast/nodes.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { elsOptions } from '../latex/classes/elsarticle.ts';
import { parseKeyval } from '../latex/keyval.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import type { Finding, Severity } from '../submission/finding.ts';
import { textOf } from '../submission/text.ts';

/**
 * Put a document into another format (ADR 0048): the class and its options,
 * the title page as that class writes it, and the bibliography style. The
 * text is not touched. The result is a list of edits, so comments and
 * tracked changes in the text keep their places, and it is one undo step.
 * Pure.
 */

/** A class, or the style file of a venue that is set in article. */
export type Format =
  'article' | 'elsarticle' | 'iclr2027_conference' | 'neurips_2026' | 'tmlr';

export interface Switched {
  edits: TextEdit[];
  /** What was changed and what the author must decide. */
  notes: Finding[];
}

/** Style files of venues whose papers are in article. */
const VENUE_STYLE = /^(iclr20\d\d_conference|neurips_20\d\d|icml20\d\d|tmlr)$/;

/** Packages that set the page or the title, which the new format does too. */
const LAYOUT = new Set([
  'geometry',
  'fullpage',
  'titling',
  'titlesec',
  'setspace',
  'authblk',
  'fancyhdr',
]);

interface Author {
  name: string;
  addresses: string[];
  emails: string[];
  urls: string[];
  notes: string[];
  /** The note that says this is the corresponding author. */
  corresponding: string | null;
}

interface Front {
  title: string | null;
  titleNotes: string[];
  authors: Author[];
  abstract: string | null;
  keywords: string[];
  /** The body of the highlights environment. */
  highlights: string | null;
  /** Front matter the new format has no place for. */
  rest: { name: string; text: string }[];
}

const newAuthor = (name: string): Author => ({
  name,
  addresses: [],
  emails: [],
  urls: [],
  notes: [],
  corresponding: null,
});

export function applyEdits(source: string, edits: TextEdit[]): string {
  let out = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

const mandatory = (c: CommandNode) =>
  c.args.find((a) => !a.optional)?.children ?? [];
const optional = (c: CommandNode) =>
  c.args.find((a) => a.optional)?.children ?? [];
const list = (nodes: Node[]) =>
  keyText(nodes)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function switchFormat(source: string, target: Format): Switched {
  const notes: Finding[] = [];
  const note = (severity: Severity, code: string, message: string) =>
    notes.push({ severity, code: `switch/${code}`, message });
  const refuse = (message: string): Switched => ({
    edits: [],
    notes: [{ severity: 'error', code: 'switch/refused', message }],
  });

  const { root } = parse(source);
  const cls = root.children.find(
    (n): n is CommandNode => n.kind === 'command' && n.name === 'documentclass'
  );
  const doc = root.children.find(
    (n): n is EnvironmentNode =>
      n.kind === 'environment' && n.name === 'document'
  );
  if (!cls || !doc)
    return refuse(
      'Only a whole document can be switched: this one has no \\documentclass, or no \\begin{document}.'
    );
  const from = keyText(mandatory(cls)).trim();
  if (from !== 'article' && from !== 'elsarticle')
    return refuse(
      `The app can’t switch a document from the ${from} class, only from article and elsarticle.`
    );

  const packages = root.children.filter(
    (n): n is CommandNode => n.kind === 'command' && n.name === 'usepackage'
  );
  const loaded = packages.flatMap((p) => list(mandatory(p)));
  const styles = loaded.filter((p) => VENUE_STYLE.test(p));
  const now = from === 'article' ? (styles[0] ?? 'article') : from;
  if (now === target) {
    note('info', 'same', 'The document is already in this format.');
    return { edits: [], notes };
  }

  const edit = new Editor(source);
  const src = (nodes: Node[]) =>
    nodes.length
      ? source.slice(nodes[0].range.start, nodes.at(-1)!.range.end).trim()
      : '';
  const options = list(optional(cls));
  const toEls = target === 'elsarticle';
  const venue = target !== 'article' && !toEls ? target : null;

  // Citations: author–year or numbered, whichever way the class says it.
  const natbib = packages.find((p) => list(mandatory(p)).includes('natbib'));
  const els = from === 'elsarticle' ? elsOptions(options) : null;
  const natbibOptions = els ? els.natbib : natbib && list(optional(natbib));
  const authorYear = els
    ? !!els.natbib?.includes('authoryear')
    : !!natbib &&
      !natbibOptions!.some((o) => /^(numbers|super|sort&compress)$/.test(o));

  // The class and its options.
  const kept = options.filter((o) =>
    /^(1[012]pt|a4paper|letterpaper)$/.test(o)
  );
  const dropped = options.filter(
    (o) =>
      !kept.includes(o) &&
      !/^(preprint|authoryear|numbers?|nonatbib|final|review)$/.test(o)
  );
  if (options.includes('review'))
    note(
      'info',
      'review',
      'elsarticle’s review option set the text double-spaced. The new format doesn’t.'
    );
  if (dropped.length)
    note(
      'warning',
      'options',
      `The class options ${dropped.join(', ')} were left out. Add them back if the new format has them.`
    );
  const classOptions = venue
    ? []
    : toEls
      ? ['preprint', ...kept, ...(authorYear ? ['authoryear'] : [])]
      : kept;
  const head = `\\documentclass${classOptions.length ? `[${classOptions.join(',')}]` : ''}{${toEls ? 'elsarticle' : 'article'}}`;
  const wantsNatbib = els?.natbib && !natbib;
  edit.replace(
    cls.range,
    wantsNatbib
      ? `${head}\n\\usepackage[${els.natbib!.join(',')}]{natbib}`
      : head
  );

  // Packages: the class loads natbib itself, and one venue's style goes.
  const affil = root.children.filter(
    (n): n is CommandNode => n.kind === 'command' && n.name === 'affil'
  );
  const remove = new Set([
    ...styles,
    ...(toEls ? ['natbib', ...(affil.length ? ['authblk'] : [])] : []),
  ]);
  for (const p of packages) {
    const names = list(mandatory(p));
    const left = names.filter((n) => !remove.has(n));
    if (left.length === names.length) continue;
    if (!left.length) edit.cut(p.range);
    else edit.replace(p.args.at(-1)!.range, `{${left.join(',')}}`);
  }
  const layout = loaded.filter((p) => LAYOUT.has(p) && !remove.has(p));
  if (layout.length && target !== 'article')
    note(
      'warning',
      'layout-packages',
      `The document loads ${layout.join(', ')}, which change the page or the headings. ${toEls ? 'elsarticle' : 'The venue’s style'} sets those itself, so take ${layout.length === 1 ? 'it' : 'them'} out unless the venue says otherwise.`
    );
  if (venue) {
    const last = packages.findLast((p) =>
      list(mandatory(p)).some((n) => !remove.has(n))
    );
    const line = `\\usepackage{${venue}}`;
    if (last) edit.insert(last.range.end, `\n${line}`);
    else edit.insert(cls.range.end, `\n${line}`);
    note(
      'warning',
      'style-file',
      `Put ${venue}.sty, from the venue’s page, beside the .tex before you compile it. This app can’t lay it out, so the preview looks like article.`
    );
  }

  // The bibliography style.
  walk(root.children, (n) => {
    if (n.kind !== 'command' || n.name !== 'bibliographystyle') return;
    const old = keyText(mandatory(n)).trim();
    const style = toEls
      ? authorYear
        ? 'elsarticle-harv'
        : 'elsarticle-num'
      : !old.startsWith('elsarticle')
        ? old
        : authorYear
          ? 'plainnat'
          : 'unsrtnat';
    if (style === old) return;
    edit.replace(n.range, `\\bibliographystyle{${style}}`);
    note(
      'info',
      'bibliography-style',
      `The bibliography style ${old} became ${style}.`
    );
  });

  if (from === 'elsarticle') fromElsarticle();
  else if (toEls) fromArticle();
  return { edits: edit.done(), notes };

  /** article's title page, written as elsarticle's frontmatter. */
  function fromArticle() {
    const top = root.children;
    const body = doc!.children;
    const commands = (name: string) =>
      [...top, ...body].filter(
        (n): n is CommandNode => n.kind === 'command' && n.name === name
      );
    const front: Front = {
      title: null,
      titleNotes: [],
      authors: [],
      abstract: null,
      keywords: [],
      highlights: null,
      rest: [],
    };
    for (const t of commands('title')) {
      const { kept: name, thanks } = withoutThanks(mandatory(t));
      front.title = name;
      front.titleNotes = thanks;
      edit.cut(t.range);
    }
    const affiliations = new Map(
      affil.map((a) => [list(optional(a))[0] ?? '', src(mandatory(a))])
    );
    affil.forEach((a) => edit.cut(a.range));
    for (const a of commands('author')) {
      const labels = list(optional(a));
      for (const part of split(mandatory(a), 'and')) {
        const author = articleAuthor(part);
        if (!author) continue;
        author.addresses.push(
          ...labels.flatMap((l) => affiliations.get(l) ?? [])
        );
        front.authors.push(author);
      }
      edit.cut(a.range);
    }
    if (front.authors.some((a) => /,|\band\b/.test(a.name)))
      note(
        'warning',
        'authors',
        'An \\author holds several names. elsarticle wants one \\author for each: split them up, so each can have an address.'
      );
    const abstract = body.find(
      (n): n is EnvironmentNode =>
        n.kind === 'environment' && n.name === 'abstract'
    );
    if (abstract) {
      front.abstract = src(abstract.children);
      edit.cut(abstract.range);
    }
    const keywords = keywordParagraph(body);
    if (keywords) {
      front.keywords = keywords.words;
      edit.cut(keywords.range);
    }
    const text = elsarticleFront(front);
    const title = body.find(
      (n) => n.kind === 'command' && n.name === 'maketitle'
    );
    if (title) edit.replace(title.range, text);
    else if (text !== NO_FRONT) edit.insert(bodyStart(), `\n${text}\n`);
    note(
      'warning',
      'journal',
      'Name the journal with \\journal{…} in the preamble: it goes in the first page’s footer.'
    );
  }

  /** elsarticle's frontmatter, written as article's title page. */
  function fromElsarticle() {
    for (const n of root.children)
      if (n.kind === 'command' && /^(journal|biboptions)$/.test(n.name)) {
        edit.cut(n.range);
        if (n.name === 'biboptions')
          note(
            'warning',
            'biboptions',
            `\\biboptions{${keyText(mandatory(n))}} was left out. Give those options to natbib if you still want them.`
          );
      }
    const env = doc!.children.find(
      (n): n is EnvironmentNode =>
        n.kind === 'environment' && n.name === 'frontmatter'
    );
    if (!env) return;
    const front = elsarticleParts(env);
    const dated = root.children.some(
      (n) => n.kind === 'command' && n.name === 'date'
    );
    edit.insert(
      doc!.range.start,
      [
        `\\title{${front.title ?? ''}${front.titleNotes.map(thanksOf).join('')}}`,
        `\\author{${front.authors.map(articleAuthorText).join(' \\and ')}}`,
        // article prints today's date without one.
        ...(dated ? [] : ['\\date{}']),
        '',
        '',
      ].join('\n')
    );
    const parts = ['\\maketitle'];
    if (front.abstract !== null)
      parts.push(`\\begin{abstract}\n${front.abstract}\n\\end{abstract}`);
    if (front.keywords.length)
      parts.push(`\\noindent\\textbf{Keywords:} ${front.keywords.join(', ')}`);
    if (front.highlights !== null)
      parts.push(
        `\\section*{Highlights}\n\\begin{itemize}\n${front.highlights}\n\\end{itemize}`
      );
    for (const { name, text } of front.rest) {
      parts.push(text.replace(/^/gm, '% '));
      note(
        'warning',
        'front-matter',
        `article has no place for ${name}, so it was kept as a comment after \\maketitle.`
      );
    }
    edit.replace(env.range, parts.join('\n\n'));
  }

  /** Just after \begin{document}. */
  function bodyStart(): number {
    const begin = /^\\begin\s*\{document\}/.exec(
      source.slice(doc!.range.start)
    )!;
    return doc!.range.start + begin[0].length;
  }

  function withoutThanks(nodes: Node[]): { kept: string; thanks: string[] } {
    const thanks: string[] = [];
    let kept = '';
    for (const n of nodes)
      if (n.kind === 'command' && n.name === 'thanks')
        thanks.push(src(mandatory(n)));
      else kept += source.slice(n.range.start, n.range.end);
    return { kept: kept.trim(), thanks };
  }

  /** "Name\thanks{…} \\ Address \\ e-mail". */
  function articleAuthor(nodes: Node[]): Author | null {
    const [first, ...lines] = split(nodes, '\\');
    const { kept: name, thanks } = withoutThanks(first);
    if (!name) return null;
    const author = newAuthor(name);
    const address: string[] = [];
    for (const line of lines) {
      const { kept: text, thanks: more } = withoutThanks(line);
      thanks.push(...more);
      const email = /[^\s{}<>,;:]+@[^\s{}<>,;]+/.exec(text);
      if (email) author.emails.push(email[0]);
      else if (text) address.push(text);
    }
    if (address.length) author.addresses.push(address.join(', '));
    for (const t of thanks)
      if (/correspond/i.test(t) && author.corresponding === null)
        author.corresponding = t;
      else author.notes.push(t);
    return author;
  }

  function keywordParagraph(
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
    const words = src(paragraph)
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

  function elsarticleParts(env: EnvironmentNode): Front {
    const front: Front = {
      title: null,
      titleNotes: [],
      authors: [],
      abstract: null,
      keywords: [],
      highlights: null,
      rest: [],
    };
    // Labels are used before the texts they name are given.
    const texts = new Map<string, string>();
    for (const n of env.children) {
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
    const marked = (nodes: Node[]) => {
      let name = '';
      const marks: Record<string, string[]> = {
        corref: [],
        fnref: [],
        tnoteref: [],
      };
      const text = {
        corref: 'cortext',
        fnref: 'fntext',
        tnoteref: 'tnotetext',
      };
      for (const n of nodes)
        if (n.kind === 'command' && Object.hasOwn(marks, n.name))
          marks[n.name].push(
            ...list(mandatory(n)).flatMap(
              (l) =>
                texts.get(`${text[n.name as keyof typeof text]} ${l}`) ?? []
            )
          );
        else name += source.slice(n.range.start, n.range.end);
      return { name: name.trim(), marks };
    };
    for (const n of env.children) {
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
}

const thanksOf = (text: string) => `\\thanks{${text}}`;

function articleAuthorText(a: Author): string {
  const notes = [
    ...(a.corresponding === null ? [] : [a.corresponding]),
    ...a.notes,
  ];
  return [
    a.name + notes.map(thanksOf).join(''),
    ...a.addresses,
    ...a.emails.map((e) => `\\texttt{${e}}`),
    ...a.urls.map((u) => `\\url{${u}}`),
  ].reduce(
    // LaTeX takes a [ or * after \\ for its own argument.
    (all, line) => `${all}\\\\${/^[[*]/.test(line) ? '{}' : ''} ${line}`
  );
}

const NO_FRONT = '\\begin{frontmatter}\n\\end{frontmatter}';

/** a to z, then a27 on: a label, which the class turns into a letter. */
const letter = (i: number) =>
  i < 26 ? String.fromCharCode(97 + i) : `a${i + 1}`;

function elsarticleFront(f: Front): string {
  const out = ['\\begin{frontmatter}'];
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
      ...a.emails.map((e) => `\\ead{${e}}`)
    );
  }
  out.push(
    ...cor.map((t, i) => `\\cortext[cor${i + 1}]{${t}}`),
    ...fn.map((t, i) => `\\fntext[fn${i + 1}]{${t}}`),
    ...addresses.map((t, i) => `\\address[${letter(i)}]{${t}}`)
  );
  if (f.abstract !== null)
    out.push('\\begin{abstract}', f.abstract, '\\end{abstract}');
  if (f.keywords.length)
    out.push('\\begin{keyword}', f.keywords.join(' \\sep '), '\\end{keyword}');
  out.push('\\end{frontmatter}');
  return out.join('\n');
}

/** The nodes between commands of this name. */
function split(nodes: Node[], command: string): Node[][] {
  const parts: Node[][] = [[]];
  for (const n of nodes)
    if (n.kind === 'command' && n.name === command) parts.push([]);
    else parts.at(-1)!.push(n);
  return parts;
}

/** Collects edits that don't overlap, tidying the lines a cut leaves. */
class Editor {
  source: string;
  edits: TextEdit[] = [];

  constructor(source: string) {
    this.source = source;
  }

  replace(range: Range, text: string) {
    this.edits.push({ start: range.start, end: range.end, text });
  }

  insert(at: number, text: string) {
    this.edits.push({ start: at, end: at, text });
  }

  /** Remove a range, with its line if nothing else is on it. */
  cut({ start, end }: Range) {
    const before = /(^|\n)[ \t]*$/.exec(this.source.slice(0, start));
    const after = /^[ \t]*(\n|$)/.exec(this.source.slice(end));
    if (before && after) {
      const from = before.index + before[1].length;
      let to = end + after[0].length;
      // One blank line is enough where there were two.
      if (/(^|\n)[ \t]*\n$/.test(this.source.slice(0, from)))
        to += /^([ \t]*\n)*/.exec(this.source.slice(to))![0].length;
      this.edits.push({ start: from, end: to, text: '' });
    } else this.edits.push({ start, end, text: '' });
  }

  /** In order; edits that touch become one. */
  done(): TextEdit[] {
    const sorted = this.edits.toSorted(
      (a, b) => a.start - b.start || a.end - b.end
    );
    const out: TextEdit[] = [];
    for (const e of sorted) {
      const last = out.at(-1);
      if (last && e.start <= last.end) {
        last.end = Math.max(last.end, e.end);
        last.text += e.text;
      } else out.push({ ...e });
    }
    return out;
  }
}
