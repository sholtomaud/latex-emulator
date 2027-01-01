import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { unzip, zip } from '../../src/util/zip.ts';

/**
 * A co-author's Word file back in (ADR 0045): their edits are tracked
 * changes, their comments threads, on the document it was made from.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\n% a private note\nEnergy is \\emph{the currency} of systems.\n\nMemory is stored.\n\\end{document}\n';
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );
const view = (page: Page) => page.getByRole('region', { name: 'Comments' });

async function downloadWord(page: Page) {
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download Word (.docx)' }).click();
  return unzip(new Uint8Array(readFileSync(await (await download).path())));
}

/** What a co-author does to it in Word. */
async function edited(
  files: Awaited<ReturnType<typeof unzip>>,
  change: (xml: string) => string,
  extra: Record<string, string> = {}
) {
  const encoder = new TextEncoder();
  const bytes = await zip(
    [
      ...files.map((f) =>
        f.path === 'word/document.xml'
          ? {
              path: f.path,
              bytes: encoder.encode(change(new TextDecoder().decode(f.bytes))),
            }
          : f
      ),
      ...Object.entries(extra).map(([path, xml]) => ({
        path,
        bytes: encoder.encode(xml),
      })),
    ],
    new Date()
  );
  return {
    name: 'paper, Jane’s comments.docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(bytes),
  };
}

const WHO = 'w:id="9" w:author="Jane Smith" w:date="2026-12-27T10:00:00Z"';
const JANES = (xml: string) =>
  xml.replace(
    'currency',
    `</w:t></w:r><w:commentRangeStart w:id="1"/><w:del ${WHO}><w:r><w:delText>currency</w:delText></w:r></w:del><w:ins ${WHO}><w:r><w:t>coin</w:t></w:r></w:ins><w:commentRangeEnd w:id="1"/><w:r><w:t>`
  );
const COMMENTS = {
  'word/comments.xml': `<w:comments><w:comment ${WHO.replace('"9"', '"1"')}><w:p><w:r><w:t>Plainer?</w:t></w:r></w:p></w:comment></w:comments>`,
};
const importInput = (page: Page) =>
  page.locator('document-explorer .import-input');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
});

test('edits and comments come back to the document they were made on', async ({
  page,
}) => {
  const files = await downloadWord(page);
  // The LaTeX stays here: its comments are not the co-author's to read.
  for (const f of files)
    expect(new TextDecoder().decode(f.bytes)).not.toContain('private note');

  // The author goes on writing, and has another document open.
  await setSource(page, SOURCE.replace('stored', 'kept'));
  await openView(page, 'Explorer');
  await page.getByRole('button', { name: 'New document' }).click();
  await expect.poll(() => value(page)).not.toContain('Energy');

  await importInput(page).setInputFiles(await edited(files, JANES, COMMENTS));
  await expect(page.locator('.import-status')).toContainText(
    'Added 1 tracked change and 1 comment from the Word file to “A Short Example”.'
  );
  expect(await value(page)).toBe(
    SOURCE.replace('stored', 'kept').replace('currency', 'coin')
  );
  await expect(view(page).locator('change-card')).toHaveCount(1);
  await expect(view(page).locator('change-card')).toContainText('Jane Smith');
  await expect(view(page).locator('.comment-thread')).toContainText('Plainer?');
  await view(page)
    .locator('change-card')
    .getByRole('button', { name: 'Reject' })
    .click();
  expect(await value(page)).toBe(SOURCE.replace('stored', 'kept'));
});

test('the same file twice adds nothing; after a reload it is still known', async ({
  page,
}) => {
  const files = await downloadWord(page);
  const back = await edited(files, JANES, COMMENTS);
  await importInput(page).setInputFiles(back);
  await expect(page.locator('.import-status')).toContainText('Added 1');
  await page.waitForTimeout(700);
  await page.reload();
  await editorReady(page);
  await openView(page, 'Explorer');
  await importInput(page).setInputFiles(back);
  await expect(page.locator('.import-status')).toContainText('Nothing new');
  await openView(page, 'Comments');
  await expect(view(page).locator('change-card')).toHaveCount(1);
  await expect(view(page).locator('.comment-thread')).toHaveCount(1);
});

test('a file without its id is compared with the open document; another is refused', async ({
  page,
}) => {
  const files = (await downloadWord(page)).filter(
    (f) => f.path !== 'docProps/custom.xml'
  );
  await importInput(page).setInputFiles(await edited(files, JANES));
  await expect(page.locator('.import-status')).toContainText(
    'compared with the document as it is now'
  );
  expect(await value(page)).toBe(SOURCE.replace('currency', 'coin'));

  await openView(page, 'Explorer');
  await page.getByRole('button', { name: 'New document' }).click();
  // Open before it is written over: its own text arrives a moment later.
  await expect.poll(() => value(page)).toContain('Untitled');
  await setSource(
    page,
    '\\documentclass{article}\n\\begin{document}\nSomething else altogether here.\n\\end{document}\n'
  );
  await openView(page, 'Explorer');
  await importInput(page).setInputFiles(await edited(files, JANES));
  await expect(page.locator('.import-status')).toContainText(
    'doesn’t look like a copy'
  );
});
