import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { letModelRead, mockModel } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * The submission pass (ADR 0064): one instruction, each area checked, and
 * a line for each with its changes to accept, reject or ask about. The
 * model, doi.org, Crossref and OpenAlex are mocked.
 */

const BIB = `@article{lee, title={Growth of dryland farms}, author={Lee, Ann}, year=2001, doi={10.1000/wrong}}
@article{lee2, title={Growth of dryland farms}, author={Lee, Ann}, year=2001}
@article{kim, title={Deep sea corals}, author={Kim, Bo}, year=1999, doi={10.1000/kim}}`;
const SOURCE = `\\documentclass{article}
\\begin{document}
\\section{Introduction}
The farm grow every year, as others have found \\cite{lee, kim}.

\\section{Method}
The river flow every spring, as they said before \\cite{lee} and \\cite{lee2}.

\\begin{table}
\\begin{tabular}{ll}
A cell with rather a lot of words in it, more than it needs & And another cell with as many words, so the table is too wide \\\\
\\end{tabular}
\\end{table}
\\bibliographystyle{plain}
\\bibliography{mine}
\\end{document}
`;

const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

const cors = { 'access-control-allow-origin': '*' };

async function services(page: Page) {
  const sent: string[] = [];
  const record = (url: string) => sent.push(decodeURIComponent(url));
  await page.route('https://doi.org/**', (route) => {
    const url = decodeURIComponent(route.request().url());
    record(url);
    return url.endsWith('/kim') || url.endsWith('/right')
      ? route.fulfill({
          headers: cors,
          json: {
            type: 'article-journal',
            title: url.endsWith('/kim')
              ? 'Deep sea corals'
              : 'Growth of dryland farms',
          },
        })
      : route.fulfill({ status: 404, headers: cors, body: '' });
  });
  await page.route('https://api.crossref.org/**', (route) => {
    const url = route.request().url();
    record(url);
    return route.fulfill({
      headers: cors,
      json: url.includes('query.bibliographic')
        ? {
            message: {
              items: [
                {
                  DOI: '10.1000/right',
                  title: ['Growth of dryland farms'],
                  issued: { 'date-parts': [[2001]] },
                },
              ],
            },
          }
        : { message: {} },
    });
  });
  await page.route('https://api.openalex.org/**', (route) => {
    record(route.request().url());
    return route.fulfill({ headers: cors, json: { results: [] } });
  });
  return sent;
}

const pass = (page: Page) =>
  page.getByRole('region', { name: 'Submission pass' });
const line = (page: Page, name: string) =>
  pass(page)
    .getByRole('list', { name: 'Summary' })
    .locator('> li')
    .filter({ has: page.getByText(name, { exact: true }) });

test('one instruction: each area gets a line, with its changes to accept or reject', async ({
  page,
}) => {
  const sent = await services(page);
  const asked = await mockModel(page, ({ messages }) => {
    const [system, { content }] = messages;
    if (content.startsWith('<instruction>'))
      return {
        areas: ['grammar', 'formatting', 'originality', 'references'],
        sections: [Number(/id (\d+): section 2/.exec(content)![1])],
      };
    const wrong = /You proofread/.test(system.content)
      ? /(?:farm grow|river flow)\b/.exec(content)
      : null;
    return {
      findings: wrong
        ? [
            {
              quote: wrong[0],
              problem: 'The verb should agree with its subject.',
              replacement: `${wrong[0]}s`,
            },
          ]
        : [],
    };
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
  await letModelRead(page);
  await openView(page, 'Comments');
  await pass(page)
    .getByRole('textbox', { name: 'Instruction' })
    .fill('Clean up section 2 and check the references');
  await pass(page).getByRole('button', { name: 'Check it all' }).click();
  await expect(pass(page)).toContainText('Left to do:', { timeout: 20_000 });
  await expect(pass(page)).toContainText(
    'Grammar and tense only in section 2, “Method”, the rest in the whole document.'
  );
  // The instruction goes with the headings, not the text.
  expect(asked[0].messages[1].content).not.toContain('every year');

  // Only the section that was named is edited.
  const grammar = line(page, 'Grammar and tense');
  await expect(grammar).toContainText('1 change');
  expect(await value(page)).toContain('river flows every');
  expect(await value(page)).toContain('farm grow every');

  // One key for the work; its DOI put right in the .bib file.
  const references = line(page, 'References');
  await expect(references).toContainText('1 wrong DOI, 1 duplicate');
  expect(await value(page)).not.toContain('lee2');
  await references.locator('summary').click();
  await references.getByRole('button', { name: 'Use 10.1000/right' }).click();
  await expect(references).not.toContainText('doesn’t exist');
  await expect(references).toContainText('1 change');

  // What a page too narrow for its table looks like, and floats.
  const formatting = line(page, 'Formatting');
  await expect(formatting).toContainText('1 thing too wide');
  await formatting.locator('summary').click();
  await expect(formatting).toContainText(
    /A table is \d+ pt wider than the page’s text\./
  );
  await expect(formatting).toContainText('A table has no caption.');
  await formatting.getByRole('button', { name: /A table is/ }).click();
  await expect(
    page.locator('latex-editor .selected-text').first()
  ).toBeVisible();

  // A change can be asked about, accepted or rejected from its line.
  await grammar.locator('summary').click();
  await expect(grammar).toContainText(
    'Grammar: The verb should agree with its subject.'
  );
  await grammar.getByRole('button', { name: 'Ask about it' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Assistant' })
  ).toContainText(/line 7/i);
  await references.getByRole('button', { name: 'Accept all' }).click();
  await expect(references).toContainText('Nothing to do');
  await grammar.getByRole('button', { name: 'Reject all' }).click();
  await expect(grammar).toContainText('Nothing to do');
  expect(await value(page)).toContain('river flow every');
  expect(await value(page)).not.toContain('lee2');

  // The next run finds the DOI right.
  await pass(page).getByRole('button', { name: 'Check it all' }).click();
  await expect(references).toContainText('0 wrong DOIs, 0 duplicates', {
    timeout: 20_000,
  });
  // No service saw a word of the document.
  expect(sent.join('\n')).not.toMatch(/river|every spring/);
});

test('without the assistant, it checks what needs no model and says what it left', async ({
  page,
}) => {
  await services(page);
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Comments');
  await pass(page).getByRole('button', { name: 'Check it all' }).click();
  await expect(pass(page)).toContainText('3 areas weren’t checked.', {
    timeout: 20_000,
  });
  await expect(line(page, 'Grammar and tense')).toContainText(
    'Let the assistant read this document'
  );
  // The starter document fits its page.
  await expect(line(page, 'Formatting')).toContainText('0 things too wide');
});
