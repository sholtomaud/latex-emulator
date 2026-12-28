import { test, expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Small edits from the assistant, and citations that must exist (ADR 0034):
 * the model proposes a word or a sentence, the author applies or dismisses
 * it, and every key it cites is looked for in the library and in Zotero.
 * The model and Zotero are mocked.
 */

const LLM = 'http://localhost:8080/v1/**';
const MCP = 'http://127.0.0.1:23119/latex-emulator/mcp';
const SOURCE =
  '\\documentclass{article}\n\\usepackage[square]{natbib}\n\\begin{document}\nThis is a theory of systems. Consistency is maintained by rules, and maintained well.\n\\bibliographystyle{plainnat}\n\\bibliography{references}\n\\end{document}\n';

const panel = (page: Page) =>
  page.getByRole('complementary', { name: 'Assistant' });
const cards = (page: Page) =>
  panel(page).getByRole('group', { name: 'Suggested edit' });
const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

type Call = { name: string; args: unknown };
type Turn = { text?: string; calls?: Call[] };

/** A local model answering each request with the next turn. */
async function model(page: Page, turns: Turn[]) {
  const bodies: { messages: { role: string; content: string }[] }[] = [];
  await page.route(LLM, async (route: Route) => {
    bodies.push(route.request().postDataJSON());
    const t = turns.shift() ?? { text: 'Done.' };
    const deltas = [
      ...(t.text ? [{ content: t.text }] : []),
      ...(t.calls ?? []).map((c, index) => ({
        tool_calls: [
          {
            index,
            id: `call_${bodies.length}_${index}`,
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          },
        ],
      })),
    ];
    await route.fulfill({
      status: 200,
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body:
        deltas
          .map(
            (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`
          )
          .join('') + 'data: [DONE]\n\n',
    });
  });
  return bodies;
}

/** Zotero, through the plugin, holding one paper by Giannantoni from 2006. */
async function zotero(page: Page) {
  const queries: string[] = [];
  await page.route(MCP, async (route) => {
    const body = route.request().postDataJSON();
    const reply = (result: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: {
          'Access-Control-Allow-Origin':
            route.request().headers().origin ?? '*',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result }),
      });
    if (body.method === 'pair/request') return reply({ token: 'T'.repeat(43) });
    if (body.method === 'initialize')
      return reply({ serverInfo: { version: '0.3.0' }, _meta: {} });
    // As this version answers what came later.
    if (body.method !== 'tools/call')
      return route.fulfill({
        contentType: 'application/json',
        headers: {
          'Access-Control-Allow-Origin':
            route.request().headers().origin ?? '*',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          error: { code: -32601, message: 'Unknown method.' },
        }),
      });
    const { query } = body.params.arguments;
    queries.push(query);
    return reply({
      structuredContent: {
        items: /giannantoni/i.test(query)
          ? [
              {
                citationKey: 'giannantoni_mathematics_2006',
                csl: {
                  type: 'book',
                  title: 'Mathematics for generative processes',
                  author: [{ family: 'Giannantoni', given: 'Corrado' }],
                  issued: { 'date-parts': [[2006]] },
                },
              },
            ]
          : [],
      },
    });
  });
  return queries;
}

async function connectZotero(page: Page) {
  await openView(page, 'References');
  const section = page.getByRole('region', { name: 'Zotero plugin' });
  if (!(await section.isVisible()))
    await page.getByText('Zotero plugin', { exact: true }).click();
  await section.getByRole('button', { name: 'Connect' }).click();
  await expect(section).toContainText('Connected to Zotero');
}

async function setUp(page: Page) {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  if (!(await panel(page).isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  await panel(page)
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
}

async function ask(page: Page, text: string) {
  const input = panel(page).getByLabel('Message the assistant');
  await input.fill(text);
  await input.press('ControlOrMeta+Enter');
}

const edit = (quote: string, replacement: string, more = {}): Call => ({
  name: 'document_edit',
  args: { quote, replacement, ...more },
});

test('a one-word edit is shown, applied on request, and undone in one step', async ({
  page,
}) => {
  const bodies = await model(page, [
    {
      calls: [
        edit('maintained by', 'kept by', { reason: 'Shorter.' }),
        edit('a theory', 'an ordinal theory'),
      ],
    },
    { text: 'Two small edits.' },
    { text: 'Noted.' },
  ]);
  await setUp(page);
  await ask(page, 'Tighten this.');
  await expect(cards(page)).toHaveCount(2);
  const card = cards(page).first();
  await expect(card.locator('del')).toHaveText('maintained');
  await expect(card.locator('ins')).toHaveText('kept');
  // Exactly the words, with no stray space around them.
  expect(await card.locator('.edit-text').textContent()).toBe(
    'maintainedkept by'
  );
  await expect(card).toContainText('Shorter.');
  // The card stands for the call: it isn’t listed as well.
  await expect(panel(page)).not.toContainText('⚙ document_edit');
  // Nothing changes until the author says so.
  expect(await editorValue(page)).toBe(SOURCE);

  await card.getByRole('button', { name: 'Apply' }).click();
  await expect(cards(page).first()).toContainText('Applied.');
  const applied = SOURCE.replace('maintained by', 'kept by');
  await expect.poll(() => editorValue(page)).toBe(applied);
  await cards(page).nth(1).getByRole('button', { name: 'Dismiss' }).click();
  await expect(cards(page).nth(1)).toContainText('Dismissed.');
  expect(await editorValue(page)).toBe(applied);

  // The model hears what became of them.
  await ask(page, 'Thanks');
  await expect(panel(page)).toContainText('Noted.');
  expect(
    bodies[2].messages.filter((m) => m.role === 'tool').map((m) => m.content)
  ).toEqual([
    'Proposed, and the author applied it.',
    'Proposed, and the author dismissed it.',
  ]);

  await page.locator('latex-editor .monaco-editor').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => editorValue(page)).toBe(SOURCE);
});

test('Apply all; an edit whose text the author has changed is not applied', async ({
  page,
}) => {
  await model(page, [
    {
      calls: [
        edit('This is', 'Here is'),
        edit('systems', 'whole systems'),
        edit('maintained well', 'kept well'),
      ],
    },
    { text: 'Three edits.' },
  ]);
  await setUp(page);
  await ask(page, 'Tighten this.');
  await expect(cards(page)).toHaveCount(3);
  await cards(page)
    .nth(1)
    .getByRole('button', { name: 'Show in document' })
    .click();
  await page.keyboard.type('networks');
  await panel(page)
    .getByRole('button', { name: 'Apply all 3 suggested edits' })
    .click();
  await expect(cards(page).nth(1)).toContainText('this text has changed since');
  await expect
    .poll(() => editorValue(page))
    .toBe(
      SOURCE.replace('This is', 'Here is')
        .replace('systems', 'networks')
        .replace('maintained well', 'kept well')
    );
});

test('pending edits are still there after a reload', async ({ page }) => {
  await model(page, [
    { calls: [edit('theory', 'account')] },
    { text: 'One edit.' },
  ]);
  await setUp(page);
  await ask(page, 'Tighten this.');
  await expect(panel(page)).toContainText('One edit.');
  // Saved: the source as well as the conversation.
  await page.waitForTimeout(1500);
  await page.reload();
  await editorReady(page);
  await cards(page).getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() => editorValue(page))
    .toBe(SOURCE.replace('theory', 'account'));
});

test('one click asks for other words for the selected word, each ready to replace it', async ({
  page,
}) => {
  const bodies = await model(page, [
    { text: 'Try:\n```latex\naccount\n```\nor\n```latex\nview\n```' },
  ]);
  await setUp(page);
  const quick = panel(page).getByRole('group', {
    name: 'Change the selected text',
  });
  await expect(quick).toBeHidden();
  await page
    .locator('latex-editor .view-line', { hasText: 'This is a theory' })
    .getByText('This is a theory')
    .dblclick({ position: { x: 100, y: 5 } });
  const word = await page.evaluate(
    () => document.querySelector('.assistant-ask-selection')!.textContent
  );
  expect(word).toContain('line 4');
  await quick.getByRole('button', { name: 'Other words' }).click();
  await expect(panel(page).locator('.code-insert')).toHaveCount(2);
  const sent = bodies[0].messages.at(-1)!.content;
  expect(sent).toContain('Suggest three alternatives');
  const selected = /```latex\n(.*)\n```/.exec(sent)![1];
  expect(selected).toMatch(/^\w+$/);
  await panel(page).locator('.code-insert').nth(1).click();
  await expect
    .poll(() => editorValue(page))
    .toBe(SOURCE.replace(selected, 'view'));
});

test('the model can’t propose a citation that doesn’t exist; one in Zotero joins the library', async ({
  page,
}) => {
  const bodies = await model(page, [
    {
      calls: [
        edit('of systems', 'of systems \\citep{giannantoni_Emergy_2006}'),
      ],
    },
    {
      calls: [
        edit('of systems', 'of systems \\citep{giannantoni_mathematics_2006}'),
      ],
    },
    { text: 'Cited the 2006 book.' },
  ]);
  const queries = await zotero(page);
  await setUp(page);
  await connectZotero(page);
  await ask(page, 'Cite something for this.');
  await expect(panel(page)).toContainText('Cited the 2006 book.');
  // The made-up key was refused, with the real one offered.
  const refusal = bodies[1].messages.at(-1)!.content;
  expect(refusal).toContain('No edit proposed. giannantoni_Emergy_2006');
  expect(refusal).toContain('Closest: giannantoni_mathematics_2006');
  expect(queries[0]).toBe('giannantoni 2006');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText('Using this adds it');
  await cards(page).getByRole('button', { name: 'Apply' }).click();
  await expect(
    page.frameLocator('latex-preview iframe').locator('article p').first()
  ).toContainText('theory of systems [Giannantoni, 2006].');
});

test('a made-up citation in a suggested block is called out before it is inserted', async ({
  page,
}) => {
  await model(page, [
    { text: '```latex\nNew \\citep{odum_accounting_1996}.\n```' },
    { text: '```latex\nX \\cite{nobody_nothing_1901}.\n```' },
  ]);
  await setUp(page);
  await ask(page, 'Write a sentence.');
  const note = panel(page).locator('.cite-note');
  await expect(note).toContainText(
    'odum_accounting_1996 isn’t in your references. Connect Zotero'
  );
  await note
    .getByRole('button', { name: 'Use odum_environmental_1996' })
    .click();
  await expect(note).toHaveCount(0);
  await expect(panel(page).locator('.message-code code')).toHaveText(
    'New \\citep{odum_environmental_1996}.'
  );

  await zotero(page);
  await connectZotero(page);
  await ask(page, 'Another.');
  await expect(panel(page).locator('.cite-note')).toContainText(
    'nobody_nothing_1901 isn’t in your references or Zotero, so the work may not exist.'
  );
});

test('an undefined citation already in the document can be repaired from Zotero', async ({
  page,
}) => {
  const queries = await zotero(page);
  await setUp(page);
  await connectZotero(page);
  await setSource(
    page,
    SOURCE.replace('systems.', 'systems \\citep{giannantoni_Emergy_2006}.')
  );
  const preview = page.frameLocator('latex-preview iframe');
  await expect(preview.locator('article p').first()).toContainText('[?]');
  await page
    .locator('latex-editor .view-lines span', {
      hasText: 'giannantoni_Emergy_2006',
    })
    .last()
    .click();
  // Moving the caret there asks Zotero nothing.
  await page.waitForTimeout(500);
  expect(queries).toEqual([]);
  await page.keyboard.press('ControlOrMeta+.');
  await page
    .locator('.action-widget, .context-view')
    .getByText('Cite giannantoni_mathematics_2006 instead, from Zotero')
    .click();
  await expect(preview.locator('article p').first()).toContainText(
    'systems [Giannantoni, 2006].'
  );
});

test('while tracking, an applied edit is the assistant’s tracked change', async ({
  page,
}) => {
  await setUp(page);
  await model(page, [
    {
      calls: [
        edit('a theory of systems', 'a theory of ecosystems', {
          reason: 'Narrower claim.',
        }),
      ],
    },
    { text: 'Done.' },
  ]);
  await page.getByRole('button', { name: 'Track changes' }).click();
  await ask(page, 'Tighten this');
  await cards(page).getByRole('button', { name: 'Apply' }).click();
  await expect
    .poll(() => editorValue(page))
    .toBe(SOURCE.replace('of systems', 'of ecosystems'));
  await expect(
    page.locator('latex-editor .latex-inserted.latex-change-assistant')
  ).toHaveText('ecosystems');
  await openView(page, 'Comments');
  const change = page
    .getByRole('region', { name: 'Comments' })
    .locator('change-card');
  await expect(change).toContainText('Assistant');
  await expect(change).toContainText('Narrower claim.');
  await change.getByRole('button', { name: 'Reject' }).click();
  await expect.poll(() => editorValue(page)).toBe(SOURCE);
});
