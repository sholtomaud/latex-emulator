import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { chooseDownload } from '../support/download.ts';

/**
 * Templates (ADR 0048): start from one, switch the open document's format,
 * and make an anonymous copy.
 */

const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );
const gallery = (page: Page) =>
  page.getByRole('dialog', { name: 'Templates and formats' });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await page.getByRole('button', { name: 'Toggle documents' }).click();
});

test('a new document from a template, checked against its venue', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  await gallery(page)
    .getByRole('button', { name: 'Use Elsevier article' })
    .click();
  await expect(gallery(page)).toBeHidden();
  await expect.poll(() => value(page)).toContain('{elsarticle}');
  await expect(
    page.getByRole('button', { name: 'Elsevier article', exact: true })
  ).toBeVisible();
  await expect(
    page.frameLocator('latex-preview iframe').locator('.elsarticle')
  ).toContainText('[Title]');
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await expect(
    page.getByRole('dialog', { name: 'Elsevier package' }).getByRole('status')
  ).toHaveText(/^No blocking problems/);
});

test('a grant proposal from its funder’s template', async ({ page }) => {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  await gallery(page)
    .getByRole('button', { name: 'Use ERC 2027 Part B1' })
    .click();
  await expect.poll(() => value(page)).toContain('Part I: Scientific Proposal');
  await chooseDownload(page, 'Download arXiv package (.zip)');
  const d = page.getByRole('dialog', { name: /^ERC 2027 .* package$/ });
  await expect(d.getByRole('status')).toHaveText(/^No blocking problems/);
  await expect(d.getByRole('list', { name: 'Findings' })).toContainText(
    /“Curriculum Vitae and Track Record” is 0\.\d pages, and 4 are allowed/
  );
});

test('switching the format: see the changes, switch, and undo', async ({
  page,
}) => {
  const before = await value(page);
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  const g = gallery(page);
  await g.getByLabel('Format', { exact: true }).selectOption('elsarticle');
  await g.getByRole('button', { name: 'See what changes' }).click();
  await expect(g.getByRole('status')).toHaveText(
    /^Ready to switch\. \d+ things/
  );
  await expect(g.getByRole('list', { name: 'Changes' })).toContainText(
    'There is no abstract'
  );
  expect(await value(page)).toBe(before);
  await g.getByRole('button', { name: 'Switch format' }).click();
  await expect(g).toBeHidden();
  await expect
    .poll(() => value(page))
    .toContain(
      '\\begin{frontmatter}\n\\title{A Short Example}\n\\author{Ada Lovelace}\n\\end{frontmatter}'
    );
  await expect(
    page.frameLocator('latex-preview iframe').locator('.elsarticle')
  ).toBeVisible();
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => value(page)).toBe(before);
});

test('switching to llncs: its title page, headings and references', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  const g = gallery(page);
  await g.getByLabel('Format', { exact: true }).selectOption('llncs');
  await g.getByRole('button', { name: 'See what changes' }).click();
  await g.getByRole('button', { name: 'Switch format' }).click();
  await expect(g).toBeHidden();
  const paper = page.frameLocator('latex-preview iframe').locator('.llncs');
  await expect(paper.locator('.llncs-title')).toHaveText('A Short Example');
  // Table rules are backgrounds, which printing leaves out unless told not to.
  await expect(paper).toHaveCSS('print-color-adjust', 'exact');
});

test('an ACL paper: its page, and a report that finds nothing in the way', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  await gallery(page).getByRole('button', { name: 'Use ACL paper' }).click();
  await expect.poll(() => value(page)).toContain('\\usepackage[review]{acl}');
  const paper = page.frameLocator('latex-preview iframe').locator('.acl');
  await expect(paper.locator('.venue-title')).toHaveText('[Title]');
  await expect(paper).toHaveCSS('font-family', /Termes/);
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await expect(
    page
      .getByRole('dialog', { name: 'ACL Rolling Review package' })
      .getByRole('status')
  ).toHaveText(/^No blocking problems/);
});

test('an ICML paper: its title page, and a report that finds nothing in the way', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Templates and formats' }).click();
  await gallery(page).getByRole('button', { name: 'Use ICML 2027' }).click();
  await expect.poll(() => value(page)).toContain('\\usepackage{icml2027}');
  const paper = page.frameLocator('latex-preview iframe').locator('.icml');
  await expect(paper.locator('.venue-title')).toHaveText('[Title]');
  await expect(paper.locator('.icml-authors')).toHaveText('Anonymous Authors1');
  await expect(paper).toHaveCSS('font-family', /Termes/);
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await expect(
    page.getByRole('dialog', { name: 'ICML 2027 package' }).getByRole('status')
  ).toHaveText(/^No blocking problems/);
});

test('an anonymous copy keeps the paper and its figures, not its names', async ({
  page,
}) => {
  await page
    .locator('image-panel .add-image-input')
    .setInputFiles('fixtures/figure-basic/images/plot.png');
  await expect(page.locator('image-panel .image-item')).toHaveCount(1);
  await setSource(
    page,
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\title{T}\n\\author{Ada Lovelace}\n\\begin{document}\n\\maketitle\n\\includegraphics{plot}\n\\end{document}'
  );
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await page.getByLabel('Submit to').selectOption('tmlr');
  await page.getByRole('button', { name: 'Make an anonymous copy' }).click();
  await expect.poll(() => value(page)).toContain('\\author{Anonymous Authors}');
  await expect(
    page.getByRole('button', {
      name: 'Anonymous copy of A Short Example',
      exact: true,
    })
  ).toBeVisible();
  await expect(page.locator('image-panel .image-item')).toHaveCount(1);
  await expect(
    page.frameLocator('latex-preview iframe').locator('img.graphic')
  ).toBeVisible();
});
