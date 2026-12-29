import { test, expect } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The originality check (ADR 0064): the text is compared on this device
 * with the author's papers and the abstracts of cited works. OpenAlex is
 * mocked.
 */

const COPIED =
  'the growth of a farm depends on the fertiliser that reaches its driest fields';
const BIB = `@article{lee, title={Farms}, author={Lee, A.}, year=2001, doi={10.1000/lee}}
@article{kim, title={Fields}, author={Kim, B.}, year=1999, abstract={So ${COPIED}.}}`;
const SOURCE = `\\documentclass{article}
\\begin{document}
Secret words first. Then ${COPIED} \\cite{kim}.

Another is \\cite{lee}.
\\bibliographystyle{plain}
\\bibliography{mine}
\\end{document}
`;

test('a copied passage gets a comment, and only DOIs are sent', async ({
  page,
}) => {
  const sent: string[] = [];
  await page.route('https://api.openalex.org/**', (route) => {
    sent.push(decodeURIComponent(route.request().url()));
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { results: [] },
    });
  });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'References');
  await page.locator('.import-bib-input').setInputFiles({
    name: 'mine.bib',
    mimeType: 'application/x-bibtex',
    buffer: Buffer.from(BIB),
  });
  await openView(page, 'Comments');
  const group = page.getByRole('group', { name: 'Originality' });
  await group.getByRole('button', { name: 'Check originality' }).click();
  await expect(group).toContainText(
    'Compared with 1 paper, 0 with their full text: 1 passage to look at.'
  );
  const threads = page.getByRole('list', { name: 'Comment threads' });
  await expect(threads).toContainText(
    'Originality: These 14 words are also in Kim 1999, which you cite here. Put them in quotation marks'
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('filter=doi:10.1000/lee&');
  expect(sent[0]).not.toMatch(/secret|fertiliser/i);
});
