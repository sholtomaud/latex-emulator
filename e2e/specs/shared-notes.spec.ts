import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { assistantSettings } from '../support/assistant.ts';
import { editorReady, setSource } from '../support/editor.ts';
import { letModelRead } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * What the author tells the assistant in one place is known in the others
 * (ADR 0099). The model is mocked: told something in the chat, it notes it
 * and leaves a comment.
 */
const DOC = `\\documentclass{article}
\\begin{document}
\\section{Methods}
The sample is described here.
\\end{document}
`;
interface Body {
  messages: { role: string; content: string }[];
}
const call = (name: string, args: unknown, index = 0) => ({
  index,
  id: `c${index}`,
  function: { name, arguments: JSON.stringify(args) },
});

async function model(page: Page) {
  const asked: Body[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON() as Body;
    asked.push(body);
    const last = body.messages.at(-1)!;
    const delta =
      last.role === 'tool'
        ? { content: 'Done.' }
        : last.content === 'The sample is 42'
          ? {
              tool_calls: [
                call('remember', { note: 'The sample is 42' }),
                call(
                  'comment_add',
                  {
                    quote: 'The sample is described here.',
                    text: 'Say how large the sample is.',
                  },
                  1
                ),
              ],
            }
          : { content: 'I see.' };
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

const chat = (page: Page) => page.getByRole('complementary', { name: 'Chat' });
async function say(page: Page, text: string) {
  await chat(page).getByPlaceholder(/^Ask/).fill(text);
  await chat(page).getByRole('button', { name: 'Send' }).click();
}

test.use({ viewport: { width: 1600, height: 900 } });

test('said in the chat, it is known in a comment; a rejection there is known in the chat', async ({
  page,
}) => {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await say(page, 'The sample is 42');
  await expect(chat(page)).toContainText('Noted what you said');
  await expect(chat(page)).toContainText('Done.');

  await openView(page, 'Comments');
  const thread = page
    .getByRole('list', { name: 'Comment threads' })
    .getByRole('listitem', { name: /^Comment on “The sample/ });
  const before = asked.length;
  await thread.getByPlaceholder(/^Reply/).fill('Why?');
  await thread.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(thread).toContainText('I see.');
  expect(asked).toHaveLength(before + 1);
  expect(asked.at(-1)!.messages.at(-1)!.content).toContain(
    '"text":"The sample is 42"'
  );

  await thread.getByPlaceholder(/^Reply/).fill('It is in the table');
  await thread.getByRole('button', { name: 'Reject' }).click();
  await say(page, 'What next?');
  await expect.poll(() => asked.length).toBe(before + 2);
  expect(asked.at(-1)!.messages[0].content).toContain(
    'Rejected: It is in the table'
  );
});

test('the author can add a note, put it right and remove it; it stays with its document', async ({
  page,
}) => {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await letModelRead(page);
  const settings = await assistantSettings(page);
  await settings.getByText('What you have told it').click();
  await settings
    .getByRole('textbox', { name: 'Tell the assistant something' })
    .fill('British spelling');
  await settings.getByRole('button', { name: 'Add' }).click();
  await expect(settings).toContainText('What you have told it (1)');
  const note = settings.getByRole('textbox', { name: 'Note', exact: true });
  await note.fill('American spelling');
  await note.press('Tab');
  await page.keyboard.press('Escape');
  await say(page, 'Hello');
  await expect(chat(page)).toContainText('I see.');
  expect(asked[0].messages[0].content).toContain('American spelling');
  expect(asked[0].messages[0].content).not.toContain('British spelling');

  // Kept when the page is opened again; gone when it is removed.
  await page.reload();
  await editorReady(page);
  await assistantSettings(page);
  await settings.getByText('What you have told it (1)').click();
  await expect(note).toHaveValue('American spelling');
  await settings.getByRole('button', { name: 'Remove this note' }).click();
  await expect(note).toHaveCount(0);
  await expect(settings).toBeVisible();

  // Another document starts with none.
  await settings
    .getByRole('textbox', { name: 'Tell the assistant something' })
    .fill('For this one');
  await settings.getByRole('button', { name: 'Add' }).click();
  await expect(settings).toContainText('(1)');
  await page.keyboard.press('Escape');
  await openView(page, 'Explorer');
  await page.getByRole('button', { name: 'New document' }).click();
  await page.keyboard.press('Enter');
  await assistantSettings(page);
  await expect(settings).not.toContainText('What you have told it (1)');
});
