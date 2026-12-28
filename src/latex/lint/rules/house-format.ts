import type { CommandNode } from '../../ast/nodes.ts';
import type { Diagnostic } from '../../diagnostics.ts';
import { plainText } from '../../document/structure.ts';
import type { LintRule } from '../types.ts';
import { walkAll } from '../walk.ts';

const argument = (n: CommandNode, optional: boolean) =>
  n.args.find((a) => a.optional === optional);

/** Options that replace each other: 10pt and 12pt, a4paper and letterpaper. */
const GROUPS = [
  /^\d+pt$/,
  /paper$/,
  /^(?:one|two)side$/,
  /^(?:one|two)column$/,
];
const group = (option: string) => GROUPS.findIndex((g) => g.test(option));

/** The class, its options and the reference style the house style sets (#62). */
export const houseFormat: LintRule = {
  meta: {
    code: 'lint/house-format',
    severity: 'warning',
    description:
      'Use the document class, options and reference style the style profile sets.',
  },
  check(root, { source, style }) {
    if (!style) return [];
    const { documentClass, classOptions, bibliographyStyles } = style;
    if (!documentClass && !classOptions.length && !bibliographyStyles.length)
      return [];
    const out: Diagnostic[] = [];
    const who = style.name || 'Your style';
    const report = (
      n: CommandNode,
      message: string,
      fix?: { title: string; text: string }
    ) =>
      out.push({
        range: n.range,
        severity: this.meta.severity,
        code: this.meta.code,
        message,
        source: 'lint',
        ...(fix
          ? {
              fixes: [
                {
                  title: fix.title,
                  edits: [{ range: n.range, text: fix.text }],
                },
              ],
            }
          : {}),
      });
    walkAll(root, (n) => {
      if (n.kind !== 'command') return;
      const main = argument(n, false);
      const name = plainText(main?.children ?? []).trim();
      if (n.name === 'bibliographystyle') {
        if (!bibliographyStyles.length || bibliographyStyles.includes(name))
          return;
        const [first, ...others] = bibliographyStyles;
        report(
          n,
          `${who} sets references with ${bibliographyStyles.join(' or ')}, not ${name}.`,
          others.length
            ? undefined
            : {
                title: `Change to ${first}`,
                text: `\\bibliographystyle{${first}}`,
              }
        );
      } else if (n.name === 'documentclass') {
        // Another class may need other commands: no fix.
        if (documentClass && name !== documentClass)
          report(n, `${who} uses the ${documentClass} class, not ${name}.`);
        const options = plainText(argument(n, true)?.children ?? [])
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean);
        const missing = classOptions.filter((o) => !options.includes(o));
        if (!missing.length || !main) return;
        const kept = options.filter(
          (o) =>
            group(o) < 0 ||
            !missing.some((wanted) => group(wanted) === group(o))
        );
        report(
          n,
          `${who} needs the class ${missing.length === 1 ? 'option' : 'options'} ${missing.join(', ')}.`,
          {
            title: `Add ${missing.join(', ')}`,
            text: `\\documentclass[${[...kept, ...missing].join(',')}]${source.slice(main.range.start, main.range.end)}`,
          }
        );
      }
    });
    return out;
  },
};
