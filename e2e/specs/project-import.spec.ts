import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorReady } from '../support/editor.ts';
import { zip } from '../../src/util/zip.ts';

/**
 * Importing an Overleaf or Prism project zip (ADR 0028): the import button
 * takes a .zip as well as a .tex; the main file's \input files are merged
 * in, its figures go to the document's Images, its .bib entries to the
 * library, and a report says what didn't come along.
 */

const PLOT = fs.readFileSync('fixtures/figure-basic/images/plot.png');
const explorer = (page: Page) =>
  page.getByRole('navigation', { name: 'Documents' });
const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Toggle documents' });
const preview = (page: Page) => page.frameLocator('latex-preview iframe');
const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

const MAIN = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\input{sections/intro}
\begin{figure}[h]
\centering
\includegraphics[width=4cm]{figures/plot}
\caption{A plot.}
\end{figure}
\tikzstyle{x}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`;

async function projectZip(): Promise<Buffer> {
  const t = (s: string) => new TextEncoder().encode(s);
  const bytes = await zip(
    [
      { path: 'My Thesis/main.tex', bytes: t(MAIN) },
      {
        path: 'My Thesis/sections/intro.tex',
        bytes: t('Imported intro, citing \\cite{odum1994}.\n'),
      },
      { path: 'My Thesis/figures/plot.png', bytes: new Uint8Array(PLOT) },
      {
        path: 'My Thesis/refs.bib',
        bytes: t(
          '@book{odum1994, author={Odum, Howard T.}, title={Ecological and General Systems}, publisher={University Press of Colorado}, year={1994}}\n'
        ),
      },
      { path: 'conversations/chat.json', bytes: t('{}') },
    ],
    new Date(2026, 11, 16)
  );
  return Buffer.from(bytes);
}

test('an Overleaf or Prism zip imports as a document with its figures and references', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await toggle(page).click();
  await explorer(page)
    .locator('input.import-input')
    .setInputFiles({
      name: 'prism-export.zip',
      mimeType: 'application/zip',
      buffer: await projectZip(),
    });

  await expect(
    explorer(page).getByRole('button', { name: 'My Thesis', exact: true })
  ).toHaveAttribute('aria-current', 'true');
  await expect(
    page.getByText(/Imported “My Thesis” from main\.tex with 1 image\./)
  ).toBeVisible();
  await expect(
    page.getByText(/Merged sections\/intro\.tex into it/)
  ).toBeVisible();
  await expect(
    page.getByText(/Not supported yet, shown as plain text: \\tikzstyle\./)
  ).toBeVisible();

  // The intro is in the document, the citation resolves from the library,
  // and the figure is drawn from the document's Images.
  expect(await editorValue(page)).toContain('Imported intro, citing');
  await expect(preview(page).locator('body')).toContainText('Imported intro');
  await expect(preview(page).locator('body')).toContainText(
    'Ecological and General Systems'
  );
  await expect(preview(page).locator('img.graphic')).toHaveAttribute(
    'src',
    /^blob:/
  );
});

test('a zip with no .tex file says so', async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await toggle(page).click();
  await explorer(page)
    .locator('input.import-input')
    .setInputFiles({
      name: 'photos.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        await zip([{ path: 'a.txt', bytes: new Uint8Array([97]) }], new Date())
      ),
    });
  await expect(
    page.getByText('photos.zip has no LaTeX project in it (no .tex file).')
  ).toBeVisible();
});
