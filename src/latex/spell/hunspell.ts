/**
 * A Hunspell-format dictionary (AGENTS §8): the subset of the affix
 * format that the SCOWL English dictionaries use. Prefixes and suffixes
 * with conditions and cross products, TRY, ICONV, REP and NOSUGGEST.
 * Compounding (only for ordinals such as 21st, whose words we never
 * check) is ignored. Every stem's forms are expanded once at load, so
 * checking a word is a set lookup. Pure: no DOM, runs in the worker.
 */

interface AffixRule {
  strip: string;
  add: string;
  condition: RegExp;
}

interface AffixClass {
  /** Combines with affixes of the other kind (the `Y` of PFX A Y 1). */
  cross: boolean;
  rules: AffixRule[];
}

export interface Affix {
  tryChars: string;
  iconv: [string, string][];
  rep: [string, string][];
  noSuggest: string | null;
  prefixes: Map<string, AffixClass>;
  suffixes: Map<string, AffixClass>;
}

/**
 * An affix condition (`[^aeiou]y`, `.`) as a regular expression: Hunspell
 * conditions are characters, `.` and bracket classes, a subset of regex.
 */
function condition(text: string, suffix: boolean): RegExp {
  const body = text === '.' ? '' : text;
  return new RegExp(suffix ? `${body}$` : `^${body}`, 'u');
}

export function parseAffix(text: string): Affix {
  const affix: Affix = {
    tryChars: '',
    iconv: [],
    rep: [],
    noSuggest: null,
    prefixes: new Map(),
    suffixes: new Map(),
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const [key] = parts;
    if (key === 'TRY') affix.tryChars = parts[1] ?? '';
    else if (key === 'NOSUGGEST') affix.noSuggest = parts[1] ?? null;
    else if ((key === 'ICONV' || key === 'REP') && parts.length >= 3)
      (key === 'ICONV' ? affix.iconv : affix.rep).push([
        parts[1].replace(/_/g, ' '),
        parts[2].replace(/_/g, ' '),
      ]);
    else if (key === 'PFX' || key === 'SFX') {
      const table = key === 'PFX' ? affix.prefixes : affix.suffixes;
      const flag = parts[1];
      if (parts.length === 4 && /^[YN]$/.test(parts[2]))
        table.set(flag, { cross: parts[2] === 'Y', rules: [] });
      else if (parts.length >= 4)
        table.get(flag)?.rules.push({
          strip: parts[2] === '0' ? '' : parts[2],
          add: parts[3] === '0' ? '' : parts[3].split('/')[0],
          condition: condition(parts[4] ?? '.', key === 'SFX'),
        });
    }
  }
  return affix;
}

function applySuffix(word: string, r: AffixRule): string | null {
  if (!word.endsWith(r.strip) || !r.condition.test(word)) return null;
  return word.slice(0, word.length - r.strip.length) + r.add;
}

function applyPrefix(word: string, r: AffixRule): string | null {
  if (!word.startsWith(r.strip) || !r.condition.test(word)) return null;
  return r.add + word.slice(r.strip.length);
}

const isTitle = (w: string) =>
  w.length > 1 &&
  w[0] !== w[0].toLowerCase() &&
  w.slice(1) === w.slice(1).toLowerCase();
const isUpper = (w: string) => w !== w.toLowerCase() && w === w.toUpperCase();
const title = (w: string) => w[0].toUpperCase() + w.slice(1);

export class HunspellDictionary {
  private affix: Affix;
  private words = new Set<string>();
  private hidden = new Set<string>();
  private suggestions = new Map<string, string[]>();

  /** One affix file and one or more word lists (en_US and en_GB share theirs). */
  constructor(aff: string, ...dics: string[]) {
    this.affix = parseAffix(aff);
    for (const dic of dics) {
      const lines = dic.split(/\r?\n/);
      // The first line is the number of entries.
      for (const line of lines.slice(/^\d+$/.test(lines[0]?.trim()) ? 1 : 0))
        this.addEntry(line.trim());
    }
  }

