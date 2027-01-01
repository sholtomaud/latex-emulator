import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { letModelRead } from '../support/model.ts';

/**
 * What to focus on, and what needs the author's answer (ADR 0095). The model
 * is mocked: asked to review, it leaves a question and two suggestions.
 */

const DOC = `\\documentclass{article}
\\begin{document}
\\section{Methods}
We sampled the lake twice. The depth was stable. The wind was calm.
\\section{Results}
\\end{document}
`;
interface Body {
  messages: { role: string; content: string }[];
}
const COMMENTS = [
  { quote: 'The depth was stable.', text: 'Give the range.' },
  { quote: 'The wind was calm.', text: 'In which year was this?' },
  { quote: 'We sampled the lake twice.', text: 'Name the lake.' },
];

async function model(page: Page) {
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const { messages } = route.request().postDataJSON() as Body;
    const last = messages.at(-1)!;
    const delta = last.content.includes('The author has replied')
      ? { content: 'Thank you, noted.' }
      : last.role === 'tool'
        ? { content: 'Three comments.' }
        : {
            tool_calls: COMMENTS.map((c, index) => ({
              index,
              id: `c${index}`,
              function: { name: 'comment_add', arguments: JSON.stringify(c) },
            })),
          };
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
}

const chat = (page: Page) => page.getByRole('complementary', { name: 'Chat' });
const list = (page: Page) =>
  page.getByRole('region', { name: 'What to focus on' });
const step = (page: Page) =>
  list(page).getByRole('group', { name: 'Needs your answer' });
const button = (page: Page, name: string | RegExp) =>
  list(page).getByRole('button', { name });

test.use({ viewport: { width: 1600, height: 900 } });

async function reviewed(page: Page) {
  await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await chat(page).getByPlaceholder(/^Ask/).fill('Review it');
  await chat(page).getByRole('button', { name: 'Send' }).click();
  await expect(chat(page)).toContainText('Three comments.');
  await expect(button(page, '3 need your answer')).toBeVisible();
}

test('with no model, it lists what is unwritten and selects it; folded, it stays so', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  if (!(await chat(page).isVisible()))
    await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const item = button(page, 'Write “Results”');
  await expect(item).toBeVisible();
  await expect(button(page, /your answer/)).toBeHidden();
  await item.click();
  await expect(page.locator('latex-editor .monaco-editor.focused')).toHaveCount(
    1
  );

  const fold = button(page, 'Focus on');
  await fold.click();
  await expect(item).toBeHidden();
  await page.reload();
  await editorReady(page);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  await expect(item).toBeVisible();

  // Written, it leaves the list.
  await setSource(page, DOC.replace('{Results}', '{Results}\nIt froze.'));
  await expect(list(page)).toBeHidden();
});

test('the top three: the question first, then suggestions in the order of the text', async ({
  page,
}) => {
  await reviewed(page);
  await expect(list(page).locator('.focus-title')).toHaveText([
    'In which year was this?',
    'Name the lake.',
    'Give the range.',
  ]);
  await expect(list(page).locator('.focus-why').first()).toHaveText(
    'Only you can answer this. In Methods.'
  );
});

test('answering one goes on to the next, until none is left', async ({
  page,
}) => {
  await reviewed(page);
  await button(page, '3 need your answer').click();
  await expect(step(page)).toContainText('1 of 3 · Methods');
  await expect(step(page)).toContainText(
    'Assistant (Chat): In which year was this?'
  );
  // Its text is selected, and the keyboard stays here.
  await expect(button(page, 'Next')).toBeFocused();
  await expect(
    page.locator(
      'comments-panel .comment-thread.focused, .margin-thread.focused'
    )
  ).toContainText('In which year');

  await button(page, 'Next').press('Enter');
  await expect(step(page)).toContainText('2 of 3');
  await expect(step(page)).toContainText('Name the lake.');
  // What is typed stays with its comment.
  await step(page).getByLabel('Your answer').fill('Lake Eyre');
  await button(page, 'Previous').click();
  const answer = step(page).getByLabel('Your answer');
  await expect(answer).toHaveValue('');
  await answer.fill('1998');
  await answer.press('ControlOrMeta+Enter');

  // On to the next, ready to type in.
  await expect(step(page)).toContainText('Name the lake.');
  await expect(answer).toHaveValue('Lake Eyre');
  await expect(answer).toBeFocused();
  await step(page).getByRole('button', { name: 'Reject' }).click();
  await expect(step(page)).toContainText('Give the range.');
});

test('one settled elsewhere leaves the list without taking the keyboard', async ({
  page,
}) => {
  await reviewed(page);
  await openView(page, 'Comments');
  await button(page, '3 need your answer').click();
  await page
    .locator('comments-panel .comment-thread')
    .filter({ hasText: 'In which year' })
    .getByRole('button', { name: 'Resolve' })
    .click();
  await expect(step(page)).toContainText('1 of 2');
  await expect(step(page)).toContainText('Name the lake.');
  await expect(step(page).getByLabel('Your answer')).not.toBeFocused();
  await button(page, 'Back to the list').click();
  await expect(button(page, '2 need your answer')).toBeFocused();
});
