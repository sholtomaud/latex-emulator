import { imageInfo } from '../images/header.ts';
import {
  analyzeDocument,
  packageOptions,
} from '../latex/document/structure.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { parse } from '../latex/parser/parser.ts';
import { walk } from '../render/bibliography.ts';
import type { HChild } from '../render/hnode.ts';
import { renderDocument } from '../render/render-document.ts';
import { anonymityFindings } from './anonymity.ts';
import type { ArxivInput } from './arxiv-package.ts';
import { bySeverity, number } from './finding.ts';
import type { Finding, Severity } from './finding.ts';
import { budgetFindings } from './budget.ts';
import { formatFindings } from './format.ts';
import { frontMatter } from './outline.ts';
import { sectionFindings } from './sections.ts';
import type { Measured, PageRule, SubmissionPack } from './pack.ts';
import { compileProblems } from './preflight.ts';
import { characters, countWords, textOf } from './text.ts';
import { statedLimits } from './limits.ts';
import { complianceFindings } from '../tender/compliance.ts';
import type { Range } from '../latex/source.ts';

/**
 * A document checked against a venue's submission pack (ADR 0047): what
 * would be refused, what an editor would query, and how the lengths stand.
 * Pure; the pages are measured by measure.ts, in a browser.
 */
export interface PackInput extends ArxivInput {
  measured?: Measured;
}

export function checkPack(pack: SubmissionPack, input: PackInput): Finding[] {
  const found: Finding[] = compileProblems(input);
  const add = (
    severity: Severity,
    code: string,
    message: string,
    range?: Range,
    fix?: Finding['fix']
  ) =>
    found.push({
      severity,
      code: `pack/${code}`,
      message,
      ...(range ? { range } : {}),
      ...(fix ? { fix } : {}),
    });

  const structure = analyzeDocument(parse(input.source).root);
  const front = frontMatter(input.source);

  const cls = structure.documentClass?.name;
  if (pack.class && cls && cls !== pack.class.name)
    add(pack.class.severity, 'class', pack.class.message);

  const { style } = pack;
  const loaded =
    style && packagesOf(input.source).filter((p) => style.family.test(p));
  if (style && !loaded!.includes(style.package))
    add(
      'error',
      'style',
      loaded!.length
        ? `The document loads ${loaded![0]}, an earlier style. ${pack.name} needs \\usepackage{${style.package}}.`
        : `${pack.name} needs its own style file: add \\usepackage${style.hides ? `[${style.hides}]` : ''}{${style.package}} and put ${style.package}.sty beside the .tex.${style.shown ? '' : ' This app can’t lay it out, so the preview will still look like article.'}`
    );

  if (pack.abstract) {
    const { maxWords, over, why } = pack.abstract;
    const words = countWords(front.abstract?.text ?? '');
    if (!words)
      add(
        'error',
        'no-abstract',
        `There is no abstract. ${pack.name} asks for one.`
      );
    else if (maxWords && words > maxWords)
      add(
        over,
        'long-abstract',
        `The abstract is ${number(words)} words; it should be at most ${number(maxWords)}. ${why}`,
        front.abstract!.range
      );
  }

  if (pack.keywords) {
    const { max } = pack.keywords;
    const n = front.keywords?.length ?? 0;
    if (!n)
      add(
        'warning',
        'keywords',
        `There are no keywords. Give ${max ? `up to ${max}` : 'a few'}.`
      );
    else if (max && n > max)
      add(
        'warning',
        'keywords',
        `There are ${n} keywords; give at most ${max}.`
      );
  }

  if (pack.highlights) {
    const { min, max, maxCharacters } = pack.highlights;
    const list = front.highlights ?? [];
    if (list.length < min || list.length > max)
      add(
        'warning',
        'highlights',
        `${pack.name} asks for ${min} to ${max} highlights, and the document has ${list.length || 'none'}. ${cls === 'elsarticle' ? 'Write them in \\begin{highlights} with an \\item each.' : 'Write them as a list under \\section*{Highlights}, or send them as a separate file.'}`
      );
    for (const item of list) {
      const n = characters(item);
      if (n > maxCharacters)
        add(
          'error',
          'long-highlight',
          `The highlight “${item}” is ${n} characters with spaces; each can be at most ${maxCharacters}.`
        );
    }
  }

  found.push(...sectionFindings(pack.sections, input.source, input.measured));
  if (pack.format) found.push(...formatFindings(pack.format, input.source));
  if (pack.budget) found.push(...budgetFindings(pack.budget, input.source));
  if (pack.compliance) found.push(...complianceFindings(input.source));
  documentLimits(input, add);
  for (const note of pack.notes ?? []) add('info', 'note', note);

  const left = placeholders(input.source);
  if (left.length)
    add(
      'warning',
      'placeholders',
      `${left.length === 1 ? 'One place looks' : `${number(left.length)} places look`} still to be written, such as “${left[0].text}”.`,
      left[0].range
    );
  if (pack.anonymous)
    found.push(
      ...anonymityFindings(
        input.source,
        style && {
          hides:
            loaded!.includes(style.package) &&
            (!style.hides ||
              !!packageOptions(
                parse(input.source).root.children,
                style.package
              )?.includes(style.hides)),
          reveals: style.reveals ?? [],
        }
      )
    );
  if (pack.figures)
    for (const { name, dpi } of coarseImages(input, pack.figures.minDpi))
      add(
        'warning',
        'low-resolution',
        `“${name}” prints at about ${dpi} dots per inch; ${pack.name} asks for at least ${pack.figures.minDpi}. Export it larger, or as a PDF if it is a drawing.`
      );
  if (pack.pages && input.measured)
    pageFinding(pack.pages, input.measured, add);
  return bySeverity(found);
}

