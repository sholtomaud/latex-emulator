import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** RAM-only mode and the encrypted backup (#68, ADR 0065). */

const storage = (page: Page) => page.getByRole('region', { name: 'Storage' });
const PASS = 'correct horse battery';
const SECRET = 'An unpublished result.';

/** What the browser has written to disk for this site, asked from outside. */
async function onDisk(page: Page) {
  const other = await page.context().newPage();
  // A page of the site that runs none of the app's code.
  await other.goto('/manifest.webmanifest');
  const found = await other.evaluate(async () => ({
    databases: (await indexedDB.databases()).map((d) => d.name),
    local: Object.keys(localStorage),
  }));
  await other.close();
  return found;
}

test('a RAM-only tab writes nothing, and its encrypted backup brings the work back', async ({
  page,
  context,
}) => {
  await page.goto('/?ram-only');
  await setSource(page, SECRET);
  const bar = page.locator('privacy-bar');
  await expect(bar).toContainText('Kept in memory only');

  // Use what each keeps a database of its own.
  await openView(page, 'Versions');
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.locator('.version-item')).toHaveCount(1);
  await openView(page, 'Comments');
  await openView(page, 'Career');
  await openView(page, 'Assistant setup');
  await expect(
    page
      .getByRole('region', { name: 'Assistant setup' })
      .getByRole('checkbox', { name: /^Remember the/ })
  ).toHaveCount(0);
  await openView(page, 'Storage');
  await expect(storage(page)).toContainText('Not stored on this device.');
  await expect(storage(page)).toContainText('closing this tab loses it');
  // Longer than the autosave waits.
  await page.waitForTimeout(1000);
  expect(await onDisk(page)).toEqual({ databases: [], local: [] });

  await storage(page).getByText('Encrypted backup').click();
  const passphrase = storage(page).getByLabel('Passphrase');
  const again = storage(page).getByLabel('Again, to back up');
  const back = storage(page).getByRole('button', { name: 'Back up encrypted' });
  await passphrase.fill('short');
  await back.click();
  await expect(storage(page)).toContainText('Use at least 12 characters.');
  await passphrase.fill(PASS);
  await again.fill('correct horse batter');
  await back.click();
  await expect(storage(page)).toContainText('The two passphrases differ.');
  await again.fill(PASS);
  const downloading = page.waitForEvent('download');
  await back.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/\.zip\.encrypted$/);
  const bytes = fs.readFileSync((await download.path())!);
  expect(bytes.includes(SECRET)).toBe(false);

  // Another RAM-only tab: empty, until the backup is restored.
  const other = await context.newPage();
  await other.goto('/?ram-only');
  await editorReady(other);
  await openView(other, 'Storage');
  const restore = async () =>
    other.locator('storage-panel .restore-input').setInputFiles({
      name: 'backup.zip.encrypted',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
  await restore();
  await expect(storage(other)).toContainText('That backup is encrypted.');
  await storage(other).getByText('Encrypted backup', { exact: true }).click();
  await storage(other).getByLabel('Passphrase').fill('wrong horse battery');
  await restore();
  await expect(storage(other)).toContainText('Wrong passphrase');
  await storage(other).getByLabel('Passphrase').fill(PASS);
  await restore();
  await expect
    .poll(() =>
      other.evaluate(
        () =>
          (
            document.querySelector('latex-editor') as unknown as {
              value: string;
            }
          ).value
      )
    )
    .toBe(SECRET);
  await expect(other.locator('.version-item')).toHaveCount(1);
});

test('closing a RAM-only tab asks first, until the work is backed up', async ({
  page,
}) => {
  await page.goto('/?ram-only');
  await setSource(page, SECRET);
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.type());
    void d.accept();
  });
  await openView(page, 'Storage');
  const downloading = page.waitForEvent('download');
  await storage(page).getByRole('button', { name: 'Back up all' }).click();
  await downloading;
  await expect(storage(page)).toContainText('Backed up to');
  await page.reload();
  expect(asked).toEqual([]);

  await setSource(page, SECRET);
  await page.reload();
  expect(asked).toEqual(['beforeunload']);
  // Still RAM-only, and what wasn't backed up is gone.
  await expect(page.locator('privacy-bar')).toBeVisible();
  await expect(page.locator('latex-editor')).not.toContainText(SECRET);
});

test('an ordinary tab offers one, and keeps its own documents apart', async ({
  page,
}) => {
  await page.goto('/');
  await setSource(page, 'Kept in the browser.');
  await expect(page.locator('privacy-bar')).toHaveCount(0);
  await openView(page, 'Storage');
  const opening = page.waitForEvent('popup');
  await storage(page)
    .getByRole('link', { name: 'Open a RAM-only tab' })
    .click();
  const tab = await opening;
  await editorReady(tab);
  await expect(tab.locator('privacy-bar')).toContainText('memory only');
  await expect(tab.locator('latex-editor')).not.toContainText(
    'Kept in the browser.'
  );
});
