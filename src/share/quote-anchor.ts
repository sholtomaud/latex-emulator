import type { Range } from '../comments/anchors.ts';

/**
 * Finding a reviewer's selection in the LaTeX source (ADR 0031). The
 * reviewer sees the rendered document; the author's app must anchor the
 * comment in the source. Both sides are folded to the letters and digits
 * a reader sees (accents and case dropped, Latin only), the source
 * without command names, comments or key arguments (\ref, \cite,
 * \label…), and the quote's n-th occurrence is looked up. Numbers LaTeX
 * generates (\ref, \cite, section numbers) aren't in the source, so a
 * quote that doesn't match is tried again without digits. Pure.
 */

/** Commands whose arguments are keys or names, never shown as text. */
const KEYS =
  /^(ref|eqref|pageref|autoref|label|[cC]ite[a-z]*|nocite|includegraphics|graphicspath|bibliography|bibliographystyle|usepackage|documentclass|begin|end|input|include|lstset|lstinputlisting|hypersetup)$/;

/** a–z and 0–9 only: "Naïve" → "naive", "α" → "". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

interface Projection {
  text: string;
  /** Source offset of each character of `text`. */
  at: number[];
}

/** The source as a reader would see its letters, with offsets back. */
function project(src: string, digits: boolean): Projection {
  const text: string[] = [];
  const at: number[] = [];
  let i = 0;
  const skipGroups = () => {
    for (;;) {
      let j = i;
      while (j < src.length && /\s/.test(src[j])) j++;
      const open = src[j];
      if (open !== '{' && open !== '[') return;
      const close = open === '{' ? '}' : ']';
      let depth = 0;
      for (; j < src.length; j++) {
        if (src[j] === '\\') j++;
        else if (src[j] === open) depth++;
        else if (src[j] === close && --depth === 0) break;
      }
      i = j + 1;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      const name = /^[A-Za-z@]+/.exec(src.slice(i + 1, i + 40))?.[0];
      if (!name) {
        i += 2; // \%, \&, \", \' …
        continue;
      }
      i += 1 + name.length;
      if (KEYS.test(name)) skipGroups();
      continue;
    }
    if (c === '%') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    for (const f of fold(c))
      if (digits || !/\d/.test(f)) {
        text.push(f);
        at.push(i);
      }
    i++;
  }
  return { text: text.join(''), at };
}

function nth(haystack: string, needle: string, n: number): number {
  let from = 0;
  for (let k = 0; ; k++) {
    const i = haystack.indexOf(needle, from);
    if (i < 0 || k === n) return i;
    from = i + needle.length;
  }
}

/** The source range of the `occurrence`-th (from 0) copy of `quote`. */
export function findQuote(
  src: string,
  quote: string,
  occurrence: number
): Range | null {
  for (const digits of [true, false]) {
    let q = fold(quote);
    if (!digits) q = q.replace(/\d/g, '');
    if (q.length < (digits ? 1 : 3)) continue;
    const p = project(src, digits);
    const i = nth(p.text, q, occurrence);
    if (i >= 0) return { start: p.at[i], end: p.at[i + q.length - 1] + 1 };
  }
  return null;
}

/** How many copies of `quote` the rendered `text` has before the selection. */
export function occurrencesBefore(text: string, quote: string): number {
  const t = fold(text);
  const q = fold(quote);
  if (!q) return 0;
  let n = 0;
  for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) n++;
  return n;
}
