import type { TextEdit } from '../changes/changes.ts';
import type { CommandNode, EnvironmentNode } from '../latex/ast/nodes.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { classLayout } from '../latex/classes/layout.ts';
import { parse } from '../latex/parser/parser.ts';
import { scanCitations, walk } from '../render/bibliography.ts';
import type { Finding, Severity } from '../submission/finding.ts';
import { CLASS_FORMATS, VENUE_FORMATS } from './formats/index.ts';
import { Editor, list, mandatory, optional } from './formats/front.ts';
import type { Doc } from './formats/front.ts';

/**
 * Put a document into another format (ADR 0048): the class and its options,
 * the title page as that class writes it, and the bibliography style. The
 * text is not touched. The result is a list of edits, so comments and
 * tracked changes in the text keep their places, and it is one undo step.
 * What each class does is in formats/. Pure.
 */

/** A class, or the style file of a venue that is set in article. */
export type Format =
  | 'article'
  | 'elsarticle'
  | 'llncs'
  | 'IEEEtran'
  | 'acmart'
  | 'revtex4-2'
  | 'apa7'
  | 'acl'
  | 'icml2027'
  | 'iclr2027_conference'
  | 'neurips_2026'
  | 'tmlr';

export interface Switched {
  edits: TextEdit[];
  /** What was changed and what the author must decide. */
  notes: Finding[];
}

/** Style files of venues whose papers are in article. */
const VENUE_STYLE =
  /^(acl|iclr20\d\d_conference|neurips_20\d\d|icml20\d\d|tmlr)$/;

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

export function applyEdits(source: string, edits: TextEdit[]): string {
  let out = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start))
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

