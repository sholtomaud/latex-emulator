import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The embeddable components (ADR 0032) in a bare host page: no app shell,
 * no app stores, no Tailwind. The host sets the files, hears edits and
 * prints, as the studio's Write pane does.
 */
const preview = (page: Page) =>
  page.frameLocator('latex-document iframe').locator('.latex-page');

const editorText = (page: Page) =>
  page.evaluate(
    () =>
      (
        document.querySelector('latex-source-editor') as unknown as {
          value: string;
        }
      ).value
  );

async function paste(page: Page, text: string) {
  const input = page.getByRole('textbox', { name: 'LaTeX source' });
  await expect(
    page.locator('latex-source-editor .monaco-editor')
  ).toBeVisible();
  await input.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await input.evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      })
    );
  }, text);
  await expect.poll(() => editorText(page)).toBe(text);
}

test.describe('embedded components', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('embed.html');
  });

  test('the host page loads them with no errors and no app styles', async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) problems.push(`${res.status()}: ${res.url()}`);
    });
    await page.reload();
    await expect(preview(page).locator('header.maketitle .title')).toHaveText(
      'Embedded'
    );
    await expect(page.locator('app-shell')).toHaveCount(0);
    // No Tailwind or app chrome: the only stylesheet the page links is
    // Monaco's own (the components' styles are inline).
    const sheets = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]'),
      ].map((l) => l.href)
    );
    expect(sheets.filter((href) => !/\/monaco-[^/]*\.css$/.test(href))).toEqual(
      []
    );
    expect(
      await page
        .frameLocator('latex-document iframe')
        .locator(':root')
        .evaluate((el) => el.ownerDocument.compatMode)
    ).toBe('CSS1Compat');
    expect(problems).toEqual([]);
  });

  test('an edit in the editor reaches the host and the preview', async ({
    page,
  }) => {
    await paste(
      page,
      '\\documentclass{article}\n\\begin{document}\nChanged in the editor.\n\\end{document}\n'
    );
    await expect(preview(page)).toHaveText('Changed in the editor.');
    await expect(page.locator('#saved')).toContainText(
      'Changed in the editor.'
    );
  });

  test('the host sets the source and the bibliography', async ({ page }) => {
    await page.evaluate(() => {
      const doc = document.querySelector('latex-document') as unknown as {
        source: string;
        bibFiles: Record<string, string>;
      };
      doc.bibFiles = {
        refs: '@article{odum1971,author={Odum, H. T.},title={Environment, Power and Society},journal={Wiley},year={1971}}',
      };
      doc.source =
        '\\documentclass{article}\n\\begin{document}\nAs \\cite{odum1971} wrote.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n';
    });
    await expect(preview(page)).toContainText('As [1] wrote.');
    await expect(preview(page)).toContainText('Environment, power and society');
  });

  test('the host sets the images that \\includegraphics names', async ({
    page,
  }) => {
    await page.evaluate(async () => {
      // A 1×1 PNG.
      const png = Uint8Array.from(
        atob(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
        ),
        (c) => c.charCodeAt(0)
      );
      const doc = document.querySelector('latex-document') as unknown as {
        source: string;
        images: Record<string, Blob>;
      };
      doc.images = {
        'run-1-levels.png': new Blob([png], { type: 'image/png' }),
      };
      doc.source =
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{run-1-levels}\n\\end{document}\n';
    });
    await expect(preview(page).locator('img')).toHaveAttribute('src', /^blob:/);
  });

  test('the editor marks syntax problems from its language worker', async ({
    page,
  }) => {
    await paste(
      page,
      '\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\end{document}\n'
    );
    await expect(
      page.locator('latex-source-editor .squiggly-error').first()
    ).toBeVisible();
  });

  test('print() prints only the document, named after its title', async ({
    page,
  }) => {
    await expect(preview(page).locator('header.maketitle')).toBeVisible();
    const title = await page.evaluate(async () => {
      const frame = document.querySelector<HTMLIFrameElement>(
        'latex-document iframe'
      )!;
      let printed = '';
      frame.contentWindow!.print = () => {
        printed = frame.contentDocument!.title;
      };
      await (
        document.querySelector('latex-document') as unknown as {
          print(): Promise<void>;
        }
      ).print();
      return printed;
    });
    expect(title).toBe('Embedded');
  });

  test('print() right after setting images waits for them', async ({
    page,
  }) => {
    await expect(preview(page).locator('header.maketitle')).toBeVisible();
    const printed = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      const png = await new Promise<Blob | null>((r) => canvas.toBlob(r));
      const frame = document.querySelector<HTMLIFrameElement>(
        'latex-document iframe'
      )!;
      let count = -1;
      frame.contentWindow!.print = () => {
        count = frame.contentDocument!.images.length;
      };
      const doc = document.querySelector('latex-document') as unknown as {
        source: string;
        images: Record<string, Blob>;
        print(): Promise<void>;
      };
      doc.images = { 'a.png': png! };
      doc.source =
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{a}\n\\end{document}\n';
      await doc.print();
      return count;
    });
    expect(printed).toBe(1);
  });

  test('both components keep working after being moved or taken out and put back', async ({
    page,
  }) => {
    await expect(preview(page)).toContainText('Written in a host page.');
    await expect(
      page.locator('latex-source-editor .monaco-editor')
    ).toBeVisible();
    for (const pause of [0, 200]) {
      await page.evaluate(async (pause) => {
        const parts = [
          ...document.querySelectorAll('latex-source-editor, latex-document'),
        ];
        const pane = document.createElement('div');
        pane.style.display = 'contents';
        if (pause) {
          parts.forEach((el) => el.remove());
          await new Promise((r) => setTimeout(r, pause));
        }
        pane.append(...parts);
        document.body.prepend(pane);
      }, pause);
      await expect(preview(page)).toContainText('Written in a host page.');
      await expect(
        page.locator('latex-source-editor .monaco-editor')
      ).toHaveCount(1);
      expect(await editorText(page)).toContain('Written in a host page.');
    }
    // Edits still reach the preview, and the language worker still answers.
    await paste(
      page,
      '\\documentclass{article}\n\\begin{document}\nMoved.\n\\begin{itemize}\n\\end{document}\n'
    );
    await expect(preview(page)).toContainText('Moved.');
    await expect(
      page.locator('latex-source-editor .squiggly-error').first()
    ).toBeVisible();
  });

  test('an editor taken out of the page stops its language worker', async ({
    page,
  }) => {
    await expect(
      page.locator('latex-source-editor .monaco-editor')
    ).toBeVisible();
    const language = () =>
      page.workers().filter((w) => w.url().includes('language.worker')).length;
    await expect.poll(language).toBe(1);
    await page.evaluate(() =>
      document.querySelector('latex-source-editor')!.remove()
    );
    await expect.poll(language).toBe(0);
  });

  test("the editor's menu has no comment or assistant actions", async ({
    page,
  }) => {
    await expect(
      page.locator('latex-source-editor .monaco-editor')
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'LaTeX source' }).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page
      .locator('latex-source-editor .view-line')
      .first()
      .click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: /Comment|Assistant/ })
    ).toHaveCount(0);
  });
});
