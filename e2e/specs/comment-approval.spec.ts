import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { letModelRead } from '../support/model.ts';
import { assistantSettings } from '../support/assistant.ts';

/**
 * Approve, Reply and Reject on the assistant's comments (ADR 0083). The
 * model is mocked: it comments when asked in the chat, edits when a comment
 * is approved, and answers when one is replied to.
 */

const DOC = `\\documentclass{article}
\\begin{document}
\\section{System Architecture}
The kernel separates topology from solvers.
\\end{document}
`;
const SUGGESTION = 'Add a subsection on the mathematical formulation.';

interface Body {
  messages: { role: string; content: string }[];
  tools?: { function: { name: string } }[];
}
const call = (name: string, args: unknown) => ({
  tool_calls: [
    { index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } },
  ],
});

async function model(page: Page) {
  const asked: Body[] = [];
  const state = { failing: false, hold: null as Promise<void> | null };
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON() as Body;
    asked.push(body);
    const headers = {
      'access-control-allow-origin': '*',
      'content-type': 'text/event-stream',
    };
    if (state.hold) await state.hold;
    if (state.failing)
      return route
        .fulfill({
          status: 500,
          headers,
          body: '{"error":{"message":"model not loaded"}}',
        })
        .catch(() => {});
    const last = body.messages.at(-1)!;
    const approved = last.content.includes('has approved your suggestion');
    const delta =
      last.role === 'tool'
        ? { content: 'Done.' }
        : last.content.includes('Leave it out')
          ? call('thread_finish', {})
          : approved
            ? call('propose_edit', {
                quote: 'The kernel separates topology from solvers.',
                place: 'after',
                replacement:
                  '\n\n\\subsection{Mathematical formulation}\nEach store obeys a balance equation.',
                intent: 'The approved subsection',
              })
            : last.content.includes('The author has replied')
              ? { content: 'Because the solvers depend on it.' }
              : call('comment_add', {
                  quote: '\\section{System Architecture}',
                  text: SUGGESTION,
                });
    await route
      .fulfill({
        headers,
        body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
      })
      .catch(() => {});
  });
  return { asked, state };
}

const card = (page: Page) =>
  page
    .getByRole('complementary', { name: 'Review margin' })
    .locator('.margin-thread');
const button = (page: Page, name: string) =>
  card(page).getByRole('button', { name, exact: true });
const preview = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('.latex-page');

/** The assistant has left a suggestion in the margin. */
async function suggested(page: Page) {
  const m = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  const pane = page.getByRole('complementary', { name: 'Chat' });
  await pane.getByRole('textbox').last().fill('Suggest a plan');
  await pane.getByRole('button', { name: 'Send' }).click();
  await expect(pane).toContainText('Done.');
  await openView(page, 'Comments');
  await expect(
    page.getByRole('list', { name: 'Comment threads' })
  ).toContainText(SUGGESTION);
  // Room for the margin beside the text.
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await expect(card(page)).toContainText(SUGGESTION);
  m.asked.length = 0;
  return m;
}

test.use({ viewport: { width: 1600, height: 900 } });

test('approve: the assistant makes the change, as a tracked change, and says so in the comment', async ({
  page,
}) => {
  const { asked } = await suggested(page);
  await card(page).getByLabel('Reply').fill('keep it short');
  await button(page, 'Approve').click();
  await expect(card(page)).toContainText('You Approved: keep it short');
  await expect(card(page)).toContainText('Assistant (Chat) Done.');
  await expect(card(page).getByLabel('Reply')).toHaveValue('');
  await expect(preview(page)).toContainText('Mathematical formulation');
  expect(asked[0].messages.at(-1)!.content).toContain('keep it short');
  // Settled: nothing left to approve.
  await expect(button(page, 'Approve')).toBeHidden();
  await expect(button(page, 'Resolve')).toBeVisible();
  // The change is the author's to accept or reject.
  const change = page.locator('review-margin change-card');
  await expect(change).toContainText('Assistant (Chat)');
  await expect(change).toContainText('The approved subsection');
  await change.getByRole('button', { name: 'Reject' }).click();
  await expect(preview(page)).not.toContainText('Mathematical formulation');
});

