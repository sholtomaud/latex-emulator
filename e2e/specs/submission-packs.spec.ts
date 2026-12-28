import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorReady, setSource } from '../support/editor.ts';
import { chooseDownload } from '../support/download.ts';
import { unzip } from '../support/unzip.ts';

/**
 * Submission packs (ADR 0047): the arXiv dialog's report for another venue,
 * its fixes, the cover letter, and the page count it is based on.
 */

const PAPER = [
  '\\documentclass{elsarticle}',
  '\\begin{document}',
  '\\begin{frontmatter}',
  '\\title{Emergy of Rivers}',
  '\\author{Ada Lovelace}',
  '\\journal{Energy}',
  '\\begin{abstract}Rivers carry energy.\\end{abstract}',
  '\\begin{keyword}rivers \\sep energy\\end{keyword}',
  '\\end{frontmatter}',
  '\\section{Introduction}',
  'Rivers matter.',
  '\\section*{Highlights}',
  '\\begin{itemize}',
  '\\item One',
  '\\item Two',
  '\\item Three',
  '\\end{itemize}',
  '\\end{document}',
].join('\n');

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

/** Open the report and choose a venue. */
async function report(page: Page, venue: string) {
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await dialog(page, 'arXiv package')
    .getByLabel('Submit to')
    .selectOption({ label: venue });
  return dialog(page, `${venue} package`);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
});

test('an Elsevier pack: what is missing can be added, and the package saved', async ({
  page,
}) => {
  await setSource(page, PAPER);
  const d = await report(page, 'Elsevier');
  await expect(d.getByRole('status')).toHaveText(
    '1 problem to fix before you submit, and 3 things to check.'
  );
  const interests = d
    .getByRole('listitem')
    .filter({ hasText: 'no “Declaration of competing interest” section' });
  await interests.getByRole('button', { name: 'Add it' }).click();
  // The declaration itself still has “[Check that this is true.]” in it.
  await expect(d.getByRole('status')).toHaveText(
    'No blocking problems. 4 things to check first.'
  );
  await expect(interests).toHaveCount(0);
  expect(await value(page)).toContain(
    '\\section*{Declaration of competing interest}\nThe authors declare'
  );

  const downloadPromise = page.waitForEvent('download');
  await d.getByRole('button', { name: 'Download package' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('a-short-example-elsevier.zip');
  const files = unzip(fs.readFileSync((await download.path())!));
  expect([...files.keys()]).toEqual(['a-short-example.tex', 'Highlights.txt']);

  // The venue is remembered for this document.
  await chooseDownload(page, 'Download arXiv package (.zip)');
  await expect(dialog(page, 'Elsevier package')).toBeVisible();
});

test('a cover letter starts from the paper, as a document of its own', async ({
  page,
}) => {
  await setSource(page, PAPER);
  const d = await report(page, 'Elsevier');
  await d.getByRole('button', { name: 'Draft a cover letter' }).click();
  await expect.poll(() => value(page)).toContain("``Emergy of Rivers''");
  expect(await value(page)).toContain('Rivers carry energy.');
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await expect(
    page.getByRole('button', {
      name: 'Cover letter for A Short Example',
      exact: true,
    })
  ).toBeVisible();
});

test('a conference pack checks anonymity and the page limit', async ({
  page,
}) => {
  const text = 'Some words to fill a page with, again and again. '.repeat(60);
  await setSource(
    page,
    [
      '\\documentclass{article}',
      '\\usepackage{icml2027}',
      '\\begin{document}',
      '\\begin{abstract}Short.\\end{abstract}',
      '\\section{One}',
      ...Array.from({ length: 30 }, () => `${text}\n`),
      'This extends our previous work.',
      '\\section*{AI Disclosure Statement}',
      'None.',
      '\\end{document}',
    ].join('\n')
  );
  const d = await report(page, 'ICML 2027');
  await expect(d.getByRole('list', { name: 'Findings' })).toContainText(
    /The main text is about \d+\.\d pages; it can be at most 8/
  );
  await expect(d.getByRole('list', { name: 'Findings' })).toContainText(
    '“our previous work” says the work cited is yours'
  );
});

/** Pages the browser prints the preview's document on. */
async function printedPages(page: Page): Promise<number> {
  const html = await page
    .frameLocator('latex-preview iframe')
    .locator('html')
    .evaluate((el) => `<!doctype html>${el.outerHTML}`);
  const printer = await page.context().newPage();
  const url = new URL('/printed-for-test.html', page.url()).href;
  await printer.route(url, (route) =>
    route.fulfill({ contentType: 'text/html', body: html })
  );
  await printer.goto(url);
  await printer.evaluate(() => document.fonts.ready);
  const pdf = await printer.pdf({ preferCSSPageSize: true });
  await printer.close();
  return pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
}

const body = (file: string) => {
  const tex = fs.readFileSync(`fixtures/${file}/input.tex`, 'utf8');
  return /\\begin\{document\}([\s\S]*)\\end\{document\}/.exec(tex)![1];
};

test('the pages measured are the pages printed', async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'functional-dev',
    'imports the measuring module, which only the dev server serves'
  );
  for (const [options, repeats, geometry] of [
    ['11pt,a4paper', 3, ''],
    ['10pt,letterpaper', 5, ''],
    ['12pt,a4paper', 6, ''],
    ['11pt,letterpaper', 5, 'margin=0.5in'],
  ] as const) {
    const parts = [
      body('article-basic'),
      body('math-basic').replace(/\\label\{[^}]*\}/g, ''),
    ];
    const text = Array.from({ length: repeats }, () => parts.join('\n')).join(
      '\n\\newpage\n'
    );
    await setSource(
      page,
      `\\documentclass[${options}]{article}\n\\usepackage{amsmath}\n${geometry && `\\usepackage[${geometry}]{geometry}\n`}\\title{T}\\author{A}\\date{1 May 2026}\n\\begin{document}\n${text}\n\\end{document}`
    );
    // The preview has drawn this text once its last heading count is right.
    await expect(
      page.frameLocator('latex-preview iframe').locator('header.maketitle')
    ).toHaveCount(text.split('\\maketitle').length - 1);
    const measured = await page.evaluate(async (module) => {
      const { measurePages } = await import(module);
      const source = (
        document.querySelector('latex-editor') as unknown as { value: string }
      ).value;
      return (await measurePages({ source, bibFiles: {}, images: {} })).pages;
    }, '/src/submission/measure.ts');
    expect(Math.ceil(measured - 1e-6), options).toBe(await printedPages(page));
  }
});

