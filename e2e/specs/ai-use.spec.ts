import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The AI-use record (ADR 0040): what the assistant wrote in the document,
 * the disclosure statement, and the report of a version. The model is
 * mocked.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nMine is this one sentence here.\n\n\n\\end{document}\n';
const WRITTEN = 'Energy flows through every system.';
const DECLARATION = 'Declaration of generative AI and AI-assisted technologies';

const assistant = (page: Page) =>
  page.getByRole('complementary', { name: 'Assistant' });
const aiUse = (page: Page) => page.getByRole('region', { name: 'AI use' });
const preview = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('.latex-page');
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

/** A local server whose replies name the model that wrote them. */
async function model(page: Page, reply: string) {
  await page.route('http://localhost:8080/v1/**', (route) =>
    route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body: `data: ${JSON.stringify({ model: '/models/qwen3.gguf', choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`,
    })
  );
}

async function setUp(page: Page, source = SOURCE) {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, source);
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  if (!(await assistant(page).isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
}

/** Put the caret on the empty line after the author's sentence. */
async function caretAfterMine(page: Page) {
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
}

async function insertBlock(page: Page) {
  await model(page, `Here:\n\`\`\`latex\n${WRITTEN}\n\`\`\``);
  await setUp(page);
  await caretAfterMine(page);
  const input = assistant(page).getByLabel('Message the assistant');
  await input.fill('Write one.');
  await input.press('ControlOrMeta+Enter');
  await assistant(page).locator('.code-insert').click();
  await expect.poll(() => value(page)).toContain(WRITTEN);
  await openView(page, 'Versions');
}

/** Record what the preview would print. */
async function recordPrints(page: Page) {
  await page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>(
      'latex-preview iframe'
    )!;
    const w = window as unknown as { prints: string[][] };
    w.prints = [];
    frame.contentWindow!.print = () => {
      const doc = frame.contentDocument!;
      w.prints.push([doc.title, doc.body.textContent ?? '']);
    };
  });
}
const prints = (page: Page) =>
  page.evaluate(() => (window as unknown as { prints: string[][] }).prints);

test('an inserted block is recorded, and follows the author’s edits and undo', async ({
  page,
}) => {
  await insertBlock(page);
  await expect(aiUse(page)).toContainText(
    '1 block from the assistant. About 45% of the words'
  );
  await aiUse(page).getByText('What was recorded').click();
  const block = aiUse(page).getByRole('listitem');
  await expect(block).toContainText('qwen3, a model run on');
  await expect(block).toContainText('5 words, all still there');

  // The author deletes the last word of it.
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(block).toContainText(/5 words, \d\d% still there/);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(block).toContainText('all still there');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(aiUse(page)).toContainText('None of that text is left.');

  // Kept through a reload.
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(aiUse(page)).toContainText('About 45%');
  await page.waitForTimeout(1200);
  await page.reload();
  await editorReady(page);
  await expect(aiUse(page)).toContainText('About 45%');
});

test('the statement is written, edited and added to the document once', async ({
  page,
}) => {
  await insertBlock(page);
  await aiUse(page)
    .getByRole('button', { name: 'Disclosure statement' })
    .click();
  const text = aiUse(page).getByRole('textbox', {
    name: 'Disclosure statement',
  });
  await expect(text).toHaveValue(
    /used qwen3, a model run on the author’s own computer in order to draft passages\. About 45% of the words/
  );
  await text.fill(`${await text.inputValue()} Checked by me.`);
  const add = aiUse(page).getByRole('button', { name: 'Add to document' });
  await add.click();
  await expect(preview(page)).toContainText(DECLARATION);
  await expect(preview(page)).toContainText('Checked by me.');
  // The author's own words, not another block; adding again replaces it.
  await expect(aiUse(page)).toContainText('1 block from the assistant.');
  await add.click();
  expect((await value(page)).split(DECLARATION)).toHaveLength(2);
});

