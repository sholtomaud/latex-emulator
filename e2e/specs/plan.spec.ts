import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { letModelRead } from '../support/model.ts';

/**
 * The Plan view (ADR 0084): the document's sections with those the
 * assistant suggests in their places, approved into the text and written
 * from there. The model is mocked.
 */

const DOC = `\\documentclass{article}
\\begin{document}
\\section{Introduction}
Models are tools.
\\section{Discussion}
What they are for.
\\end{document}
`;

type Call = [name: string, args: object];

/** Answers each request with the calls `turn` gives, or words. */
async function model(page: Page) {
  const asked: string[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const { messages } = route.request().postDataJSON() as {
      messages: { role: string; content: string }[];
    };
    const last = messages.at(-1)!;
    let calls: Call[] = [];
    let content = 'Three suggestions.';
    if (last.role !== 'tool') {
      asked.push(last.content);
      if (last.content.startsWith('Suggest a plan'))
        calls = [
          [
            'section_suggest',
            {
              title: 'Mathematical formulation',
              about: 'The balance equations.',
              after: 'section:introduction',
            },
          ],
          [
            'section_suggest',
            {
              title: 'Case study',
              about: 'One worked model.',
              inside: 'section:introduction',
            },
          ],
          [
            'comment_add',
            { quote: '\\section{Discussion}', text: 'Add an example.' },
          ],
        ];
      else if (last.content.includes('Write it'))
        calls = [
          [
            'propose_edit',
            {
              quote: '\\section{Mathematical formulation}',
              place: 'after',
              replacement: '\nEach store obeys a balance.',
              intent: 'The section',
            },
          ],
        ];
      else if (last.content.includes('has replied')) {
        const [, id] = /thread_id ([\w-]+)/.exec(last.content)!;
        calls = [['section_revise', { thread_id: id, title: 'The equations' }]];
      }
    } else if (
      messages.some(
        (m) => m.role === 'user' && /has (approved|replied)/.test(m.content)
      )
    )
      content = 'Done.';
    const delta = calls.length
      ? {
          tool_calls: calls.map(([name, args], index) => ({
            index,
            id: `c${index}`,
            function: { name, arguments: JSON.stringify(args) },
          })),
        }
      : { content };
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

const view = (page: Page) => page.getByRole('region', { name: 'Plan' });
const rows = (page: Page) =>
  view(page).getByRole('list', { name: 'Sections' }).locator('.plan-row');
const suggestion = (page: Page, title: string) =>
  view(page).getByRole('article', {
    name: `Suggested section “${title}”`,
  });
const preview = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('.latex-page');

async function planned(page: Page) {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await openView(page, 'Plan');
  await expect(rows(page)).toHaveCount(2);
  await view(page).getByText('Ask the assistant for a plan').click();
  await view(page)
    .getByLabel('What should this article become?')
    .fill('About 5,000 words');
  await view(page).getByRole('button', { name: 'Suggest a plan' }).click();
  await expect(view(page)).toContainText('3 suggestions waiting');
  return asked;
}

test.use({ viewport: { width: 1600, height: 900 } });

test('the plan is the document: its sections, their words, and what is typed since', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('p');
  await expect(rows(page)).toHaveText([
    /1 Introduction\s+3 words/,
    /2 Discussion\s+4 words/,
  ]);
  await setSource(page, DOC.replace('{Discussion}', '{Conclusion}'));
  await expect(rows(page).nth(1)).toContainText('2 Conclusion');
  // Without a model to ask, it says what is missing.
  await view(page).getByText('Ask the assistant for a plan').click();
  await view(page).getByRole('button', { name: 'Suggest a plan' }).click();
  await expect(view(page).getByRole('status').first()).toContainText(
    'Let the assistant read this document first'
  );
});

test('TODO comments show under their section, lead to their line, and go with it', async ({
  page,
}) => {
  const todo = '% TODO: state the results.';
  await page.goto('/');
  await editorReady(page);
  await setSource(
    page,
    DOC.replace('tools.', `tools. TODO in the text.\n${todo}`)
  );
  await openView(page, 'Plan');
  const item = rows(page)
    .first()
    .getByRole('button', { name: 'TODO state the results.' });
  await expect(item).toBeVisible();
  await expect(rows(page).getByRole('button', { name: /^TODO/ })).toHaveCount(
    1
  );
  // Its line is selected in the editor: typing over it changes the plan.
  await item.click();
  await page.keyboard.type('% FIXME: wrong');
  await expect(rows(page).first()).toContainText('FIXME wrong');
  await expect(item).toHaveCount(0);
  await expect(preview(page)).not.toContainText('FIXME');
});

test('a note on any section: written, kept after a reload, changed and removed', async ({
  page,
}) => {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await letModelRead(page);
  await openView(page, 'Plan');
  await view(page)
    .getByRole('button', { name: 'Add note to “Discussion”' })
    .click();
  const box = view(page).getByRole('textbox', { name: 'Note on “Discussion”' });
  await expect(box).toBeFocused();
  await box.fill('Say who it is for.');
  // Renaming its section in the text meanwhile doesn't lose it.
  await setSource(page, DOC.replace('{Discussion}', '{Conclusion}'));
  const renamed = view(page).getByRole('textbox', {
    name: 'Note on “Conclusion”',
  });
  await expect(renamed).toHaveValue('Say who it is for.');
  await renamed.press('ControlOrMeta+Enter');
  const note = view(page).getByRole('group', { name: 'Note on “Conclusion”' });
  await expect(note).toContainText('Say who it is for.');
  await expect(page.locator('latex-editor')).toContainText(
    '% plan: Say who it is for.'
  );
  await expect(preview(page)).toContainText('What they are for.');
  await expect(preview(page)).not.toContainText('Say who');

  await page.waitForTimeout(1000); // saved after a pause
  await page.reload();
  await editorReady(page);
  await openView(page, 'Plan');
  await note.getByRole('button', { name: 'Edit' }).click();
  await renamed.fill('For whom?');
  await view(page).getByRole('button', { name: 'Save note' }).click();
  await expect(note).toContainText('For whom?');
  await note.getByRole('button', { name: 'Remove' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('latex-editor')).not.toContainText('% plan:');
  expect(asked).toEqual([]);
});

const plan = (page: Page) =>
  view(page).getByRole('textbox', { name: 'The plan, as Markdown' });
const edit = (page: Page) =>
  view(page).getByRole('button', { name: 'Edit plan' }).click();
const savePlan = (page: Page) =>
  view(page).getByRole('button', { name: 'Save plan' }).click();

test('write a plan from nothing, as Markdown, without the assistant', async ({
  page,
}) => {
  const asked = await model(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(
    page,
    '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'
  );
  await openView(page, 'Plan');
  await edit(page);
  await plan(page).fill('Why it matters.');
  await expect(view(page)).toContainText('Start with a heading');
  await savePlan(page);
  await expect(plan(page)).toBeVisible();
  await plan(page).fill('# Introduction\n- the gap\n\n## Aims\n\n# Limits');
  await expect(view(page).locator('.plan-steps li')).toHaveText([
    'Add “Introduction”',
    'Add “Aims”',
    'Add “Limits”',
  ]);
  await savePlan(page);
  await expect(rows(page)).toHaveText([
    /1 Introduction[\s\S]*- the gap/,
    /1\.1 Aims/,
    /2 Limits\s+not written/,
  ]);
  await expect(preview(page)).toContainText('Aims');
  await expect(preview(page)).not.toContainText('the gap');
  expect(asked).toEqual([]);
});

test('edit the plan: sections move with their text, in one undo', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await openView(page, 'Plan');
  await edit(page);
  await expect(plan(page)).toHaveValue('# Introduction\n\n# Discussion\n');
  await plan(page).fill('# Discussion\nFor whom?\n\n# Introduction\n');
  await expect(view(page)).toContainText('Move “Discussion” to the start');
  await savePlan(page);
  await expect(rows(page)).toHaveText([
    /1 Discussion[\s\S]*For whom\?/,
    /2 Introduction/,
  ]);
  await expect(preview(page)).toContainText(
    /What they are for\.[\s\S]*Models are tools\./
  );
  // A section taken out says what goes with it; Cancel leaves it alone.
  await edit(page);
  await plan(page).fill('# Discussion\nFor whom?\n');
  await expect(view(page)).toContainText(
    'Remove “Introduction” and the 3 words in it'
  );
  await view(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('textbox', { name: 'LaTeX source' }).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(rows(page)).toHaveText([/1 Introduction/, /2 Discussion/]);
  await expect(rows(page).nth(1)).not.toContainText('For whom');
});

test('a plan being edited isn’t saved over headings that changed since', async ({
  page,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, DOC);
  await openView(page, 'Plan');
  await edit(page);
  // Nothing written yet: it follows the text.
  await setSource(page, DOC.replace('{Discussion}', '{Conclusion}'));
  await expect(plan(page)).toHaveValue(/# Conclusion/);
  await plan(page).fill('# Mine\n');
  await setSource(page, DOC);
  await savePlan(page);
  await expect(view(page)).toContainText('have changed since you started');
  await expect(plan(page)).toHaveValue('# Mine\n');
  await expect(preview(page)).toContainText('Discussion');
});

test('suggest a plan, approve a section into the text, then have it written', async ({
  page,
}) => {
  const asked = await planned(page);
  expect(asked[0]).toContain('About 5,000 words');
  await expect(rows(page)).toHaveText([
    /1 Introduction/,
    /Case study/,
    /Mathematical formulation/,
    /2 Discussion[\s\S]*Add an example\./,
  ]);
  const maths = suggestion(page, 'Mathematical formulation');
  await expect(maths).toContainText('The balance equations.');
  await maths.getByRole('button', { name: 'Approve' }).click();
  // Its heading is in the text, as a change to accept; no model was asked.
  await expect(preview(page)).toContainText('Mathematical formulation');
  await expect(page.locator('latex-editor')).toContainText(
    '\\section{Mathematical formulation}'
  );
  await expect(rows(page).nth(2)).toContainText('2 Mathematical formulation');
  await expect(rows(page).nth(2)).toContainText('approved, not written');
  await expect(view(page)).toContainText('2 suggestions waiting');
  expect(asked).toHaveLength(1);

  await rows(page).nth(2).getByRole('button', { name: 'Write it' }).click();
  await expect(preview(page)).toContainText('Each store obeys a balance.');
  await expect(rows(page).nth(2)).toContainText('5 words');
  await expect(rows(page).nth(2)).not.toContainText('not written');
  expect(asked).toHaveLength(2);
});

test('reply to change a suggestion; reject it; the plan outlives a reload', async ({
  page,
}) => {
  await planned(page);
  const maths = suggestion(page, 'Mathematical formulation');
  await maths.getByLabel('Reply').fill('Call it The equations.');
  await maths.getByRole('button', { name: 'Reply' }).click();
  const renamed = suggestion(page, 'The equations');
  await expect(renamed).toContainText('Assistant (Plan) Done.');
  await renamed.getByRole('button', { name: 'Reject' }).click();
  await expect(renamed).toHaveCount(0);
  await expect(view(page)).toContainText('2 suggestions waiting');
  await page.reload();
  await editorReady(page);
  await openView(page, 'Plan');
  await expect(suggestion(page, 'Case study')).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
});

test('approve all: sections go in, and what is suggested for headings is made', async ({
  page,
}) => {
  const asked = await planned(page);
  await view(page).getByRole('button', { name: 'Approve all' }).click();
  await expect(rows(page)).toHaveText([
    /1 Introduction/,
    /1\.1 Case study/,
    /2 Mathematical formulation/,
    /3 Discussion/,
  ]);
  await expect(view(page).locator('.plan-waiting')).toContainText(
    '1 suggestion waiting'
  );
  await expect
    .poll(() => asked.filter((a) => a.includes('has approved')).length)
    .toBe(1);
});

test('the chat leads to the plan', async ({ page }) => {
  await planned(page);
  await openView(page, 'Comments');
  await page
    .getByRole('button', { name: 'See the plan: 2 suggested sections' })
    .click();
  await expect(suggestion(page, 'Case study')).toBeVisible();
});

test('with scrolling locked, the plan follows the LaTeX, but not away from a note being written', async ({
  page,
}) => {
  const source = `\\documentclass{article}
\\begin{document}
${Array.from({ length: 30 }, (_, i) => `\\section{Part ${i + 1}}\n${'Energy is stored in it. '.repeat(30)}`).join('\n')}
\\end{document}
`;
  await page.goto('/');
  await editorReady(page);
  await setSource(page, source);
  await openView(page, 'Plan');
  await expect(rows(page)).toHaveCount(30);
  const to = (n: number) =>
    page.evaluate(
      (at) => {
        const { editor } = document.querySelector(
          'latex-editor'
        ) as unknown as {
          editor: { topOf(o: number): number; setScrollTop(y: number): void };
        };
        editor.setScrollTop(editor.topOf(at));
      },
      source.indexOf(`\\section{Part ${n}}`)
    );
  const part = (n: number) =>
    view(page).getByRole('button', { name: `${n} Part ${n}`, exact: true });
  await to(1);
  await page.getByRole('button', { name: 'Lock scrolling' }).click();
  await expect(part(1)).toBeInViewport();
  await to(26);
  await expect(part(26)).toBeInViewport();
  await to(1);
  await expect(part(1)).toBeInViewport();
  // Opened later, it shows where the text is.
  await openView(page, 'Comments');
  await to(26);
  await openView(page, 'Plan');
  await expect(part(26)).toBeInViewport();

  await to(1);
  await expect(part(1)).toBeInViewport();
  await view(page)
    .getByRole('button', { name: 'Add note to “Part 2”' })
    .click();
  await to(26);
  await page.waitForTimeout(400);
  await expect(part(2)).toBeInViewport();
});
