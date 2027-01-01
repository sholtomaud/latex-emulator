import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Lock scrolling (ADR 0093): the editor, the page and the comments show the
 * same passage, whichever of them is scrolled.
 */

const SECTIONS = Array.from({ length: 24 }, (_, i) => i + 1);
// Tall on the page and short in the editor, then the reverse.
const TALL = Array.from({ length: 12 }, () => '\\[ \\frac{a}{b} \\]').join(
  '\n'
);
const LONG = '% a note to self\n'.repeat(40);
const SOURCE = `\\documentclass{article}
\\begin{document}
${SECTIONS.map(
  (n) => `\\section{Part ${n}}
${n === 3 ? TALL : n === 6 ? LONG : ''}
${'Energy flows through the system and is stored in it. '.repeat(12)}\\footnote{Note ${n}.}
`
).join('\n')}
\\end{document}
`;

const lock = (page: Page) =>
  page.getByRole('button', { name: 'Lock scrolling' });
const scrollY = (page: Page) =>
  page
    .frameLocator('latex-preview iframe')
    .locator('body')
    .evaluate(() => window.scrollY);

type Editor = {
  editor: {
    topOf(offset: number): number;
    scrollTop(): number;
    setScrollTop(y: number): void;
  };
};
const editorTop = (page: Page) =>
  page.evaluate(() =>
    (
      document.querySelector('latex-editor') as unknown as Editor
    ).editor.scrollTop()
  );
/** Scroll the editor to a section's line, as the wheel would. */
const editorTo = (page: Page, n: number) =>
  page.evaluate(
    (at) => {
      const { editor } = document.querySelector(
        'latex-editor'
      ) as unknown as Editor;
      editor.setScrollTop(editor.topOf(at));
    },
    SOURCE.indexOf(`\\section{Part ${n}}`)
  );
const heading = (page: Page, n: number) =>
  page
    .frameLocator('latex-preview iframe')
    .locator('h2', { hasText: new RegExp(`Part ${n}$`) });
/** How far a section's heading is below the top of the page's pane. */
const headingTop = (page: Page, n: number) =>
  heading(page, n).evaluate((h) => h.getBoundingClientRect().top);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await expect(heading(page, 24)).toBeAttached();
  await editorTo(page, 1);
});

test('the page follows the editor to a section, and the editor the page; then both stay put', async ({
  page,
}) => {
  await lock(page).click();
  await expect(lock(page)).toHaveAttribute('aria-pressed', 'true');
  for (const n of [4, 7, 2]) {
    await editorTo(page, n);
    await expect.poll(() => headingTop(page, n)).toBeLessThan(20);
    expect(await headingTop(page, n)).toBeGreaterThan(-20);
  }

  // The ends are reached together.
  await editorTo(page, 24);
  await expect(heading(page, 24)).toBeInViewport();

  await heading(page, 8).evaluate((h) => h.scrollIntoView());
  await expect
    .poll(async () =>
      page.evaluate((at) => {
        const { editor } = document.querySelector(
          'latex-editor'
        ) as unknown as Editor;
        return Math.abs(editor.topOf(at) - editor.scrollTop());
      }, SOURCE.indexOf('\\section{Part 8}'))
    )
    .toBeLessThan(25);

  // Neither pushes the other on.
  const now = [await editorTop(page), await scrollY(page)];
  await page.waitForTimeout(400);
  expect([await editorTop(page), await scrollY(page)]).toEqual(now);
});

test('unlocked, each scrolls by itself; the choice is there after a reload', async ({
  page,
}) => {
  const before = await scrollY(page);
  await editorTo(page, 7);
  await page.waitForTimeout(300);
  expect(await scrollY(page)).toBe(before);
  // Locking brings the page to where the editor is.
  await lock(page).click();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(before + 100);
  await page.reload();
  await editorReady(page);
  await expect(lock(page)).toHaveAttribute('aria-pressed', 'true');
  await editorTo(page, 4);
  await expect.poll(() => headingTop(page, 4)).toBeLessThan(20);
  await lock(page).click();
  await expect(lock(page)).toHaveAttribute('aria-pressed', 'false');
});

test('the Comments view brings the comments on the passage in view', async ({
  page,
}) => {
  await lock(page).click();
  const panel = page.locator('comments-panel');
  for (const n of SECTIONS.slice(0, 9)) {
    // On the section's line, by the keyboard.
    await editorInput(page).focus();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.evaluate(
      (at) =>
        (
          document.querySelector('latex-editor') as unknown as {
            editor: { reveal(r: { start: number; end: number }): void };
          }
        ).editor.reveal({ start: at, end: at + 8 }),
      SOURCE.indexOf(`\\section{Part ${n}}`)
    );
    await page.keyboard.press('ControlOrMeta+Alt+m');
    if (n === 1) await openView(page, 'Comments');
    const draft = panel.getByRole('textbox', { name: 'Comment', exact: true });
    await draft.fill(`About part ${n}`);
    await draft.press('ControlOrMeta+Enter');
    await expect(panel.locator('.comment-thread')).toHaveCount(n);
  }
  await editorInput(page).focus();
  await editorTo(page, 1);
  await expect(
    panel.getByText('About part 1', { exact: true })
  ).toBeInViewport();
  await editorTo(page, 9);
  await expect(
    panel.getByText('About part 9', { exact: true })
  ).toBeInViewport();
  await editorTo(page, 2);
  await expect(
    panel.getByText('About part 2', { exact: true })
  ).toBeInViewport();
});
