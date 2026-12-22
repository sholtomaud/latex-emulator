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
});
