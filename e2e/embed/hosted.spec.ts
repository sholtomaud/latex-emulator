import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import fs from 'node:fs';
import { zip } from '../../src/util/zip.ts';
import { unzip } from '../support/unzip.ts';
import type { LatexApp, LatexPaper, LatexTheme } from '../../src/embed/api.ts';

/**
 * The whole app inside another app that keeps the document (#288, #289,
 * ADR 0101), on the build made for hosts: what the host gives is shown,
 * every change comes back, and the app itself keeps nothing.
 */
const SOURCE = `\\documentclass{article}
\\usepackage{graphicx}
\\begin{document}
The cistern fills.
\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`;
const PAPER: LatexPaper = {
  id: 'model-1',
  name: 'Toilet cistern',
  source: SOURCE,
  bibFiles: {
    refs: '@book{odum, author={Odum, Howard}, title={Accounting}, year={1996}}',
  },
  workspace: null,
  images: {},
};
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

type Host = Window & { app: Promise<LatexApp>; heard: [string, unknown][] };

const app = (page: Page) => page.frameLocator('iframe[title="Paper"]');
const editor = (page: Page) => app(page).locator('latex-editor .monaco-editor');
const preview = (page: Page) =>
  app(page)
    .frameLocator('latex-preview iframe[title="Document preview"]')
    .locator('.latex-page');

/** Call the app as the host page does. Image files travel as they are. */
const call = <K extends 'getSource' | 'setSource' | 'insert'>(
  page: Page,
  method: K,
  ...args: Parameters<LatexApp[K]>
) =>
  page.evaluate(
    async ([method, args]) =>
      (
        (await (window as unknown as Host).app) as unknown as Record<
          string,
          (...a: unknown[]) => unknown
        >
      )[method](...args),
    [method, args] as [string, unknown[]]
  );

async function open(page: Page, paper: LatexPaper | 'kept' = PAPER) {
  await page.goto('/hosted');
  await page.evaluate(
    async (paper) => {
      const w = window as unknown as Host & { kept(): Promise<LatexPaper> };
      const app = await w.app;
      // No images here: a Blob can't be sent to the page by the test.
      await app.open(
        paper === 'kept' ? await w.kept() : { ...paper, images: {} }
      );
    },
    paper === 'kept' ? paper : { ...paper, images: null }
  );
  await expect(editor(page)).toBeVisible({ timeout: 30_000 });
}

