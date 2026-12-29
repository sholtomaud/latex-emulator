import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { letModelRead, mockModel } from '../support/model.ts';
import { openView } from '../support/views.ts';

/**
 * The claim checker (ADR 0063): each paragraph's claims are listed with what
 * they rest on, and the abstract is compared with the rest. The model is
 * mocked.
 */

const ABSTRACT = 'We prove that fertiliser makes every one of the farms grow.';
const RESULT =
  'Farms with more fertiliser grew by a tenth in our sample of many farms.';
const FACT =
  'Farmers everywhere have used less fertiliser since the war ended.';
const SOURCE = `\\documentclass{article}
\\begin{document}
\\begin{abstract}
${ABSTRACT}
\\end{abstract}

\\section{Results}
${RESULT}

${FACT}
\\end{document}
`;

const only = async (page: Page, name: string) => {
  const list = page.locator('quality-panel .check-choice');
  await list.locator('summary').click();
  for (const box of await list.getByRole('checkbox').all()) await box.uncheck();
  await list.getByRole('checkbox', { name }).check();
};

test('claims are listed with their support, and the abstract is held to the body', async ({
  page,
}) => {
  const asked = await mockModel(page, ({ messages }) => {
    const text = messages[1].content;
    if (text.includes('<claims>'))
      return {
        claims: [{ quote: ABSTRACT, kind: 'result', support: 'none' }],
        findings: [
          {
            quote: 'prove that fertiliser makes',
            problem: 'The results show a link in a sample, not a cause.',
            replacement: 'find that fertiliser helps',
          },
        ],
      };
    return text.includes(FACT)
      ? {
          claims: [{ quote: FACT, kind: 'background', support: 'cited' }],
          findings: [{ quote: FACT, problem: 'This needs a source.' }],
        }
      : {
          claims: [{ quote: RESULT, kind: 'result', support: 'shown' }],
          findings: [],
        };
  });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await letModelRead(page);
  await openView(page, 'Comments');
  const panel = page.getByRole('region', { name: 'Readiness' });
  const reading = page.getByRole('region', { name: 'As the model reads it' });
  await expect(reading).toBeHidden();
  await only(page, 'Claims');
  await panel.getByRole('button', { name: 'Check the writing' }).click();
  await expect(panel).toContainText(
    'Checked 3 passages: 1 suggested change, 1 comment.'
  );
  // The abstract was sent last, with what the results claim.
  expect(asked).toHaveLength(3);
  expect(asked[2].messages[1].content).toContain(
    `- [Results; result; shown] ${RESULT}`
  );

  await expect(reading.locator('summary')).toHaveText(
    'Claims: 3, 2 with no support'
  );
  await reading.locator('summary').click();
  const items = reading.getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('find that fertiliser helps');
  await expect(items.nth(1)).toContainText('Your result, shown in the paper');
  // The model said “cited”, but the paragraph cites nothing.
  await expect(items.nth(2)).toContainText(
    'Background fact, nothing supports it'
  );
  await reading
    .getByRole('checkbox', { name: 'Only claims with no support' })
    .check();
  await expect(items).toHaveCount(2);
  await items.nth(1).getByRole('button').click();
  await expect(
    page.locator('latex-editor .selected-text').first()
  ).toBeVisible();

  // Both are remembered for this browser and document, once saved.
  await page.waitForTimeout(900);
  await page.reload();
  await editorReady(page);
  await expect(reading.locator('summary')).toHaveText(
    'Claims: 3, 2 with no support'
  );
  await page.locator('quality-panel .check-choice summary').click();
  await expect(
    page.getByRole('checkbox', { name: 'Clarity' })
  ).not.toBeChecked();
});
