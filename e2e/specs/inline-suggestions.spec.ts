import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { assistantSettings, letAssistantRead } from '../support/assistant.ts';

/**
 * AI inline suggestions (ADR 0036): grey text after the cursor from the
 * assistant's model, kept while the author types along, accepted with Tab.
 * The model is mocked.
 */

const LLM = 'http://localhost:8080/v1/**';
const TEXT = 'Energy systems transform ';

type Body = { messages: { role: string; content: string }[] };

async function model(page: Page, reply: string, status = 200) {
  const asked: string[] = [];
  await page.route(LLM, async (route) => {
    const body: Body = route.request().postDataJSON();
    asked.push(body.messages.at(-1)!.content);
    await route.fulfill({
      status,
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body:
        status === 200
          ? `data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`
          : '{"error":{"message":"model not loaded"}}',
    });
  });
  return asked;
}

const panel = (page: Page) =>
  page.getByRole('complementary', { name: 'Assistant' });
const suggestBox = (page: Page) =>
  panel(page).getByRole('checkbox', { name: /Suggest as I type/ });
const ghost = (page: Page) =>
  page.locator('latex-editor .ghost-text-decoration');
const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function setUp(page: Page) {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, '');
  await openView(page, 'Assistant setup');
  await page
    .getByRole('group', { name: 'Local server (llama.cpp)' })
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  if (!(await panel(page).isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
}

async function turnOn(page: Page) {
  await assistantSettings(page);
  await expect(suggestBox(page)).toBeDisabled();
  await letAssistantRead(page);
  await assistantSettings(page);
  await suggestBox(page).check();
}

test('off until switched on', async ({ page }) => {
  const asked = await model(page, 'energy into heat.');
  await setUp(page);
  await editorInput(page).focus();
  await page.keyboard.type(TEXT);
  await page.waitForTimeout(1200);
  expect(asked).toEqual([]);
  await expect(ghost(page)).toHaveCount(0);
});

test('a suggestion stays while the author types along, and Tab accepts it', async ({
  page,
}) => {
  const asked = await model(page, 'energy into heat. More.');
  await setUp(page);
  await turnOn(page);
  await editorInput(page).focus();
  await page.keyboard.type(TEXT);
  await expect(ghost(page)).toHaveText('energy into heat.');
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain(TEXT);

  for (const [key, rest] of [
    ['e', 'nergy into heat.'],
    ['n', 'ergy into heat.'],
    ['e', 'rgy into heat.'],
  ]) {
    await page.keyboard.type(key);
    await expect(ghost(page)).toHaveText(rest);
  }
  await page.waitForTimeout(900);
  await expect(ghost(page)).toHaveText('rgy into heat.');
  expect(asked).toHaveLength(1);

  await page.keyboard.press('Tab');
  await expect
    .poll(() => editorValue(page))
    .toBe('Energy systems transform energy into heat.');
  await expect(ghost(page)).toHaveCount(0);
  // One undo takes the accepted text back.
  await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => editorValue(page))
    .toBe('Energy systems transform ene');
});

test('Escape dismisses it and leaves the text alone', async ({ page }) => {
  await model(page, 'energy into heat.');
  await setUp(page);
  await turnOn(page);
  await editorInput(page).focus();
  await page.keyboard.type(TEXT);
  await expect(ghost(page)).toHaveText('energy into heat.');
  await page.keyboard.press('Escape');
  await expect(ghost(page)).toHaveCount(0);
  expect(await editorValue(page)).toBe(TEXT);
});

test('a failure pauses suggestions and says why', async ({ page }) => {
  const asked = await model(page, '', 500);
  await setUp(page);
  await turnOn(page);
  await editorInput(page).focus();
  await page.keyboard.type(TEXT);
  await expect(panel(page).getByRole('status')).toContainText(
    'Suggestions paused: HTTP 500: model not loaded.'
  );
  await page.keyboard.type('more ');
  await page.waitForTimeout(1000);
  expect(asked).toHaveLength(1);
});
