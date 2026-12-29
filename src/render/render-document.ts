import { parse } from '../latex/parser/parser.ts';
import {
  analyzeDocument,
  packageOptions,
  plainText,
} from '../latex/document/structure.ts';
import type { DocumentStructure } from '../latex/document/structure.ts';
import { classLayout } from '../latex/classes/layout.ts';
import type { CiteNumbers, ClassLayout } from '../latex/classes/layout.ts';
import type { ArticleGeometry } from '../latex/classes/article.ts';
import { applyPreamblePage } from '../latex/classes/geometry-package.ts';
import { THEOREM_NAMES, lookupCommand } from '../latex/commands/registry.ts';
import { closestName } from '../latex/suggest.ts';
import type {
  ArgNode,
  CommandNode,
  EnvironmentNode,
  MathNode,
  Node,
} from '../latex/ast/nodes.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';
import type { Range } from '../latex/source.ts';
import { h } from './hnode.ts';
import type { HChild, HElement } from './hnode.ts';
import { applyAccent, formatToday, typesetText } from './typeset-text.ts';
import {
  CITE_COMMANDS,
  buildBibliography,
  citeKeys,
  natbibPackageOptions,
  scanCitations,
  styleName,
} from './bibliography.ts';
import type { Bibliography } from './bibliography.ts';
import { formatCitation, natbibOptions, setCitestyle } from './natbib.ts';
import type { CitationMode, NatbibOptions } from './natbib.ts';
import { keyText, toLatex } from '../latex/ast/to-latex.ts';
import { alignmentRows, mathToMathML } from '../latex/math/mathml.ts';
import type { AlignmentRow, MathLabel } from '../latex/math/mathml.ts';
import { parseColumnSpec, tabularRows } from './tabular.ts';
import type { Column } from './tabular.ts';
import type { LengthContext } from './lengths.ts';
import { columnWidth, toBp } from '../latex/classes/article.ts';
import { graphicsBox, parseKeyval } from './graphics.ts';
import { resolvePreviewGraphic } from '../images/resolve.ts';
import { naturalSizeBp } from '../images/header.ts';
import type { PreviewImageInfo } from '../images/header.ts';
import { DEFAULT_LST, applyLstOptions } from '../latex/listings/options.ts';
import type { LstSettings } from '../latex/listings/options.ts';
import type { LstLanguage } from '../latex/listings/language-types.ts';
import { fontClasses, inlineListing, listingLines } from './listings.ts';
import { parseLength } from './lengths.ts';
import type { TextNode, VerbNode, VerbatimNode } from '../latex/ast/nodes.ts';
import { Roman } from '../latex/classes/numerals.ts';
import { acmOptions } from '../latex/classes/acmart.ts';
import { apaOptions } from '../latex/classes/apa7.ts';
import { icmlFront } from '../latex/classes/icml.ts';
import { isAnonymous, isIcml } from '../latex/classes/venues.ts';
import { aclTitle, icmlHeads, icmlNotes, icmlTitle } from './classes/venues.ts';
import { apaHeads, apaTitle } from './classes/apa7.ts';
import { acmHeads, acmReceived, acmTitle } from './classes/acmart.ts';
import { authorMark, ieeeHeads, ieeeTitle } from './classes/ieeetran.ts';
import { elsFrontmatter, elsOptions } from '../latex/classes/elsarticle.ts';
import type { ElsOptions } from '../latex/classes/elsarticle.ts';
import { splitAt } from '../latex/classes/llncs.ts';
import { revtexOptions } from '../latex/classes/revtex.ts';
import { revtexHeads, revtexTitle } from './classes/revtex.ts';
import { newTheorems } from '../latex/theorems.ts';
import type { TheoremDef } from '../latex/theorems.ts';
import { llncsHeads, llncsTitle } from './classes/llncs.ts';
import type { PageText } from './page-text.ts';
import { algorithmicLines } from '../latex/algorithmic/lines.ts';
import type { AlgPart } from '../latex/algorithmic/lines.ts';
import { boxExtent, textWidth } from './extent.ts';
import {
  claim,
  joinText,
  mappedText,
  replaceIn,
  textOf,
  typesetSource,
} from './sources.ts';

export interface RenderOptions {
  /** Date used for \today (defaults to now). */
  today?: Date;
  /** The references library: .bib sources by name, read by \bibliography. */
  bibFiles?: Record<string, string>;
  /** Available .bst styles by name, e.g. { plainnat: '…' }. */
  bstStyles?: Record<string, string>;
  /**
   * The document's images by name (ADR 0013), with the blob: URL the
   * preview made for each. Only these URLs ever become an image source.
   */
  images?: Record<string, { url: string; info: PreviewImageInfo }>;
  /**
   * listings' language definitions (src/latex/listings/languages.ts),
   * loaded lazily by the preview for documents that use listings.
   */
  lstLanguages?: Record<string, LstLanguage>;
  /** Record which source each piece of the page came from (ADR 0043). */
  sources?: boolean;
}

export interface RenderResult {
  /** <article class="latex-document"> … */
  tree: HElement;
  structure: DocumentStructure;
  geometry: ArticleGeometry;
  /** Parse, structure and render diagnostics, in that order. */
  diagnostics: Diagnostic[];
  /**
   * Only what rendering finds (references, citations, the bibliography,
   * images): the language worker reports the parse and structure ones
   * (ADR 0026).
   */
  renderDiagnostics: Diagnostic[];
  /** Plain-text title, e.g. for the PDF file name. */
  title: string;
  /**
   * \includegraphics, in order and without repeats: the images used (with
   * an SVG drawn for a PDF, #122), and the names nothing was found for.
   */
  graphics: { used: string[]; missing: string[] };
  /**
   * The class's footer on the first page (elsarticle's \ps@pprintTitle:
   * "Preprint submitted to …" left, the date right), when it has one.
   */
  firstPageFooter?: { left: string; right: string };
  /** What else the class puts in the pages' margins (ADR 0073). */
  pageText?: PageText[];
  /** ClassLayout's: the space under the title is measured (ADR 0076). */
  titleGap?: ClassLayout['titleGap'];
}

/** " H" for float.sty's [H]: set here, in the main list (\float@endH). */
const floatH = (env: EnvironmentNode) =>
  /H/.test(keyText(env.args.find((a) => a.optional)?.children ?? []))
    ? ' H'
    : '';

/** A length in em, to 4 places (as the TFMs give them). */
const emLength = (v: number) => `${Number(v.toFixed(4))}em`;

/**
 * A bold label in a box of its TeX width: the browser rounds glyph
 * advances to whole pixels, which would move the text after it.
 */
const labelBox = (text: string, cls: string) =>
  h(
    'span',
    { class: cls, style: `width: ${emLength(textWidth(text, 'bf'))}` },
    [text]
  );

/** Text-font commands → CSS class (or element). */
const TEXT_COMMANDS: Record<string, string> = {
  textbf: 'bf',
  textit: 'it',
  textsl: 'sl',
  textsc: 'sc',
  texttt: 'tt',
  textrm: 'rm',
  textsf: 'sf',
  textup: 'up',
  textmd: 'md',
  textnormal: 'normalfont',
};

/** Declarations → CSS class ('em' becomes an <em> element). */
const PARAGRAPH_DECLARATIONS = new Set([
  'centering',
  'raggedright',
  'raggedleft',
]);

const DECLARATIONS: Record<string, string> = {
  bfseries: 'bf',
  mdseries: 'md',
  itshape: 'it',
  slshape: 'sl',
  upshape: 'up',
  scshape: 'sc',
  ttfamily: 'tt',
  rmfamily: 'rm',
  sffamily: 'sf',
  normalfont: 'normalfont',
  em: 'em',
  centering: 'centering',
  raggedright: 'raggedright',
  raggedleft: 'raggedleft',
  tiny: 'size-tiny',
  scriptsize: 'size-scriptsize',
  footnotesize: 'size-footnotesize',
  small: 'size-small',
  normalsize: 'size-normalsize',
  large: 'size-large',
  Large: 'size-Large',
  LARGE: 'size-LARGE',
  huge: 'size-huge',
  Huge: 'size-Huge',
};

const SYMBOLS: Record<string, string> = {
  '%': '%',
  $: '$',
  '&': '&',
  '#': '#',
  _: '_',
  '{': '{',
  '}': '}',
  ' ': ' ',
  ',': ' ',
  '-': '­',
  '/': '',
  '@': '',
  ldots: '…',
  dots: '…',
  textellipsis: '…',
  textbackslash: '\\',
  textasciicircum: '^',
  textasciitilde: '~',
  textendash: '–',
  textemdash: '—',
  textbullet: '•',
  textquoteleft: '‘',
  textquoteright: '’',
  textquotedblleft: '“',
  textquotedblright: '”',
  S: '§',
  P: '¶',
  dag: '†',
  ddag: '‡',
  copyright: '©',
  textregistered: '®',
  texttrademark: '™',
  pounds: '£',
  ss: 'ß',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  o: 'ø',
  O: 'Ø',
  aa: 'å',
  AA: 'Å',
  l: 'ł',
  L: 'Ł',
  i: 'ı',
  j: 'ȷ',
};

/** Headings, the highest first; \chapter only where the class has it. */
const SECTIONS = ['chapter', 'section', 'subsection', 'subsubsection'];
const BLOCK_COMMANDS = new Set([
  ...SECTIONS,
  'appendices',
  'appendix',
  'listoffigures',
  'listoftables',
  'paragraph',
  'subparagraph',
  'keywords',
  'maketitle',
  'twocolumn',
  'vskip',
  'icmltitle',
  'printAffiliationsAndNotice',
  'caption',
  'tableofcontents',
  'bibliography',
  'par',
  'newpage',
  'clearpage',
  'noindent',
  'figurenote',
  'tablenote',
]);
const IGNORED = new Set([
  'icmltitlerunning',
  'icmlauthor',
  'icmlsetsymbol',
  'icmlaffiliation',
  'icmlcorrespondingauthor',
  'icmlkeywords',
  'icmlEqualContribution',
  'pagestyle',
  'documentclass',
  'usepackage',
  'title',
  'author',
  'date',
  'indent',
  'item',
  'thanks',
  'and',
  'And',
  'AND',
  'bibliographystyle',
  'nocite',
  'bibitem',
  'newtheorem',
  'theoremstyle',
  'numberwithin',
  'subtitle',
  'institute',
  'titlerunning',
  'authorrunning',
  'toctitle',
  'tocauthor',
  'markboth',
  'IEEEoverridecommandlockouts',
  'IEEEpeerreviewmaketitle',
  'protect',
  // What apa7's \\maketitle prints (apaFront).
  'shorttitle',
  'authorsnames',
  'authorsaffiliations',
  'abstract',
  'course',
  'professor',
  'duedate',
  'note',
  // What acmart's \\maketitle prints (acmFront).
  'shortauthors',
  'email',
  'affiliation',
  'additionalaffiliation',
  'orcid',
  'authornote',
  'authornotemark',
  'titlenote',
  'subtitlenote',
  'authorsaddresses',
  'ccsdesc',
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
  'citestyle',
  'setcitestyle',
  'showISBNx',
  'showISBNxiii',
  'showISSN',
  'showLCCN',
  'showCODEN',
  'Description',
  // What revtex4-2's \\maketitle prints (revtexFront).
  'noaffiliation',
  'collaboration',
  'altaffiliation',
  'homepage',
  'preprint',
  'pacs',
  'revised',
  'accepted',
  'published',
  'squeezetable',
  'selectlanguage',
  'BibitemOpen',
]);

const LIST_TAGS: Record<string, string> = {
  itemize: 'ul',
  enumerate: 'ol',
  description: 'ul',
};
const MATH_ENVS = new Set([
  'equation',
  'equation*',
  'displaymath',
  'math',
  'align',
  'align*',
  'gather',
  'gather*',
  'multline',
  'multline*',
]);
/** Most cells in one display row the CSS grid supports (cols-1 … cols-8). */
const MAX_CELLS = 8;

/** A \section entry for \tableofcontents (collected in the first pass). */
interface TocEntry {
  level: number;
  number: string;
  title: HChild[];
  /** The chapter a figure or table is in. */
  chapter?: string;
}

/** What the first pass learnt, like LaTeX's .aux file. */
interface Aux {
  labels: Map<string, string>;
  toc: TocEntry[];
  /** The figures' captions, and the tables'. */
  captions: Record<string, TocEntry[]>;
}

interface Context {
  typewriter: boolean;
  listDepth: { itemize: number; enumerate: number; total: number };
}

/** Where we are relative to the previous block, for LaTeX's indentation rules. */
type After = 'start' | 'heading' | 'block' | 'par';

