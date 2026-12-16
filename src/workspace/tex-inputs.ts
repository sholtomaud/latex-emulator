/**
 * Multi-file projects (\input, \include) are Tier 3 (AGENTS §6), so an
 * imported project (ADR 0028) is merged into one document: each
 * \input{name} and \include{name} is replaced by the file's text, the way
 * TeX reads it. The name is looked up as `name.tex` unless it already has
 * an extension (LaTeX's \input@path search adds `.tex` first); paths are
 * relative to the project folder, as pdflatex resolves them from the main
 * file's directory. \include adds the \clearpage before and after that
 * latex.ltx's \@include does. The result still compiles with pdflatex.
 *
 * Pure: `read` returns a file's text by its path in the project, or null.
 */

export interface InlineResult {
  source: string;
  /** Files merged in, in reading order. */
  inlined: string[];
  /** Files an \input or \include named that the project lacks. */
  missing: string[];
}

/** \input or \include, then a braced name. Not \inputencoding, \includegraphics… */
const INPUT = /\\(input|include)(?![A-Za-z@])\s*\{([^{}]*)\}/g;
/** A relative path that stays inside the project. */
const SAFE = /^(?!.*(^|\/)\.{1,2}(\/|$))[^\\/][^\\]*$/;
const MAX_DEPTH = 20;

/** Where an unescaped % starts a comment on the line containing `at`. */
function commented(src: string, at: number): boolean {
  const lineStart = src.lastIndexOf('\n', at - 1) + 1;
  for (let i = lineStart; i < at; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '%') return true;
  }
  return false;
}

export function inlineInputs(
  source: string,
  read: (path: string) => string | null
): InlineResult {
  const inlined: string[] = [];
  const missing: string[] = [];
  const expand = (src: string, open: readonly string[]): string =>
    src.replace(INPUT, (whole, kind: string, arg: string, at: number) => {
      if (commented(src, at)) return whole;
      const name = arg.trim();
      const path = /\.[A-Za-z0-9]+$/.test(name) ? name : `${name}.tex`;
      if (open.includes(path) || open.length > MAX_DEPTH) return whole;
      const text = SAFE.test(path) ? read(path) : null;
      if (text === null) {
        if (!missing.includes(path)) missing.push(path);
        return whole;
      }
      inlined.push(path);
      let body = expand(text, [...open, path]);
      if (kind === 'include')
        return `\\clearpage\n${body.replace(/\n?$/, '\n')}\\clearpage\n`;
      // The file's last line end is a space in TeX; dropping it keeps a
      // blank line from appearing, but a comment there must still end.
      body = body.replace(/\r?\n$/, '');
      if (commented(body, body.length)) body += '\n';
      return body;
    });
  return { source: expand(source, []), inlined, missing };
}
