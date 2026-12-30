import { test, expect } from '@playwright/test';
import type { Frame, Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';

/**
 * Saving by hand with Ctrl/⌘+S (#226), as well as the autosave. The autosave
 * is held back here, so what is stored was stored by the keys.
 */

const SAVE = 'ControlOrMeta+s';
const said = (page: Page) =>
  page.getByRole('status').filter({ hasText: /saved|memory/i });

/** The autosave's wait (AUTOSAVE_MS) never ends. */
const holdAutosave = (page: Page) =>
  page.addInitScript(() => {
    const real = window.setTimeout;
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
      ms === 400 ? 0 : real(fn, ms, ...args)) as typeof window.setTimeout;
  });

/** The text of every document in IndexedDB. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const db = await done(indexedDB.open('latex-emulator'));
    const docs = await done(
      db.transaction('documents').objectStore('documents').getAll()
    );
    db.close();
    return docs.map((d: { source: string }) => d.source);
  });

/** Note whether the browser was kept from doing its own thing with the S. */
const watchKeys = (where: Page | Frame) =>
  where.evaluate(() => {
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 's')
          document.documentElement.dataset.prevented = String(
            e.defaultPrevented
          );
      },
      // The page inside the preview passes its keys on in the bubble phase.
      { capture: window === window.top }
    );
  });

test('Ctrl/⌘+S stores the text at once, says so, and the browser does nothing', async ({
  page,
}) => {
  await holdAutosave(page);
  await page.goto('/');
  await editorReady(page);
  await watchKeys(page);
  await setSource(page, 'Saved by hand.');
  expect(await stored(page)).not.toContain('Saved by hand.');

  await page.keyboard.press(SAVE);
  await expect(said(page)).toHaveText('Saved.');
  expect(await stored(page)).toContain('Saved by hand.');
  await expect(page.locator('html')).toHaveAttribute('data-prevented', 'true');
  // You carry on typing where you were.
  await expect(editorInput(page)).toBeFocused();
  await expect(said(page)).toHaveCount(0);

  // Nothing new to store: the same answer.
  await page.keyboard.press(SAVE);
  await expect(said(page)).toHaveText('Saved.');
});

test('it works from the rendered page, and from the command list', async ({
  page,
}) => {
  await holdAutosave(page);
  await page.goto('/');
  await setSource(page, 'From the page.');
  const doc = page.frameLocator('latex-preview iframe');
  await doc.getByText('From the page.').click();
  const frame = page.frames().find((f) => f !== page.mainFrame())!;
  await watchKeys(frame);
  await page.keyboard.press(SAVE);
  await expect(said(page)).toHaveText('Saved.');
  expect(await stored(page)).toContain('From the page.');
  await expect(doc.locator('html')).toHaveAttribute('data-prevented', 'true');

  await setSource(page, 'From the list.');
  await page.keyboard.press('F1');
  const option = page.getByRole('option', { name: /Save the document/ });
  await expect(option).toContainText('Ctrl+S');
  await option.click();
  await expect.poll(() => stored(page)).toContain('From the list.');
});

test('a save that fails does not say "Saved"', async ({ page }) => {
  await holdAutosave(page);
  await page.goto('/');
  await setSource(page, 'No room for this.');
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await page.keyboard.press(SAVE);
  await expect(said(page)).toHaveText('Not saved.');
  await expect(page.locator('.app-notice')).toContainText('could not be saved');
});

test('a RAM-only tab says the text is only in memory', async ({ page }) => {
  await page.goto('/?ram-only');
  await setSource(page, 'Secret.');
  await page.keyboard.press(SAVE);
  await expect(page.locator('.commands-said')).toHaveText(
    'Kept in memory only: closing this tab loses it.'
  );
});
