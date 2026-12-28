import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** The CV, bios and biosketch text (ADR 0062). */

const BIB = `@article{light, author={Lee, Ann and Kim, Bo}, title={Light and growth}, journal={Green Letters}, year=2024}
@article{other, author={Lee, Adam}, title={Someone else}, journal={J}, year=2020}
`;
const preview = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('body');

async function importBib(page: Page, text: string) {
  await openView(page, 'References');
  await page.locator('.import-bib-input').setInputFiles({
    name: 'mine.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  });
  await expect(page.locator('.bib-list')).toContainText('mine.bib');
}

test('a CV is made from the references, and brought up to date', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await importBib(page, BIB);
  await openView(page, 'Career');
  const open = page.getByRole('button', { name: 'CV and bios' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'CV and bios' });
  await dialog.getByRole('button', { name: 'Academic CV' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter your name first.');
  await dialog.getByLabel('Name', { exact: true }).fill('Ann Lee');
  await dialog.getByLabel('Position', { exact: true }).fill('Lecturer');
  await dialog.getByLabel('ORCID iD').fill('0000-0002-1825-0098');
  await dialog.getByLabel('Website').click();
  await expect(dialog.getByRole('alert')).toContainText('wrong digit');
  await dialog.getByLabel('ORCID iD').fill('0000-0002-1825-0097');
  await dialog.getByText('Career history').click();
  await dialog.getByLabel('Education').fill('2019; PhD, Ecology; Uni');
  await dialog.getByLabel('Education').blur();
  await dialog.getByLabel(/^Someone else/).uncheck();
  await expect(dialog.getByLabel('A paragraph')).toHaveValue(
    'Ann Lee is a lecturer. Lee’s recent work includes “Light and growth” (Green Letters). Education: PhD, Ecology, Uni.'
  );
  await dialog.getByRole('button', { name: 'Academic CV' }).click();
  await expect(dialog).toBeHidden();
  await expect(preview(page)).toContainText('Journal articles');
  await expect(preview(page)).toContainText('Light and growth. Green Letters.');
  await expect(preview(page)).not.toContainText('Someone else');

  // A new paper in the references reaches the CV when asked to.
  await importBib(
    page,
    `${BIB}@book{b, author={Lee, Ann}, title={The Book}, publisher={Press}, year=2026}`
  );
  await openView(page, 'Career');
  await open.click();
  const update = dialog.getByRole('button', {
    name: 'Update the publications',
  });
  await update.click();
  await expect(dialog.getByRole('alert')).toContainText('Updated');
  await update.click();
  await expect(dialog.getByRole('alert')).toContainText('up to date');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(preview(page)).toContainText('The Book.');

  // The details are kept.
  await page.reload();
  await editorReady(page);
  await open.click();
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(
    'Ann Lee'
  );
  await dialog.getByRole('button', { name: 'NIH biosketch text' }).click();
  await expect(preview(page)).toContainText('Professional Preparation');
  await expect(preview(page)).toContainText('Contributions to Science');
});
