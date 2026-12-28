import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The revision pack (ADR 0044): a PDF marking what changed between two
 * versions, and the letter answering the reviewers point by point.
 */

const doc = (body: string) =>
  `\\documentclass{article}\n\\title{Energy Notes}\n\\begin{document}\n\\section{Methods}\n${body}\n\\end{document}\n`;
const OLD = doc('We took ten samples of the water.\n\nThis paragraph goes.');
const NEW = doc('We took 12 samples of the water, with $x^2$ in each.');

const frame = (page: Page) => page.frameLocator('latex-preview iframe');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Revision' });

/** Count prints, and keep what the page held at each. */
async function catchPrints(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { printed: object[] };
    w.printed = [];
    const f = document.querySelector<HTMLIFrameElement>(
      'latex-preview iframe'
    )!.contentWindow!;
    f.print = () => {
      const all = (s: string) =>
        [...f.document.querySelectorAll(s)].map((e) => e.textContent);
      w.printed.push({
        title: f.document.title,
        text: f.document.body.textContent,
        deleted: all('.rev-del'),
        inserted: all('.rev-ins'),
      });
    };
  });
}
interface Printed {
  title: string;
  text: string;
  deleted: string[];
  inserted: string[];
}
const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed: Printed[] }).printed);

async function openRevision(page: Page) {
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Revision/ }).click();
  await expect(dialog(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, OLD);
  await openView(page, 'Versions');
  await page.getByRole('button', { name: /^Save version/ }).click();
  await expect(page.getByText(/^Saved version/)).toBeVisible();
  await setSource(page, NEW);
  await expect(frame(page).locator('body')).toContainText('12 samples');
  await catchPrints(page);
});

test('the marked-up PDF: deletions struck, additions underlined, then the page as it was', async ({
  page,
}) => {
  await openRevision(page);
  await expect(dialog(page)).toContainText('2 passages changed.');
  await dialog(page)
    .getByRole('button', { name: 'Download marked-up PDF' })
    .click();
  await expect.poll(async () => (await printed(page)).length).toBe(1);
  const [p] = await printed(page);
  expect(p.title).toMatch(/changes-since-0-0-1|changes-since-0\.0\.1/);
  expect(p.deleted).toEqual(['ten', 'This paragraph goes.']);
  expect(p.inserted[0]).toBe('12');
  await expect(frame(page).locator('.rev-del')).toHaveCount(0);
  await expect(frame(page).locator('body')).not.toContainText('ten samples');
});

test('the letter: points from a report, replies, and linked changes', async ({
  page,
}) => {
  await openRevision(page);
  await dialog(page)
    .getByLabel('Reviewers’ report')
    .fill('Reviewer 1\n1. Too few samples.\n2. Drop the last paragraph.');
  await dialog(page).getByRole('button', { name: 'Add points' }).click();
  const points = dialog(page).getByRole('list', { name: 'Reviewers’ points' });
  await expect(points.locator('.revision-point')).toHaveCount(2);
  await expect(dialog(page)).toContainText('2 of 2 points still to answer');

  const first = points.locator('.revision-point').first();
  await first.getByLabel(/^Reply to/).pressSequentially('We took 2 more.');
  await first.getByText('Link the changes that answer this').click();
  await first.getByRole('checkbox', { name: /12 samples/ }).check();
  await expect(first).toContainText('1 change linked');
  await expect(dialog(page)).toContainText('1 of 2 points still to answer');

  // Kept with the document.
  await page.waitForTimeout(200);
  await page.reload();
  await editorReady(page);
  await catchPrints(page);
  await openRevision(page);
  await expect(first.getByLabel(/^Reply to/)).toHaveValue('We took 2 more.');
  await expect(first).toContainText('1 change linked');

  const download = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Letter (.tex)' }).click();
  const tex = fs.readFileSync(await (await download).path(), 'utf8');
  expect(tex).toContain('\\author{Energy Notes}');
  expect(tex).toContain('We took 12 samples of the water, with $x^2$ in each.');

  await dialog(page).getByRole('button', { name: 'Letter PDF' }).click();
  await expect.poll(async () => (await printed(page)).length).toBe(1);
  const [p] = await printed(page);
  expect(p.title).toContain('response-to-reviewers');
  expect(p.text).toContain('Too few samples.');
  expect(p.text).toContain('Now reads in Section 1, “Methods”');
});

test('drafting needs the author’s permission to read the document', async ({
  page,
}) => {
  await openRevision(page);
  await dialog(page).getByLabel('Reviewers’ report').fill('Too short.');
  await dialog(page).getByRole('button', { name: 'Add points' }).click();
  await dialog(page).getByRole('button', { name: 'Draft reply' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    'Let the assistant read this document'
  );
});

test('a drafted reply: the point and the linked change are sent, not the document', async ({
  page,
}) => {
  const asked: { messages: { role: string; content: string }[] }[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    asked.push(route.request().postDataJSON());
    const content = 'Response: We now take 12 samples.';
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

  await openRevision(page);
  await dialog(page).getByLabel('Reviewers’ report').fill('Too few samples.');
  await dialog(page).getByRole('button', { name: 'Add points' }).click();
  const point = dialog(page).locator('.revision-point');
  await point.getByText('Link the changes that answer this').click();
  await point.getByRole('checkbox', { name: /12 samples/ }).check();
  await expect(point).toContainText('1 change linked');
  expect(asked).toEqual([]);
  await point.getByRole('button', { name: 'Draft reply' }).click();
  await expect(point.getByLabel(/^Reply to/)).toHaveValue(
    'We now take 12 samples.'
  );
  expect(asked).toHaveLength(1);
  const sent = JSON.stringify(asked[0]);
  expect(sent).toContain('Too few samples.');
  expect(sent).toContain('We took ten samples');
  expect(sent).not.toContain('This paragraph goes');
  expect(sent).not.toContain('documentclass');
});
