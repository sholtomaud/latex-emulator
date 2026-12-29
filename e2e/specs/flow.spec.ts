import { test, expect } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { checkOnly, letModelRead, mockModel } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * The narrative and flow checker (ADR 0063): a section at a time, then the
 * whole paper from its reverse outline. The model is mocked.
 */

const QUESTION = 'This paper asks whether fertiliser makes a farm grow faster.';
const METHOD = 'We measured forty farms with a long tape in the spring.';
const ASIDE = 'The weather that spring was the wettest for a hundred years.';
const SOURCE = `\\documentclass{article}
\\begin{document}
\\section{Introduction}
${QUESTION}

\\section{Method}
${METHOD}

${ASIDE}
\\end{document}
`;

test('the reverse outline, comments on the flow, and on the story as a whole', async ({
  page,
}) => {
  const asked = await mockModel(page, ({ messages }) => {
    const text = messages[1].content;
    if (text.startsWith('<outline>'))
      return {
        findings: [
          { quote: QUESTION, problem: 'No later paragraph answers this.' },
        ],
      };
    return text.includes(METHOD)
      ? {
          points: [
            { n: 1, point: 'Farms were measured by hand.', defines: ['tape'] },
            { n: 2, point: 'It rained.' },
          ],
          findings: [
            {
              quote: ASIDE,
              problem: 'Say what the weather has to do with it.',
            },
          ],
        }
      : { points: [{ n: 1, point: 'Does fertiliser work?' }], findings: [] };
  });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await letModelRead(page);
  await openView(page, 'Comments');
  await checkOnly(page, 'Flow');
  const panel = page.getByRole('region', { name: 'Readiness' });
  await panel.getByRole('button', { name: 'Check the writing' }).click();
  await expect(panel).toContainText(
    'Checked 3 passages: 0 suggested changes, 2 comments.'
  );
  expect(asked).toHaveLength(3);
  expect(asked[2].messages[1].content).toContain(
    'Method\n  1. Farms were measured by hand. [defines: tape]\n  2. It rained.'
  );
  const threads = page.getByRole('list', { name: 'Comment threads' });
  await expect(threads).toContainText(
    'Flow: Say what the weather has to do with it.'
  );
  await expect(threads).toContainText(
    'Story: No later paragraph answers this.'
  );

  const reading = page.getByRole('region', { name: 'As the model reads it' });
  await reading.getByText('Reverse outline').click();
  await expect(reading.getByRole('heading', { level: 4 })).toHaveText([
    'Introduction',
    'Method',
  ]);
  await expect(reading.getByRole('listitem')).toHaveText([
    /Does fertiliser work\?/,
    /Farms were measured by hand\.\s*Defines tape/,
    /It rained\./,
  ]);
  await reading.getByRole('button', { name: 'It rained.' }).click();
  await expect(
    page.locator('latex-editor .selected-text').first()
  ).toBeVisible();
});
