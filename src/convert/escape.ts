/**
 * Plain text as LaTeX source (ADR 0030): the ten special characters
 * escaped, and typographic quotes, dashes and ellipses written the way
 * LaTeX users type them (``…'', --, ---, \ldots{}), which is also what the
 * lint rules ask for (ADR 0026).
 */

const SPECIAL: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
};

const TYPOGRAPHY: [RegExp, string][] = [
  [/“/g, '``'],
  [/”/g, "''"],
  [/‘/g, '`'],
  [/’/g, "'"],
  [/"([^"\n]*)"/g, "``$1''"],
  [/—/g, '---'],
  [/–/g, '--'],
  [/…|\.\.\./g, '\\ldots{}'],
  [/ /g, '~'],
];

export function escapeText(text: string): string {
  let out = text.replace(/[\\{}&%$#_~^]/g, (c) => SPECIAL[c]);
  for (const [re, to] of TYPOGRAPHY) out = out.replace(re, to);
  return out;
}

/** A URL inside \url{…}: only % and # need escaping there (url.sty). */
export function escapeUrl(url: string): string {
  return url.replace(/[%#]/g, (c) => `\\${c}`);
}
