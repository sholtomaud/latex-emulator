/**
 * What TinyASR says it heard (include/tinyasr.h), as text. Pure.
 */
export interface Word {
  text: string;
  /** Written without a space before it. */
  join?: boolean;
}

export type SpeechEvent =
  | { type: 'commit'; words: Word[] }
  /** Not final: replaces the last one. */
  | { type: 'partial'; open: Word[]; tail: Word[] }
  | { type: 'replace' | 'eou' };

export interface Heard {
  /** Final, and not given before. */
  text: string;
  /** The final text belongs to the word before it. */
  join: boolean;
  /** What may still change; null when nothing was said about it. */
  partial: string | null;
}

const written = (words: Word[]) =>
  words.map((w, i) => (i && !w.join ? ' ' : '') + w.text).join('');

export function heard(events: SpeechEvent[]): Heard {
  const words: Word[] = [];
  let partial: string | null = null;
  for (const e of events)
    if (e.type === 'commit') {
      words.push(...e.words);
      partial = '';
    } else if (e.type === 'partial') partial = written([...e.open, ...e.tail]);
  return {
    // It writes "..." where the speaker stopped in mid-sentence.
    text: written(words).replace(/\s*(?:\.\.\.|…)$/, ''),
    join: !!words[0]?.join,
    partial,
  };
}
