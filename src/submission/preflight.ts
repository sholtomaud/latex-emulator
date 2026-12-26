import { imageInfo } from '../images/header.ts';
import { resolveGraphic } from '../images/resolve.ts';
import { keyText, toLatex } from '../latex/ast/to-latex.ts';
import type { CommandNode, Node } from '../latex/ast/nodes.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { styleName, scanCitations, walk } from '../render/bibliography.ts';
import { renderDocument } from '../render/render-document.ts';
import { buildArxivPackage } from './arxiv-package.ts';
import type { ArxivInput } from './arxiv-package.ts';

/**
 * The pre-flight report (ADR 0037): what arXiv would refuse or fail to
 * compile ('error'), what it would accept but the author should look at
 * ('warning'), and what is worth knowing ('info'). Pure.
 *
 * Each rule names the arXiv help page it comes from, read December 2026:
 *   [tex]      https://info.arxiv.org/help/submit_tex.html
 *   [submit]   https://info.arxiv.org/help/submit/index.html
 *   [mistakes] https://info.arxiv.org/help/faq/mistakes.html
 *   [sizes]    https://info.arxiv.org/help/sizes.html
 *   [prep]     https://info.arxiv.org/help/prep.html
 */

export interface Finding {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  /** Where in the source, when it is about a place in it. */
  range?: Range;
}

/** [submit]: a-z A-Z 0-9 _ + - . , = (and / between folders). */
const FILE_NAME = /^[\w+\-.,=/]+$/;
/** [tex]: no hidden files or directories. */
const HIDDEN = /(^|\/)\./;
/** [sizes]: arXiv warns about images over 34 megapixels. */
const MAX_PIXELS = 34_000_000;
/** [prep]: longer abstracts are not accepted. */
const MAX_ABSTRACT = 1920;

/** Packages arXiv can't process, or can't in a pdflatex package. */
const TROUBLE: Record<string, { code: string; message: string }> = {
  ...Object.fromEntries(
    ['fontspec', 'unicode-math', 'polyglossia', 'luacode'].map((p) => [
      p,
      {
        code: 'arxiv/other-compiler',
        message: `The ${p} package needs XeLaTeX or LuaLaTeX, and this package is set up for pdflatex.`,
      },
    ])
  ),
  // [tex]: "arXiv does not support the psfig package any longer".
  psfig: {
    code: 'arxiv/psfig',
    message:
      'arXiv no longer supports the psfig package. Use graphicx and \\includegraphics.',
  },
  // [mistakes]: --shell-escape isn't allowed.
  minted: {
    code: 'arxiv/shell-escape',
    message:
      'The minted package runs another program (--shell-escape), which arXiv doesn’t allow. Use listings instead.',
  },
  biblatex: {
    code: 'arxiv/biblatex',
    message:
      'The bibliography uses biblatex, which this app can’t run, so the package has no references in it. Use natbib with \\bibliography, or add your .bib files to the zip yourself.',
  },
};

/** Classes and packages certainly in TeX Live, so not worth a mention. */
const CLASSES = new Set(
  'article report book letter elsarticle amsart amsbook revtex4-2 IEEEtran acmart llncs scrartcl scrreprt scrbook memoir'.split(
    ' '
  )
);
const PACKAGES = new Set(
  `algorithm algorithm2e algorithmic algorithmicx algpseudocode amsfonts
  amsmath amssymb amsthm appendix array authblk babel bbm bm booktabs braket
  calc cancel caption changepage cite cleveref color colortbl comment csquotes
  dcolumn diagbox doi enumerate enumitem epsfig epstopdf esint etoolbox
  eucal fancyhdr fancyvrb float floatrow fontenc footmisc framed fullpage
  geometry graphics graphicx hyperref ifpdf ifthen inputenc latexsym lineno
  lipsum listings lmodern longtable lscape makecell makeidx marginnote
  mathpazo mathptmx mathrsfs mathtools microtype multicol multirow natbib
  newtxmath newtxtext nicefrac parskip pdflscape pdfpages pgfplots physics
  ragged2e rotating setspace siunitx soul stmaryrd subcaption subfig
  subfigure tabularx tabulary tcolorbox textcomp thmtools threeparttable
  tikz tikz-cd times titlesec titling tocloft todonotes ulem url verbatim
  wasysym wrapfig xcolor xparse xspace xurl`.split(/\s+/)
);

