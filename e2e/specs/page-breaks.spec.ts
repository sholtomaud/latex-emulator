import { test, expect } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';

/** \newpage and \clearpage in the printed PDF, as pdflatex breaks. */

for (const [name, body, pages] of [
  ['one break', 'A\n\n\\clearpage\n\nB', 2],
  ['two in a row are one', 'A\n\n\\clearpage\n\n\\clearpage\n\nB', 2],
  ['three, of both kinds', 'A\n\n\\newpage\\clearpage\\newpage\n\nB', 2],
  ['at the very start: none', '\\clearpage\n\nA', 1],
] as const)
  test(`page breaks: ${name}`, async ({ page }) => {
    await page.goto('/');
    await editorReady(page);
    await setSource(
      page,
      `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`
    );
    const frame = page.frameLocator('latex-preview iframe');
    await expect(frame.locator('.pagebreak').first()).toBeAttached();
    const html = await frame
      .locator('html')
      .evaluate((el) => `<!doctype html>${el.outerHTML}`);
    await page.setContent(html);
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString(
      'latin1'
    );
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(pages);
  });
