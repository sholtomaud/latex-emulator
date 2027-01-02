/**
 * The preview in a window of its own, for a second screen (#306, ADR 0104).
 * <latex-preview> itself moves there and back, so it is the same preview
 * with the same marks, comments, zoom bar and print. The window has the
 * app's origin and styles and no code of its own. Browser wiring, covered
 * by e2e.
 */
import { uiStore } from '../store/ui-store.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { dress, themeStore } from '../theme/theme-service.ts';

/** The page at 100% with its zoom bar, and most of a screen's height. */
const WIDTH = 900;

let out: Window | null = null;
/** Where the preview came from: an empty place in the pane, kept for it. */
const home = document.createComment('the preview');

/** What finds the preview and its parts, wherever it is. */
export const previewDocument = (): Document => out?.document ?? document;

function showTitle() {
  if (!out) return;
  const { activeId, documents } = workspaceStore.getState();
  const name = documents.find((d) => d.id === activeId)?.name;
  out.document.title = name ? `${name} (preview)` : 'Preview';
}

function dressWindow() {
  if (out) dress(out.document.documentElement);
}

/** False when the browser blocked it. */
export function openPreviewWindow(): boolean {
  if (out) {
    out.focus();
    return true;
  }
  const preview = document.querySelector('latex-preview')!;
  const height = Math.round(screen.availHeight * 0.9);
  const win = window.open('', '', `popup,width=${WIDTH},height=${height}`);
  if (!win) return false;
  const doc = win.document;
  doc.documentElement.lang = 'en';
  // The app's own styles, as text, so that they are there at once and nothing
  // has to be fetched again; each component brings its own with it.
  const styles = doc.createElement('style');
  styles.textContent = [...document.styleSheets]
    .filter((sheet) => document.head.contains(sheet.ownerNode as Node | null))
    .flatMap((sheet) => [...sheet.cssRules])
    .map((rule) => rule.cssText)
    .join('\n');
  doc.head.append(styles);
  doc.body.className = 'preview-window';
  preview.before(home);
  // Closed, by whichever button, it gives the preview back.
  win.addEventListener('pagehide', bringBack);
  // Its keys are the app's, unless they are used where they are pressed.
  win.addEventListener('keydown', passKey);
  out = win;
  doc.body.append(preview);
  dressWindow();
  showTitle();
  uiStore.setState({ previewOut: true, view: 'both' });
  return true;
}

function bringBack() {
  if (!out) return;
  const preview = out.document.querySelector('latex-preview')!;
  out = null;
  home.replaceWith(preview);
  uiStore.setState({ previewOut: false });
}

export function closePreviewWindow(): void {
  const win = out;
  bringBack();
  win?.close();
}

/**
 * Give a key pressed in another window to the app's shortcuts, and come
 * back to the app's window if one of them took it (#218).
 */
export function passKey(e: KeyboardEvent): void {
  if (e.defaultPrevented) return;
  const copy = new KeyboardEvent('keydown', {
    key: e.key,
    code: e.code,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    shiftKey: e.shiftKey,
    bubbles: true,
    cancelable: true,
  });
  const at = out ? document.body : document.querySelector('latex-preview')!;
  if (at.dispatchEvent(copy)) return;
  e.preventDefault();
  if (out) window.focus();
}

themeStore.addEventListener('change', dressWindow);
workspaceStore.addEventListener('change', showTitle);
// It can't go on without the app.
window.addEventListener('pagehide', () => {
  const win = out;
  out = null;
  win?.close();
});
