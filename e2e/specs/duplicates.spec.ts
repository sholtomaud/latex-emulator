import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { letAssistantRead } from '../support/assistant.ts';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** One work, one entry; and a .bib file's text, to edit (ADR 0100). */

const LEE =
  '@article{lee_farms_2020,\n  author = {Lee, Ann},\n  title = {Farms},\n  year = {2020},\n  doi = {10.1234/farms}\n}\n';
const LEE_A =
  '@article{lee_farms_2020a,\n  author = {Ann Lee},\n  title = {Farms},\n  journal = {Fields},\n  year = {2020},\n  doi = {https://doi.org/10.1234/FARMS}\n}\n';
const doc = (body: string) =>
  `\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\n${body}\n\\bibliographystyle{plainnat}\n\\bibliography{refs}\n\\end{document}`;

const library = (page: Page) =>
  page.getByRole('region', { name: 'Bibliography' });
const status = (page: Page) => library(page).getByRole('status');
const preview = (page: Page) => page.frameLocator('latex-preview iframe');
const source = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );
const button = (page: Page, name: string) =>
  library(page).getByRole('button', { name });
const entries = (page: Page) =>
  library(page).getByRole('listitem').filter({ hasText: 'refs.bib' });

async function start(page: Page, body: string, bib = `${LEE}\n${LEE_A}`) {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, doc(body));
  await openView(page, 'References');
  await library(page)
    .locator('.import-bib-input')
    .setInputFiles({
      name: 'refs.bib',
      mimeType: 'application/x-bibtex',
      buffer: Buffer.from(bib),
    });
  await expect(status(page)).toContainText('Imported refs.bib');
}

test('a DOI that is in the library isn’t added again, or even looked up', async ({
  page,
}) => {
  let requests = 0;
  await page.route('https://doi.org/**', (route) => {
    requests++;
    return route.abort();
  });
  await start(page, 'x', LEE);
  const form = page.getByRole('form', { name: 'Add reference' });
  await form.getByLabel('DOI or URL').fill('https://doi.org/10.1234/Farms');
  await form.getByRole('button', { name: 'Add' }).click();
  await expect(status(page)).toHaveText(
    'lee_farms_2020 is already in refs.bib. Cite it with \\citep{lee_farms_2020}.'
  );
  await expect(entries(page)).toContainText('1 entry');
  expect(requests).toBe(0);
});

test('merging duplicates keeps every citation working, and can be undone', async ({
  page,
}) => {
  const body = 'By \\citet{lee_farms_2020a}.';
  await start(page, `${body} See \\citep{lee_farms_2020, lee_farms_2020a}.`);
  await expect(library(page)).toContainText(
    '1 work is in refs.bib more than once: lee_farms_2020 and lee_farms_2020a.'
  );
  await button(page, 'Merge duplicates').click();
  // The document cites lee_farms_2020a more often.
  await expect(status(page)).toHaveText(
    'Merged 1 duplicate: lee_farms_2020 into lee_farms_2020a.'
  );
  await expect(entries(page)).toContainText('1 entry');
  await expect(button(page, 'Merge duplicates')).toBeHidden();
  await expect
    .poll(() => source(page))
    .toBe(doc(`${body} See \\citep{lee_farms_2020a}.`));
  await expect(preview(page).locator('.thebibliography > li')).toHaveCount(1);

  // A text that still has the old key: as another document would.
  await setSource(page, doc('By \\citet{lee_farms_2020}.'));
  await expect(preview(page).locator('article p').first()).toHaveText(
    'By Lee [2020].'
  );
  await button(page, 'Update citations').click();
  await expect.poll(() => source(page)).toBe(doc(body));
  await expect(button(page, 'Update citations')).toBeHidden();

  await button(page, 'Undo merge').click();
  await expect(entries(page)).toContainText('2 entries');
  await expect(button(page, 'Undo merge')).toBeHidden();
});

test('a .bib file opens in an editor, and is changed only by Save', async ({
  page,
}) => {
  await start(page, 'By \\citet{lee_farms_2020}.', LEE);
  const dialog = page.getByRole('dialog', { name: 'refs.bib' });
  const text = dialog.getByRole('textbox', { name: 'refs.bib source' });
  const save = dialog.getByRole('button', { name: 'Save' });
  const open = () => button(page, 'Edit refs.bib').click({ force: true });
  const append = async (more: string) => {
    await text.focus();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.insertText(more);
  };
  await open();
  await expect(text).toBeFocused();
  await expect(dialog).toContainText('1 entry.');
  await expect(save).toBeDisabled();

  await append('@misc{lee_farms_2020, title = {Again}}');
  await expect(dialog).toContainText(
    'Line 7 repeats the key lee_farms_2020, so BibTeX skips it.'
  );
  // Escape in the text stays in the text; closing asks first.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  page.once('dialog', (d) => d.dismiss());
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  await open();
  await expect(text).toBeFocused();
  await expect(dialog).toContainText('1 entry.');
  await append('@misc{kim_soil_2021, title = {Soil}}');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog.getByRole('status')).toHaveText('Saved.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(entries(page)).toContainText('2 entries');
  await page.reload();
  await openView(page, 'References');
  await expect(entries(page)).toContainText('2 entries');
});

test('asked to, the assistant merges them; citations wait as suggestions', async ({
  page,
}) => {
  const turns = [
    { name: 'references_duplicates', arguments: '{}' },
    { name: 'references_merge', arguments: '{}' },
  ];
  await page.route('http://localhost:8080/v1/**', (route) => {
    const call = turns.shift();
    const delta = call
      ? { tool_calls: [{ index: 0, id: `c${turns.length}`, function: call }] }
      : { content: 'Merged.' };
    return route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  const body =
    'By \\citet{lee_farms_2020a}, \\citet{lee_farms_2020}, \\citet{lee_farms_2020}.';
  await start(page, body);
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await letAssistantRead(page);
  const panel = page.getByRole('complementary', { name: 'Chat' });
  const message = panel.getByLabel('Message the assistant');
  await message.fill('Merge the duplicate references.');
  await message.press('ControlOrMeta+Enter');
  await expect(panel.getByRole('log')).toContainText(
    'Merged duplicate references'
  );
  await expect
    .poll(() => source(page))
    .toBe(doc(body.replace('lee_farms_2020a', 'lee_farms_2020')));
  await expect(panel).toContainText('1 edit to accept or reject');
  await openView(page, 'References');
  await expect(entries(page)).toContainText('1 entry');
  await expect(button(page, 'Undo merge')).toBeVisible();
});