const ORDER = { error: 0, warning: 1, info: 2 };
const number = (n: number) => n.toLocaleString('en-US');
const argument = (c: CommandNode) =>
  keyText(c.args.find((a) => !a.optional)?.children ?? []).trim();

export function preflight(input: ArxivInput): Finding[] {
  const found: Finding[] = [];
  const add = (
    severity: Finding['severity'],
    code: string,
    message: string,
    range?: Range
  ) => found.push({ severity, code, message, ...(range ? { range } : {}) });

  const { root } = parse(input.source);
  const pack = buildArxivPackage(input);
  const images = new Map(input.images.map((i) => [i.name, i.bytes]));
  const { structure, diagnostics } = renderDocument(input.source, {
    bibFiles: input.bibFiles,
    bstStyles: input.bstStyles,
    images: Object.fromEntries(
      input.images.map(({ name, bytes }) => [
        name,
        // An unreadable file is reported below, not as missing.
        { url: '', info: imageInfo(bytes) ?? { type: 'pdf' as const } },
      ])
    ),
  });
  for (const d of diagnostics) {
    const severity = severityOf(d, pack.bibliography);
    if (severity) add(severity, d.code, d.message, d.range);
  }

  if (!structure.documentClass)
    add(
      'error',
      'arxiv/no-documentclass',
      'There is no \\documentclass, so pdflatex can’t compile this document.'
    );

  const scan = scanCitations(structure.body);
  if (scan.bibliography && pack.bibliography === 'bib') {
    const style = styleName(scan);
    if (style)
      add(
        'warning',
        'arxiv/no-bbl',
        `The app doesn’t have the bibliography style “${style}”, so the package holds the .bib entries and arXiv runs BibTeX on them. If ${style}.bst came with a journal’s template, add it to the zip.`,
        scan.style!.range
      );
    else
      add(
        'error',
        'arxiv/no-bibliography-style',
        '\\bibliography has no \\bibliographystyle, so BibTeX stops and the paper has no references.',
        scan.bibliography.range
      );
  }

  let abstract: string | undefined;
  let comments = 0;
  let titled: CommandNode | undefined;
  let todayAt: Range | undefined;
  let spaced: Range | undefined;
  const checked = new Set<string>();
  const unfamiliar: string[] = [];

  const visit = (n: Node): void => {
    if (n.kind === 'math') walk(n.children, visit);
    else if (n.kind === 'comment') {
      if (/[^%\s]/.test(n.value)) comments++;
    } else if (n.kind === 'environment') {
      if (n.name === 'abstract') abstract ??= plain(n.children);
      if (n.name === 'doublespace') spaced ??= n.range;
    } else if (n.kind === 'command') command(n);
  };
  const command = (c: CommandNode) => {
    switch (c.name) {
      case 'documentclass': {
        const name = argument(c);
        const options = structure.documentClass?.options ?? [];
        if (name && !CLASSES.has(name)) unfamiliar.push(`${name}.cls`);
        if (
          options.includes('referee') ||
          (name === 'elsarticle' && options.includes('review'))
        )
          spaced ??= c.range;
        return;
      }
      case 'usepackage':
        for (const name of argument(c)
          .split(',')
          .map((p) => p.trim())) {
          const trouble = Object.hasOwn(TROUBLE, name) && TROUBLE[name];
          if (trouble) add('error', trouble.code, trouble.message, c.range);
          else if (name && !PACKAGES.has(name)) unfamiliar.push(`${name}.sty`);
        }
        return;
      case 'input':
      case 'include':
      case 'subfile':
        add(
          'error',
          'arxiv/other-files',
          `\\${c.name}{${argument(c)}} reads another file, and the package holds only this document. Paste its text here instead.`,
          c.range
        );
        return;
      case 'includegraphics':
        figure(c);
        return;
      case 'maketitle':
        titled ??= c;
        return;
      case 'today':
        todayAt ??= c.range;
        return;
      case 'doublespacing':
        spaced ??= c.range;
    }
  };
  const figure = (c: CommandNode) => {
    const arg = [...c.args].reverse().find((a) => !a.optional);
    const name = resolveGraphic(
      keyText(arg?.children ?? []),
      [...images.keys()],
      structure.graphicsPath
    );
    if (name === null || checked.has(name)) return;
    checked.add(name);
    if (!FILE_NAME.test(name) || HIDDEN.test(name))
      add(
        'error',
        'arxiv/file-name',
        `arXiv refuses the file name “${name}”: use only letters, digits and _ + - . , = (and no leading dot). Rename the image, here and in Images.`,
        c.range
      );
    const info = imageInfo(images.get(name)!);
    if (!info)
      add(
        'error',
        'arxiv/unreadable-image',
        `“${name}” is not a PNG, JPEG or PDF file, so pdflatex can’t include it.`,
        c.range
      );
    else if (info.type !== 'pdf' && info.widthPx * info.heightPx > MAX_PIXELS)
      add(
        'warning',
        'arxiv/large-image',
        `“${name}” is ${number(info.widthPx)} × ${number(info.heightPx)} pixels. arXiv warns about images over 34 megapixels: save it smaller.`,
        c.range
      );
  };
  walk(root.children, visit);

  // article.cls: \@date is \today until \date says otherwise.
  // elsarticle's \maketitle prints no date.
  if (
    !todayAt &&
    titled &&
    !structure.metadata.date &&
    structure.documentClass?.name === 'article'
  )
    todayAt = titled.range;
  if (todayAt)
    add(
      'warning',
      'arxiv/today',
      'The date is today’s, and changes whenever arXiv rebuilds the PDF. Write the date out, such as \\date{1 May 2026}.',
      todayAt
    );
  if (spaced)
    add(
      'warning',
      'arxiv/double-spaced',
      'The document is set double-spaced, for referees. arXiv asks for normal spacing.',
      spaced
    );

  if (abstract === undefined)
    add(
      'info',
      'arxiv/no-abstract',
      'There is no abstract environment. arXiv’s form asks for an abstract.'
    );
  else if ([...abstract].length > MAX_ABSTRACT)
    add(
      'error',
      'arxiv/long-abstract',
      `The abstract is ${number([...abstract].length)} characters, and arXiv’s form takes at most ${number(MAX_ABSTRACT)}. Shorten the copy you paste there.`
    );
  if (unfamiliar.length)
    add(
      'info',
      'arxiv/check-packages',
      `arXiv has only what is in TeX Live. If any of these came with a template, add the file to the zip: ${unfamiliar.join(', ')}.`
    );
  if (comments)
    add(
      'info',
      'arxiv/comments',
      `arXiv publishes the source, so anyone can read its ${comments === 1 ? 'comment' : `${comments} comments`}.`
    );

  return found.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/** The abstract as it would be pasted into arXiv's form. */
const plain = (nodes: Node[]) => toLatex(nodes).replace(/\s+/g, ' ').trim();

/** What an emulator diagnostic means for arXiv; null when it means nothing. */
function severityOf(
  d: Diagnostic,
  bibliography: 'bbl' | 'bib' | 'none'
): Finding['severity'] | null {
  switch (d.code) {
    // Real pdflatex knows the page numbers.
    case 'ref/pageref':
    case 'ref/toc-pages':
    // Reported as arxiv/no-bbl and arxiv/no-bibliography-style.
    case 'ref/unknown-bibliography-style':
    case 'ref/missing-bibliography-style':
      return null;
    case 'ref/missing-bib-file':
      return bibliography === 'bbl' ? 'warning' : 'error';
  }
  // What the emulator itself doesn't support is no concern of arXiv's.
  if (d.source === 'syntax') return d.severity === 'error' ? 'error' : null;
  return d.severity === 'error'
    ? 'error'
    : d.severity === 'warning'
      ? 'warning'
      : null;
}

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The report's one-line verdict. */
export function summary(findings: readonly Finding[]): string {
  const of = (s: Finding['severity']) =>
    findings.filter((f) => f.severity === s).length;
  const errors = of('error');
  const warnings = of('warning');
  const things = count(warnings, 'thing', 'things');
  if (errors)
    return `${count(errors, 'problem', 'problems')} to fix before you submit${warnings ? `, and ${things} to check` : ''}.`;
  if (warnings) return `No blocking problems. ${things} to check first.`;
  return 'Ready for arXiv: no problems found.';
}
