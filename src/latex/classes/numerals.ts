/** latex.ltx's ways to print a counter. Pure. */

const DIGITS: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** \Roman */
export function Roman(n: number): string {
  let out = '';
  for (const [value, digits] of DIGITS)
    while (n >= value) {
      out += digits;
      n -= value;
    }
  return out;
}

/** \Alph; nothing for 0. */
export const Alph = (n: number) => (n ? String.fromCharCode(64 + n) : '');

/** \alph */
export const alph = (n: number) => Alph(n).toLowerCase();
