import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { editorReady, setSource } from '../support/editor.ts';

const twoColumns = (lines: number) =>
  `\\documentclass[a4paper,twocolumn]{article}\n\\begin{document}\n${Array.from({ length: lines }, (_, i) => `Line ${i + 1}.\n\n`).join('')}\\end{document}`;
const REPORT = 'fixtures/report-basic/input.tex';

/** \newpage and \clearpage in the printed PDF, as pdflatex breaks. */

for (const [name, body, pages] of [
  ['one break', 'A\n\n\\clearpage\n\nB', 2],
  ['two in a row are one', 'A\n\n\\clearpage\n\n\\clearpage\n\nB', 2],
  ['three, of both kinds', 'A\n\n\\newpage\\clearpage\\newpage\n\nB', 2],
  ['at the very start: none', '\\clearpage\n\nA', 1],
  // Title, abstract, contents, two chapters, an appendix, references.
  ['a report’s own pages', readFileSync(REPORT, 'utf8'), 7],
  // Fifty lines in each column of A4, as in pdflatex.
  ['two pages of two full columns', twoColumns(200), 2],
  ['one line more is a third page', twoColumns(201), 3],
] as const)
  test(`page breaks: ${name}`, async ({ page }) => {
    await page.goto('/');
    await editorReady(page);
    await setSource(
      page,
      body.startsWith('\\documentclass')
        ? body
        : `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`
    );
    const frame = page.frameLocator('latex-preview iframe');
    await expect(
      frame.locator('.pagebreak, .twocolumn > p:nth-of-type(200)').first()
    ).toBeAttached();
    const html = await frame
      .locator('html')
      .evaluate((el) => `<!doctype html>${el.outerHTML}`);
    await page.setContent(html);
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString(
      'latin1'
    );
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(pages);
  });
