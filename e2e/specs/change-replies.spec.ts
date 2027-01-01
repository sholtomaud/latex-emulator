import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { letModelRead } from '../support/model.ts';

/**
 * Replying to the assistant on the changes it makes and the edits it
 * proposes (ADR 0092). The model is mocked: approving its comment makes it
 * change a word; replied to, it offers another word, or only answers.
 */

const DOC = `\\documentclass{article}
\\begin{document}
\\section{Flows}
Energy is the currency of systems.
\\end{document}
`;
interface Body {
  messages: { role: string; content: string }[];
  tools?: { function: { name: string } }[];
}
const call = (name: string, args: unknown) => ({
  tool_calls: [
    { index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } },
  ],
});
const EDIT = { quote: 'currency', replacement: 'coin' };

function answer(last: { role: string; content: string }) {
  if (last.role === 'tool') return { content: 'Done.' };
  const says = (text: string) => last.content.includes(text);
  if (says('approved your suggestion'))
    return call('propose_edit', { ...EDIT, intent: 'Shorter' });
  if (says('Plainer, please'))
    return call('change_revise', { text: 'money', reason: 'Plainer' });
  if (says('has replied')) return { content: 'A coin is more concrete.' };
  if (says('About your suggested edit'))
    return { content: 'Because it is shorter.' };
  if (says('Suggest an edit'))
    return call('document_edit', { ...EDIT, reason: 'Shorter' });
  return call('comment_add', {
    quote: '\\section{Flows}',
    text: 'Use a short word.',
  });
}

async function model(page: Page) {
  const asked: Body[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON() as Body;
    asked.push(body);
    const delta = answer(body.messages.at(-1)!);
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  return asked;
}

const pane = (page: Page) =>
  page.getByRole('complementary', { name: /^(Chat|Assistant)$/ });
const margin = (page: Page) =>
  page.getByRole('complementary', { name: 'Review margin' });
const change = (page: Page) => margin(page).locator('change-card');
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function ask(page: Page, text: string) {
  await pane(page).getByPlaceholder(/^Ask/).fill(text);
  await pane(page).getByRole('button', { name: 'Send' }).click();
}

/** The assistant has changed a word, as a tracked change in the margin. */
async function changed(page: Page) {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await ask(page, 'Comment on it');
  await expect(pane(page)).toContainText('Done.');
  // Room for the margin beside the text.
  await page.getByRole('button', { name: /^(Chat|Assistant)$/ }).click();
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await margin(page)
    .locator('.margin-thread')
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(change(page)).toContainText('with “coin”');
  await expect(margin(page).locator('.margin-thread')).toContainText('Done.');
  asked.length = 0;
  return asked;
}

test.use({ viewport: { width: 1600, height: 900 } });

test('the assistant answers a reply on its change, which still waits; both are there after a reload', async ({
  page,
}) => {
  const asked = await changed(page);
  await change(page).getByLabel('Reply').fill('Why a coin?');
  await change(page).getByRole('button', { name: 'Reply' }).click();
  await expect(change(page)).toContainText('You Why a coin?');
  await expect(change(page)).toContainText(
    'Assistant (Chat) A coin is more concrete.'
  );
  await expect(change(page).getByLabel('Reply')).toHaveValue('');
  // It knew which change, and couldn't touch anything else.
  expect(asked).toHaveLength(1);
  const { content } = asked[0].messages.at(-1)!;
  expect(content).toContain('<before>\ncurrency\n</before>');
  expect(content).toContain('<now>\ncoin\n</now>');
  const tools = asked[0].tools!.map((t) => t.function.name);
  expect(tools).toContain('change_revise');
  expect(tools).not.toContain('propose_edit');
  // One card for the change and what was said about it.
  await expect(margin(page).locator('.margin-thread')).toHaveCount(1);
  await expect(
    change(page).getByRole('button', { name: 'Accept' })
  ).toBeVisible();

  // Saved a moment after the change.
  await page.waitForTimeout(700);
  await page.reload();
  await editorReady(page);
  await expect(change(page)).toContainText('You Why a coin?');
  await expect(change(page)).toContainText('A coin is more concrete.');
});

test('asked for other words, it offers them in the same change; settled, the discussion is kept', async ({
  page,
}) => {
  await changed(page);
  await change(page).getByLabel('Reply').fill('Plainer, please');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(change(page)).toContainText('Replaced “currency” with “money”');
  await expect(change(page)).toContainText('Plainer');
  await expect(change(page)).toHaveCount(1);
  await expect(change(page)).toContainText('Assistant (Chat) Done.');
  expect(await value(page)).toBe(DOC.replace('currency', 'money'));

  await change(page).getByRole('button', { name: 'Reject' }).click();
  expect(await value(page)).toBe(DOC);
  await expect(change(page)).toHaveCount(0);
  await openView(page, 'Comments');
  const kept = page
    .locator('comments-panel .comment-thread')
    .filter({ hasText: 'Plainer, please' });
  await expect(kept).toHaveClass(/resolved/);
  await expect(kept).toContainText('Replaced “currency” with “coin”. Shorter');
});

test('a change of the author’s own has no reply box', async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await page
    .getByRole('button', { name: 'Track changes', exact: true })
    .click();
  await page.locator('latex-editor .monaco-editor').first().click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('%');
  await openView(page, 'Comments');
  const own = page.locator('comments-panel change-card');
  await expect(own.getByRole('button', { name: 'Accept' })).toBeVisible();
  await expect(own.getByLabel('Reply')).toBeHidden();
  await expect(own.getByRole('button', { name: 'Reply' })).toBeHidden();
});

