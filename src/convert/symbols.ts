/**
 * Plain prose as LaTeX that pdflatex sets as written: escaped, and with the
 * characters its text fonts lack set as maths (Greek, ≤, →; and < and >,
 * which come out as ¡ and ¿ in OT1). Pure.
 */
import { OPERATORS, ORDINARY } from '../latex/math/symbols.ts';
import { escapeText } from './escape.ts';

const COMMANDS = new Map([
  ['<', '<'],
  ['>', '>'],
  ['|', '|'],
]);

for (const [command, char] of [
  ...Object.entries(OPERATORS),
  ...Object.entries(ORDINARY).map(([name, [c]]) => [`\\${name}`, c]),
]) {
  // Every text font has Latin-1; inputenc knows these others.
  const isText = char <= '\u00ff' || '†‡ı…'.includes(char);
  if (command.startsWith('\\') && !isText && !COMMANDS.has(char))
    COMMANDS.set(char, command);
}

export function escapeProse(text: string): string {
  let out = '';
  let symbols: string[] = [];
  const flush = () => {
    if (symbols.length) out += `$${symbols.join(' ')}$`;
    symbols = [];
  };
  for (const char of escapeText(text)) {
    const command = COMMANDS.get(char);
    if (command) symbols.push(command);
    else {
      flush();
      out += char;
    }
  }
  flush();
  return out;
}
