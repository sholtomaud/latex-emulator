import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { chooseDownload } from '../support/download.ts';
import { unzip } from '../support/unzip.ts';

/**
 * The arXiv package and its pre-flight report (ADR 0037): the Download menu
 * opens the report, and the zip is saved from there.
 */

const GOOD = [
  '\\documentclass{article}',
  '\\usepackage{graphicx}',
  '\\usepackage{natbib}',
  '\\begin{document}',
  '\\begin{abstract}Short.\\end{abstract}',
  'See \\citet{odum_environmental_1996}.',
  '\\includegraphics{plot}',
  '\\bibliographystyle{plainnat}',
  '\\bibliography{references}',
  '\\end{document}',
].join('\n');

const dialog = (page: Page) =>
  page.getByRole('dialog', { name: 'arXiv package' });
const openReport = (page: Page) =>
  chooseDownload(page, 'Download arXiv package (.zip)');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
});

test('a document that is ready: the report says so and saves the package', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await page
    .locator('image-panel .add-image-input')
    .setInputFiles('fixtures/figure-basic/images/plot.png');
  await expect(page.locator('image-panel .image-item')).toHaveCount(1);
  await setSource(page, GOOD);
  await openReport(page);
  await expect(dialog(page).getByRole('status')).toHaveText(
    'Ready for arXiv: no problems found.'
  );
  await expect(
    dialog(page).getByRole('list', { name: 'In the package' })
  ).toContainText('a-short-example.bbl');

  const downloadPromise = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download package' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('a-short-example-arxiv.zip');
  const files = unzip(fs.readFileSync((await download.path())!));
  expect([...files.keys()]).toEqual([
    'a-short-example.tex',
    'a-short-example.bbl',
    'plot.png',
    '00README.json',
  ]);
  expect(files.get('a-short-example.tex')!.toString()).toBe(GOOD);
  expect(files.get('a-short-example.bbl')!.toString()).toContain(
    '{odum_environmental_1996}'
  );
  await expect(dialog(page)).toBeHidden();
});

test('problems are listed, and Show goes to the place in the source', async ({
  page,
}) => {
  await setSource(
    page,
    GOOD.replace('{plot}', '{missing}').replace('See ', '\\input{intro} See ')
  );
  await openReport(page);
  await expect(dialog(page).getByRole('status')).toHaveText(
    '2 problems to fix before you submit.'
  );
  const problem = dialog(page)
    .getByRole('listitem')
    .filter({ hasText: '“missing” is not in this document’s Images' });
  await expect(problem).toContainText('Fix');
  // Still possible: the author may add the file to the zip by hand.
  await expect(
    dialog(page).getByRole('button', { name: 'Download anyway' })
  ).toBeVisible();

  await problem.getByRole('button', { name: /^Show/ }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(editorInput(page)).toBeFocused();
  await page.keyboard.press('Delete');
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
    .not.toContain('{missing}');
});

test('Escape closes the report and returns to the Download button', async ({
  page,
}) => {
  await openReport(page);
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Download', exact: true })
  ).toBeFocused();
});
