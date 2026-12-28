/**
 * A house style (#62, ADR 0071): what a supervisor, lab or graduate school
 * asks of a document, as data. It switches rules on and off and sets the
 * style rules' limits. A profile is a file from someone else, so nothing in
 * it is run: phrases are literal text, and everything is bounded. Pure.
 */
import type { Diagnostic, Severity } from '../diagnostics.ts';

export const LEVELS = ['off', 'info', 'warning', 'error'] as const;
export type Level = (typeof LEVELS)[number];

export interface BannedPhrase {
  phrase: string;
  /** What to write instead; '' leaves it to the author. */
  instead: string;
}

export interface StyleProfile {
  name: string;
  /** Rules by code; the others keep their own severity. */
  rules: Record<string, Level>;
  banned: BannedPhrase[];
  /** Words a sentence may have; null: any. */
  sentenceWords: number | null;
  /** Em dashes per 1,000 words of a section; null: any. */
  emDashes: number | null;
  /** Headings the document needs; “Method/Methods” takes either. */
  sections: string[];
  /** \bibliographystyle must be one of these; none: any. */
  bibliographyStyles: string[];
  /** '' for any. */
  documentClass: string;
  classOptions: string[];
  /** In words, for the model's House style check; '' for none. */
  guidance: string;
}

export const NO_STYLE: StyleProfile = {
  name: '',
  rules: {},
  banned: [],
  sentenceWords: null,
  emDashes: null,
  sections: [],
  bibliographyStyles: [],
  documentClass: '',
  classOptions: [],
  guidance: '',
};

/** Marks the file, with the format's version. */
const FORMAT = 'latex-emulator-style';
const MAX_ITEMS = 500;
const MAX_TEXT = 200;
const MAX_GUIDANCE = 4000;

const text = (v: unknown, max = MAX_TEXT) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
const list = (v: unknown): unknown[] =>
  Array.isArray(v) ? v.slice(0, MAX_ITEMS) : [];
const texts = (v: unknown) =>
  list(v)
    .map((x) => text(x))
    .filter(Boolean);
const limit = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/** What a stored or shared profile says, or null when it isn't one. */
export function readProfile(json: unknown): StyleProfile | null {
  if (typeof json !== 'object' || !json) return null;
  const o = json as Record<string, unknown>;
  const name = text(o.name);
  if (!name) return null;
  const rules =
    typeof o.rules === 'object' && o.rules ? Object.entries(o.rules) : [];
  return {
    name,
    rules: Object.fromEntries(
      rules
        .slice(0, MAX_ITEMS)
        .filter(
          (r): r is [string, Level] =>
            isSwitchable(r[0]) && LEVELS.includes(r[1] as Level)
        )
    ),
    banned: list(o.banned).flatMap((b) => {
      const { phrase, instead } = (b ?? {}) as Record<string, unknown>;
      return text(phrase)
        ? [{ phrase: text(phrase), instead: text(instead) }]
        : [];
    }),
    sentenceWords: limit(o.sentenceWords),
    emDashes: limit(o.emDashes),
    sections: texts(o.sections),
    bibliographyStyles: texts(o.bibliographyStyles),
    documentClass: text(o.documentClass),
    classOptions: texts(o.classOptions),
    guidance: text(o.guidance, MAX_GUIDANCE),
  };
}

/** A profile file's contents, or null when the file isn't one. */
export function parseProfileFile(contents: string): StyleProfile | null {
  try {
    const json = JSON.parse(contents);
    return json?.[FORMAT] === 1 ? readProfile(json) : null;
  } catch {
    return null;
  }
}

export const profileFile = (profile: StyleProfile): string =>
  `${JSON.stringify({ [FORMAT]: 1, ...profile }, null, 2)}\n`;

/** Errors in the LaTeX itself are nobody's style: they stay on. */
export const isSwitchable = (code: string): boolean =>
  /^(?:lint|spell)\//.test(code);

/** What the author switched on (true) or off for their own document. */
export type Switches = Record<string, boolean>;

/** The profile as the author's switches change it for one document. */
export function withSwitches(
  profile: StyleProfile | null,
  switches: Switches
): StyleProfile {
  const base = profile ?? NO_STYLE;
  const rules = { ...base.rules };
  for (const [code, on] of Object.entries(switches)) {
    if (!isSwitchable(code)) continue;
    if (!on) rules[code] = 'off';
    else if (levelOf(base, code) === 'off') delete rules[code];
  }
  return { ...base, rules };
}

export const levelOf = (
  style: StyleProfile | undefined,
  code: string
): Level | undefined =>
  style && Object.hasOwn(style.rules, code) ? style.rules[code] : undefined;

/** Findings as the style wants them: some gone, some more or less serious. */
export function styled(
  diagnostics: Diagnostic[],
  style: StyleProfile | undefined
): Diagnostic[] {
  if (!style || !Object.keys(style.rules).length) return diagnostics;
  return diagnostics.flatMap((d) => {
    const level = levelOf(style, d.code);
    if (level === 'off') return [];
    return [level ? { ...d, severity: level as Severity } : d];
  });
}
