import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { chooseDownload } from '../support/download.ts';

/**
 * Tenders (ADR 0072): requirements found in the buyer's documents become a
 * response with a compliance matrix, and the report says what is unanswered.
 */

const TENDER = [
  '3 Technical requirements',
  '3.1 The supplier must provide hourly readings.',
  '3.2 Describe your method (maximum 5 words).',
  '3.3 The Council must be told of faults, and tenderers should say how.',
].join('\n');

const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function open(page: Page) {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  await page.getByRole('button', { name: 'Read a tender…' }).click();
  return page.getByRole('dialog', { name: 'Answer a tender' });
}

async function report(page: Page) {
  await chooseDownload(page, 'Download arXiv package (.zip)');
  return page.getByRole('dialog', { name: 'Tender response package' });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await page.getByRole('button', { name: 'Toggle documents' }).click();
});

test('a tender’s file becomes a response, and the report follows it', async ({
  page,
}) => {
  const d = await open(page);
  await d.getByLabel('Tender documents').setInputFiles([
    { name: 'Rivers.txt', mimeType: 'text/plain', buffer: Buffer.from(TENDER) },
    { name: 'Annex.pdf', mimeType: 'application/pdf', buffer: Buffer.from('') },
  ]);
  await expect(d.getByRole('status')).toContainText('Open Annex.pdf');
  await expect(d.getByRole('status')).toContainText('Found 3 requirements.');
  await d.getByRole('checkbox', { name: /3\.3/ }).uncheck();
  await d.getByRole('button', { name: 'Start a response' }).click();
  await expect(d).toBeHidden();
  await expect.poll(() => value(page)).toContain('Response to Rivers');
  const preview = page.frameLocator('latex-preview iframe');
  await expect(preview.locator('table').last()).toContainText(
    'The supplier must provide hourly readings.'
  );
  await expect(preview.locator('table').last()).not.toContainText('faults');

  await setSource(
    page,
    (await value(page))
      .replace('\\label{req:3-1}', '')
      .replace(
        /(% limit: 5 words\n)\[Your answer\.\]/,
        '$1We measure it very often indeed.'
      )
  );
  const findings = (await report(page)).getByRole('list', { name: 'Findings' });
  await expect(findings).toContainText('Nothing answers requirement 3.1');
  await expect(findings).toContainText(
    '“Response to 3.2” is 6 words; it can be at most 5.'
  );
  await expect(findings).toContainText('1 of 2 requirements');
});

test('pasted text adds a matrix to the open document', async ({ page }) => {
  await setSource(
    page,
    '\\documentclass{article}\n\\begin{document}\n\\section{Method}\\label{req:3-1}\nHourly.\n\\end{document}'
  );
  const d = await open(page);
  await d.getByRole('button', { name: 'Find requirements' }).click();
  await expect(d.getByRole('status')).toContainText('Found no requirements');
  await d.getByLabel('Text of the tender').fill(TENDER);
  await d.getByRole('button', { name: 'Find requirements' }).click();
  await d
    .getByRole('button', { name: 'Add the matrix to this document' })
    .click();
  await expect
    .poll(() => value(page))
    .toContain('\\section{Compliance matrix}');
  expect(await value(page)).toContain('\\usepackage{booktabs}');
  await expect(
    (await report(page)).getByRole('list', { name: 'Findings' })
  ).toContainText('1 of 3 requirements');
});