test('an edit proposed in the chat can be answered there, and still waits', async ({
  page,
}) => {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await ask(page, 'Suggest an edit');
  const edit = pane(page).getByRole('group', { name: 'Suggested edit' });
  await expect(pane(page)).toContainText('Done.');
  await edit.getByLabel('Reply').fill('Why?');
  await edit.getByRole('button', { name: 'Reply' }).click();
  await expect(pane(page)).toContainText('Because it is shorter.');
  expect(asked.at(-1)!.messages.at(-1)!.content).toBe(
    'About your suggested edit, “currency” to “coin”:\n\nWhy?'
  );
  await expect(edit.getByRole('button', { name: 'Apply' })).toBeVisible();
  expect(await value(page)).toBe(DOC);
  await edit.getByRole('button', { name: 'Dismiss' }).click();
  await expect(edit.getByLabel('Reply')).toBeHidden();
});

test('a long change is cut off on its card until all of it is asked for', async ({
  page,
}) => {
  const asked = await changed(page);
  await expect(
    change(page).getByRole('button', { name: 'Show all' })
  ).toBeHidden();
  expect(asked).toHaveLength(0);

  const long = `${'A flow of energy through the store. '.repeat(8)}\n\nIt ends here.`;
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON() as Body;
    const delta =
      body.messages.at(-1)!.role === 'tool'
        ? { content: 'Longer.' }
        : call('change_revise', { text: long, reason: 'More' });
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await change(page).getByLabel('Reply').fill('Say more');
  await page.keyboard.press('ControlOrMeta+Enter');
  const line = change(page).locator('.change-line');
  await expect(line).toContainText('…');
  await expect(line).not.toContainText('It ends here.');

  const comment = margin(page).locator('.margin-thread');
  const more = change(page).getByRole('button', { name: 'Show all' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(line).toContainText('It ends here.');
  // Its line breaks are kept, and no card is over another.
  expect(await line.evaluate((e) => (e as HTMLElement).innerText)).toContain(
    '\n\nIt ends here.'
  );
  await expect
    .poll(async () => {
      const [a, b] = [
        (await change(page).boundingBox())!,
        (await comment.boundingBox())!,
      ];
      return a.y + a.height <= b.y || b.y + b.height <= a.y;
    })
    .toBe(true);

  // Still open after an edit elsewhere.
  await page.locator('latex-editor .monaco-editor').first().click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('%');
  await expect(line).toContainText('It ends here.');
  await change(page).getByRole('button', { name: 'Show less' }).click();
  await expect(line).not.toContainText('It ends here.');
});
