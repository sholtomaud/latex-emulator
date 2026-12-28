import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** The editor's text input, as assistive technology sees it. */
export const editorInput = (page: Page) =>
  page.getByRole('textbox', { name: 'LaTeX source' });

/** Wait until the Monaco editor has loaded. */
export async function editorReady(page: Page) {
  await expect(page.locator('latex-editor .monaco-editor')).toBeVisible();
}

/**
 * Replace the whole document the way a user would: focus, select all, paste.
 * (Typing a multi-line document would get Monaco's auto-indent on every line.)
 * Then check the editor really holds exactly that text.
 */
export async function setSource(page: Page, text: string) {
  await editorReady(page);
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  if (text === '') await page.keyboard.press('Delete');
  else
    await editorInput(page).evaluate((el, value) => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      el.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        })
      );
    }, text);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            document.querySelector('latex-editor') as unknown as {
              value: string;
            }
          ).value
      )
    )
    .toBe(text);
}

/**
 * Double-click `word` where it is drawn in the editor. The line is found and
 * measured in one step: Monaco draws a line again after each edit, and a
 * line found just before that is no longer on the page to measure.
 */
export async function selectWord(page: Page, word: string) {
  const place = () =>
    page.evaluate((w) => {
      for (const line of document.querySelectorAll('latex-editor .view-line')) {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          // Monaco draws spaces as U+00A0.
          const at = (n.textContent ?? '').replace(/\u00a0/g, ' ').indexOf(w);
          if (at < 0) continue;
          const r = document.createRange();
          r.setStart(n, at);
          r.setEnd(n, at + w.length);
          const b = r.getBoundingClientRect();
          return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        }
      }
      return null;
    }, word);
  let box: { x: number; y: number } | null = null;
  await expect
    .poll(async () => (box = await place()), `“${word}” is drawn`)
    .not.toBeNull();
  const { x, y } = box!;
  await page.mouse.dblclick(x, y);
}
