import { escapeText } from '../convert/escape.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import type { TextEdit } from '../latex/diagnostics.ts';
import { packageEdit } from '../latex/lint/rules/missing-package.ts';
import { walkAll } from '../latex/lint/walk.ts';
import { parse } from '../latex/parser/parser.ts';
import type { HostFigure } from './api.ts';

/**
 * A host's figure (a diagram, a chart of a run) as the LaTeX an author
 * would write: a plain `figure` float that pdflatex compiles (#123). What
 * the figure is bound to stays with the host. Pure.
 */

const EXTENSION = /\.(svg|pdf|png|jpe?g)$/i;
/** Relative, inside the project, and nothing TeX treats specially. */
const NAME = /^(?!\/)(?!.*(^|\/)\.{1,2}(\/|$))[^\\{}%#$&~^\n]+$/;

/**
 * How \includegraphics names a file: with no extension, so that pdflatex
 * takes the PDF or PNG. A name with another dot in it keeps one, as
 * graphicx would read ".2" in "v1.2" as the extension.
 */
export function figureReference(name: string): string {
  if (!NAME.test(name))
    throw new Error(`“${name}” can’t be a figure’s name in LaTeX.`);
  const base = name.replace(EXTENSION, '');
  if (!/\.[^/]*$/.test(base)) return base;
  return name.replace(/\.svg$/i, '.png');
}

/** The float for a figure; `labels` are those the document already has. */
export function figureLatex(
  figure: HostFigure,
  labels: ReadonlySet<string> = new Set()
): string {
  const file = figureReference(figure.name);
  const caption = (figure.caption ?? figure.title ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const wanted =
    figure.label ??
    `fig:${file
      .split('/')
      .at(-1)!
      .replace(/[^\w.:-]+/g, '-')}`;
  let label = wanted;
  for (let n = 2; labels.has(label); n++) label = `${wanted}-${n}`;
  return [
    '\\begin{figure}[ht]',
    '  \\centering',
    `  \\includegraphics[width=${figure.width ?? '\\linewidth'}]{${file}}`,
    // \label refers to the number \caption makes, so neither comes alone.
    ...(caption
      ? [`  \\caption{${escapeText(caption)}}`, `  \\label{${label}}`]
      : []),
    '\\end{figure}',
  ].join('\n');
}

/**
 * The edits that put a figure at the cursor: on its own lines, after
 * whatever the cursor is inside (a line, a list, another float, a heading),
 * and in the document's body. Loads graphicx if the preamble doesn't.
 * `caret` is where the cursor goes, in the new text.
 */
export function figureInsertion(
  source: string,
  offset: number,
  figure: HostFigure
): { edits: TextEdit[]; caret: number } {
  const { root } = parse(source);
  const doc = root.children.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  let at = offset;
  let end = source.length;
  let body = root.children;
  if (doc?.kind === 'environment') {
    body = doc.children;
    const start = doc.range.start + '\\begin{document}'.length;
    const close = source.lastIndexOf('\\end{document}', doc.range.end);
    end = close > start ? close : doc.range.end;
    if (at < start || at > end) at = end;
  }
  for (;;) {
    const inside = body.find(
      (n) =>
        n.kind !== 'text' &&
        n.kind !== 'space' &&
        n.kind !== 'parbreak' &&
        n.kind !== 'comment' &&
        n.range.start < at &&
        at < n.range.end
    );
    if (inside) at = inside.range.end;
    // Already at a line's start (an empty line, or \end{document}'s): stay.
    if (at === end || at === 0 || source[at - 1] === '\n') {
      if (!source.slice(at, end).split('\n', 1)[0].trim()) break;
    }
    const newline = source.indexOf('\n', at);
    const to = newline === -1 || newline > end ? end : newline;
    if (to === at) break;
    at = to;
  }

  const labels = new Set<string>();
  walkAll(root, (n) => {
    if (n.kind === 'command' && n.name === 'label')
      labels.add(keyText(n.args[0]?.children ?? []).trim());
  });
  const ownLine = at === 0 || source[at - 1] === '\n';
  const text = (ownLine ? '' : '\n') + figureLatex(figure, labels);
  const after = at < source.length && source[at] !== '\n' ? '\n' : '';
  const load = doc ? packageEdit(root, 'graphicx') : null;
  return {
    edits: [
      ...(load ? [load] : []),
      { range: { start: at, end: at }, text: text + after },
    ],
    caret: at + (load?.text.length ?? 0) + text.length,
  };
}
