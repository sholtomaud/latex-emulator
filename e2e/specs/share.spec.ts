import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Share for feedback (ADR 0031): the author makes a link with the document
 * inside its #fragment; a reviewer, in another browser, reads it rendered,
 * comments on selections and sends a link back; opening that link adds
 * the comments as threads in the reviewer's name, at the right copy of
 * the quoted text.
 */

const SOURCE = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\section{Flows}',
  'Energy flows down the chain.',
  '',
  '\\emph{Energy} is stored as memory.',
  '\\end{document}',
  '',
].join('\n');

const comments = (page: Page) => page.getByRole('region', { name: 'Comments' });
const threads = (page: Page) =>
  comments(page)
    .getByRole('list', { name: 'Comment threads' })
    .getByRole('listitem')
    .filter({ has: page.locator('.thread-quote') });

/** Select the `nth` (from 0) copy of `word` in the reviewer's preview. */
async function selectInPreview(page: Page, word: string, nth: number) {
  await page
    .frameLocator('latex-preview iframe')
    .locator('body')
    .evaluate(
      (body, [w, n]) => {
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let seen = 0;
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          let at = (t.textContent ?? '').indexOf(w as string);
          while (at >= 0) {
            if (seen++ === n) {
              const r = document.createRange();
              r.setStart(t, at);
              r.setEnd(t, at + (w as string).length);
              const sel = document.getSelection()!;
              sel.removeAllRanges();
              sel.addRange(r);
              return;
            }
            at = (t.textContent ?? '').indexOf(w as string, at + 1);
          }
        }
        throw new Error(`${w} #${n} not in the preview`);
      },
      [word, nth] as const
    );
}

test('share → review → reply → the comments join the document', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Comments');
  await comments(page)
    .getByRole('button', { name: 'Share for feedback' })
    .click();
  const shareLink = comments(page).getByLabel('Review link');
  await expect(shareLink).toHaveValue(/\/review#doc=1\./);
  await expect(comments(page).getByRole('status').first()).toContainText(
    'nothing is uploaded'
  );
  const link = await shareLink.inputValue();

  // The reviewer has none of the author's storage.
  const reviewer = await browser.newContext({ baseURL });
  const review = await reviewer.newPage();
  await review.goto(link);
  await expect(review.getByRole('heading', { name: 'Review' })).toBeVisible();
  const preview = review.frameLocator('latex-preview iframe');
  await expect(preview.getByText('Energy flows down the chain.')).toBeVisible();
  await expect(review.locator('latex-editor')).toHaveCount(0);

  await review.getByLabel('Your name').fill('Alex');
  const side = review.getByRole('complementary', { name: 'Your comments' });
  await selectInPreview(review, 'memory', 0);
  await expect(side.getByRole('form', { name: 'New comment' })).toContainText(
    '“memory”'
  );
  await side.getByLabel('Comment', { exact: true }).fill('What kind?');
  await side.getByRole('button', { name: 'Comment', exact: true }).click();
  // The second "Energy", in \emph on its own line.
  await selectInPreview(review, 'Energy', 1);
  await side.getByLabel('Comment', { exact: true }).fill('Why emphasis?');
  await side
    .getByLabel('Comment', { exact: true })
    .press('ControlOrMeta+Enter');
  await expect(
    side.getByRole('list', { name: 'Comments' }).getByRole('listitem')
  ).toHaveCount(2);

  // A reload keeps them until they are sent.
  await review.reload();
  await expect(
    side.getByRole('list', { name: 'Comments' }).getByRole('listitem')
  ).toHaveCount(2);
  await side.getByRole('button', { name: 'Send comments back' }).click();
  await expect(side.getByRole('status')).toContainText('2 comments');
  const reply = await side.getByLabel('Reply link').inputValue();
  expect(reply).toMatch(/\/#comments=1\./);
  await reviewer.close();

  // Back with the author.
  await page.goto(reply);
  await editorReady(page);
  await expect(comments(page)).toBeVisible();
  await expect(comments(page).getByRole('status').first()).toContainText(
    'Added 2 comments from Alex'
  );
  await expect(threads(page)).toHaveCount(2);
  await expect(threads(page).first()).toContainText(/Alex\s*Why emphasis\?/);
  const emphLine = page.locator('latex-editor .view-line', {
    hasText: 'emph',
  });
  await expect(emphLine.locator('.latex-comment').first()).toHaveText('Energy');
  // The comments left the address bar.
  expect(new URL(page.url()).hash).toBe('');
});

test('a damaged review link says so instead of showing a blank page', async ({
  page,
}) => {
  await page.goto('/review#doc=1.not-a-real-payload');
  await expect(page.getByRole('alert')).toContainText('damaged or incomplete');
});