test('a version’s report keeps to the text of that version', async ({
  page,
}) => {
  await insertBlock(page);
  await recordPrints(page);
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.locator('.version-item')).toHaveCount(1);
  // Later the author takes the block out.
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => value(page)).toBe(SOURCE);

  await page.locator('.version-item').hover();
  await page.getByRole('button', { name: 'AI-use report for v0.0.1' }).click();
  await expect.poll(() => prints(page)).toHaveLength(1);
  const [title, body] = (await prints(page))[0];
  expect(title).toBe('a-short-example-v0-0-1-ai-use');
  expect(body).toContain('AI-use report');
  expect(body).toContain(WRITTEN);
  expect(body).toContain('all still there');

  await aiUse(page).getByRole('button', { name: 'Report (PDF)' }).click();
  await expect.poll(() => prints(page)).toHaveLength(2);
  expect((await prints(page))[1][1]).toContain('none left');
});

test('an accepted inline suggestion is recorded; typed letters are not', async ({
  page,
}) => {
  await model(page, 'energy into heat.');
  await setUp(page, '');
  await assistant(page)
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
  await assistant(page)
    .getByRole('checkbox', { name: /Suggest as I type/ })
    .check();
  await editorInput(page).focus();
  await page.keyboard.type('Energy systems transform ');
  const ghost = page.locator('latex-editor .ghost-text-decoration');
  await expect(ghost).toHaveText('energy into heat.');
  await page.keyboard.type('en');
  await expect(ghost).toHaveText('ergy into heat.');
  await page.keyboard.press('Tab');
  await expect
    .poll(() => value(page))
    .toBe('Energy systems transform energy into heat.');
  await openView(page, 'Versions');
  await aiUse(page).getByText('What was recorded').click();
  await expect(aiUse(page).getByRole('listitem')).toHaveCount(1);
  await expect(aiUse(page).getByRole('listitem')).toContainText(
    'ergy into heat.'
  );
  await expect(aiUse(page)).toContainText('Accepted while typing');
});

test('an applied edit counts only the words it changed, while tracking too', async ({
  page,
}) => {
  await model(page, '');
  await page.route('http://localhost:8080/v1/**', (route) => {
    const asked = route.request().postDataJSON().messages.length > 3;
    const delta = asked
      ? { content: 'Done.' }
      : {
          tool_calls: [
            {
              index: 0,
              id: 'c1',
              function: {
                name: 'document_edit',
                arguments: JSON.stringify({
                  quote: 'this one sentence',
                  replacement: 'this single sentence',
                }),
              },
            },
          ],
        };
    return route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await setUp(page);
  await assistant(page)
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
  await page.getByRole('button', { name: 'Track changes' }).click();
  const input = assistant(page).getByLabel('Message the assistant');
  await input.fill('Tighten.');
  await input.press('ControlOrMeta+Enter');
  await assistant(page).getByRole('button', { name: 'Apply' }).first().click();
  await expect.poll(() => value(page)).toContain('this single sentence');
  await openView(page, 'Versions');
  await aiUse(page).getByText('What was recorded').click();
  const block = aiUse(page).getByRole('listitem');
  await expect(block.locator('.ai-quote')).toHaveText('single');
  await expect(block).toContainText('An edit applied from the chat; 1 word');
});

test('text copied from the chat and pasted is recorded too', async ({
  page,
}) => {
  const reply = 'Energy flows through every system, and degrades as it goes.';
  await model(page, reply);
  await setUp(page);
  const input = assistant(page).getByLabel('Message the assistant');
  await input.fill('Write one.');
  await input.press('ControlOrMeta+Enter');
  await expect(assistant(page)).toContainText(reply);
  // setSource pastes.
  await setSource(page, SOURCE.replace('here.', `here. ${reply}`));
  await openView(page, 'Versions');
  await aiUse(page).getByText('What was recorded').click();
  await expect(aiUse(page).getByRole('listitem')).toHaveCount(1);
  await expect(aiUse(page)).toContainText('Copied from the chat; 10 words');
});
