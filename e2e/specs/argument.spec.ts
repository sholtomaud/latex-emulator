import { test, expect } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { checkOnly, letModelRead, mockModel } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * The argument checker (ADR 0063): the steps of each section's reasoning,
 * with what they take for granted. The model is mocked.
 */

const GROW = 'Fertiliser makes every farm in the valley grow faster.';
const LARGE = 'The farms that use fertiliser are larger than the others.';
const SOURCE = `\\documentclass{article}
\\begin{document}
\\section{Results}
${LARGE} ${GROW}
\\end{document}
`;

test('the steps of the argument are listed, a circle is marked, and gaps are comments', async ({
  page,
}) => {
  await mockModel(page, () => ({
    steps: [
      { conclusion: GROW, premises: [LARGE], assumes: ['Size shows growth.'] },
      { conclusion: LARGE, premises: [GROW], assumes: [] },
    ],
    findings: [
      { quote: GROW, problem: 'Large farms may simply buy more fertiliser.' },
    ],
  }));
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await letModelRead(page);
  await openView(page, 'Comments');
  await checkOnly(page, 'Argument');
  const panel = page.getByRole('region', { name: 'Readiness' });
  await panel.getByRole('button', { name: 'Check the writing' }).click();
  await expect(panel).toContainText(
    'Checked 1 passage: 0 suggested changes, 1 comment.'
  );
  await expect(
    page.getByRole('list', { name: 'Comment threads' })
  ).toContainText('Argument: Large farms may simply buy more fertiliser.');

  const reading = page.getByRole('region', { name: 'As the model reads it' });
  await reading.getByText('Argument: 2 conclusions, 2 circular').click();
  const items = reading.getByRole('listitem');
  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toContainText(GROW);
  await expect(items.nth(1)).toContainText(`Because: ${LARGE}`);
  await expect(items.nth(1)).toContainText(
    'Takes for granted: Size shows growth.'
  );
});
