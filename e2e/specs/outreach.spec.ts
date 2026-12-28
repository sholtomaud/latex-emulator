import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** The communication kit (ADR 0062). */

const PAPER = String.raw`\documentclass{article}
\title{Light and growth}
\author{Ann Lee}
\begin{document}
\maketitle
Plants in 12 plots grew 5\% more. % a private remark
\end{document}
`;
const dialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Communication kit' });
const piece = (page: Page, name: string) =>
  dialog(page)
    .locator('.kit-piece')
    .filter({ has: page.getByText(name, { exact: true }) });

async function openKit(page: Page) {
  await openView(page, 'Career');
  await page.getByRole('button', { name: 'Communication kit' }).click();
  await expect(dialog(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, PAPER);
});

test('the author’s own words are kept, counted and checked, with no model', async ({
  page,
}) => {
  await openKit(page);
  await expect(dialog(page)).toContainText('drafts say [LINK]');
  const post = piece(page, 'Bluesky post');
  await post.locator('summary').click();
  await post.getByRole('button', { name: 'Draft' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    'Let the assistant read this document'
  );
  await post.getByRole('textbox').fill('5% more in 48 plots [LINK]');
  await expect(post).toContainText('26 of 300 characters');
  await expect(post).toContainText('Not in the paper: 48.');
  await expect(post).toContainText('Still to fill in: [LINK].');
  await expect(post.getByRole('link')).toHaveAttribute(
    'href',
    'https://bsky.app/intent/compose?text=5%25%20more%20in%2048%20plots%20%5BLINK%5D'
  );
  await dialog(page)
    .getByLabel(/Who should hear/)
    .fill('Farmers');
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  await page.reload();
  await editorReady(page);
  await openKit(page);
  await expect(dialog(page).getByLabel(/Who should hear/)).toHaveValue(
    'Farmers'
  );
  await post.locator('summary').click();
  await expect(post.getByRole('textbox')).toHaveValue(
    '5% more in 48 plots [LINK]'
  );
});

test('drafts from the model, a page and slides made from them', async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const sent = JSON.stringify(route.request().postDataJSON());
    asked.push(sent);
    const content = sent.includes('visual abstract as exactly')
      ? 'TITLE: Light helps plants\nQUESTION: Does light matter?\nMETHOD: 12 plots\nFINDING: 5% more growth\nTAKEAWAY: Let light in.'
      : '# Light matters\n- 5% more\nNotes: Say why.';
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  const assistant = page.getByRole('complementary', { name: 'Assistant' });
  if (!(await assistant.isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  await assistant
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();

  await openKit(page);
  await dialog(page)
    .getByLabel(/Who should hear/)
    .fill('Farmers');
  expect(asked).toEqual([]);

  const talk = piece(page, 'Talk');
  await talk.locator('summary').click();
  await talk.getByRole('button', { name: 'Draft' }).click();
  await expect(talk.getByRole('textbox')).toHaveValue(/# Light matters/);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('Farmers');
  expect(asked[0]).toContain('12 plots');
  expect(asked[0]).not.toContain('private remark');
  await talk.getByRole('textbox').fill('# Mine');
  await talk.getByRole('button', { name: 'Draft again' }).click();
  await expect(talk.getByRole('textbox')).toHaveValue(/# Light matters/);
  await talk.getByRole('button', { name: 'Swap with the last draft' }).click();
  await expect(talk.getByRole('textbox')).toHaveValue('# Mine');
  const download = page.waitForEvent('download');
  await talk.getByRole('button', { name: /Download slides/ }).click();
  expect((await download).suggestedFilename()).toMatch(/slides\.tex$/);

  const visual = piece(page, 'Visual abstract');
  await visual.locator('summary').click();
  await visual.getByRole('button', { name: 'Draft' }).click();
  await expect(visual.getByRole('textbox')).toHaveValue(/Light helps/);
  await visual.getByRole('button', { name: 'Make the page' }).click();
  await expect(dialog(page)).toBeHidden();
  const body = page.frameLocator('latex-preview iframe').locator('body');
  await expect(body).toContainText('Light helps plants');
  await expect(body).toContainText('5% more growth');
  await expect(body).toContainText('Ann Lee');
});
