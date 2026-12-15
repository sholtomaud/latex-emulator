import type { RootNode } from '../ast/nodes.ts';
import type { Diagnostic } from '../diagnostics.ts';
import type { HunspellDictionary } from './hunspell.ts';
import { proseWords } from './words.ts';

/** Every unknown word of the prose, with up to five corrections as quick fixes. */
export function spellCheck(
  root: RootNode,
  source: string,
  dictionary: HunspellDictionary
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const { word, range } of proseWords(root, source)) {
    if (dictionary.check(word)) continue;
    const suggestions = dictionary.suggest(word);
    out.push({
      range,
      severity: 'info',
      code: 'spell/unknown-word',
      message: `“${word}” is not in the dictionary.`,
      source: 'spell',
      ...(suggestions.length
        ? {
            fixes: suggestions.map((s) => ({
              title: `Change to “${s}”`,
              edits: [{ range, text: s }],
            })),
          }
        : {}),
    });
  }
  return out;
}
