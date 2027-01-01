import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { assistantSettings } from '../support/assistant.ts';
import { letModelRead, mockModel } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * Check-ins (ADR 0096): the assistant looks at how the document is tracking,
 * by itself but not often, and within a limit. The models are mocked.
 */
const TEXT = 'We sampled the lake twice and the wind was calm.';
const doc = (more = '') => `\\documentclass{article}
\\begin{document}
\\section{Introduction}
${TEXT}${more}
\\section{Site}
\\section{Methods}
\\section{Results}
\\section{Discussion}
\\end{document}
`;
const ADVICE = JSON.stringify({
  focus: [{ id: 3, why: 'The discussion rests on it.' }],
  note: 'Four sections wait for text.',
});

test.use({ viewport: { width: 1600, height: 900 } });

const list = (page: Page) =>
  page.getByRole('region', { name: 'What to focus on' });

async function switchOn(page: Page) {
  const settings = await assistantSettings(page);
  await settings
    .getByRole('checkbox', { name: 'Check in on progress' })
    .check();
  return settings;
}

test('a check-in reorders the top 3, counts its tokens and keeps to the limit', async ({
  page,
}) => {
  const asked: { system: string; messages: { content: string }[] }[] = [];
  await page.route('https://api.anthropic.com/**', async (route) => {
    asked.push(route.request().postDataJSON());
    const events = [
      {
        type: 'message_start',
        message: { usage: { input_tokens: 700, output_tokens: 1 } },
      },
      {
        type: 'content_block_delta',
        delta: { type: 'text_delta', text: ADVICE },
      },
      { type: 'message_delta', delta: {}, usage: { output_tokens: 60 } },
      { type: 'message_stop' },
    ];
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''),
    });
  });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, doc());
  await letModelRead(page);
  await openView(page, 'Assistant setup');
  await page.getByRole('radio', { name: 'Use Claude (Anthropic)' }).check();
  await page.getByLabel('Claude (Anthropic) API key').fill('sk-ant-test');
  await page.getByLabel('Claude (Anthropic) API key').press('Tab');

  await expect(list(page).getByRole('listitem').first()).toContainText(
    'Write “Site”'
  );
  await expect(
    list(page).getByRole('button', { name: 'Check now' })
  ).toBeHidden();
  const settings = await switchOn(page);
  await expect(settings).toContainText('0 of 100,000 tokens used');
  await expect(settings).toContainText('headings, counts and what is waiting');
  await page.keyboard.press('Escape');

  await list(page).getByRole('button', { name: 'Check now' }).click();
  await expect(list(page).getByRole('listitem').first()).toContainText(
    'Write “Results”'
  );
  await expect(list(page)).toContainText('The discussion rests on it.');
  await expect(list(page)).toContainText('Four sections wait for text.');
  // The headings and what is waiting, not the text.
  expect(asked).toHaveLength(1);
  expect(asked[0].messages[0].content).toContain('Introduction');
  expect(JSON.stringify(asked[0])).not.toContain('sampled the lake');

  // What it used is counted; over the limit, nothing is sent.
  await assistantSettings(page);
  await expect(settings).toContainText('760 of 100,000 tokens used');
  const limit = settings.getByRole('spinbutton', { name: /tokens a month/ });
  await limit.fill('1000');
  await limit.press('Tab');
  await expect(settings).toContainText('760 of 1,000 tokens used');
  await page.keyboard.press('Escape');
  await list(page).getByRole('button', { name: 'Check now' }).click();
  await expect(list(page)).toContainText('it could go over your limit');
  expect(asked).toHaveLength(1);

  // The count outlives the page, and so does the advice.
  await page.reload();
  await expect(list(page)).toContainText('The discussion rests on it.');
  await assistantSettings(page);
  await expect(settings).toContainText('760 of 1,000 tokens used');
});

test('it looks by itself after a pause, and not again until enough has changed', async ({
  page,
}) => {
  await page.clock.install();
  const asked = await mockModel(page, () => JSON.parse(ADVICE));
  await page.goto('/');
  await editorReady(page);
  await setSource(page, doc());
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(list(page)).toContainText('Write “Site”');
  await page.clock.fastForward('02:00');
  // Off until the author switches it on.
  expect(asked).toHaveLength(0);
  await letModelRead(page);
  await switchOn(page);
  await page.keyboard.press('Escape');
  await page.clock.fastForward('01:05');
  await expect(list(page)).toContainText('Four sections wait for text.');
  expect(asked).toHaveLength(1);

  await setSource(page, doc(' It rained once.'));
  await page.waitForTimeout(600);
  await page.clock.fastForward('40:00');
  await page.waitForTimeout(300);
  expect(asked).toHaveLength(1);

  await setSource(page, doc(' It rained again.'.repeat(80)));
  await page.waitForTimeout(600);
  await page.clock.fastForward('40:00');
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1].messages[1].content).toMatch(/\d+ words added/);
});

test('with no model, it says what changed since the last visit', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2027, 0, 3, 9, 15) });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, doc());
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await expect(list(page)).toContainText('Write “Site”');
  await page.clock.fastForward('00:05');
  await expect(list(page)).not.toContainText('Since');
  await page.waitForTimeout(300);

  await page.clock.fastForward('20:00:00');
  await setSource(page, doc(' It rained again.'));
  await page.waitForTimeout(600);
  await page.clock.fastForward('00:05');
  await expect(list(page)).toContainText('Since 3 January: 3 words added');
});