test('an ACL paper is measured in the columns it is printed in', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'functional-dev',
    'imports the measuring module, which only the dev server serves'
  );
  const text = 'Some words to fill a page with, again and again. '.repeat(14);
  const section = `\\section{One}\n${`${text}\n\n`.repeat(3)}`;
  await setSource(
    page,
    `\\documentclass[11pt]{article}\n\\usepackage[review]{acl}\n\\title{T}\\author{A}\n\\begin{document}\n\\maketitle\n\\begin{abstract}S.\\end{abstract}\n${section.repeat(9)}\\end{document}`
  );
  const frame = page.frameLocator('latex-preview iframe');
  await expect(frame.locator('.acl.twocolumn > h2')).toHaveCount(9);
  await expect(frame.locator('header')).toContainText(
    'Anonymous ACL submission'
  );
  const measured = await page.evaluate(
    async ([measure, packs]) => {
      const { measurePages } = await import(measure);
      const { findPack } = await import(packs);
      const source = (
        document.querySelector('latex-editor') as unknown as { value: string }
      ).value;
      const { layout } = findPack('acl').pages;
      return (await measurePages({ source, bibFiles: {}, images: {} }, layout))
        .pages;
    },
    ['/src/submission/measure.ts', '/src/submission/packs/index.ts']
  );
  const printed = await printedPages(page);
  console.log(`measured ${measured}, printed ${printed}`);
  expect(measured).toBeGreaterThan(printed - 1);
  expect(measured).toBeLessThanOrEqual(printed + 0.05);
});

test('a grant: each part’s pages, the margins, and the budget', async ({
  page,
}) => {
  const text = 'Some words to fill a page with, again and again. '.repeat(20);
  await setSource(
    page,
    [
      '\\documentclass[11pt]{article}',
      '\\begin{document}',
      '\\section*{Project Summary}',
      'Short.',
      '\\newpage',
      '\\section*{Specific Aims}',
      ...Array.from({ length: 9 }, () => `${text}\n`),
      '\\newpage',
      '\\section*{Research Strategy}',
      'Text.',
      '\\clearpage',
      '\\clearpage',
      '\\section*{Budget Justification}',
      '\\begin{tabular}{lr}',
      'Travel & 4,000 \\\\',
      '\\end{tabular}',
      '\\end{document}',
    ].join('\n')
  );
  const d = await report(page, 'NIH R01');
  const findings = d.getByRole('list', { name: 'Findings' });
  await expect(findings).toContainText(
    /“Specific Aims” is \d\.\d pages; it can be at most 1\./
  );
  await expect(findings).toContainText(
    '“Research Strategy” is 0.1 pages, and 12 are allowed.'
  );
  await expect(findings).toContainText('“Travel” costs 4,000');

  // The class's own margins are wider than NIH asks.
  await expect(findings).not.toContainText('margin is');
  await findings
    .getByRole('listitem')
    .filter({ hasText: 'The PDF has page numbers' })
    .getByRole('button', { name: 'Leave them out' })
    .click();
  await expect(findings).not.toContainText('The PDF has page numbers');
});