const names = (list: string[]) =>
  list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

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
  const className = keyText(mandatory(cls)).trim();
  const packages = root.children.filter(
    (n): n is CommandNode => n.kind === 'command' && n.name === 'usepackage'
  );
  const loaded = packages.flatMap((p) => list(mandatory(p)));
  const styles = loaded.filter((p) => VENUE_STYLE.test(p));
  const formatOf = (cls: string, style: string | undefined) =>
    VENUE_FORMATS.find((f) => f.class === cls && f.style!.test(style ?? '')) ??
    CLASS_FORMATS.find((f) => f.class === cls);
  const from = formatOf(className, styles[0]);
  if (!from)
    return refuse(
      `The app can’t switch a document from the ${className} class, only from ${names(CLASS_FORMATS.map((f) => f.class))}.`
    );
  // A venue whose style is a file is set in article.
  const to = formatOf(target, undefined) ?? formatOf('article', target)!;
  const venue = to.class === target ? null : target;
  const now = from.class === 'article' ? (styles[0] ?? 'article') : from.class;
  if (now === target) {
    note('info', 'same', 'The document is already in this format.');
    return { edits: [], notes };
  }

  const edit = new Editor(source);
  const options = list(optional(cls));

  // Citations: author–year or numbered, whichever way the class says it.
  const natbib = packages.find((p) => list(mandatory(p)).includes('natbib'));
  const { natbib: byClass, bibliographyStyle: ownStyle } = classLayout(
    analyzeDocument(root).documentClass
  );
  const authorYear = byClass
    ? byClass.includes('authoryear')
    : !!natbib &&
      !list(optional(natbib)).some((o) =>
        /^(numbers|super|sort&compress)$/.test(o)
      );

  // The class and its options.
  const kept = options.filter((o) =>
    /^(1[012]pt|a4paper|letterpaper)$/.test(o)
  );
  const dropped = options.filter(
    (o) =>
      !kept.includes(o) &&
      !/^(preprint|authoryear|numbers?|nonatbib|final|review|runningheads|journal|conference|manuscript|acmsmall|acmlarge|acmtog|sigconf|sigplan|anonymous|nonacm|aps|pr[a-z]+|rmp|physrev|reprint|(two|one)column|(superscript|grouped|unsorted|runin)address|show(pacs|keys)|(no)?(longbibliography|footinbib)|ams(math|symb|fonts)|man|stu|jou|doc|mask|natbib|apacite|biblatex|floatsintext|donotrepeattitle)$/.test(
        o
      )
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
  const classOptions = venue && !to.style ? [] : to.options(kept, authorYear);
  const head = `\\documentclass${classOptions.length ? `[${classOptions.join(',')}]` : ''}{${to.class}}`;
  const natbibOptions = to.natbib === 'numbers' ? ['numbers'] : byClass;
  edit.replace(
    cls.range,
    to.natbib !== 'class' && byClass && !natbib
      ? `${head}\n\\usepackage[${natbibOptions!.join(',')}]{natbib}`
      : head
  );

  // Packages: the class loads natbib itself, and one venue's style goes.
  const affiliations = root.children.some(
    (n) => n.kind === 'command' && n.name === 'affil'
  );
  const remove = new Set([
    ...styles,
    ...(to.natbib === 'class' ? ['natbib', 'cite'] : []),
    ...(to !== from && affiliations ? ['authblk'] : []),
    // llncs has a proof of its own, which amsthm's collides with.
    ...(to.class === 'llncs' ? ['amsthm'] : []),
  ]);
  for (const p of packages) {
    const all = list(mandatory(p));
    const left = all.filter((n) => !remove.has(n));
    if (p === natbib && authorYear && to.natbib === 'numbers')
      edit.replace(p.range, `\\usepackage[numbers]{${left.join(',')}}`);
    else if (left.length === all.length) continue;
    else if (!left.length) edit.cut(p.range);
    else edit.replace(p.args.at(-1)!.range, `{${left.join(',')}}`);
  }
  const layout = loaded.filter((p) => LAYOUT.has(p) && !remove.has(p));
  if (layout.length && target !== 'article')
    note(
      'warning',
      'layout-packages',
      `The document loads ${layout.join(', ')}, which change the page or the headings. ${venue ? 'The venue’s style' : to.class} sets those itself, so take ${layout.length === 1 ? 'it' : 'them'} out unless the venue says otherwise.`
    );
  if (venue) {
    const last = packages.findLast((p) =>
      list(mandatory(p)).some((n) => !remove.has(n))
    );
    const line = `\\usepackage${to.styleOptions ? `[${to.styleOptions}]` : ''}{${venue}}`;
    if (last) edit.insert(last.range.end, `\n${line}`);
    else edit.insert(cls.range.end, `\n${line}`);
    note(
      'warning',
      'style-file',
      `Put ${venue}.sty, from the venue’s page, beside the .tex before you compile it. ${to.style ? 'The preview is made from the numbers the venue publishes, so check the PDF that file makes.' : 'This app can’t lay it out, so the preview looks like article.'}`
    );
  }

  // The bibliography style.
  walk(root.children, (n) => {
    if (n.kind !== 'command' || n.name !== 'bibliographystyle') return;
    const old = keyText(mandatory(n)).trim();
    const style = to.bibliographyStyle(old, authorYear, !!(natbib ?? byClass));
    if (style === old) return;
    if (style === null) {
      edit.cut(n.range);
      return;
    }
    edit.replace(n.range, `\\bibliographystyle{${style}}`);
    note(
      'info',
      'bibliography-style',
      `The bibliography style ${old} became ${style}.`
    );
  });

  // A style the class chose for the document must now be named.
  const listed = doc.children.find(
    (n) => n.kind === 'command' && n.name === 'bibliography'
  );
  const named =
    ownStyle && listed && !scanCitations(doc.children).style
      ? to.bibliographyStyle(ownStyle, authorYear, true)
      : null;
  if (named)
    edit.insert(listed!.range.start, `\\bibliographystyle{${named}}\n`);

  if (from !== to) titlePage();
  return { edits: edit.done(), notes };

  function titlePage() {
    const context: Doc = {
      source,
      top: root.children,
      document: doc!,
      to: to.class,
      edit,
      note,
      src: (nodes) =>
        nodes.length
          ? source.slice(nodes[0].range.start, nodes.at(-1)!.range.end).trim()
          : '',
      commands: (name) =>
        [...root.children, ...doc!.children].filter(
          (n): n is CommandNode => n.kind === 'command' && n.name === name
        ),
    };
    from!.leave?.(context);
    const front = from!.read(context);
    const hasTitle =
      front.at || front.title !== null || front.authors.length > 0;
    if (hasTitle || front.abstract !== null) {
      const { preamble, body } = to.write(front, context);
      if (preamble.length)
        edit.insert(doc!.range.start, [...preamble, '', ''].join('\n'));
      if (front.at) edit.replace(front.at, body);
      else if (body) edit.insert(bodyStart(), `\n${body}\n`);
    }
    to.join?.(context);
  }

  /** Just after \begin{document}. */
  function bodyStart(): number {
    const begin = /^\\begin\s*\{document\}/.exec(
      source.slice(doc!.range.start)
    )!;
    return doc!.range.start + begin[0].length;
  }
}