/** "% limit: 20 pages" under \\begin{document} is the whole document's. */
function documentLimits(
  { source, measured }: PackInput,
  add: (severity: Severity, code: string, message: string) => void
) {
  const { root } = parse(source);
  const doc = root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  if (!doc) return;
  const limits = statedLimits(
    source,
    doc.range.start + '\\begin{document}'.length
  );
  if (!limits) return;
  const check = (n: number, max: number | undefined, unit: string) => {
    if (max === undefined) return;
    const over = n > max + 0.005;
    const shown = unit === 'pages' ? n.toFixed(1) : number(n);
    add(
      over ? 'error' : 'info',
      'document-length',
      over
        ? `The document is ${shown} ${unit}; it can be at most ${number(max)}.`
        : `The document is ${shown} ${unit}, and ${number(max)} are allowed.`
    );
  };
  if (measured)
    check(measured.pages + measured.footnotes, limits.maxPages, 'pages');
  const text = textOf(analyzeDocument(root).body);
  check(countWords(text), limits.maxWords, 'words');
  check(characters(text), limits.maxCharacters, 'characters with spaces');
}

/** What the templates and "Add it" leave for the author: "[Who paid.]". */
function placeholders(source: string): { text: string; range: Range }[] {
  const out: { text: string; range: Range }[] = [];
  walk(parse(source).root.children, (n) => {
    if (n.kind === 'text' && /^\[\p{Lu}/u.test(n.value))
      out.push({
        text: source
          .slice(n.range.start)
          .split(/(?<=\])/, 1)[0]
          .replace(/\s+/g, ' '),
        range: n.range,
      });
  });
  return out;
}

/** Names with _ in them too, which analyzeDocument() reads without it. */
function packagesOf(source: string): string[] {
  const names: string[] = [];
  walk(parse(source).root.children, (n) => {
    if (n.kind === 'command' && n.name === 'usepackage')
      names.push(
        ...keyText(n.args.find((a) => !a.optional)?.children ?? [])
          .split(',')
          .map((name) => name.trim())
      );
  });
  return names;
}

/** Bitmaps that print at fewer dots per inch than this, at their set size. */
function coarseImages(
  input: PackInput,
  minDpi: number
): { name: string; dpi: number }[] {
  const infos = new Map(
    input.images.map(({ name, bytes }) => [name, imageInfo(bytes)])
  );
  const { tree } = renderDocument(input.source, {
    bibFiles: input.bibFiles,
    bstStyles: input.bstStyles,
    images: Object.fromEntries(
      [...infos].flatMap(([name, info]) =>
        info ? [[name, { url: '', info }]] : []
      )
    ),
  });
  const lowest = new Map<string, number>();
  const visit = (n: HChild) => {
    if (typeof n === 'string') return;
    n.children.forEach(visit);
    const info = n.tag === 'img' ? infos.get(n.attrs.alt) : undefined;
    const width = /width: ([\d.]+)pt/.exec(n.attrs.style ?? '');
    if (!info || info.type === 'pdf' || !Number(width?.[1])) return;
    const dpi = Math.round(info.widthPx / (Number(width![1]) / 72));
    const { alt } = n.attrs;
    lowest.set(alt, Math.min(dpi, lowest.get(alt) ?? Infinity));
  };
  visit(tree);
  return [...lowest]
    .filter(([, dpi]) => dpi < minDpi)
    .map(([name, dpi]) => ({ name, dpi }));
}

/**
 * The pages that count: from the start to the references, without the
 * sections the venue doesn't count, and with the footnotes, which the app
 * sets at the end (ADR 0003).
 */
export function mainPages(measured: Measured, rule: PageRule): number {
  let used = 0;
  let from = 0;
  for (const { title, end } of measured.sections) {
    if (title === 'References') break;
    if (!rule.free?.test(title)) used += end - from;
    from = end;
  }
  return (
    (measured.sections.length ? used : measured.pages) + measured.footnotes
  );
}

/** An estimate this close to the limit could fall on either side of it. */
const MARGIN = 0.05;

function pageFinding(
  rule: PageRule,
  measured: Measured,
  add: (severity: Severity, code: string, message: string) => void
) {
  const used = mainPages(measured, rule);
  const estimate = !!rule.layout;
  const shown = `${estimate ? 'about ' : ''}${used.toFixed(1)} pages`;
  const slack = estimate ? rule.max * MARGIN : 0.005;
  const how = estimate
    ? ' This is estimated from the venue’s page size and type size: check the PDF its style file makes.'
    : '';
  if (used > rule.max + slack)
    add(
      'error',
      'pages',
      `The main text is ${shown}; it can be at most ${rule.max}.${how}`
    );
  else if (estimate && used > rule.max - slack)
    add(
      'warning',
      'pages',
      `The main text is ${shown}, very close to the limit of ${rule.max}.${how}`
    );
  else
    add(
      'info',
      'pages',
      `The main text is ${shown}, and ${rule.max} are allowed.${how}`
    );
}
