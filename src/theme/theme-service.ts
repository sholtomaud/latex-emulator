/**
 * Applies a host's theme (ADR 0104) to this page and to the page's own
 * window, and remembers it, so that the next time the app starts in it.
 * Browser wiring, covered by e2e/embed.
 */
import { Store } from '../core/store.ts';
import type { LatexTheme } from '../embed/api.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { THEME_PROPERTIES, parseTheme, themeProperties } from './theme.ts';

const PREF = 'host-theme';

/** Null: no host has said, so the app's own look. */
export const themeStore = new Store<{ theme: LatexTheme | null }>({
  theme: null,
});

/** Any CSS colour as `#rrggbb`, as the editor takes no other. */
function toHex(color: string): string | null {
  if (!CSS.supports('color', color)) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const draw = canvas.getContext('2d');
  if (!draw) return null;
  draw.fillStyle = color;
  draw.fillRect(0, 0, 1, 1);
  const [r, g, b] = draw.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** Give a page the theme: this one, and the page's own window. */
export function dress(root: HTMLElement): void {
  const { theme } = themeStore.getState();
  for (const name of THEME_PROPERTIES) root.style.removeProperty(name);
  if (!theme) return;
  root.dataset.scheme = theme.scheme;
  root.style.colorScheme = theme.scheme;
  for (const [name, value] of Object.entries(themeProperties(theme)))
    root.style.setProperty(name, value);
}

function apply(theme: LatexTheme) {
  themeStore.setState({ theme });
  dress(document.documentElement);
}

export function setTheme(given: unknown): void {
  const theme = parseTheme(given, toHex);
  apply(theme);
  writePref(PREF, JSON.stringify(theme));
}

/** The theme of the last time, until the host gives one. */
export function startTheme(): void {
  const kept = readPref(PREF);
  if (!kept) return;
  try {
    apply(parseTheme(JSON.parse(kept), toHex));
  } catch {
    // The host will say.
  }
}