  /** Words taken as they are, with no affixes (LaTeX, BibTeX). */
  addWords(words: readonly string[]): void {
    for (const w of words) this.words.add(w);
    this.suggestions.clear();
  }

  /** Whether `word` is spelt correctly. */
  check(word: string): boolean {
    const w = this.normalize(word);
    if (this.words.has(w)) return true;
    if (isTitle(w)) return this.words.has(w.toLowerCase());
    if (isUpper(w))
      return (
        this.words.has(w.toLowerCase()) ||
        this.words.has(title(w.toLowerCase()))
      );
    return false;
  }

  /** Up to `max` corrections, in the word's own capitalisation. */
  suggest(word: string, max = 5): string[] {
    const key = `${max} ${word}`;
    const cached = this.suggestions.get(key);
    if (cached) return cached;
    // A long document repeats its misspellings; keep the cache bounded.
    if (this.suggestions.size > 5000) this.suggestions.clear();
    const found = this.findSuggestions(word, max);
    this.suggestions.set(key, found);
    return found;
  }

  private findSuggestions(word: string, max: number): string[] {
    const w = this.normalize(word);
    const upper = isUpper(w) && w.length > 1;
    const lowered = isTitle(w) || upper ? w.toLowerCase() : w;
    const out: string[] = [];
    const seen = new Set<string>();
    const offer = (c: string) => {
      if (!c || out.length >= max || seen.has(c)) return;
      seen.add(c);
      const ok = (x: string) => this.words.has(x) && !this.hidden.has(x);
      const found = ok(c) ? c : ok(title(c)) ? title(c) : null;
      if (!found) return;
      out.push(upper ? found.toUpperCase() : isTitle(w) ? title(found) : found);
    };
    for (const c of this.candidates(lowered)) {
      offer(c);
      if (out.length >= max) break;
    }
    return out;
  }

  private *candidates(w: string): Generator<string> {
    // Swapped neighbours, the commonest typing slip (teh, recieve).
    for (let i = 0; i + 1 < w.length; i++)
      yield w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
    // The dictionary's own likely confusions (REP).
    for (const [from, to] of this.affix.rep)
      for (let i = w.indexOf(from); i >= 0; i = w.indexOf(from, i + 1))
        yield w.slice(0, i) + to + w.slice(i + from.length);
    const chars = [...new Set(this.affix.tryChars.toLowerCase())];
    for (let i = 0; i < w.length; i++)
      for (const ch of chars)
        if (ch !== w[i]) yield w.slice(0, i) + ch + w.slice(i + 1);
    for (let i = 0; i < w.length; i++) yield w.slice(0, i) + w.slice(i + 1);
    for (let i = 0; i <= w.length; i++)
      for (const ch of chars) yield w.slice(0, i) + ch + w.slice(i);
  }

  private normalize(word: string): string {
    let w = word;
    for (const [from, to] of this.affix.iconv) w = w.split(from).join(to);
    return w;
  }

  private addEntry(line: string): void {
    if (!line) return;
    const slash = line.indexOf('/');
    const stem = slash < 0 ? line : line.slice(0, slash);
    const flags = slash < 0 ? '' : line.slice(slash + 1).split(/\s/)[0];
    const forms = [stem];
    const crossSuffixed: string[] = [];
    for (const flag of flags) {
      const sfx = this.affix.suffixes.get(flag);
      if (!sfx) continue;
      for (const r of sfx.rules) {
        const f = applySuffix(stem, r);
        if (f === null) continue;
        forms.push(f);
        if (sfx.cross) crossSuffixed.push(f);
      }
    }
    for (const flag of flags) {
      const pfx = this.affix.prefixes.get(flag);
      if (!pfx) continue;
      for (const r of pfx.rules) {
        const f = applyPrefix(stem, r);
        if (f !== null) forms.push(f);
        if (pfx.cross)
          for (const s of crossSuffixed) {
            const g = applyPrefix(s, r);
            if (g !== null) forms.push(g);
          }
      }
    }
    const hidden =
      this.affix.noSuggest !== null && flags.includes(this.affix.noSuggest);
    for (const f of forms) {
      this.words.add(f);
      if (hidden) this.hidden.add(f);
    }
  }
}