export function renderDocument(
  src: string,
  options: RenderOptions = {}
): RenderResult {
  const parsed = parse(src);
  const structure = analyzeDocument(parsed.root);
  const layout = classLayout(structure.documentClass);
  const els =
    structure.documentClass?.name === 'elsarticle'
      ? elsOptions(structure.documentClass.options)
      : null;
  const { geometry, diagnostics: geometryDiagnostics } = applyPreamblePage(
    layout.geometry,
    parsed.root.children,
    structure.documentClass?.options ?? []
  );
  const natbib = classNatbib(layout, parsed.root.children);
  const scan = scanCitations(structure.body, structure.documentClass);
  const docEnv = parsed.root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  const bibliography = buildBibliography(scan, {
    ...options,
    // \end{document} is the last 14 characters of the environment.
    endOfDocument: docEnv
      ? docEnv.range.end - '\\end{document}'.length
      : undefined,
  });
  // plainnat, abbrvnat, unsrtnat and elsarticle-harv/-num-names expect
  // natbib: without it article prints the whole \bibitem[Author(Year)]
  // label, which is rarely what was meant.
  const style = styleName(scan) ?? '';
  if (
    !natbib &&
    scan.style &&
    /nat$|^elsarticle-(harv|num-names)$/.test(style) &&
    docEnv
  )
    bibliography.diagnostics.push({
      range: scan.style.range,
      severity: 'info',
      code: 'ref/natbib-style-without-natbib',
      message: `${style} is a natbib style: without \\usepackage{natbib}, citations and the bibliography show its full [Author(Year)] labels.`,
      source: 'ref',
      fixes: [
        {
          title: 'Add \\usepackage{natbib}',
          edits: [
            {
              range: { start: docEnv.range.start, end: docEnv.range.start },
              text: '\\usepackage{natbib}\n',
            },
          ],
        },
      ],
    });
  const punctuation = natbibOptions(natbib ?? [], styleName(scan));
  for (const n of [...parsed.root.children, ...structure.body])
    if (
      n.kind === 'command' &&
      (n.name === 'setcitestyle' || n.name === 'citestyle')
    )
      setCitestyle(punctuation, toLatex(n.args[0]?.children ?? []));
  // natbib switches the whole document to numerical citations as soon as one
  // \bibitem has no author–year label.
  if ([...bibliography.labels.values()].some((l) => l.numeric))
    punctuation.numbers = true;
  const citations: Citations = {
    bibliography,
    mode: natbib ? 'natbib' : 'classic',
    natbib: punctuation,
    noteKeys: scan.noteKeys ?? new Map(),
  };
  const today = options.today ?? new Date();
  // Two passes, like LaTeX and its .aux file: the first learns where every
  // \label points and what the table of contents holds; the second renders
  // with them (forward references included). Only its diagnostics count.
  const lengths: LengthContext = {
    textwidth: toBp(geometry.textWidth),
    ...(geometry.columnSep === undefined
      ? {}
      : { linewidth: toBp(columnWidth(geometry)) }),
    em: toBp(geometry.em),
    // cmr10's x-height is 0.430554 of its quad.
    ex: toBp(geometry.em) * 0.430554,
  };
  const acm =
    structure.documentClass?.name === 'acmart'
      ? acmOptions(structure.documentClass.options)
      : null;
  const revtex =
    structure.documentClass?.name === 'revtex4-2'
      ? revtexOptions(structure.documentClass.options)
      : null;
  const apa =
    structure.documentClass?.name === 'apa7'
      ? apaOptions(structure.documentClass.options)
      : null;
  const theorems = newTheorems(
    parsed.root.children,
    layout.theorems,
    layout.theoremStyle
  );
  const algNoend =
    packageOptions(parsed.root.children, 'algpseudocode')?.includes('noend') ??
    false;
  const pass = (aux: Aux) => {
    const r = new Renderer(structure, today, citations, aux);
    r.lengths = lengths;
    r.images = options.images ?? {};
    r.lstLanguages = options.lstLanguages ?? {};
    r.listingsPreamble(parsed.root.children);
    r.algNoend = algNoend;
    r.elsarticle = els;
    r.layout = layout;
    r.twocolumn = geometry.columnSep !== undefined;
    r.within = countersWithin(layout, parsed.root.children);
    r.theorems = theorems;
    r.root = parsed.root.children;
    return r;
  };
  const first = pass({
    labels: new Map(),
    toc: [],
    captions: { figure: [], table: [] },
  });
  first.renderBlocks(structure.body, first.rootContext());
  const renderer = pass({
    labels: first.labelsOut,
    toc: first.tocOut,
    captions: first.captionsOut,
  });
  renderer.sources = options.sources ?? false;
  renderer.source = src;
  const blocks = renderer.renderBlocks(structure.body, renderer.rootContext());
  if (layout.otherOptions?.length && structure.documentClass)
    renderer.warn(
      parsed.root.children.find(
        (n) => n.kind === 'command' && n.name === 'documentclass'
      )!.range,
      'syntax/class-option',
      `The emulator doesn’t lay out ${structure.documentClass.name}’s ${layout.otherOptions.join(', ')}: the preview and the PDF show the class without. The LaTeX is right as it is.`,
      'info'
    );
  if (acm)
    blocks.push(
      ...acmReceived(parsed.root.children, (nodes) =>
        tidy(renderer.renderInline(nodes, renderer.rootContext()))
      )
    );
  blocks.push(...renderer.takeFloats());
  if (renderer.footnotes.length)
    blocks.push(h('section', { class: 'footnotes' }, renderer.footnotes));
  return {
    tree: h(
      'article',
      {
        class: [
          'latex-document',
          ...(layout.css ? [layout.css] : []),
          ...(geometry.columnSep === undefined ? [] : ['twocolumn']),
        ].join(' '),
      },
      blocks
    ),
    ...(els && (els.mode === 'preprint' || els.mode === 'review')
      ? {
          firstPageFooter: {
            left: `Preprint submitted to ${preambleText(parsed.root.children, 'journal') || 'Elsevier'}`,
            right: structure.metadata.date
              ? plainText(structure.metadata.date).replace(/\s+/g, ' ').trim()
              : formatToday(today),
          },
        }
      : {}),
    ...(layout.css?.startsWith('ieee')
      ? {
          pageText: ieeeHeads(
            parsed.root.children,
            structure.documentClass?.options ?? []
          ),
        }
      : {}),
    ...(isIcml(structure.documentClass?.style)
      ? { pageText: icmlHeads(parsed.root.children, geometry.textWidth) }
      : {}),
    ...(revtex ? { pageText: revtexHeads(parsed.root.children, revtex) } : {}),
    ...(apa ? { pageText: apaHeads(parsed.root.children, apa) } : {}),
    ...(acm ? { pageText: acmHeads(parsed.root.children, acm, today) } : {}),
    ...(layout.titleGap ? { titleGap: layout.titleGap } : {}),
    ...(structure.documentClass?.name === 'llncs' &&
    structure.documentClass.options.includes('runningheads')
      ? { pageText: llncsHeads(parsed.root.children, geometry.textWidth) }
      : {}),
    structure,
    geometry,
    diagnostics: [
      ...parsed.diagnostics,
      ...structure.diagnostics,
      ...geometryDiagnostics,
      ...bibliography.diagnostics,
      ...renderer.diagnostics,
    ],
    renderDiagnostics: [
      ...geometryDiagnostics,
      ...bibliography.diagnostics,
      ...renderer.diagnostics,
    ],
    title: plainText(structure.metadata.title ?? []).trim(),
    graphics: {
      used: [...renderer.graphicsUsed],
      missing: [...renderer.graphicsMissing],
    },
  };
}

/**
 * natbib's options: elsarticle loads natbib itself with [numbers] or
 * [round,authoryear], plus \biboptions{…} (elsarticle.cls); otherwise only
 * an explicit \usepackage[…]{natbib} counts.
 */
function classNatbib(layout: ClassLayout, nodes: Node[]): string[] | null {
  const loaded = natbibPackageOptions(nodes);
  if (!layout.natbib) return loaded;
  const extra = preambleText(nodes, 'biboptions')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return [...layout.natbib, ...(loaded ?? []), ...extra];
}

/** How many \\sections follow \\appendix. */
function countAppendices(body: Node[]): number {
  const at = body.findIndex(
    (n) => n.kind === 'command' && n.name === 'appendix'
  );
  return body
    .slice(at + 1)
    .filter((n) => n.kind === 'command' && n.name === 'section').length;
}

/** report.cls's \@addtoreset{…}{chapter}, and amsmath's \numberwithin. */
function countersWithin(
  layout: ClassLayout,
  nodes: Node[]
): Map<string, string> {
  const out = new Map<string, string>();
  if (layout.chapters)
    for (const c of ['equation', 'figure', 'table', 'lstlisting'])
      out.set(c, 'chapter');
  for (const n of nodes) {
    if (n.kind !== 'command' || n.name !== 'numberwithin') continue;
    const [counter, within] = n.args.map((a) => keyText(a.children).trim());
    if (counter && SECTIONS.includes(within)) out.set(counter, within);
  }
  return out;
}

/** The plain text of a preamble command's argument, e.g. \journal{…}. */
function preambleText(nodes: Node[], name: string): string {
  for (const n of nodes) {
    if (n.kind === 'environment' && n.name === 'document') break;
    if (n.kind === 'command' && n.name === name)
      return plainText(lastMandatory(n)?.children ?? [])
        .replace(/\s+/g, ' ')
        .trim();
  }
  return '';
}

interface Citations {
  bibliography: Bibliography;
  mode: CitationMode;
  natbib: NatbibOptions;
  /** \\footnotes the class sets in the bibliography, by their keys. */
  noteKeys: ReadonlyMap<Node, string>;
}

class Renderer {
  structure: DocumentStructure;
  today: Date;
  citations: Citations;
  diagnostics: Diagnostic[] = [];
  footnotes: HElement[] = [];
  aux: Aux;
  /** Labels defined in this pass (the first wins, as in LaTeX). */
  labelsOut = new Map<string, string>();
  tocOut: TocEntry[] = [];
  /** What \label refers to here: LaTeX's \@currentlabel. */
  currentRef = '';
  /** The keys cited so far (natbib's longnamesfirst). */
  cited = new Set<string>();
  /** The sections open here, by number: chapter first where there are any. */
  sections: number[] = [];
  /** After \appendix, whose first level has letters. */
  appendix = false;
  /** revtex's \\appendix*: its heading has no letter. */
  onlyAppendix = false;
  /** \numberwithin's, and the class's: what each counter starts again in. */
  within = new Map<string, string>();
  /** The captions of each kind, for \listoffigures. */
  captionsOut: Record<string, TocEntry[]> = { figure: [], table: [] };
  counters: Record<string, number> = {
    footnote: 0,
    equation: 0,
    table: 0,
    figure: 0,
    lstlisting: 0,
    algorithm: 0,
  };
  /** The float being rendered (\\caption numbers within it). */
  float: 'table' | 'figure' | 'algorithm' | null = null;
  /** Floats kept for the end (ClassLayout's floatsAtEnd). */
  floatsLater: HElement[] = [];
  /** algpseudocode's noend option: no "end …" lines. */
  algNoend = false;
  /** Lengths for p{…} columns and \\includegraphics, in bp. */
  lengths: LengthContext = { textwidth: 345, em: 10, ex: 4.3 };
  images: NonNullable<RenderOptions['images']> = {};
  graphicsUsed = new Set<string>();
  graphicsMissing = new Set<string>();
  /** elsarticle's options when the document uses that class (ADR 0018). */
  elsarticle: ElsOptions | null = null;
  /** What the document's class decides (ADR 0073). */
  layout: ClassLayout = classLayout(undefined);
  twocolumn = false;
  /** Theorem-like environments: the class's and \\newtheorem's. */
  theorems: Record<string, TheoremDef> = {};
  /** Counters for theorems, by name. */
  theoremCounts = new Map<string, number>();
  /** The whole document, for title pages whose commands are anywhere. */
  root: Node[] = [];
  lstLanguages: Record<string, LstLanguage> = {};
  /** listings' settings so far (\lstset), and its named styles. */
  lst: LstSettings = DEFAULT_LST;
  lstStyles = new Map<string, string>();
  /** Record sources: off while rendering LaTeX the document doesn't hold. */
  sources = false;
  /** The document's source (set while recording sources). */
  source = '';
  /** The line number after the last listing (firstnumber=last). */
  lstNextLine = 1;

  constructor(
    structure: DocumentStructure,
    today: Date,
    citations: Citations,
    aux: Aux
  ) {
    this.structure = structure;
    this.today = today;
    this.citations = citations;
    this.aux = aux;
  }

