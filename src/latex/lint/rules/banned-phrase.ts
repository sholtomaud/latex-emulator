import type { Diagnostic } from '../../diagnostics.ts';
import { flatProse } from '../sentences.ts';
import type { BannedPhrase, StyleProfile } from '../style.ts';
import type { LintRule } from '../types.ts';

const key = (s: string) =>
  s.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');

interface Phrases {
  pattern: RegExp;
  byText: Map<string, BannedPhrase>;
}

const cache = new WeakMap<StyleProfile, Phrases>();

/** One pattern for them all, the longest first: “in order to” before “in”. */
function phrases(style: StyleProfile): Phrases {
  const known = cache.get(style);
  if (known) return known;
  const list = [...style.banned].sort(
    (a, b) => b.phrase.length - a.phrase.length
  );
  const literal = list.map(({ phrase }) =>
    phrase
      .replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
      .replace(/['’]/g, "['’]")
      .replace(/\s+/g, '\\s+')
  );
  const made = {
    pattern: new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${literal.join('|')})(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    byText: new Map(list.map((b) => [key(b.phrase), b])),
  };
  cache.set(style, made);
  return made;
}

/** Words the house style doesn't want (#62). */
export const bannedPhrase: LintRule = {
  meta: {
    code: 'lint/banned-phrase',
    severity: 'warning',
    description: 'Avoid the words and phrases the style profile lists.',
  },
  check(root, { source, style }) {
    if (!style?.banned.length) return [];
    const { pattern, byText } = phrases(style);
    const out: Diagnostic[] = [];
    for (const flat of flatProse(root))
      for (const m of flat.text.matchAll(pattern)) {
        const banned = byText.get(key(m[0]));
        if (!banned) continue;
        const range = flat.range(m.index, m.index + m[0].length);
        const capital = /^\p{Lu}/u.test(m[0]);
        const instead = capital
          ? banned.instead.replace(/^./u, (c) => c.toUpperCase())
          : banned.instead;
        // A phrase with commands inside can't be replaced blindly.
        const plain = !/[\\{}$%]/.test(source.slice(range.start, range.end));
        out.push({
          range,
          severity: this.meta.severity,
          code: this.meta.code,
          message: `${style.name || 'Your style'} avoids “${m[0]}”.${instead ? ` Write “${instead}”.` : ''}`,
          source: 'lint',
          ...(instead && plain
            ? {
                fixes: [
                  {
                    title: `Change to “${instead}”`,
                    edits: [{ range, text: instead }],
                  },
                ],
              }
            : {}),
        });
      }
    return out;
  },
};
