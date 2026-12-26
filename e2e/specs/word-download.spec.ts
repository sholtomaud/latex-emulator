import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { unzip } from '../../src/util/zip.ts';

/** The Word download (ADR 0038): the open document as a .docx. */

async function downloadWord(page: Page) {
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Download Word (.docx)' }).click();
  const download = await downloadPromise;
  const files = await unzip(
    new Uint8Array(readFileSync(await download.path()))
  );
  const document = files.find((f) => f.path === 'word/document.xml')!;
  return {
    name: download.suggestedFilename(),
    paths: files.map((f) => f.path),
    document: new TextDecoder().decode(document.bytes),
  };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
});

test('downloads the document as it is in the editor, equations included', async ({
  page,
}) => {
  await setSource(
    page,
    '\\documentclass{article}\n\\begin{document}\n\\section{Fresh}\nJust typed: $x^2$.\n\\end{document}\n'
  );
  const word = await downloadWord(page);
  expect(word.name).toBe('a-short-example.docx');
  expect(word.document).toContain('Fresh');
  expect(word.document).toContain('Just typed: ');
  expect(word.document).toContain('<m:sSup>');
});

test('takes the references and listing styles the preview uses', async ({
  page,
}) => {
  await setSource(
    page,
    '\\documentclass{article}\n\\usepackage{natbib,listings}\n\\begin{document}\n\\nocite{*}\n\\begin{lstlisting}[language=Python]\ndef f(): pass\n\\end{lstlisting}\n\\bibliographystyle{plainnat}\n\\bibliography{references}\n\\end{document}\n'
  );
  const { document } = await downloadWord(page);
  expect(document).toContain('References');
  expect(document).toContain('<w:pStyle w:val="Bibliography"/>');
  expect(document).toMatch(/<w:b\/>.{0,80}def</);
});

test('says which figure Word can’t show', async ({ page }) => {
  await setSource(
    page,
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{flow}\n\\end{document}\n'
  );
  const { document } = await downloadWord(page);
  expect(document).toContain('[flow]');
  await expect(page.locator('.app-notice')).toContainText('flow');
});