  /** What \url prints: hyperref drops the backslash of \%, url.sty doesn't. */
  address(text: string): string {
    return this.structure.packages.includes('hyperref')
      ? text.replace(/\\([%#_&])/g, '$1')
      : text;
  }

  /** \label{key} at the current counter. */
  defineLabel(key: string, range: Range) {
    if (this.labelsOut.has(key)) {
      this.warn(
        range,
        'ref/duplicate-label',
        `Label "${key}" is defined more than once; references use the first.`,
        'warning',
        'ref'
      );
      return;
    }
    this.labelsOut.set(key, this.currentRef);
  }

  /** `range` drew `nodes`, where they have no closer source. */
  from(range: Range, nodes: HChild[]): HChild[] {
    return this.sources ? claim(nodes, range) : nodes;
  }

  /** Render LaTeX made for the document: its ranges are another text's. */
  generated<T>(render: () => T): T {
    const outer = this.sources;
    this.sources = false;
    try {
      return render();
    } finally {
      this.sources = outer;
    }
  }

  rootContext(): Context {
    return {
      typewriter: false,
      listDepth: { itemize: 0, enumerate: 0, total: 0 },
    };
  }

  warn(
    range: Range,
    code: string,
    message: string,
    severity: Diagnostic['severity'] = 'warning',
    source: Diagnostic['source'] = 'syntax',
    fixes?: Diagnostic['fixes']
  ) {
    const d: Diagnostic = { range, code, message, severity, source };
    if (fixes) d.fixes = fixes;
    this.diagnostics.push(d);
  }

  // ------------------------------------------------------------ blocks

  isBlock(n: Node): boolean {
    switch (n.kind) {
      case 'parbreak':
      case 'environment':
      case 'verbatim':
        return true;
      case 'math':
        return n.display;
      case 'command':
        return BLOCK_COMMANDS.has(n.name);
      case 'group':
        return n.children.some((c) => this.isBlock(c));
      default:
        return false;
    }
  }

  /**
   * Render a list of nodes in vertical mode: paragraphs and block elements.
   * `after` carries the indentation state in from the caller.
   */
  renderBlocks(
    nodes: Node[],
    ctx: Context,
    after: After = 'start'
  ): HElement[] {
    const blocks: HElement[] = [];
    let inline: HChild[] = [];
    let noindent = false;
    let runIn: HElement | undefined;

    const flush = () => {
      const content = tidy(inline);
      inline = [];
      if (!content.length && !runIn) return;
      const children = runIn ? [runIn, ...content] : content;
      const unindented =
        noindent ||
        (after === 'heading' && !this.layout.indentAfterHeading) ||
        after === 'block';
      const cls = runIn ? 'runin' : unindented ? 'noindent' : '';
      blocks.push(h('p', cls ? { class: cls } : {}, children));
      noindent = false;
      runIn = undefined;
      after = 'par';
    };

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];

      if (n.kind === 'command' && DECLARATIONS[n.name] !== undefined) {
        // Applies to the rest of this list: the current paragraph's remainder
        // inline, then any following blocks wrapped in a block element.
        const cls = DECLARATIONS[n.name];
        const rest = nodes.slice(i + 1);
        // \centering, \raggedright and \raggedleft set paragraph shape,
        // which needs a block: when they start a paragraph, everything after
        // them is one centred (or ragged) block.
        if (PARAGRAPH_DECLARATIONS.has(n.name) && !tidy(inline).length) {
          inline = [];
          const inner = this.renderBlocks(rest, ctx, after);
          if (inner.length) blocks.push(h('div', { class: cls }, inner));
          break;
        }
        const breakAt = rest.findIndex((r) => this.isBlock(r));
        const inlinePart = breakAt === -1 ? rest : rest.slice(0, breakAt);
        const blockPart = breakAt === -1 ? [] : rest.slice(breakAt);
        const inlineContent = tidy(this.renderInline(inlinePart, ctx));
        if (inlineContent.length) inline.push(wrap(cls, inlineContent));
        if (blockPart.length) {
          const pending = tidy(inline).length > 0;
          flush();
          const inner = this.renderBlocks(
            blockPart,
            ctx,
            pending ? 'par' : after
          );
          blocks.push(
            h(
              cls === 'em' ? 'div' : 'div',
              { class: cls === 'em' ? 'em' : cls },
              inner
            )
          );
        }
        break;
      }

      if (!this.isBlock(n)) {
        inline.push(...this.renderInline([n], ctx));
        continue;
      }

      switch (n.kind) {
        case 'parbreak':
          flush();
          if (after !== 'heading') after = 'par';
          continue;
        case 'group':
          flush();
          blocks.push(...this.renderBlocks(n.children, ctx, after));
          after = 'block';
          continue;
        case 'verbatim':
          if (n.env === 'CCSXML') continue;
          flush();
          blocks.push(
            n.env === 'lstlisting'
              ? this.renderListing(n, ctx)
              : h('pre', { class: 'verbatim' }, [this.verbatim(n)])
          );
          after = 'block';
          continue;
        case 'math':
          flush();
          blocks.push(
            this.renderDisplay('displaymath', [
              { cells: [n.children], labels: [], numbered: false },
            ])
          );
          after = 'block';
          continue;
        case 'environment': {
          // Started in vertical mode (after a blank line, at the start, or right
          // after another environment): LaTeX adds \partopsep.
          const vertical = tidy(inline).length === 0;
          flush();
          blocks.push(...this.renderEnvironment(n, ctx, vertical));
          // A float is no part of the text around it: a paragraph that
          // starts after it is indented, unless a heading came before.
          if (!vertical || !/^(table|figure)\*?$/.test(n.name)) after = 'block';
          else if (after === 'block') after = 'par';
          continue;
        }
        case 'command':
          break;
        default:
          continue;
      }

      // Block-level commands.
      const c = n as CommandNode;
      switch (c.name) {
        case 'par':
          flush();
          break;
        case 'noindent':
          flush();
          noindent = true;
          break;
        case 'newpage':
        case 'clearpage':
          flush();
          blocks.push(
            h('div', {
              class:
                this.twocolumn && c.name === 'newpage'
                  ? 'columnbreak'
                  : 'pagebreak',
            })
          );
          // \newpage only ends the paragraph: the next one is indented.
          after = 'par';
          break;
        case 'appendix':
        case 'appendices':
          flush();
          blocks.push(...this.takeFloats());
          this.appendix = true;
          this.sections = [];
          this.onlyAppendix = c.star;
          // IEEEtran's \appendix is a heading: there is only one.
          if (this.layout.css?.startsWith('ieee') && c.name === 'appendix') {
            this.sections = [1];
            this.currentRef = 'A';
            const title = tidy(
              this.renderArg(
                c.args.find((a) => a.optional),
                ctx
              )
            );
            blocks.push(
              h('h2', { class: 'section' }, [
                'Appendix',
                ...(title.length ? [h('br'), ...title] : []),
              ])
            );
            after = 'heading';
          }
          break;
        case 'listoffigures':
        case 'listoftables':
          flush();
          blocks.push(...this.renderCaptionList(c));
          after = 'block';
          break;
        case 'vskip': {
          flush();
          const size = this.source.slice(c.nameRange.end, c.range.end);
          const height = parseLength(
            size.replace(/\s(plus|minus)\b.*/s, '').trim(),
            this.lengths
          );
          if (height)
            blocks.push(
              h('div', {
                class: 'vskip',
                style: `${height > 0 ? 'height' : 'margin-top'}: ${height}pt`,
              })
            );
          break;
        }
        case 'twocolumn':
          flush();
          if (isIcml(this.venue)) {
            blocks.push(this.icmlTitle(ctx));
            after = 'heading';
            break;
          }
          this.warn(
            c.range,
            'syntax/twocolumn',
            'The emulator sets text in two columns only when \\documentclass has the twocolumn option; what is in \\twocolumn[…] is shown where it is written.'
          );
          blocks.push(
            ...this.renderBlocks(c.args[0]?.children ?? [], ctx, 'block')
          );
          break;
        case 'icmltitle':
          // Without \\twocolumn[…] around it.
          flush();
          blocks.push(this.icmlTitle(ctx));
          after = 'heading';
          break;
        case 'printAffiliationsAndNotice':
          this.footnotes.push(
            ...icmlNotes(
              icmlFront(this.root),
              this.venue!,
              lastMandatory(c)?.children ?? [],
              (nodes) => tidy(this.renderInline(nodes, ctx))
            )
          );
          break;
        case 'maketitle':
          flush();
          if (this.layout.css?.startsWith('acm')) {
            blocks.push(...this.acmTitle(ctx));
            after = 'heading';
            break;
          }
          if (this.layout.css === 'apa') {
            blocks.push(
              ...apaTitle(
                this.root,
                apaOptions(this.structure.documentClass?.options ?? []),
                {
                  inline: (nodes) => tidy(this.renderInline(nodes, ctx)),
                  blocks: (nodes, after) =>
                    this.renderBlocks(nodes, ctx, after),
                }
              )
            );
            after = 'heading';
            break;
          }
          blocks.push(this.renderTitle(c, ctx));
          // revtex's \abstract is in it.
          if (this.layout.css?.startsWith('revtex')) {
            after = 'heading';
            break;
          }
          // Its page ends with it.
          if (this.layout.titlepage)
            blocks.push(h('div', { class: 'pagebreak' }));
          after = 'par';
          break;
        case 'keywords':
          // \\maketitle prints them.
          if (/^(acm|revtex)/.test(this.layout.css ?? '')) break;
          flush();
          blocks.push(
            h('p', { class: 'keywords' }, [
              h('span', { class: 'bf' }, [
                this.layout.names.keywordname ?? 'Keywords:',
              ]),
              ...splitAt(lastMandatory(c)?.children ?? [], 'and').flatMap(
                (k, j) => [
                  ...(j ? [' · '] : []),
                  ...tidy(this.renderInline(k, ctx)),
                ]
              ),
            ])
          );
          after = 'par';
          break;
        case 'figurenote':
        case 'tablenote':
          flush();
          blocks.push(
            h('p', { class: 'float-note' }, [
              h('span', { class: 'it' }, ['Note.']),
              ' ',
              ...tidy(this.renderArg(lastMandatory(c), ctx)),
            ])
          );
          break;
        case 'caption':
          flush();
          blocks.push(this.renderCaption(c, ctx));
          after = 'block';
          break;
        case 'tableofcontents':
          flush();
          blocks.push(...this.renderToc(c));
          after = 'block';
          break;
        case 'bibliography': {
          flush();
          const env = this.citations.bibliography.environment;
          if (env) {
            // Nodes from the generated .bbl have ranges in another source:
            // keep render diagnostics from them out of the editor.
            const count = this.diagnostics.length;
            blocks.push(
              ...this.generated(() => this.renderBibliography(env, ctx))
            );
            this.diagnostics.length = count;
          }
          after = 'block';
          break;
        }
        default:
          if (this.layout.runIn.has(c.name)) {
            flush();
            const title = tidy(this.renderArg(lastMandatory(c), ctx));
            const number = c.star ? '' : this.stepSection(c.name, title);
            runIn = h('span', { class: `runin-heading ${c.name}` }, [
              ...(number ? [h('span', { class: 'secnum' }, [number])] : []),
              ...title,
              // apa7's \\addperi: no point after one, or after "?" or ":".
              ...(this.layout.runInEnd &&
              !(
                this.layout.runInEnd === '.' &&
                /[.?!:]$/.test(title.map(textOf).join(''))
              )
                ? [this.layout.runInEnd]
                : []),
            ]);
            // Spaces after a run-in heading are skipped.
            while (nodes[i + 1]?.kind === 'space') i++;
          } else {
            flush();
            const appendix =
              this.layout.css === 'apa' &&
              this.appendix &&
              c.name === 'section';
            if (
              appendix ||
              (c.name === 'chapter' && this.layout.chapters && blocks.length)
            )
              blocks.push(h('div', { class: 'pagebreak' }));
            blocks.push(this.renderSection(c, ctx));
            // apa7's \\section there: \\@afterindentfalse.
            after = appendix ? 'block' : 'heading';
          }
      }
    }
    flush();
    return blocks;
  }

  /** Where a verbatim environment's text starts: it runs up to \end. */
  bodyStart(n: VerbatimNode): number {
    const close = `\\end{${n.env}}`;
    const { start, end } = n.range;
    const closed = this.source.slice(start, end).endsWith(close);
    return end - (closed ? close.length : 0) - n.value.length;
  }

  /** Verbatim text, character for character from its source. */
  verbatim(n: VerbatimNode): HChild {
    if (!this.sources || !n.value) return n.value;
    const start = this.bodyStart(n);
    return mappedText(n.value, [
      {
        at: 0,
        length: n.value.length,
        start,
        end: start + n.value.length,
      },
    ]);
  }

  /** A heading's level, from 1, and its element, from h2. */
  heading(name: string): { level: number; tag: string } {
    // \chapter in a class without it is set as its highest heading.
    const level = Math.max(
      1,
      SECTIONS.indexOf(name) + (this.layout.chapters ? 1 : 0)
    );
    return { level, tag: `h${level + 1}` };
  }

  /** The number of the open section of this kind: \thechapter, \thesection. */
  sectionLabel(name: string): string {
    const { level } = this.heading(name);
    const counters = Array.from(
      { length: level },
      (_, i) => this.sections[i] ?? 0
    );
    return counters[0] || level > 1
      ? this.layout.sectionNumber(counters, this.appendix)
      : '';
  }

  /** Step a counter, and print it as its \the… does: 1, or 2.1 within 2. */
  step(counter: string): string {
    const n = ++this.counters[counter];
    if (
      (counter === 'equation'
        ? this.layout.appendixEquations
        : this.layout.appendixFloats && /^(figure|table)$/.test(counter)) &&
      this.appendix &&
      this.sections[0]
    )
      return `${this.layout.sectionNumber([this.sections[0]], true)}${this.onlyAppendix ? '.' : ''}${n}`;
    const label = this.sectionLabel(this.within.get(counter) ?? '');
    return this.within.has(counter) && label ? `${label}.${n}` : String(n);
  }

  /** A section has started: so do the counters within it. */
  restart(name: string) {
    for (const [counter, within] of this.within)
      if (within === name) this.counters[counter] = 0;
    if (name === 'chapter') this.counters.footnote = 0;
    if (name === 'section' && this.appendix) {
      if (this.layout.appendixEquations) this.counters.equation = 0;
      if (this.layout.appendixFloats)
        this.counters.figure = this.counters.table = 0;
    }
    this.resetTheorems(name);
  }

  /** The class's highest heading, with no number: References, Contents. */
  topHeading(title: string): HElement[] {
    return this.layout.chapters
      ? [
          h('div', { class: 'pagebreak' }),
          h('h2', { class: 'chapter' }, [title]),
        ]
      : [h('h2', { class: 'section' }, [title])];
  }

  /** Tables, then figures, each on its own page (endfloat). */
  takeFloats(): HElement[] {
    const floats = this.floatsLater.splice(0);
    const isTable = (f: HElement) => f.attrs.class?.includes(' table') ?? false;
    return [
      ...floats.filter(isTable),
      ...floats.filter((f) => !isTable(f)),
    ].flatMap((f) => [h('div', { class: 'pagebreak' }), f]);
  }

  /** apa7: "Appendix", or "Appendix A" of several, over the title. */
  apaAppendix(c: CommandNode, title: HChild[]): HElement {
    this.sections = [(this.sections[0] ?? 0) + 1];
    this.currentRef = this.layout.sectionNumber(this.sections, true);
    this.restart('section');
    const several = countAppendices(this.structure.body) > 1;
    return h('h2', { class: `${c.name} appendix` }, [
      `Appendix${several ? `\u00a0${this.currentRef}` : ''}`,
      ...(title.length ? [h('br'), ...title] : []),
    ]);
  }

  renderSection(c: CommandNode, ctx: Context): HElement {
    if (c.name === 'chapter' && !this.layout.chapters)
      this.warn(
        c.range,
        'syntax/no-chapters',
        'This document’s class has no \\chapter: pdflatex stops here. Use \\documentclass{report}, or \\section.',
        'error'
      );
    const { level, tag } = this.heading(c.name);
    const title = tidy(this.renderArg(lastMandatory(c), ctx));
    if (this.layout.css === 'apa' && this.appendix && c.name === 'section')
      return this.apaAppendix(c, title);
    if (c.star) return h(tag, { class: c.name }, title);
    // Below secnumdepth and tocdepth.
    if (level > this.layout.numberedLevels)
      return h(tag, { class: c.name }, title);
    const printed = this.stepSection(c.name, title);
    const number = this.currentRef;
    // IEEEtran's \appendices: Appendix A, then the title under it.
    if (level === 1 && this.appendix && this.layout.css?.startsWith('ieee'))
      return h(tag, { class: c.name }, [
        `Appendix ${number}`,
        ...(title.length ? [h('br'), ...title] : []),
      ]);
    // revtex: Appendix A: The title, or Appendix: The title.
    if (level === 1 && this.appendix && this.layout.css?.startsWith('revtex'))
      return h(tag, { class: `${c.name} appendix` }, [
        this.onlyAppendix ? 'Appendix' : `Appendix ${number}`,
        ...(title.length ? [': ', ...title] : []),
      ]);
    if (c.name === 'chapter' && this.layout.chapters)
      // \@makechapterhead: "Chapter 1" on a line of its own.
      return h(tag, { class: 'chapter' }, [
        h('span', { class: 'chapter-number' }, [
          `${this.appendix ? 'Appendix' : 'Chapter'} ${number}`,
        ]),
        ...title,
      ]);
    return h(tag, { class: c.name }, [
      h('span', { class: 'secnum' }, [printed]),
      ...title,
    ]);
  }

  /**
   * Count a heading, for \ref and the contents, and give its number as the
   * heading prints it; nothing for one below secnumdepth.
   */
  stepSection(name: string, title: HChild[]): string {
    const level = this.layout.runIn.has(name)
      ? ['section', 'subsection', 'subsubsection', 'paragraph'].indexOf(name) +
        1
      : this.heading(name).level;
    if (level < 1 || level > this.layout.numberedLevels) return '';
    this.sections = [
      ...Array.from({ length: level - 1 }, (_, i) => this.sections[i] ?? 0),
      (this.sections[level - 1] ?? 0) + 1,
    ];
    const number = this.layout.sectionNumber(this.sections, this.appendix);
    this.restart(name);
    this.currentRef = number;
    // tocdepth is 3 in every class here.
    if (level <= 3) this.tocOut.push({ level, number, title });
    return this.layout.headingNumber?.(this.sections, this.appendix) ?? number;
  }

  renderTitle(c: CommandNode, ctx: Context): HElement {
    const { title, author, date } = this.structure.metadata;
    const inline = (nodes: Node[]) => tidy(this.renderInline(nodes, ctx));
    if (!title)
      this.warn(
        c.range,
        'syntax/no-title',
        '\\maketitle needs a \\title first.',
        'error'
      );
    if (this.layout.css === 'llncs') return llncsTitle(this.root, inline);
    if (this.layout.css?.startsWith('ieee')) {
      const { header, notes } = ieeeTitle(
        title ?? [],
        author ?? [],
        this.layout.css.includes('conference'),
        inline
      );
      this.footnotes.push(...notes);
      return header;
    }
    if (this.layout.css?.startsWith('revtex')) {
      const { header, notes } = revtexTitle(
        this.root,
        revtexOptions(this.structure.documentClass?.options ?? []),
        {
          inline,
          blocks: (nodes) => this.renderBlocks(nodes, ctx, 'par'),
        }
      );
      this.footnotes.push(...notes);
      return header;
    }
    if (this.venue) {
      const { header, notes } = aclTitle(
        title ?? [],
        author ?? [],
        isAnonymous(this.venue),
        inline
      );
      this.footnotes.push(...notes);
      return header;
    }
    const authors: HChild[][] = [[]];
    for (const n of author ?? []) {
      if (n.kind === 'command' && /^(and|And|AND)$/.test(n.name))
        authors.push([]);
      else authors.at(-1)!.push(...this.renderInline([n], ctx));
    }
    const dateContent = date
      ? this.renderInline(date, ctx)
      : [formatToday(this.today)];
    const own = this.layout.titlepage ? ' titlepage' : '';
    return h('header', { class: `maketitle${own}` }, [
      h('div', { class: 'title' }, tidy(this.renderInline(title ?? [], ctx))),
      h(
        'div',
        { class: 'authors' },
        authors.map((a) => h('span', { class: 'author' }, tidy(a)))
      ),
      h('div', { class: 'date' }, tidy(dateContent)),
    ]);
  }

  icmlTitle(ctx: Context): HElement {
    return icmlTitle(
      icmlFront(this.root),
      !!this.venue && isAnonymous(this.venue),
      (nodes) => tidy(this.renderInline(nodes, ctx))
    );
  }

  get venue() {
    return this.structure.documentClass?.style;
  }

  /** acmart's anonymous option. */
  get anonymous(): boolean {
    const { documentClass } = this.structure;
    return (
      documentClass?.name === 'acmart' &&
      acmOptions(documentClass.options).flags.has('anonymous')
    );
  }

  acmTitle(ctx: Context): HElement[] {
    const { blocks, notes } = acmTitle(
      this.root,
      acmOptions(this.structure.documentClass?.options ?? []),
      this.today,
      {
        inline: (nodes) => tidy(this.renderInline(nodes, ctx)),
        blocks: (nodes) => this.renderBlocks(nodes, ctx, 'heading'),
        figure: (nodes) => {
          const outer = this.float;
          this.float = 'figure';
          const body = this.renderBlocks(nodes, ctx);
          this.float = outer;
          return body;
        },
      }
    );
    this.footnotes.push(...notes);
    return blocks;
  }

  renderEnvironment(
    env: EnvironmentNode,
    ctx: Context,
    vertical = false
  ): HElement[] {
    const cls = vertical ? `${env.name} vmode` : env.name;
    if (LIST_TAGS[env.name]) return [this.renderList(env, ctx, cls)];
    if (MATH_ENVS.has(env.name)) return [this.renderMathEnvironment(env)];
    if (Object.hasOwn(this.theorems, env.name))
      return [this.renderTheorem(env, this.theorems[env.name], ctx)];
    const body = () => this.renderBlocks(env.children, ctx);
    if (THEOREM_NAMES.includes(env.name)) this.undefinedTheorem(env);
    switch (env.name) {
      case 'document':
        return body();
      case 'center':
      case 'flushleft':
      case 'flushright':
        return [h('div', { class: cls }, body())];
      case 'quote':
      case 'quotation':
        return [h('blockquote', { class: cls }, body())];
      case 'thebibliography':
        return this.renderBibliography(env, ctx);
      case 'tabular':
        return [this.renderTabular(env, ctx)];
      case 'table':
      case 'table*':
      case 'figure':
      case 'figure*': {
        // Shown where written (no floating): ADR 0012.
        const outer = this.float;
        this.float = env.name.startsWith('table') ? 'table' : 'figure';
        // The starred ones are as wide as the page, across the columns.
        const wide = this.twocolumn && env.name.endsWith('*');
        const { lengths } = this;
        if (wide) this.lengths = { ...lengths, linewidth: lengths.textwidth };
        const inner = this.renderBlocks(env.children, ctx);
        this.lengths = lengths;
        this.float = outer;
        const float = h(
          'div',
          {
            class: `float ${env.name.replace('*', '')}${floatH(env)}${wide ? ' wide' : ''}`,
          },
          inner
        );
        if (!this.layout.floatsAtEnd || this.appendix) return [float];
        this.floatsLater.push(float);
        return [];
      }
      case 'algorithm': {
        // float.sty \\fs@ruled: the caption always comes first (\\@fs@iftopcapt).
        const outer = this.float;
        this.float = 'algorithm';
        const inner = this.renderBlocks(env.children, ctx);
        this.float = outer;
        const isCaption = (b: HElement) =>
          b.attrs.class?.split(' ').includes('caption') ?? false;
        const captions = inner.filter(isCaption);
        // The caption's height and depth set the rules around it; on the
        // float, where the CSS for the body can see them.
        const style = captions[0]?.attrs.style;
        if (style) delete captions[0].attrs.style;
        return [
          h(
            'div',
            {
              class: `float algorithm${floatH(env)}${captions.length ? '' : ' nocaption'}`,
              ...(style ? { style } : {}),
            },
            [...captions, ...inner.filter((b) => !isCaption(b))]
          ),
        ];
      }
      case 'algorithmic':
        return [this.renderAlgorithmic(env, ctx)];
      case 'frontmatter':
        if (this.elsarticle) return [this.renderFrontmatter(env, ctx)];
        return body();
      case 'credits':
        return [h('div', { class: 'credits' }, body())];
      case 'teaserfigure':
        return [];
      case 'screenonly':
        return [];
      case 'anonsuppress':
        return this.anonymous ? [] : body();
      case 'printonly':
        return body();
      case 'acks':
        return this.anonymous
          ? []
          : [
              ...this.topHeading('Acknowledgments'),
              ...this.renderBlocks(env.children, ctx, 'heading'),
            ];
      case 'abstract':
        // \\maketitle prints it.
        if (/^(acm|revtex)/.test(this.layout.css ?? '')) return [];
        if (this.layout.css === 'llncs')
          return [
            h('div', { class: 'abstract' }, [
              ...runInto(
                h('span', { class: 'abstract-label bf' }, ['Abstract.']),
                this.renderBlocks(env.children, ctx, 'block')
              ),
            ]),
          ];
        if (this.layout.css?.startsWith('ieee'))
          return [this.ieeeAbstract(env, 'Abstract', ctx)];
        // article.cls: \section*{\abstractname} in two columns.
        if (this.twocolumn && !this.layout.titlepage && !this.venue)
          return [
            h('h2', { class: 'section' }, ['Abstract']),
            ...this.renderBlocks(env.children, ctx, 'heading'),
          ];
        return [
          ...this.ownPage(
            h(
              'div',
              {
                class: this.layout.titlepage
                  ? 'abstract titlepage'
                  : 'abstract',
              },
              [
                h('div', { class: 'abstract-title' }, ['Abstract']),
                h('div', { class: 'abstract-body' }, body()),
              ]
            ),
            this.layout.titlepage
          ),
        ];
      // revtex: a section of its own, except in a Letter.
      case 'acknowledgments':
      case 'acknowledgements':
        return [
          ...(this.layout.css?.includes('letters')
            ? []
            : this.topHeading('Acknowledgments')),
          ...this.renderBlocks(env.children, ctx, 'heading'),
        ];
      case 'ruledtabular':
        return [h('div', { class: 'ruled' }, body())];
      case 'widetext':
        return body();
      case 'IEEEkeywords':
        return [this.ieeeAbstract(env, 'Index Terms', ctx)];
      case 'IEEEbiography':
      case 'IEEEbiographynophoto':
        return [
          h(
            'div',
            { class: 'biography' },
            runInto(
              h('span', { class: 'bf' }, [
                ...tidy(this.renderArg(lastMandatory(env), ctx)),
                ' ',
              ]),
              this.renderBlocks(env.children, ctx, 'block')
            )
          ),
        ];
      case 'titlepage':
        return this.ownPage(h('div', { class: 'titlepage' }, body()), true);
      default:
        return [
          h(
            'div',
            { class: 'unknown-environment', 'data-env': env.name },
            body()
          ),
        ];
    }
  }

  /** IEEEtran's abstract and index terms: \textit{Abstract}--- in bold. */
  ieeeAbstract(env: EnvironmentNode, name: string, ctx: Context): HElement {
    return h(
      'div',
      { class: `abstract${name === 'Abstract' ? '' : ' keywords'}` },
      runInto(
        h('span', { class: 'abstract-label' }, [
          h('span', { class: 'it' }, [name]),
          '—',
        ]),
        this.renderBlocks(env.children, ctx, 'par')
      )
    );
  }

  /** A page of its own, where the class or the environment says so. */
  ownPage(page: HElement, own: boolean): HElement[] {
    const end = () => h('div', { class: 'pagebreak' });
    return own ? [end(), page, end()] : [page];
  }

  /** A theorem, lemma, proof…: its heading runs into its first paragraph. */
  renderTheorem(env: EnvironmentNode, def: TheoremDef, ctx: Context): HElement {
    const heading: HChild[] =
      typeof def.title === 'string'
        ? [def.title]
        : tidy(this.renderInline(def.title, ctx));
    if (def.counter !== null) {
      const n = (this.theoremCounts.get(def.counter) ?? 0) + 1;
      this.theoremCounts.set(def.counter, n);
      const within =
        def.within === 'section' && this.layout.theoremSection
          ? this.layout.theoremSection(this.sections, this.appendix)
          : def.within
            ? this.sectionLabel(def.within)
            : '';
      this.currentRef = `${within && `${within}.`}${n}`;
      heading.push(` ${this.currentRef}`);
    }
    const note = env.args.find((a) => a.optional);
    if (note) {
      const text = tidy(this.renderInline(note.children, ctx));
      if (def.noteIsTitle) heading.splice(0, heading.length, ...text);
      else if (def.noteFont)
        heading.push(
          ' ',
          h('span', { class: `theorem-note ${def.noteFont}` }, [
            '(',
            ...text,
            ')',
          ])
        );
      else heading.push(' (', ...text, ')');
    }
    if (def.end) heading.push(def.end);
    const blocks = this.renderBlocks(env.children, ctx, 'block');
    if (def.qed) {
      const filled = def.qed === 'filled';
      const box = h('span', { class: filled ? 'qed filled' : 'qed' }, [
        filled ? '■' : '□',
      ]);
      const last = blocks.at(-1);
      if (last?.tag === 'p') last.children.push(box);
      else blocks.push(h('p', { class: 'noindent' }, [box]));
    }
    return h(
      'div',
      {
        class: `theorem ${def.body}${def.skip ? ` ${def.skip}-skip` : ''}`,
      },
      runInto(
        h(
          'span',
          { class: `theorem-head normalfont ${def.head}` },
          tidy(heading)
        ),
        blocks
      )
    );
  }

  /** A counter that others are numbered within has stepped. */
  resetTheorems(within: string) {
    for (const d of Object.values(this.theorems))
      if (d.within === within && d.counter)
        this.theoremCounts.delete(d.counter);
  }

  undefinedTheorem(env: EnvironmentNode) {
    const title = env.name[0].toUpperCase() + env.name.slice(1);
    const at = this.root.find(
      (n) => n.kind === 'environment' && n.name === 'document'
    )?.range.start;
    const line = `\\newtheorem{${env.name}}{${title}}`;
    this.warn(
      { start: env.range.start, end: env.range.start + env.name.length + 8 },
      'syntax/undefined-theorem',
      `This document’s class has no ${env.name} environment: pdflatex stops here. Define it with ${line}.`,
      'warning',
      'syntax',
      at === undefined
        ? undefined
        : [
            {
              title: `Add ${line}`,
              edits: [{ range: { start: at, end: at }, text: `${line}\n` }],
            },
          ]
    );
  }

  /**
   * thebibliography: \section*{\refname} and a list of entries with a
   * hanging indent (natbib: \bibhang = 1em). Author–year entries have no
   * visible label; numbered ones print [n] like LaTeX's \@biblabel.
   */
  renderBibliography(env: EnvironmentNode, ctx: Context): HElement[] {
    const { mode, natbib, bibliography } = this.citations;
    const items: { item: CommandNode; body: Node[] }[] = [];
    for (const n of env.children) {
      if (n.kind === 'command' && n.name === 'bibitem')
        items.push({ item: n, body: [] });
      else if (items.length) items.at(-1)!.body.push(n);
    }
    let number = 0;
    const lis = items.map(({ item, body }) => {
      number++;
      const key = citeKeys(item)[0] ?? '';
      const label = bibliography.labels.get(key.toLowerCase());
      const shown =
        mode === 'classic'
          ? (label?.text ?? String(number))
          : natbib.numbers
            ? label?.numeric
              ? label.short
              : String(number)
            : null;
      const blocks = this.renderBlocks(body, ctx, 'block').map((b) =>
        b.tag === 'p' ? h('p', {}, b.children) : b
      );
      if (shown !== null) {
        const labelNode = h('span', { class: 'item-label' }, [
          this.layout.bibLabel(shown),
        ]);
        if (blocks[0]?.tag === 'p')
          blocks[0] = h('p', {}, [labelNode, ...blocks[0].children]);
        else blocks.unshift(h('p', {}, [labelNode]));
      }
      return h('li', {}, blocks);
    });
    // Author–year: natbib's \bibhang. Numbered: \labelwidth is the width
    // of \@biblabel{#1}, which the CSS computes from #1's length.
    const widest = keyText(env.args.find((a) => !a.optional)?.children ?? []);
    const cls =
      mode === 'natbib' && !natbib.numbers
        ? 'thebibliography vmode authoryear'
        : `thebibliography vmode labels-${Math.min(Math.max(widest.trim().length, 1), 6)}`;
    const { refname } = this.layout.names;
    return [
      // revtex has a rule, thicker in the middle.
      ...(this.layout.css === 'apa' ? [h('div', { class: 'pagebreak' })] : []),
      ...(refname
        ? this.topHeading(refname)
        : [h('div', { class: 'bib-rule' })]),
      h('ul', { class: cls }, lis),
    ];
  }

  /** \cite's numbers: cite.sty sorts them and makes runs of them. */
  get citeNumbers(): CiteNumbers | undefined {
    const own = this.layout.citeNumbers;
    return this.structure.packages.includes('cite')
      ? {
          ...(own ?? { between: ',\\,', dash: '--' }),
          ranges: true,
          sort: true,
        }
      : own;
  }

  /** A citation command, built as LaTeX by the natbib formatter and rendered. */
  renderCitation(
    c: CommandNode,
    ctx: Context,
    keys: string[] | null = null
  ): HChild[] {
    const { mode, natbib, bibliography } = this.citations;
    const result = formatCitation(
      {
        command: keys ? 'cite' : c.name,
        star: c.star,
        notes: keys
          ? []
          : c.args.filter((a) => a.optional).map((a) => toLatex(a.children)),
        keys: keys ?? citeKeys(c),
      },
      bibliography.labels,
      mode,
      natbib,
      this.citeNumbers,
      this.cited
    );
    for (const key of result.undefinedKeys) {
      const { message, fixes } = bibliography.explain(key);
      this.warn(c.range, 'ref/undefined-citation', message, 'warning', 'ref');
      if (fixes) this.diagnostics[this.diagnostics.length - 1].fixes = fixes;
    }
    return this.generated(() =>
      this.renderInline(parse(result.latex).root.children, ctx)
    );
  }

  /**
   * \\caption (article.cls \\@makecaption): "Table 1: text", centred when it
   * fits on one line, otherwise set as a paragraph (CSS: shrink-to-fit box).
   */
  renderCaption(c: CommandNode, ctx: Context): HElement {
    const text = tidy(this.renderArg(lastMandatory(c), ctx));
    if (!this.float) {
      this.warn(
        c.range,
        'syntax/caption-outside-float',
        '\\caption belongs inside a figure or table environment.',
        'error'
      );
      return h('p', { class: 'caption' }, text);
    }
    const count = this.step(this.float);
    const n =
      this.layout.floatNumber?.(this.float, this.counters[this.float]) ?? count;
    this.currentRef = n;
    this.captionsOut[this.float]?.push({
      level: 2,
      number: n,
      title: text,
      ...(this.layout.chapters
        ? { chapter: this.sectionLabel('chapter') }
        : {}),
    });
    // float.sty \\floatc@ruled: {\\bfseries Algorithm n} text\\par, no colon.
    if (this.float === 'algorithm') {
      const children = [
        labelBox(`Algorithm\u00a0${n}`, 'caption-label bf'),
        ' ',
        ...text,
      ];
      // Its box follows \hrule and is followed by a rule: TeX places it by
      // its glyphs' height and depth (\@fs@pre, \@fs@mid; ADR 0016).
      const { height, depth } = boxExtent(children);
      return h(
        'p',
        {
          class: 'caption alg-caption',
          style: `--cap-h: ${emLength(height)}; --cap-d: ${emLength(depth)}`,
        },
        children
      );
    }
    const { captions } = this.layout;
    // article.cls \@makecaption: `#1: #2`. The space sits inside the label:
    // a whitespace-only text node directly in the caption (display: table)
    // would be dropped by CSS table fix-up.
    return h('p', { class: 'caption' }, [
      h('span', { class: 'caption-label' }, [
        `${captions[this.float]}${n}${(this.float === 'table' ? captions.tableEnd : undefined) ?? captions.end}`,
      ]),
      ...text,
    ]);
  }

  /**
   * \includegraphics: the stored image at graphicx's size, or a framed box
   * with its name (missing, PDF, or draft). Sizes are bp, i.e. CSS pt.
   */
  renderGraphic(c: CommandNode): HElement {
    const arg = lastMandatory(c);
    const raw = keyText(arg?.children ?? []).trim();
    const optional = c.args.find((a) => a.optional);
    const options = parseKeyval(optional ? toLatex(optional.children) : '');
    const found = resolvePreviewGraphic(
      raw,
      Object.keys(this.images),
      this.structure.graphicsPath
    );
    const name = found?.name ?? null;
    const file = found && this.images[found.name];
    // What is drawn: the SVG beside a PDF, which browsers can't draw.
    const image = found?.drawn ? this.images[found.drawn] : file;
    const box = graphicsBox(
      options,
      (file && naturalSizeBp(file.info)) ||
        (image ? naturalSizeBp(image.info) : null),
      this.lengths
    );
    const range = arg?.range ?? c.range;
    if (box.problems.length)
      this.warn(
        c.range,
        'syntax/unsupported-graphics-option',
        `The emulator ignores these \\includegraphics options: ${box.problems.join(', ')}.`
      );
    const pt = (n: number) => `${Number(n.toFixed(3))}pt`;
    const size = (w: number, h: number) => `width: ${pt(w)}; height: ${pt(h)}`;
    // The alt attribute is the name (hosts open figures by it); what the
    // image shows takes its place in src/accessible/ (ADR 0046).
    const alt: Record<string, string> =
      box.alt === undefined ? {} : { 'data-alt': box.alt };
    const placeholder = (label: string) =>
      h(
        'span',
        {
          class: 'graphic placeholder',
          style: size(box.width, box.height),
          ...alt,
        },
        [label]
      );
    if (!image || name === null) {
      this.graphicsMissing.add(raw);
      this.warn(
        range,
        'ref/missing-image',
        `Image “${raw}” is not in this document’s Images. Add it in the explorer (Images), or check the name.`,
        'error',
        'ref'
      );
      return placeholder(raw);
    }
    this.graphicsUsed.add(name);
    if (found?.drawn) this.graphicsUsed.add(found.drawn);
    if (found?.unreadable) {
      const last = arg?.children.at(-1);
      const at = last?.kind === 'text' &&
        last.value.endsWith('.svg') && {
          start: last.range.end - 4,
          end: last.range.end,
        };
      this.warn(
        range,
        'render/svg-image',
        `pdflatex can’t include an SVG. Write \\includegraphics{${raw.slice(0, -4)}}: the preview draws the SVG, and pdflatex takes the PDF or PNG of that name.`,
        'warning',
        'syntax',
        at
          ? [{ title: 'Drop “.svg”', edits: [{ range: at, text: '' }] }]
          : undefined
      );
    }
    if (image.info.type === 'pdf') {
      this.warn(
        range,
        'render/pdf-image',
        `Browsers can’t draw PDF figures, so “${name}” is shown as a box of its size. pdflatex includes it; for the preview, add a PNG of it.`,
        'info'
      );
      return placeholder(name);
    }
    if (box.draft) return placeholder(name);
    const turned = box.rotate % 180 !== 0;
    const img = h('img', {
      class: 'graphic',
      src: image.url,
      alt: name,
      ...alt,
      style: turned ? size(box.height, box.width) : size(box.width, box.height),
    });
    return box.rotate
      ? h(
          'span',
          {
            class: `graphic-box rot-${box.rotate}`,
            style: size(box.width, box.height),
          },
          [img]
        )
      : img;
  }

  /**
   * elsarticle's frontmatter: \pprintMaketitle's title block (title,
   * authors with their marks, addresses, rules around the abstract and
   * keywords). The title-page notes (\printFirstPageNotes) become the first
   * footnotes, collected at the end like all footnotes (ADR 0003).
   */
  renderFrontmatter(env: EnvironmentNode, ctx: Context): HElement {
    const f = elsFrontmatter(env);
    const inline = (nodes: Node[]) => tidy(this.renderInline(nodes, ctx));
    const sup = (marks: string[]) =>
      marks.length ? [h('sup', {}, [marks.join(',')])] : [];
    const authors: HChild[] = [];
    f.authors.forEach((a, i) => {
      if (i) authors.push(', ');
      authors.push(
        h('span', { class: 'author' }, [...inline(a.name), ...sup(a.marks)])
      );
    });
    const blocks: HElement[] = [
      h('div', { class: 'els-title' }, inline(f.title)),
      h('div', { class: 'els-authors' }, authors),
    ];
    if (f.addresses.length)
      blocks.push(
        h(
          'div',
          { class: 'els-addresses' },
          f.addresses.map((a) =>
            h('p', {}, [
              ...(a.mark ? [h('sup', {}, [a.mark])] : []),
              ...inline(a.text),
            ])
          )
        )
      );
    blocks.push(h('hr', { class: 'els-rule' }));
    if (f.abstract)
      blocks.push(
        h('div', { class: 'els-abstract' }, [
          h('p', { class: 'els-abstract-title' }, ['Abstract']),
          // \noindent before the first paragraph.
          ...this.renderBlocks(f.abstract, ctx, 'block'),
        ])
      );
    if (f.keywords) {
      const words: HChild[] = [];
      f.keywords.forEach((k, i) => {
        if (i) words.push(', ');
        words.push(...inline(k));
      });
      // \textit{Keywords:\ } then a space: an italic and an upright one
      // (a no-break space for the italic one, so the two don't collapse).
      blocks.push(
        h('p', { class: 'els-keywords' }, [
          h('span', { class: 'it' }, ['Keywords:\u00a0']),
          ' ',
          ...words,
        ])
      );
    }
    blocks.push(h('hr', { class: 'els-rule' }));

    // \printFirstPageNotes: \tnotes, \cornotes, e-mails, URLs, \fnotes.
    const note = (mark: string, text: HChild[]) =>
      h('p', {}, [h('sup', { class: 'footnote-mark' }, [mark]), ...text]);
    const listed = (
      label: string,
      items: { address: string; author: Node[] }[]
    ) => {
      const out: HChild[] = [h('span', { class: 'it' }, [label])];
      items.forEach((e, i) => {
        if (i) out.push(', ');
        out.push(
          h('span', { class: 'tt' }, [e.address]),
          ' (',
          ...inline(e.author),
          ')'
        );
      });
      return h('p', { class: 'els-email' }, out);
    };
    const notes: HElement[] = [];
    for (const n of f.notes)
      if (n.kind !== 'fntext') notes.push(note(n.mark, inline(n.text)));
    if (f.emails.length)
      notes.push(
        listed(
          f.emails.length === 1 ? 'Email address: ' : 'Email addresses: ',
          f.emails
        )
      );
    if (f.urls.length) notes.push(listed('URL: ', f.urls));
    for (const n of f.notes)
      if (n.kind === 'fntext') notes.push(note(n.mark, inline(n.text)));
    this.footnotes.push(...notes);
    // \fntext numbers share the footnote counter (\setcounter{footnote}).
    this.counters.footnote = f.notes.filter((n) => n.kind === 'fntext').length;
    return h('header', { class: 'els-frontmatter' }, blocks);
  }

  /** \lstset and \lstdefinestyle in the preamble, in order. */
  listingsPreamble(nodes: Node[]) {
    for (const n of nodes) {
      if (n.kind === 'environment' && n.name === 'document') break;
      if (n.kind === 'command') this.listingsCommand(n);
    }
  }

  listingsCommand(c: CommandNode) {
    const args = c.args.filter((a) => !a.optional);
    if (c.name === 'lstset') {
      this.lst = this.lstApply(
        this.lst,
        toLatex(args[0]?.children ?? []),
        c.range
      );
      // \lstset's changes are the new base, without the problems list.
      this.lst = { ...this.lst, problems: [] };
    } else if (c.name === 'lstdefinestyle')
      this.lstStyles.set(
        keyText(args[0]?.children ?? []).trim(),
        toLatex(args[1]?.children ?? [])
      );
  }

  /** Apply options, warning about what the emulator ignores. */
  lstApply(base: LstSettings, options: string, range: Range): LstSettings {
    const s = applyLstOptions(base, options, this.lstStyles);
    if (s.problems.length)
      this.warn(
        range,
        'syntax/unsupported-listings-option',
        `The emulator ignores these listings options: ${s.problems.join(', ')}.`
      );
    return s;
  }

  /** The language's definition, warning when we have none. */
  lstLanguage(s: LstSettings, range: Range): LstLanguage | null {
    if (s.language === null) return null;
    const lang = this.lstLanguages[s.language];
    if (!lang && Object.keys(this.lstLanguages).length)
      this.warn(
        range,
        'syntax/unknown-listings-language',
        `The emulator has no listings definition for language=${s.languageName ?? s.language}; the code is shown without highlighting.`
      );
    return lang ?? null;
  }

  /** \begin{lstlisting}[options] … \end{lstlisting} (listings.sty). */
  renderListing(n: VerbatimNode, ctx: Context): HElement {
    // Warnings point at \begin{lstlisting}[options], not the whole code.
    const head = {
      start: n.range.start,
      end:
        n.range.start +
        '\\begin{lstlisting}'.length +
        (n.options === undefined ? 0 : n.options.length + 2),
    };
    const s = n.options ? this.lstApply(this.lst, n.options, head) : this.lst;
    const lang = this.lstLanguage(s, head);
    const first = s.firstnumber === 'auto' ? 1 : s.firstnumber;
    const { lines, next } = listingLines(n.value, s, lang, first);
    this.lstNextLine = next;
    if (this.sources) {
      let start = this.bodyStart(n);
      n.value.split('\n').forEach((line, i) => {
        if (lines[i] && line)
          lines[i].range = { start, end: start + line.length };
        start += line.length + 1;
      });
    }
    let caption: HElement | null = null;
    if (s.caption !== undefined || s.title !== undefined) {
      const text = tidy(
        this.generated(() =>
          this.renderInline(
            parse(s.caption ?? s.title ?? '').root.children,
            ctx
          )
        )
      );
      const cls = `caption lst-caption${s.captionpos === 'b' ? ' below' : ''}`;
      if (s.caption !== undefined) {
        const number = this.step('lstlisting');
        const outer = this.currentRef;
        this.currentRef = String(number);
        if (s.label) this.defineLabel(s.label, n.range);
        this.currentRef = outer;
        // \lstlistingname; \@makecaption as for floats.
        caption = h('p', { class: cls }, [
          h('span', { class: 'caption-label' }, [`Listing\u00a0${number}: `]),
          ...text,
        ]);
      } else caption = h('p', { class: cls }, text);
    }
    const code = h(
      'div',
      {
        class: [
          'lst-code',
          ...fontClasses(s.basicstyle),
          ...(s.frame === 'none' ? [] : [`frame-${s.frame}`]),
        ].join(' '),
      },
      lines
    );
    const pt = (len: string) => {
      const v = parseLength(len, this.lengths);
      return v === null ? null : `${Number(v.toFixed(4))}pt`;
    };
    const decls: [string, string | null][] = [
      ['margin-left', pt(s.xleftmargin)],
      ['margin-right', pt(s.xrightmargin)],
    ];
    if (s.numbers !== 'none') decls.push(['--lst-numbersep', pt(s.numbersep)]);
    if (s.frame !== 'none')
      decls.push(
        ['--lst-framesep', pt(s.framesep)],
        ['--lst-framerule', pt(s.framerule)]
      );
    const style = decls
      .filter(
        ([k, v]) => v !== null && !(v === '0pt' && k.startsWith('margin'))
      )
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    return h(
      'div',
      { class: 'lstlisting', ...(style ? { style } : {}) },
      caption === null
        ? [code]
        : s.captionpos === 'b'
          ? [code, caption]
          : [caption, code]
    );
  }

  renderLstinline(n: VerbNode): HElement {
    const s = n.options
      ? this.lstApply(this.lst, n.options, n.range)
      : this.lst;
    return inlineListing(n.value, s, this.lstLanguage(s, n.range));
  }

  /**
   * algorithmic (algorithmicx.sty) in algpseudocode's layout: a list with
   * \\labelwidth 1.2em when numbered ([n], n > 0) and 0.5em when not, and
   * \\algorithmicindent (1.5em) per level (ADR 0016). The CSS sets the
   * lengths; this builds the lines.
   */
  renderAlgorithmic(env: EnvironmentNode, ctx: Context): HElement {
    const { lines, problems } = algorithmicLines(env, {
      noend: this.algNoend,
    });
    for (const p of problems)
      this.warn(p.range, 'syntax/unbalanced-algorithmic', p.message, 'error');
    const numbered = lines.some((l) => l.number !== null);
    const outer = this.currentRef;
    const part = (p: AlgPart): HChild[] => {
      switch (p.kind) {
        case 'keyword':
          return [h('span', { class: 'bf' }, [p.text])];
        case 'text':
          return [p.text];
        case 'proc':
          return [
            h(
              'span',
              { class: 'sc' },
              this.renderInline(p.nodes, withFont(ctx, 'sc'))
            ),
          ];
        case 'nodes':
          return this.renderInline(p.nodes, ctx);
      }
    };
    // The first line's height and the last one's depth: in a float they
    // follow and precede a rule, which stops interline glue (ADR 0016).
    const extent = { height: 0, depth: 0 };
    const rows = lines.map((l, i) => {
      // algorithmicx: \\@currentlabel is the line number.
      this.currentRef = String(l.line);
      const children: HChild[] = [];
      if (l.label !== 'none')
        children.push(
          labelBox(
            l.label === 'require' ? 'Require:' : 'Ensure:',
            'alg-label bf'
          )
        );
      else if (l.number !== null)
        // \alglinenumber: \footnotesize n:, in a box \labelwidth wide
        // (normal-size em, so the size change goes inside it).
        children.push(
          h('span', { class: 'alg-num' }, [
            h('span', { class: 'size-footnotesize' }, [`${l.number}:`]),
          ])
        );
      children.push(
        h('span', { class: 'alg-text' }, tidy(l.parts.flatMap(part)))
      );
      if (l.comment)
        // \\algorithmiccomment: \\hfill\\(\\triangleright\\) #1.
        children.push(
          h('span', { class: 'alg-comment' }, [
            ...this.generated(() =>
              this.renderInline(
                parse('\\(\\triangleright\\)').root.children,
                ctx
              )
            ),
            ' ',
            ...tidy(this.renderInline(l.comment, ctx)),
          ])
        );
      if (i === 0) extent.height = boxExtent(children).height;
      if (i === lines.length - 1) extent.depth = boxExtent(children).depth;
      return h(
        'div',
        {
          class: 'alg-line',
          ...(l.depth ? { style: `--alg-depth: ${l.depth}` } : {}),
        },
        children
      );
    });
    this.currentRef = outer;
    return h(
      'div',
      {
        class: numbered ? 'algorithmic numbered' : 'algorithmic',
        ...(rows.length
          ? {
              style: `--alg-h: ${emLength(extent.height)}; --alg-d: ${emLength(extent.depth)}`,
            }
          : {}),
      },
      rows
    );
  }

  /** tabular as an HTML table: one column per spec column (rules included). */
  renderTabular(env: EnvironmentNode, ctx: Context): HElement {
    const spec = parseColumnSpec(lastMandatoryEnv(env), this.lengths);
    for (const p of spec.problems)
      this.warn(
        env.range,
        'syntax/unsupported-column',
        `Column type ${p} is not supported by the emulator.`
      );
    const columns = spec.columns;
    // Physical index of each content column (1-based content numbering).
    const contentIndex: number[] = [];
    columns.forEach((col, i) => col.kind === 'cell' && contentIndex.push(i));
    const total = columns.length;
    const cellAttrs = (col: Extract<Column, { kind: 'cell' }>) => {
      const cls: string[] = [col.align];
      if (!col.padLeft) cls.push('nopad-l');
      if (!col.padRight) cls.push('nopad-r');
      const attrs: Record<string, string> = { class: cls.join(' ') };
      if (col.width !== undefined)
        attrs.style = `width: ${Math.round(col.width * 10000) / 10000}pt`;
      return attrs;
    };
    const rows: HElement[] = [];
    let previousRule = false;
    for (const row of tabularRows(env.children, this.lengths)) {
      if (row.kind === 'rule') {
        // Two \\hline in a row: \\doublerulesep between them.
        if (previousRule && row.rule === 'hline')
          rows.push(
            h('tr', { class: 'hgap' }, [h('td', { colspan: String(total) })])
          );
        rows.push(
          h('tr', { class: row.rule }, [h('td', { colspan: String(total) })])
        );
        previousRule = row.rule === 'hline';
        continue;
      }
      previousRule = false;
      if (row.kind === 'partial') {
        const from = contentIndex[row.from - 1] ?? 0;
        const to =
          contentIndex[Math.min(row.to, contentIndex.length) - 1] ?? total - 1;
        const cls = ['rule'];
        if (row.trimLeft) cls.push('trim-l');
        if (row.trimRight) cls.push('trim-r');
        const tds: HElement[] = [];
        if (from > 0)
          tds.push(h('td', from > 1 ? { colspan: String(from) } : {}));
        const span = to - from + 1;
        tds.push(
          h(
            'td',
            span > 1
              ? { class: cls.join(' '), colspan: String(span) }
              : { class: cls.join(' ') }
          )
        );
        const rest = total - to - 1;
        if (rest > 0)
          tds.push(h('td', rest > 1 ? { colspan: String(rest) } : {}));
        rows.push(h('tr', { class: row.rule }, tds));
        continue;
      }
      const tds: HElement[] = [];
      let content = 0; // content columns used so far
      let next = 0; // the row's next cell
      let i = 0; // physical column
      const cells = row.cells;
      while (i < total) {
        const col = columns[i];
        if (col.kind === 'rule') {
          tds.push(h('td', { class: 'vrule' }));
          i++;
          continue;
        }
        if (col.kind === 'gap') {
          tds.push(h('td', { class: 'vgap' }));
          i++;
          continue;
        }
        if (col.kind === 'sep') {
          tds.push(
            h('td', { class: 'sep' }, tidy(this.renderInline(col.nodes, ctx)))
          );
          i++;
          continue;
        }
        const cell = cells[next++];
        const span = Math.max(1, cell?.span ?? 1);
        const own = cell?.columns?.find((c) => c.kind === 'cell');
        const lastContent =
          contentIndex[Math.min(content + span, contentIndex.length) - 1] ?? i;
        const attrs = cellAttrs(own && own.kind === 'cell' ? own : col);
        const colspan = lastContent - i + 1;
        if (colspan > 1) attrs.colspan = String(colspan);
        tds.push(
          h('td', attrs, cell ? tidy(this.renderInline(cell.nodes, ctx)) : [])
        );
        content += span;
        i = lastContent + 1;
      }
      rows.push(h('tr', {}, tds));
    }
    return h('div', { class: 'tabular' }, [
      h('table', {}, [h('tbody', {}, rows)]),
    ]);
  }

  renderList(env: EnvironmentNode, ctx: Context, cls: string): HElement {
    const kind = env.name as 'itemize' | 'enumerate' | 'description';
    const depth = { ...ctx.listDepth, total: ctx.listDepth.total + 1 };
    if (kind === 'itemize') depth.itemize++;
    if (kind === 'enumerate') depth.enumerate++;
    const inner: Context = { ...ctx, listDepth: depth };

    // Split the body at \item.
    const items: { item: CommandNode; body: Node[] }[] = [];
    for (const n of env.children) {
      if (n.kind === 'command' && n.name === 'item')
        items.push({ item: n, body: [] });
      else if (items.length) items.at(-1)!.body.push(n);
      else if (
        n.kind !== 'space' &&
        n.kind !== 'comment' &&
        n.kind !== 'parbreak'
      )
        this.warn(
          n.range,
          'syntax/missing-item',
          `Text in ${env.name} before the first \\item is not shown.`
        );
    }

    let counter = 0;
    const lis = items.map(({ item, body }) => {
      const custom = item.args.find((a) => a.optional);
      let label: HChild[];
      if (custom) label = tidy(this.renderInline(custom.children, inner));
      else if (kind === 'itemize')
        label = [this.layout.itemizeLabels[Math.min(depth.itemize, 4) - 1]];
      else if (kind === 'enumerate') {
        label = [
          (this.layout.enumerateLabel ?? enumerateLabel)(
            Math.min(depth.enumerate, 4),
            ++counter
          ),
        ];
        // \theenumi is 1, \theenumii is a, with \p@enumii = \theenumi: "1a".
        this.currentRef =
          depth.enumerate === 1
            ? String(counter)
            : `${this.currentRef.replace(/[a-z]+$/, '')}${String.fromCharCode(96 + counter)}`;
      } else label = [];
      const labelNode = h('span', { class: 'item-label' }, label);
      const blocks = this.renderBlocks(body, inner, 'block');
      // The label starts the first paragraph (LaTeX sets it in the first line).
      if (blocks[0]?.tag === 'p') {
        blocks[0] = h('p', {}, [labelNode, ...blocks[0].children]);
        for (let i = 1; i < blocks.length; i++)
          if (blocks[i].tag === 'p') blocks[i] = h('p', {}, blocks[i].children);
      } else blocks.unshift(h('p', {}, [labelNode]));
      return h('li', {}, blocks);
    });
    return h(LIST_TAGS[kind], { class: cls }, lis);
  }

  // ------------------------------------------------------------ inline

  renderInline(nodes: Node[], ctx: Context): HChild[] {
    const out: HChild[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      switch (n.kind) {
        case 'text':
          out.push(this.text(n, ctx));
          break;
        case 'space':
        case 'parbreak':
          out.push(...this.from(n.range, [' ']));
          break;
        case 'comment':
          break;
        case 'special':
          out.push(...this.from(n.range, [n.char === '~' ? ' ' : n.char]));
          break;
        case 'verb':
          out.push(
            ...this.from(n.range, [
              n.name === 'lstinline'
                ? this.renderLstinline(n)
                : h('code', { class: 'verb' }, [n.value]),
            ])
          );
          break;
        case 'verbatim':
          out.push(h('code', { class: 'verb' }, [this.verbatim(n)]));
          break;
        case 'math':
          out.push(...this.from(n.range, [this.inlineMath(n)]));
          break;
        case 'group':
          out.push(...this.renderInline(n.children, ctx));
          break;
        case 'environment':
          out.push(...this.renderInline(n.children, ctx));
          break;
        case 'command': {
          const cls = DECLARATIONS[n.name];
          if (cls !== undefined) {
            const rest = this.renderInline(
              nodes.slice(i + 1),
              withFont(ctx, cls)
            );
            out.push(
              wrap(cls, tidy(rest, { trimStart: true, trimEnd: false }))
            );
            return out;
          }
          out.push(...this.from(n.range, this.renderCommand(n, ctx)));
        }
      }
    }
    return out;
  }

  text(n: TextNode, ctx: Context): HChild {
    const options = { typewriter: ctx.typewriter };
    if (!this.sources) return typesetText(n.value, options);
    // The parser joins text around something it dropped (a stray brace).
    if (n.value.length !== n.range.end - n.range.start)
      return this.from(n.range, [typesetText(n.value, options)])[0];
    const { text, runs } = typesetSource(n.value, n.range.start, options);
    return mappedText(text, runs);
  }

  renderArg(arg: ArgNode | undefined, ctx: Context): HChild[] {
    return arg ? this.renderInline(arg.children, ctx) : [];
  }

  renderCommand(c: CommandNode, ctx: Context): HChild[] {
    const arg = () => this.renderArg(lastMandatory(c), ctx);
    if (c.name in SYMBOLS) return [SYMBOLS[c.name]];
    if (c.name in TEXT_COMMANDS) {
      const cls = TEXT_COMMANDS[c.name];
      return [
        h(
          'span',
          { class: cls },
          this.renderArg(lastMandatory(c), withFont(ctx, cls))
        ),
      ];
    }
    if (CITE_COMMANDS.has(c.name)) return this.renderCitation(c, ctx);
    const spec = lookupCommand(c.name);
    if (spec?.kind === 'accent')
      return [
        applyAccent(
          c.name,
          plainText(lastMandatory(c)?.children ?? []).replace(/\\/g, '')
        ) || '',
      ];
    switch (c.name) {
      // algpseudocode: \\algorithmicreturn{} and \\textproc{#1}(#2).
      case 'Return':
        return [h('span', { class: 'bf' }, ['return']), ' '];
      case 'Call': {
        const args = c.args.filter((a) => !a.optional);
        const params = args[1]?.children ?? [];
        return [
          h(
            'span',
            { class: 'sc' },
            this.renderInline(args[0]?.children ?? [], withFont(ctx, 'sc'))
          ),
          ...(tidy(this.renderInline(params, ctx)).length
            ? ['(', ...this.renderInline(params, ctx), ')']
            : []),
        ];
      }
      case 'emph':
        return [h('em', {}, arg())];
      case 'underline':
        return [h('u', {}, arg())];
      case '\\':
      case 'newline':
        return [h('br')];
      case 'today':
        return [formatToday(this.today)];
      case 'newblock':
        // natbib: \hskip .11em plus .33em minus .07em, after the line's space.
        return [h('span', { class: 'newblock' })];
      case 'url':
        return [
          h('span', { class: 'tt url' }, [
            this.address(keyText(lastMandatory(c)?.children ?? [])),
          ]),
        ];
      case 'bibinfo':
      case 'bibfield':
        return this.renderInline(lastMandatory(c)?.children ?? [], ctx);
      case 'showeprint': {
        const where = keyText(c.args.find((a) => a.optional)?.children ?? []);
        return [/^(arxiv)?$/i.test(where) ? 'arXiv:' : `${where}:`, ...arg()];
      }
      case 'doi':
        return ['doi: ', ...arg()];
      case 'TeX':
        return [
          h('span', { class: 'logo-tex' }, [
            'T',
            h('span', { class: 'logo-e' }, ['E']),
            'X',
          ]),
        ];
      case 'LaTeX':
        return [
          h('span', { class: 'logo-latex' }, [
            'L',
            h('span', { class: 'logo-a' }, ['A']),
            'T',
            h('span', { class: 'logo-e' }, ['E']),
            'X',
          ]),
        ];
      // T{he}: the first letter is two lines tall, the rest in capitals.
      case 'IEEEPARstart': {
        const [first, rest] = c.args.filter((a) => !a.optional);
        return [
          h('span', { class: 'dropcap' }, tidy(this.renderArg(first, ctx))),
          h('span', { class: 'uppercase' }, tidy(this.renderArg(rest, ctx))),
        ];
      }
      case 'IEEEmembership':
        return [h('span', { class: 'it' }, arg())];
      case 'IEEEauthorrefmark':
        return [
          h('sup', {}, [
            authorMark(keyText(lastMandatory(c)?.children ?? []).trim()),
          ]),
        ];
      case 'MakeUppercase':
      case 'MakeLowercase':
        return [h('span', { class: c.name.slice(4).toLowerCase() }, arg())];
      // Who paid for the work, and the number of the grant.
      case 'grantsponsor':
        return tidy(this.renderArg(c.args.filter((a) => !a.optional)[1], ctx));
      case 'inst':
        return [h('sup', {}, arg())];
      case 'addORCIDlink':
        return [
          ...this.renderArg(c.args[0], ctx),
          ' https://orcid.org/',
          ...arg(),
        ];
      case 'orcidID':
        return [
          h('sup', {}, [
            // Set in maths, where a hyphen is a minus sign.
            `[${keyText(lastMandatory(c)?.children ?? []).replace(/-/g, '−')}]`,
          ]),
        ];
      case 'email':
        if (/^(acm|revtex)/.test(this.layout.css ?? '')) return [];
        return [h('span', { class: 'tt' }, arg())];
      case 'qed':
        return [h('span', { class: 'qed' }, ['□'])];
      case 'ackname':
      case 'discintname':
        return [this.layout.names[c.name] ?? ''];
      case 'includegraphics':
        return [this.renderGraphic(c)];
      case 'lstset':
      case 'lstdefinestyle':
        this.listingsCommand(c);
        return [];
      case 'enquote':
        return ['“', ...arg(), '”'];
      case 'translation':
        return ['[', ...arg(), ']'];
      case 'BibitemShut':
        return keyText(lastMandatory(c)?.children ?? []) === 'NoStop'
          ? ['.']
          : [];
      case 'footnote': {
        const key = this.citations.noteKeys.get(c);
        if (key) return this.renderCitation(c, ctx, [key]);
        const custom = c.args.find((a) => a.optional);
        const number = custom
          ? plainText(custom.children).trim()
          : String(++this.counters.footnote);
        // A \label inside the footnote refers to its number.
        const outer = this.currentRef;
        this.currentRef = number;
        this.footnotes.push(
          h('p', {}, [
            h('sup', { class: 'footnote-mark' }, [number]),
            ...tidy(arg()),
          ])
        );
        this.currentRef = outer;
        return [h('sup', { class: 'footnote-mark' }, [number])];
      }
      case 'label':
        this.defineLabel(
          keyText(lastMandatory(c)?.children ?? []).trim(),
          c.range
        );
        return [];
      case 'ref':
      case 'eqref': {
        const arg = lastMandatory(c);
        const key = keyText(arg?.children ?? []).trim();
        const value = this.aux.labels.get(key);
        if (value === undefined) {
          // A misspelt key: offer the nearest label (#89).
          const near = arg
            ? closestName(key, [...this.aux.labels.keys()])
            : null;
          this.warn(
            c.range,
            'ref/undefined-reference',
            `Reference "${key}" is undefined: no \\label{${key}} in this document.${near ? ` Did you mean ${near}?` : ''}`,
            'warning',
            'ref',
            near && arg
              ? [
                  {
                    title: `Change to ${near}`,
                    edits: [
                      {
                        range: {
                          start: arg.range.start + 1,
                          end: arg.range.end - 1,
                        },
                        text: near,
                      },
                    ],
                  },
                ]
              : undefined
          );
          return [h('span', { class: 'unresolved' }, ['??'])];
        }
        // amsmath: \eqref is \textup{(\ref{…})}.
        return c.name === 'eqref'
          ? [h('span', { class: 'up' }, [`(${value})`])]
          : [value];
      }
      case 'pageref':
        this.warn(
          c.range,
          'ref/pageref',
          'Page numbers are only known in the printed PDF: \\pageref shows ??.',
          'info',
          'ref'
        );
        return [h('span', { class: 'unresolved' }, ['??'])];
    }
    // acmart's running heads (see the parser); others show what they define.
    if (
      c.name === 'renewcommand' &&
      c.args[0]?.children.some(
        (n) => n.kind === 'command' && n.name === 'shortauthors'
      )
    )
      return [];
    if (IGNORED.has(c.name) || BLOCK_COMMANDS.has(c.name)) return [];
    // Unknown: keep the content of its mandatory arguments.
    return c.args
      .filter((a) => !a.optional)
      .flatMap((a) => this.renderInline(a.children, ctx));
  }

  inlineMath(m: MathNode): HElement {
    const r = mathToMathML(m.children, { display: false });
    this.diagnostics.push(...r.diagnostics);
    for (const l of r.labels) this.defineLabel(l.key, l.range);
    return r.math;
  }

  /** equation, align, gather, multline and their starred forms. */
  renderMathEnvironment(env: EnvironmentNode): HElement {
    const name = env.name.replace(/\*$/, '');
    const starred =
      env.name.endsWith('*') || name === 'displaymath' || name === 'math';
    if (name === 'equation' || name === 'displaymath' || name === 'math')
      return this.renderDisplay(name, [
        { cells: [env.children], labels: [], numbered: !starred },
      ]);
    const rows = alignmentRows(env.children).map((r) => ({
      ...r,
      numbered: r.numbered && !starred,
    }));
    if (name === 'align') return this.renderDisplay(name, rows);
    // gather and multline: one centred cell per row (an & is ignored).
    const single = rows.map((r) => ({ ...r, cells: [r.cells.flat()] }));
    if (name === 'multline')
      // One number, on the last line.
      single.forEach(
        (r, i) =>
          (r.numbered = r.numbered && i === single.length - 1 && !starred)
      );
    return this.renderDisplay(name, single);
  }

  /**
   * A displayed equation as a CSS grid: one column per cell (so & columns
   * line up across rows), centred between two flexible columns, with the
   * number at the right margin on its row's baseline.
   */
  renderDisplay(kind: string, rows: AlignmentRow[]): HElement {
    const cols = Math.min(
      Math.max(...rows.map((r) => r.cells.length), 1),
      MAX_CELLS
    );
    const rowEls = rows.map((row, i) => {
      const labels: MathLabel[] = [...row.labels];
      let nonumber = false;
      let tag = row.tag;
      const cells = row.cells.slice(0, MAX_CELLS).map((cell, j) => {
        const r = mathToMathML(cell, { display: true });
        this.diagnostics.push(...r.diagnostics);
        labels.push(...r.labels);
        nonumber ||= r.nonumber;
        tag ??= r.tag;
        const position =
          kind === 'multline' && rows.length > 1
            ? i === 0
              ? ' first'
              : i === rows.length - 1
                ? ' last'
                : ''
            : '';
        const range = {
          start: cell[0]?.range.start ?? 0,
          end: cell.at(-1)?.range.end ?? 0,
        };
        return h(
          'div',
          { class: `math-cell c${j + 1}${position}` },
          this.from(range, [r.math])
        );
      });
      const children: HChild[] = [...cells];
      if (tag !== undefined) {
        this.currentRef = tag;
        children.push(h('span', { class: 'eqno' }, [`(${tag})`]));
      } else if (row.numbered && !nonumber) {
        this.currentRef = this.step('equation');
        children.push(h('span', { class: 'eqno' }, [`(${this.currentRef})`]));
      }
      for (const l of labels) this.defineLabel(l.key, l.range);
      return h('div', { class: 'math-row' }, children);
    });
    const cls = ['math-display', `cols-${cols}`];
    if (kind === 'gather' || kind === 'multline') cls.push(kind);
    return h('div', { class: cls.join(' ') }, rowEls);
  }

  /** \tableofcontents: \section*{\contentsname} and the first pass's entries. */
  renderToc(c: CommandNode): HElement[] {
    this.pagesUnknown(c);
    const levels = ['', 'section', 'subsection', 'subsubsection'];
    return [
      ...this.topHeading('Contents'),
      this.contents(this.aux.toc, levels),
    ];
  }

  /** \listoffigures and \listoftables: \l@figure is a dotted line at 1.5em. */
  renderCaptionList(c: CommandNode): HElement[] {
    this.pagesUnknown(c);
    const kind = c.name === 'listoffigures' ? 'figure' : 'table';
    return [
      ...this.topHeading(`List of ${kind === 'figure' ? 'Figures' : 'Tables'}`),
      this.contents(this.aux.captions[kind], ['', '', 'subsection']),
    ];
  }

  pagesUnknown(c: CommandNode) {
    this.warn(
      c.range,
      'ref/toc-pages',
      'Page numbers are only known in the printed PDF: the contents show ??.',
      'info',
      'ref'
    );
  }

  /** Lines of a contents list. report's chapters look as article's sections. */
  contents(entries: TocEntry[], levels: string[]): HElement {
    const gap = (i: number) =>
      entries[i - 1]?.chapter === entries[i].chapter ? '' : ' toc-chapter-gap';
    return h(
      'div',
      { class: 'toc' },
      entries.map((e, i) =>
        h('p', { class: `toc-${levels[e.level]}${gap(i)}` }, [
          h('span', { class: 'toc-num' }, [e.number]),
          ...e.title,
          // article.cls: sections have no dot leaders (\l@section).
          ...(e.level > 1 ? [h('span', { class: 'toc-leaders' })] : []),
          h('span', { class: 'toc-page' }, ['??']),
        ])
      )
    );
  }
}

// ------------------------------------------------------------ helpers

function lastMandatoryEnv(env: EnvironmentNode): Node[] {
  return env.args.filter((a) => !a.optional).at(-1)?.children ?? [];
}

function lastMandatory(c: CommandNode | EnvironmentNode): ArgNode | undefined {
  return c.args.filter((a) => !a.optional).at(-1);
}

/** Start the first paragraph with a run-in label. */
function runInto(label: HElement, blocks: HElement[]): HElement[] {
  const [first, ...rest] = blocks;
  return first?.tag === 'p'
    ? [h('p', first.attrs, [label, ...first.children]), ...rest]
    : [h('p', { class: 'noindent' }, [label]), ...blocks];
}

function withFont(ctx: Context, cls: string): Context {
  return cls === 'tt'
    ? { ...ctx, typewriter: true }
    : cls === 'rm' || cls === 'sf' || cls === 'normalfont'
      ? { ...ctx, typewriter: false }
      : ctx;
}

function wrap(cls: string, children: HChild[]): HElement {
  return cls === 'em'
    ? h('em', {}, children)
    : h('span', { class: cls }, children);
}

function enumerateLabel(depth: number, n: number): string {
  switch (depth) {
    case 1:
      return `${n}.`;
    case 2:
      return `(${String.fromCharCode(96 + n)})`;
    case 3:
      return `${Roman(n).toLowerCase()}.`;
    default:
      return `${String.fromCharCode(64 + n)}.`;
  }
}

/**
 * Normalise inline content: merge adjacent strings, collapse whitespace runs
 * (non-breaking spaces are kept), and trim the ends.
 */
function tidy(
  children: HChild[],
  { trimStart = true, trimEnd = true } = {}
): HChild[] {
  const merged: HChild[] = [];
  for (const c of children) {
    const prev = merged.at(-1);
    if (prev !== undefined && textOf(c) !== null && textOf(prev) !== null)
      merged[merged.length - 1] = joinText(prev, c);
    else if (textOf(c) !== '') merged.push(c);
  }
  const isText = (c: HChild | undefined): c is HChild =>
    c !== undefined && textOf(c) !== null;
  const out = merged.map((c) =>
    isText(c) ? replaceIn(c, /[ \t\r\n]+/g, ' ') : c
  );
  const trimStartOf = (i: number) => (out[i] = replaceIn(out[i], /^ +/, ''));
  const trimEndOf = (i: number) => (out[i] = replaceIn(out[i], / +$/, ''));
  if (trimStart && isText(out[0])) trimStartOf(0);
  if (trimEnd && isText(out.at(-1))) trimEndOf(out.length - 1);
  // Collapse spaces across element boundaries: "a <br> b" → "a<br>b" is CSS's job,
  // but a space before a <br> is never wanted.
  const isBreak = (c: HChild) => typeof c !== 'string' && c.tag === 'br';
  for (let i = 0; i < out.length - 1; i++) {
    if (isText(out[i]) && isBreak(out[i + 1])) trimEndOf(i);
    if (isText(out[i + 1]) && isBreak(out[i])) trimStartOf(i + 1);
  }
  return out.filter((c) => textOf(c) !== '');
}