test('reply: the assistant answers in the comment and leaves the text alone', async ({
  page,
}) => {
  const { asked } = await suggested(page);
  await card(page).getByLabel('Reply').fill('Why there?');
  await button(page, 'Reply').click();
  await expect(card(page)).toContainText('You Why there?');
  await expect(card(page)).toContainText('Because the solvers depend on it.');
  expect(asked).toHaveLength(1);
  expect(asked[0].tools!.map((t) => t.function.name)).not.toContain(
    'propose_edit'
  );
  await expect(page.locator('change-card')).toHaveCount(0);
  // Still a suggestion to settle.
  await expect(button(page, 'Approve')).toBeVisible();
});

test('the idea dropped in a reply: the assistant finishes with its comment, which can be reopened', async ({
  page,
}) => {
  await suggested(page);
  await card(page).getByLabel('Reply').fill('Leave it out');
  await button(page, 'Reply').click();
  await expect(card(page)).toHaveCount(0);
  await openView(page, 'Comments');
  const thread = page.locator('comments-panel .comment-thread');
  await expect(thread).toHaveClass(/resolved/);
  await expect(thread).toContainText('Assistant (Chat) Done.');
  await thread.getByRole('button', { name: 'Reopen' }).click();
  await expect(thread).not.toHaveClass(/resolved/);
  await expect(thread.getByRole('button', { name: 'Approve' })).toBeHidden();
});

test('reject: the comment closes with the reason, and the model isn’t asked', async ({
  page,
}) => {
  const { asked } = await suggested(page);
  await card(page).getByLabel('Reply').fill('Out of scope.');
  await button(page, 'Reject').click();
  await expect(card(page)).toHaveCount(0);
  await openView(page, 'Comments');
  const thread = page.locator('comments-panel .comment-thread');
  await expect(thread).toHaveClass(/resolved/);
  await expect(thread).toContainText('Rejected: Out of scope.');
  expect(asked).toHaveLength(0);
});

test('a failure says why and can be tried again; work under way can be stopped', async ({
  page,
}) => {
  const { state } = await suggested(page);
  state.failing = true;
  await button(page, 'Approve').click();
  await expect(card(page).locator('.thread-status')).toContainText(
    'model not loaded'
  );
  let go = () => {};
  state.hold = new Promise((r) => (go = r));
  state.failing = false;
  await button(page, 'Try again').click();
  await expect(card(page).locator('.thread-status')).toHaveText(
    'The assistant is working on this…'
  );
  await button(page, 'Stop').click();
  await expect(card(page).locator('.thread-status')).toHaveText('');
  go();
  state.hold = null;
  await button(page, 'Approve').click();
  await expect(card(page)).toContainText('Assistant (Chat) Done.');
  // Approved three times, said once; and changed once.
  await expect(card(page).getByText('Approved.')).toHaveCount(1);
  await expect(page.locator('review-margin change-card')).toHaveCount(1);
});

test('without permission to read, approving sends nothing, says why, and keeps the words', async ({
  page,
}) => {
  const { asked } = await suggested(page);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const settings = await assistantSettings(page);
  await settings
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .uncheck();
  await openView(page, 'Comments');
  const thread = page.locator('comments-panel .comment-thread');
  await thread.getByLabel('Reply').fill('yes please');
  await thread.getByRole('button', { name: 'Approve' }).click();
  await expect(thread.locator('.thread-status')).toContainText(
    'Let the assistant read this document first'
  );
  await expect(thread.getByLabel('Reply')).toHaveValue('yes please');
  await expect(thread).not.toContainText('Approved');
  expect(asked).toHaveLength(0);
});

test('a comment of the author’s own has nothing to approve, and a reply asks nobody', async ({
  page,
}) => {
  const { asked } = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await page.locator('latex-editor .monaco-editor').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+Alt+m');
  await openView(page, 'Comments');
  const panel = page.locator('comments-panel');
  await panel.getByRole('textbox', { name: 'Comment', exact: true }).fill('Hm');
  await panel.getByRole('button', { name: 'Comment', exact: true }).click();
  const thread = panel.locator('.comment-thread');
  await expect(thread).toHaveCount(1);
  await expect(thread.getByRole('button', { name: 'Approve' })).toBeHidden();
  await thread.getByLabel('Reply').fill('Later.');
  await thread.getByRole('button', { name: 'Reply' }).click();
  await expect(thread).toContainText('You Later.');
  await expect(thread.locator('.thread-status')).toHaveText('');
  expect(asked).toHaveLength(0);
});