async function view(page: Page, name: string) {
  const tab = app(page).getByRole('tab', { name: new RegExp(`^${name}\\b`) });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

/** What the host now has: as JSON, its images by their sizes. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const p = await (await (window as unknown as Host).app).flush();
    const images = Object.entries(p.images).map(([k, b]) => [k, b.size]);
    return { ...p, images: Object.fromEntries(images) };
  });

const themed = (page: Page, theme: LatexTheme) =>
  page.evaluate(
    async (theme) => (await (window as unknown as Host).app).setTheme(theme),
    theme
  );

test('it takes the host’s look, over the system’s, and keeps it', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 977, height: 700 });
  await open(page);
  const toolbar = app(page).locator('.toolbar');
  const color = (l: Locator) =>
    l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const lightScreen = 'rgb(248, 250, 252)';
  expect(await color(toolbar)).toBe(lightScreen);

  await themed(page, {
    scheme: 'dark',
    colors: {
      background: '#1a1a19',
      surface: 'rgb(34 34 33)',
      border: '#33332f',
      text: '#f0efec',
    },
    fontFamily: 'Georgia, serif',
  });
  const dark = async () => {
    await expect.poll(() => color(toolbar)).toBe('rgb(34, 34, 33)');
    await expect(toolbar).toHaveCSS('font-family', 'Georgia, serif');
    const text = app(page).locator('.monaco-editor-background').first();
    await expect.poll(() => color(text)).toBe('rgb(26, 26, 25)');
    await expect(editor(page)).toHaveClass(/vs-dark/);
  };
  await dark();
  // The paper is white, on the host's colour.
  await expect(preview(page)).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)'
  );
  await expect(
    app(page)
      .frameLocator('latex-preview iframe[title="Document preview"]')
      .locator('html')
  ).toHaveCSS('background-color', 'rgb(51, 51, 47)');

  // What isn't a theme changes nothing.
  await expect(
    themed(page, { scheme: 'dark', colors: { text: 'url(x)' } })
  ).rejects.toThrow(/text is not a colour/);
  await dark();

  // There from the start the next time, before the host says.
  await page.goto('/hosted');
  await expect.poll(() => color(toolbar)).toBe('rgb(34, 34, 33)');
  await themed(page, { scheme: 'light' });
  await expect.poll(() => color(toolbar)).toBe(lightScreen);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await color(toolbar)).toBe(lightScreen);
});

test('at a laptop’s width the LaTeX and the page can be read, whatever is open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 977, height: 700 });
  await open(page);
  // Lower than the app's own, and without the links to this project.
  expect(
    (await app(page).locator('.toolbar').boundingBox())!.height
  ).toBeLessThan(40);
  await expect(
    app(page).getByRole('link', { name: 'Documentation' })
  ).toBeHidden();
  const width = async (selector: string) =>
    (await app(page).locator(selector).boundingBox())!.width;
  const zoom = async () =>
    parseInt(
      /\((\d+)%\)/.exec(
        (await app(page)
          .getByLabel('Zoom level')
          .locator('option:checked')
          .textContent())!
      )![1]
    );
  await expect.poll(zoom).toBeGreaterThan(85);

  await app(page).getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(app(page).locator('document-explorer')).toBeVisible();
  await app(page).getByRole('button', { name: 'Chat', exact: true }).click();
  // Chat has a column, in the place of the plan.
  await expect(app(page).locator('assistant-panel')).toBeVisible();
  await expect(app(page).locator('document-explorer')).toBeHidden();
  const left = (await app(page).locator('.pane-editor').boundingBox())!;
  const chat = (await app(page).locator('assistant-panel').boundingBox())!;
  expect(left.width).toBeGreaterThanOrEqual(320);
  expect(await width('.pane-preview')).toBeGreaterThanOrEqual(320);
  expect(chat.x).toBeGreaterThan(left.x + left.width);
});

test('the page opens in its own window, in the host’s look', async ({
  page,
}) => {
  await open(page);
  await themed(page, { scheme: 'dark', colors: { surface: '#222221' } });
  const opened = page.waitForEvent('popup');
  await app(page)
    .getByRole('button', { name: 'Open the preview in its own window' })
    .click();
  const popup = await opened;
  const sheet = popup
    .frameLocator('latex-preview iframe')
    .locator('.latex-page');
  await expect(sheet).toContainText('The cistern fills.');
  const bar = popup.locator('.zoom-bar');
  await expect(bar).toHaveCSS('background-color', 'rgb(34, 34, 33)');
  await expect(popup.locator('body')).toHaveCSS('margin', '0px');
  // The author hasn't used the editor yet: this goes at the end.
  await call(page, 'insert', 'At last.');
  expect(await call(page, 'getSource')).toMatch(
    /\{refs\}\nAt last\.\n\\end\{document\}/
  );
  await expect(sheet).toContainText('At last.');
  await themed(page, { scheme: 'light', colors: { surface: '#fcfcfb' } });
  await expect(bar).toHaveCSS('background-color', 'rgb(252, 252, 251)');
  await call(page, 'setSource', SOURCE.replace('fills', 'empties'));
  await expect(sheet).toContainText('The cistern empties.');
  // The host takes the app away: its window goes too.
  const closed = popup.waitForEvent('close');
  await page.evaluate(() => document.querySelector('iframe')!.remove());
  await closed;
});

test('the whole app shows the host’s paper, and every edit comes back', async ({
  page,
}) => {
  const problems: string[] = [];
  const outside: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('request', (r) => {
    const { hostname, protocol } = new URL(r.url());
    if (/^https?:$/.test(protocol) && hostname !== 'localhost')
      outside.push(r.url());
  });
  await open(page);
  await expect(preview(page)).toContainText('The cistern fills.');
  await expect(app(page).getByText('Toilet cistern').first()).toBeVisible();
  // All of the app, but for where documents are stored.
  const tabs = app(page).getByRole('tab');
  await expect(tabs.filter({ visible: true })).toHaveCount(9);
  await expect(app(page).getByRole('tab', { name: /^Storage/ })).toBeHidden();

  await editor(page).locator('.view-line', { hasText: 'fills' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' It empties.');
  await expect(preview(page)).toContainText('The cistern fills. It empties.');
  const edited = SOURCE.replace('fills.', 'fills. It empties.');
  expect(await call(page, 'getSource')).toBe(edited);
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as Host).heard.at(-1)?.[1])
    )
    .toBe(edited);

  // The host's undo. It isn't told of what it did itself.
  await page.evaluate(() => ((window as unknown as Host).heard = []));
  await call(page, 'setSource', SOURCE);
  await expect(preview(page)).not.toContainText('It empties.');
  const now = await kept(page);
  expect([now.source, now.workspace]).toEqual([SOURCE, null]);
  expect(await page.evaluate(() => (window as unknown as Host).heard)).toEqual(
    []
  );

  // What is stored here is the author's, under the host's name (#290): how
  // the panels are laid out, and places for chats, styles and extensions.
  const stored = await page.evaluate(async () => ({
    databases: (await indexedDB.databases())
      .map((d) => d.name)
      .filter(
        (name) =>
          !/^journal:latex-emulator-(assistant|shared-notes|styles|extensions|agents)$/.test(
            name!
          )
      ),
    others: Object.keys(localStorage).filter((k) => !k.startsWith('journal:')),
  }));
  expect(stored).toEqual({ databases: [], others: [] });
  expect(outside).toEqual([]);
  expect(problems).toEqual([]);
});

test('comments, versions, images and other documents go to the host, and come back', async ({
  page,
}) => {
  await open(page);
  // A comment on a word.
  await editor(page).getByText('cistern fills').dblclick();
  await page.keyboard.press('ControlOrMeta+Alt+m');
  const draft = app(page).getByRole('textbox', { name: 'Comment' }).first();
  await draft.fill('Which cistern?');
  await draft.press('ControlOrMeta+Enter');
  await view(page, 'Versions');
  await app(page).getByRole('button', { name: 'Save version' }).click();
  await expect(app(page).locator('.version-item')).toHaveCount(1);
  await view(page, 'Explorer');
  await app(page)
    .locator('image-panel input[type="file"]')
    .setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
  await expect(app(page).locator('image-panel')).toContainText('photo.png');
  await app(page).getByRole('button', { name: 'New document' }).click();
  await expect(app(page).locator('.doc-item')).toHaveCount(2);
  // The host's own paper can't be deleted from here; the other can.
  await expect(
    app(page).getByRole('button', { name: 'Delete Toilet cistern' })
  ).toBeHidden();
  await expect(
    app(page).getByRole('button', { name: 'Delete Untitled' })
  ).toBeVisible();

  const now = await kept(page);
  expect(now.source).toBe(SOURCE);
  expect(Object.values(now.images)).toEqual([PNG.length]);
  for (const part of ['Which cistern?', '"0.0.1"', 'photo.png', 'Untitled'])
    expect(now.workspace).toContain(part);
  // The host was told without asking.
  expect(
    await page.evaluate(
      () =>
        (window as unknown as Host).heard.filter(([t]) => t === 'latex-paper')
          .length
    )
  ).toBeGreaterThan(0);

  // Another visit, with what the host kept.
  const [sha] = Object.keys(now.images);
  await page.addInitScript(
    ([paper, sha, png]) => {
      (window as unknown as { kept: () => Promise<LatexPaper> }).kept =
        async () => ({
          ...(JSON.parse(paper) as LatexPaper),
          images: {
            [sha]: new Blob([
              Uint8Array.from(atob(png), (c) => c.charCodeAt(0)),
            ]),
          },
        });
    },
    [JSON.stringify(now), sha, PNG.toString('base64')] as const
  );
  await open(page, 'kept');
  await expect(app(page).locator('.doc-item')).toHaveCount(2);
  await expect(app(page).locator('.doc-item.active')).toContainText(
    'Toilet cistern'
  );
  await expect(app(page).locator('image-panel')).toContainText('photo.png');
  await view(page, 'Versions');
  await expect(app(page).locator('.version-item')).toHaveCount(1);
  await view(page, 'Comments');
  await expect(app(page).locator('comments-panel')).toContainText(
    'Which cistern?'
  );
  // Nothing was changed by opening it.
  expect((await kept(page)).workspace).toBe(now.workspace);
});

test('the host’s figures are drawn, offered, and in the downloads', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(async (svg) => {
    const app = await (window as unknown as Host).app;
    await app.setFigures({
      figures: [{ name: 'figures/diagram.svg', title: 'Model diagram' }],
      images: {
        'figures/diagram.svg': new Blob([svg], { type: 'image/svg+xml' }),
        'figures/unused.svg': new Blob([svg], { type: 'image/svg+xml' }),
      },
    });
  }, SVG);
  // Nobody has used the editor: before the document's end.
  await call(
    page,
    'insert',
    '\\begin{figure}\n\\includegraphics{figures/diagram}\n\\end{figure}'
  );
  expect(await call(page, 'getSource')).toMatch(
    /\\end\{figure\}\n\\end\{document\}\n$/
  );
  const drawn = preview(page).locator('img.graphic');
  await expect(drawn).toBeVisible();
  await drawn.dblclick();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as Host).heard.find(
          ([t]) => t === 'latex-figure-open'
        )
      )
    )
    .toEqual(['latex-figure-open', { name: 'figures/diagram.svg' }]);

  await app(page)
    .getByRole('button', { name: 'Download', exact: true })
    .click();
  const downloading = page.waitForEvent('download');
  await app(page)
    .getByRole('menuitem', { name: /project/i })
    .click();
  const files = unzip(
    fs.readFileSync((await (await downloading).path())!)
  ) as unknown as Map<string, Buffer> | Record<string, Buffer>;
  const names = files instanceof Map ? [...files.keys()] : Object.keys(files);
  expect(names.sort()).toEqual([
    'toilet-cistern/figures/diagram.png',
    'toilet-cistern/refs.bib',
    'toilet-cistern/toilet-cistern.tex',
  ]);

  // At the cursor, now that there is one; and offered while typing.
  await editor(page).locator('.view-line', { hasText: 'fills' }).click();
  await page.keyboard.press('End');
  await call(page, 'insert', ' Inserted.');
  expect(await call(page, 'getSource')).toContain('fills. Inserted.');
  await page.keyboard.type(' \\includegraphics{');
  await expect(
    app(page).locator('.suggest-widget .monaco-list-row').first()
  ).toContainText('figures/diagram');
});

test('what can’t be read is left with the host as it was', async ({ page }) => {
  await open(page, { ...PAPER, workspace: '{"format":"later"}' });
  await expect(app(page).locator('.app-notice')).toContainText(
    'left as they were'
  );
  await view(page, 'Versions');
  await app(page).getByRole('button', { name: 'Save version' }).click();
  await expect(app(page).locator('.version-item')).toHaveCount(1);
  expect((await kept(page)).workspace).toBe('{"format":"later"}');
});

test('chats, styles, extensions and what agents may do are there next time', async ({
  page,
}) => {
  const open = (id: string) =>
    page.evaluate(
      async (paper) =>
        (await (window as unknown as Host).app).open({ ...paper, images: {} }),
      { ...PAPER, id, images: null }
    );
  await page.route('http://localhost:8080/v1/**', (route) =>
    route.fulfill({
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'text/event-stream',
      },
      body: 'data: {"choices":[{"delta":{"content":"It empties."}}]}\n\ndata: [DONE]\n\n',
    })
  );
  // The test host's policy is on all it serves; the app's own allows a model.
  await page.route('**/vendor/app/index.html*', async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers['content-security-policy'];
    await route.fulfill({ response, headers });
  });
  // A browser with agents of its own (WebMCP), so that they are listed.
  await page.addInitScript(() =>
    Object.defineProperty(document, 'modelContext', {
      value: { registerTool: async () => {} },
    })
  );
  const chat = app(page).getByRole('complementary', { name: 'Chat' });
  const access = app(page)
    .getByRole('region', { name: 'Agents' })
    .getByLabel('Browser agent');
  const style = app(page).getByRole('combobox', { name: 'Style profile' });
  const extension = app(page).getByRole('checkbox', { name: 'Very' });

  await page.goto('/hosted');
  await open('model-1');
  await view(page, 'Assistant setup');
  await app(page)
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  await access.selectOption('propose');
  await view(page, 'Comments');
  const house = app(page).locator('style-panel');
  await house.locator('summary').click();
  await house.getByRole('button', { name: 'New style' }).click();
  const form = app(page).getByRole('form', { name: 'Style profile' });
  await form.getByLabel('Name').fill('Lab');
  await form.getByRole('button', { name: 'Save style' }).click();
  await expect(style).toHaveValue('Lab');
  await view(page, 'Extensions');
  const manifest = {
    id: 'very',
    name: 'Very',
    version: '1.0.0',
    api: '1.0',
    publisher: 'A test',
    description: 'Finds a weak word.',
    permissions: { document: 'none' },
    commands: [{ id: 'cut', title: 'Cut them', about: 'Leave them out' }],
  };
  const text = (s: string) => new TextEncoder().encode(s);
  await app(page)
    .getByLabel('Extension file')
    .setInputFiles({
      name: 'very.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        await zip([
          { path: 'manifest.json', bytes: text(JSON.stringify(manifest)) },
          {
            path: 'main.js',
            bytes: text(
              'latexEmulator.register({ commands: { cut: () => ({}) } });'
            ),
          },
        ])
      ),
    });
  await app(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(extension).toBeChecked();
  await app(page).getByRole('button', { name: 'Chat', exact: true }).click();
  await chat.getByLabel('Message the assistant').fill('What then?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat).toContainText('It empties.');

  // Another paper has none of this one's, and doesn't make it forgotten.
  await open('model-2');
  await expect(chat).not.toContainText('It empties.');
  await view(page, 'Assistant setup');
  await expect(access).toHaveValue('none');
  // Nor are they in what the host keeps, and may pass on.
  expect(JSON.stringify(await kept(page))).not.toContain('It empties.');

  await page.goto('/hosted');
  await open('model-1');
  await expect(chat).toContainText('What then?');
  await expect(chat).toContainText('It empties.');
  await view(page, 'Assistant setup');
  await expect(access).toHaveValue('propose');
  await view(page, 'Comments');
  await house.locator('summary').click();
  await expect(style).toHaveValue('Lab');
  await view(page, 'Extensions');
  await expect(extension).toBeChecked();
});
