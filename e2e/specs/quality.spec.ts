import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The quality pipeline (ADR 0050): how ready each section is, the rules'
 * fixes, and the model checks, whose edits are verified before they are
 * suggested. The model is mocked.
 */

const GOOD = 'The first section says something simple and sound about energy.';
const VAGUE =
  'The model of the system that we ran shows that this is stable in every season.';
const SOURCE = `\\documentclass{article}
\\begin{document}
\\section{Method}
${GOOD} It ran on pages 3-5...

\\section{Results}
Of the farms, 12 of 40 (25\\%) grew. ${VAGUE}
\\end{document}
`;

const panel = (page: Page) => page.getByRole('region', { name: 'Readiness' });
const section = (page: Page, name: string) =>
  panel(page).locator('details').filter({ hasText: name });
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function start(page: Page) {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Comments');
}

test('each section has a light, its findings, and fixes that one undo takes back', async ({
  page,
}) => {
  await start(page);
  await expect(section(page, 'Method').locator('summary')).toContainText(
    'Ready'
  );
  await expect(section(page, 'Method')).toContainText('2 suggestions');
  const results = section(page, 'Results');
  await expect(results.locator('summary')).toContainText('Nearly ready');
  await expect(results).toContainText('1 warning');
  await results.locator('summary').click();
  await expect(results.getByRole('listitem')).toContainText(
    '12 of 40 is 30%, not 25%.'
  );
  // Clicking a finding selects its text.
  await results.getByRole('button', { name: /12 of 40 is 30%/ }).click();
  await expect(
    page.locator('latex-editor .selected-text').first()
  ).toBeVisible();

  await panel(page)
    .getByRole('button', { name: 'Fix 2 simple problems' })
    .click();
  await expect(panel(page)).toContainText('Fixed 2 problems.');
  expect(await value(page)).toContain('3--5\\ldots');
  await expect(section(page, 'Method')).toContainText('Nothing found');
  // An opened section stays open.
  await expect(results.getByRole('listitem')).toBeVisible();
  await page.getByRole('textbox', { name: 'LaTeX source' }).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => value(page)).toBe(SOURCE);
});

test('Check the writing: a verified edit is suggested, a bad one is sent back', async ({
  page,
}) => {
  const asked: { messages: { role: string; content: string }[] }[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const [, first] = body.messages;
    const retry = body.messages.length > 2;
    // Only the clarity check finds something in it.
    const findings =
      !first.content.startsWith('<paragraph>') || !first.content.includes(VAGUE)
        ? []
        : [
            {
              quote: 'this is stable',
              problem: '“This” could be the model or the system.',
              replacement: retry
                ? 'the system is stable'
                : 'the system is \\emph{',
            },
          ];
    const content = JSON.stringify({ findings });
    await route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await start(page);
  const check = panel(page).getByRole('button', { name: 'Check the writing' });
  await check.click();
  // Not before the author allows it.
  await expect(panel(page)).toContainText(
    'Let the assistant read this document'
  );
  expect(asked).toEqual([]);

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
  await openView(page, 'Comments');
  await check.click();
  await expect(panel(page)).toContainText(
    'Checked 4 passages: 1 suggested change, 0 comments.'
  );
  // Each paragraph for clarity (one of them twice) and for its numbers.
  expect(asked).toHaveLength(5);
  expect(JSON.stringify(asked)).toContain('causes a new problem');
  expect(await value(page)).toContain('shows that the system is stable');
  const results = section(page, 'Results');
  await expect(results).toContainText('1 change');
  await results.locator('summary').click();
  await expect(results).toContainText(
    'Clarity: “This” could be the model or the system.'
  );

  // Rejecting puts the author's words back.
  await page.getByRole('button', { name: 'Reject all' }).first().click();
  await expect.poll(() => value(page)).toBe(SOURCE);
});

test('Notation table: inserted before the first section, then kept up to date', async ({
  page,
}) => {
  await start(page);
  const button = panel(page).getByRole('button', { name: 'Notation table' });
  await button.click();
  await expect(panel(page)).toContainText('doesn’t say what any symbol is');
  const defines = SOURCE.replace(
    GOOD,
    () => 'Let $m$ be the mass of the body (kg). It grows.'
  );
  await setSource(page, defines);
  await button.click();
  await expect(panel(page)).toContainText('The notation table has 1 symbol.');
  const table = page
    .frameLocator('latex-preview iframe')
    .getByRole('table')
    .first();
  await expect(table).toContainText('mass of the body');
  await expect(table).toContainText('kg');
  await button.click();
  await expect(panel(page)).toContainText('The notation table is up to date.');
});
