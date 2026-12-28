/**
 * The model's part of the notation checks (#83, ADR 0051): the rules find
 * suspect symbols; the model, with the passages that use them, says which
 * would mislead a reader, and why.
 */
import { definitions } from '../../latex/lint/definitions.ts';
import { formulas } from '../../latex/lint/math-symbols.ts';
import type { Diagnostic } from '../../latex/diagnostics.ts';
import { parse } from '../../latex/parser/parser.ts';
import type { ModelCheck } from '../model-checks.ts';
import { passageTasks } from './suspects.ts';

const CODES: ReadonlySet<string> = new Set([
  'lint/undefined-symbol',
  'lint/symbol-notation',
  'lint/symbol-redefined',
  'lint/symbol-unit',
]);

export const notation: ModelCheck = {
  id: 'notation',
  name: 'Notation',
  about: 'Symbols the rules find suspect',
  mayChangeProtected: true,
  instructions: `You check the notation of an academic text. A program compared its symbols and found something in the passage. You get the passage, what the program found, and other passages that use the same symbols.

- For each thing found, decide whether it would mislead or hold up a reader in this field. The program can't tell a standard symbol (such as g for gravity) or a deliberate difference (a vector and its estimate) from a mistake: leave those out.
- Where it is a mistake, explain it in the problem: what the symbol seems to mean, and where it means or looks like something else.
- Give a replacement only when the passages leave no doubt what is right, such as one symbol written two ways. Never guess what an unexplained symbol means.`,
  tasks({ source, diagnostics }) {
    if (!diagnostics.some((d) => CODES.has(d.code))) return [];
    const { root } = parse(source);
    const uses = formulas(root).flatMap((f) =>
      f.events.flatMap((e) =>
        e.kind === 'symbol' ? [{ name: e.name, at: e.range.start }] : []
      )
    );
    const defined = definitions(root, source);
    const related = ({ range }: Diagnostic) => {
      const names = new Set(
        uses
          .filter((u) => u.at >= range.start && u.at < range.end)
          .map((u) => u.name)
      );
      // “T = 5 s” is outside the formula when only T is in it.
      const before = /([A-Za-z])\d*\$?\s*=\s*$/.exec(
        source.slice(0, range.start)
      );
      if (!names.size && before) names.add(before[1]);
      return [
        ...defined
          .filter((d) => names.has(d.name))
          .map((d) => d.node.range.start),
        ...uses.filter((u) => names.has(u.name)).map((u) => u.at),
      ];
    };
    return passageTasks(source, diagnostics, CODES, (_block, found) =>
      found.flatMap(related)
    );
  },
};
