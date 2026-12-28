import { readFile } from 'node:fs/promises';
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

test('House style: write a profile, see it checked, switch a check off, and pass it on', async ({
  page,
}) => {
  await start(page);
  const style = page.locator('style-panel');
  await style.locator('summary').click();
  await style.getByRole('button', { name: 'New style' }).click();
  const form = style.getByRole('form', { name: 'Style profile' });
  await form.getByLabel('Name').fill('Lab');
  await form.getByLabel('Words to avoid').fill('simple => plain');
  await form.getByLabel('Required sections').fill('Ethics\nMethod');
  await form.getByRole('button', { name: 'Save style' }).click();
  await expect(style.locator('summary')).toContainText('Lab');
  const front = section(page, 'Front matter');
  await expect(front).toContainText('1 warning');
  await front.locator('summary').click();
  await expect(front).toContainText('Lab asks for a section called “Ethics”.');
  const method = section(page, 'Method');
  await expect(method).toContainText('1 warning');
  await method.locator('summary').click();
  await method.getByRole('button', { name: 'Fix: Change to “plain”' }).click();
  await expect.poll(() => value(page)).toContain('something plain and sound');

  // Off for this document, and remembered.
  const box = style.getByRole('checkbox', {
    name: 'Have the sections the style profile requires.',
  });
  await box.uncheck();
  await expect(front).toContainText('Nothing found');

  const download = page.waitForEvent('download');
  await style.getByRole('button', { name: 'Export' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Lab.style.json');
  const path = await file.path();
  await page.reload();
  await editorReady(page);
  await style.locator('summary').click();
  await expect(
    style.getByRole('combobox', { name: 'Style profile' })
  ).toHaveValue('Lab');
  await expect(box).not.toBeChecked();
  await style.getByRole('button', { name: 'Delete' }).click();
  await expect(style).toContainText('Deleted “Lab”.');
  await style.locator('input[type=file]').setInputFiles({
    name: 'Lab.style.json',
    mimeType: 'application/json',
    buffer: await readFile(path),
  });
  await expect(style).toContainText('Added “Lab”. This document uses it now.');
});
