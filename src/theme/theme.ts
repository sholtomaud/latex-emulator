/**
 * The look a host gives the app (#304, ADR 0104): light or dark, its colours
 * and its font. It names colours by what they are for, and this maps them to
 * the app's own properties (app.css). Pure.
 */
import type { LatexTheme, LatexThemeColor } from '../embed/api.ts';

/** The app's properties each colour sets. */
const SETS: Record<LatexThemeColor, readonly string[]> = {
  background: ['--boba-bg', '--boba-nav-bg'],
  surface: ['--boba-surface'],
  border: ['--boba-border'],
  text: ['--boba-text'],
  mutedText: ['--boba-text-muted', '--boba-secondary'],
  accent: ['--boba-accent', '--boba-accent-hover', '--boba-primary'],
};

export const THEME_PROPERTIES = [...Object.values(SETS).flat(), '--app-font'];

const isColor = (name: string): name is LatexThemeColor =>
  Object.hasOwn(SETS, name);

/**
 * What a host sent, with its colours as `#rrggbb`. Anything that isn't a
 * theme is refused, saying what is wrong. `toHex` gives null for what is not
 * a colour.
 */
export function parseTheme(
  given: unknown,
  toHex: (color: string) => string | null
): LatexTheme {
  const o = (typeof given === 'object' && given ? given : {}) as Record<
    string,
    unknown
  >;
  if (o.scheme !== 'light' && o.scheme !== 'dark')
    throw new Error('A theme’s scheme is "light" or "dark".');
  const colors: LatexTheme['colors'] = {};
  for (const [name, value] of Object.entries(o.colors ?? {})) {
    if (value === undefined) continue;
    if (!isColor(name)) throw new Error(`A theme has no colour ${name}.`);
    const hex = typeof value === 'string' ? toHex(value) : null;
    if (!hex) throw new Error(`The theme’s ${name} is not a colour.`);
    colors[name] = hex;
  }
  const { fontFamily } = o;
  if (fontFamily !== undefined && typeof fontFamily !== 'string')
    throw new Error('A theme’s fontFamily is a CSS font-family.');
  return { scheme: o.scheme, colors, ...(fontFamily ? { fontFamily } : {}) };
}

/** The properties to set on the page's root. */
export function themeProperties(theme: LatexTheme): Record<string, string> {
  const set = Object.fromEntries(
    Object.entries(theme.colors ?? {}).flatMap(([name, value]) =>
      SETS[name as LatexThemeColor].map((property) => [property, value])
    )
  );
  if (theme.fontFamily) set['--app-font'] = theme.fontFamily;
  return set;
}

/** The editor's own colours, which are not CSS: Monaco's names for them. */
export function editorColors({ colors = {} }: LatexTheme) {
  const names = {
    'editor.background': colors.background,
    'editorGutter.background': colors.background,
    'editor.foreground': colors.text,
    'editorLineNumber.foreground': colors.mutedText,
    'editorLineNumber.activeForeground': colors.text,
    'editorCursor.foreground': colors.text,
    'editor.lineHighlightBorder': colors.border,
    'editorWidget.background': colors.surface,
    'editorWidget.foreground': colors.text,
    'editorWidget.border': colors.border,
    'editorSuggestWidget.background': colors.surface,
    'editorHoverWidget.background': colors.surface,
    focusBorder: colors.accent,
  };
  return Object.fromEntries(
    Object.entries(names).filter((e): e is [string, string] => !!e[1])
  );
}
