import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Agents from outside the app (ADR 0054), here through WebMCP. The browser's
 * document.modelContext is mocked: it is in an origin trial.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\n\\section{Aims}\nEnergy flows downhill.\n\\end{document}\n';

type Tool = { name: string; execute(args: unknown): Promise<string> };

async function browserWithAgents(page: Page) {
  await page.addInitScript(() => {
    const tools = new Map<string, unknown>();
    Object.assign(window, { webMcpTools: tools });
    Object.defineProperty(document, 'modelContext', {
      value: {
        async registerTool(
          tool: { name: string },
          { signal }: { signal: AbortSignal }
        ) {
          if (tools.has(tool.name)) throw new Error('duplicate');
          tools.set(tool.name, tool);
          signal.addEventListener('abort', () => tools.delete(tool.name));
        },
      },
    });
  });
}
const toolNames = (page: Page) =>
  page.evaluate(() => [
    ...(
      window as unknown as { webMcpTools: Map<string, Tool> }
    ).webMcpTools.keys(),
  ]);
const callTool = (page: Page, name: string, args: unknown = {}) =>
  page.evaluate(
    ([n, a]) =>
      (window as unknown as { webMcpTools: Map<string, Tool> }).webMcpTools
        .get(n as string)!
        .execute(a),
    [name, args]
  );

const section = (page: Page) => page.getByRole('region', { name: 'Agents' });
const access = (page: Page) => section(page).getByLabel('Browser agent');
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

test('an agent proposes an edit; the author sees why, and rejects it', async ({
  page,
}) => {
  await browserWithAgents(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  // Nothing is offered until the author says so.
  expect(await toolNames(page)).toEqual([]);

  await openView(page, 'Assistant setup');
  await access(page).selectOption('Read, comment and propose edits');
  await expect.poll(() => toolNames(page)).toContain('propose_edit');
  expect(await toolNames(page)).not.toContain('apply_edit');

  const outline = JSON.parse(await callTool(page, 'get_outline'));
  expect(outline.nodes[0].id).toBe('section:aims');
  const made = JSON.parse(
    await callTool(page, 'propose_edit', {
      quote: 'downhill',
      replacement: 'down gradients \\ref{nowhere}',
      intent: 'Say what it flows along.',
    })
  );
  expect(made.status).toBe('proposed');
  expect(made.check).toMatchObject({
    complete: true,
    undefined_references: ['nowhere'],
  });
  expect(made.check.rendered.changes).toEqual([
    {
      change: 'changed',
      before: 'Energy flows downhill.',
      after: 'Energy flows down gradients ??.',
    },
  ]);
  // The heading and one line of text.
  expect(made.check.rendered.before).toEqual({ lines: 2, estimated_pages: 1 });
  expect(await value(page)).toContain('down gradients');

  // A tracked change, with the agent's name and its reason.
  await openView(page, 'Comments');
  const card = page.locator('change-card').filter({ visible: true });
  await expect(card).toContainText('Browser agent: Say what it flows along.');
  await card.getByRole('button', { name: 'Reject' }).click();
  await expect.poll(() => value(page)).toBe(SOURCE);

  // The log says what it did.
  await openView(page, 'Assistant setup');
  await section(page).getByText('2 calls on this document').click();
  const calls = section(page).getByRole('listitem');
  await expect(calls.filter({ hasText: 'propose_edit' })).toContainText(
    'Say what it flows along.'
  );
});

test('the permission is per document, survives a reload, and can be taken back', async ({
  page,
}) => {
  await browserWithAgents(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Assistant setup');
  await access(page).selectOption('Read');
  await expect.poll(() => toolNames(page)).toContain('check');
  await page.reload();
  await editorReady(page);
  await expect.poll(() => toolNames(page)).toContain('check');
  await expect(access(page)).toHaveValue('read');

  await openView(page, 'Explorer');
  await page.getByRole('button', { name: 'New document' }).click();
  await expect.poll(() => toolNames(page)).toEqual([]);
  await openView(page, 'Assistant setup');
  await expect(access(page)).toHaveValue('none');
});

test('allowed to edit, its words go in the AI-use record under its name', async ({
  page,
}) => {
  await browserWithAgents(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Assistant setup');
  await access(page).selectOption('Read and edit, also in Zotero');
  await expect.poll(() => toolNames(page)).toContain('apply_edit');
  const made = JSON.parse(
    await callTool(page, 'apply_edit', {
      id: 'section:aims',
      place: 'after',
      replacement: 'It never flows back.',
      intent: 'The author asked for it.',
    })
  );
  expect(made.status).toBe('applied');
  expect(await value(page)).toContain('downhill.\n\nIt never flows back.\n');
  await expect(page.locator('change-card')).toHaveCount(0);
  await openView(page, 'Versions');
  await expect(page.locator('ai-use-panel')).toContainText('1 block');
  await page.locator('ai-use-panel').getByText(/block/).first().click();
  await expect(page.locator('ai-use-panel')).toContainText('Browser agent');
});
