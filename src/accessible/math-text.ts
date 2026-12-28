/**
 * A formula in one line of text, as it would be read out or typed: the
 * words for people and formats that have no MathML (ADR 0046). Made from the
 * MathML, so macros are already expanded. Pure.
 */
import type { HChild, HElement } from '../render/hnode.ts';

/** Accents over a letter, by the character MathML has. */
const ACCENTS: Record<string, string> = {
  '^': 'hat',
  ˆ: 'hat',
  '~': 'tilde',
  '˜': 'tilde',
  '¯': 'bar',
  '‾': 'bar',
  '\u0305': 'bar',
  '\u0302': 'hat',
  '\u0303': 'tilde',
  '\u20d7': 'vector',
  '→': 'vector',
  '˙': 'dot',
  '¨': 'double dot',
};

/** Characters that need no brackets around them. */
const isSimple = (s: string) =>
  [...s].length <= 1 || /^[\p{L}\p{N}.]+$/u.test(s);
const group = (s: string) => (isSimple(s) ? s : `(${s})`);

const join = (parts: string[]) =>
  parts
    .filter(Boolean)
    .join(' ')
    .replace(/([([{|⟨]) /g, '$1')
    .replace(/ ([)\]}⟩,;.!′″])/g, '$1');

/** Mathematical alphabets read as their plain letters: 𝑎 is a. */
const plain = (s: string) => s.normalize('NFKC');

function read(n: HChild): string {
  if (typeof n === 'string') return plain(n);
  const kids = n.children.map(read);
  const [a = '', b = '', c = ''] = kids;
  switch (n.tag) {
    case 'mspace':
      return '';
    case 'mi':
    case 'mn':
    case 'mo':
    case 'mtext':
      // Invisible operators (function application, times) say nothing.
      return kids.join('').replace(/[\u2061-\u2064\u200b]/g, '');
    case 'mfrac':
      return n.attrs.linethickness?.startsWith('0')
        ? `${group(a)} over ${group(b)}`
        : `${group(a)}/${group(b)}`;
    case 'msqrt':
      return `√${group(join(kids))}`;
    case 'mroot':
      return `root ${b} of ${group(a)}`;
    case 'msup':
      return /^[′″‴]+$/.test(b) ? a + b : `${group(a)}^${group(b)}`;
    case 'msub':
      return `${group(a)}_${group(b)}`;
    case 'msubsup':
      return `${group(a)}_${group(b)}^${group(c)}`;
    case 'munder':
      return `${a} over ${group(b)}`.replace(
        /^(\P{L}|lim|max|min|sup|inf) over /u,
        '$1_'
      );
    case 'mover':
      return ACCENTS[b]
        ? `${group(a)} ${ACCENTS[b]}`
        : `${group(a)}^${group(b)}`;
    case 'munderover':
      return `${a}_${group(b)}^${group(c)}`;
    case 'mtr':
      return kids.filter(Boolean).join(', ');
    case 'mtable':
      return kids.join('; ');
    default:
      return join(kids);
  }
}

export const mathText = (math: HElement): string =>
  read(math).replace(/\s+/g, ' ').trim();
