import { test as base, expect } from '@playwright/test';
import type { LaunchOptions, Page } from '@playwright/test';
import { zip } from '../../src/util/zip.ts';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { letAssistantRead } from '../support/assistant.ts';

/**
 * Extensions (ADR 0069): added from a file, running in a frame that can
 * reach nothing, and doing only what the author agreed to.
 */

// The headless shell leaves out site isolation, which Chrome on a computer
// has: it gives the extension's frame a process of its own.
const test = base.extend<object, { launchOptions: LaunchOptions }>({
  launchOptions: [
    ({ launchOptions }, use) =>
      use({ ...launchOptions, args: ['--site-per-process'] }),
    { scope: 'worker' },
  ],
});

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nThis is very good, very.\n\\end{document}\n';

const MANIFEST = {
  id: 'very',
  name: 'Very',
  version: '1.0.0',
  api: '1.0',
  publisher: 'A test',
  description: 'Finds a weak word.',
  permissions: { document: 'propose' },
  checkers: [{ id: 'very', title: 'Weak words' }],
  commands: [
    { id: 'cut', title: 'Cut them', about: 'Suggest leaving them out' },
  ],
  views: [{ id: 'count', title: 'Weak words', element: 'very-count' }],
  tools: [{ name: 'count', description: 'Count the weak words.' }],
};

const CODE = `
const places = (text) => [...text.matchAll(/very ?/g)];
latexEmulator.register({
  checkers: {
    very: ({ prose }) =>
      prose.flatMap((p) =>
        places(p.text).map((m) => ({
          start: p.start + m.index,
          end: p.start + m.index + 4,
          message: 'A weak word.',
        }))
      ),
  },
  commands: {
    cut: ({ source }) => ({
      message: 'Suggested.',
      edits: places(source).map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        text: '',
      })),
    }),
  },
  tools: { count: async () => (await latexEmulator.call('get_source')).split('very').length - 1 },
});
customElements.define('very-count', class extends HTMLElement {
  connectedCallback() {
    this.stop = latexEmulator.onDocument((d) => {
      this.textContent = d ? places(d.source).length + ' weak words' : 'Nothing open';
    });
  }
});
`;

async function add(page: Page, manifest: object, code: string) {
  await openView(page, 'Extensions');
  await panel(page)
    .getByLabel('Extension file')
    .setInputFiles({
      name: 'extension.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        await zip([
          {
            path: 'manifest.json',
            bytes: new TextEncoder().encode(JSON.stringify(manifest)),
          },
          { path: 'main.js', bytes: new TextEncoder().encode(code) },
        ])
      ),
    });
}
const panel = (page: Page) => page.getByRole('region', { name: 'Extensions' });
const agree = (page: Page) =>
  panel(page).getByRole('button', { name: /^(Add|Replace)$/ });
const status = (page: Page) => panel(page).getByRole('status');
const weak = (page: Page) => page.locator('latex-editor .squiggly-warning');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
});

test('an extension is added once agreed to, checks the text, and stays after a reload', async ({
  page,
}) => {
  await add(page, MANIFEST, CODE);
  const form = panel(page).getByRole('form', { name: 'Add this extension?' });
  await expect(form).toContainText('Add Very 1.0.0?');
  await expect(form).toContainText('suggest changes to it that wait for you');
  await expect(weak(page)).toHaveCount(0);
  await agree(page).click();
  await expect(status(page)).toHaveText('Added Very 1.0.0.');
  await expect(weak(page)).toHaveCount(2);

  await page.reload();
  await editorReady(page);
  await expect(weak(page)).toHaveCount(2);
  await openView(page, 'Extensions');
  await panel(page).getByRole('checkbox', { name: 'Very' }).uncheck();
  await expect(weak(page)).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Remove Very' }).click();
  await expect(panel(page)).not.toContainText('Finds a weak word');
});

test('its command suggests changes that wait for the author', async ({
  page,
}) => {
  await add(page, MANIFEST, CODE);
  await agree(page).click();
  await panel(page).getByRole('button', { name: 'Cut them' }).click();
  await expect(status(page)).toHaveText('Suggested.');
  await openView(page, 'Comments');
  await expect(page.locator('comments-panel change-card')).toHaveCount(2);
  await expect(
    page.locator('comments-panel change-card').first()
  ).toContainText('Very');
  await page.getByRole('button', { name: 'Reject all' }).first().click();
  await expect(page.locator('comments-panel change-card')).toHaveCount(0);
});

test('its view is a tab of the side bar and follows the text', async ({
  page,
}) => {
  await add(page, MANIFEST, CODE);
  await agree(page).click();
  const tab = page.getByRole('tab', { name: 'Weak words' });
  await tab.click();
  const view = page
    .frameLocator('extension-views iframe')
    .locator('very-count');
  await expect(view).toHaveText('2 weak words');
  await setSource(page, SOURCE.replace('very.', 'really.'));
  await expect(view).toHaveText('1 weak words');
  await tab.click();
  await expect(page.locator('extension-views iframe')).toHaveCount(0);
});

test('its code reaches nothing but what it was given', async ({ page }) => {
  const outside: string[] = [];
  // What the policy blocks is still announced as a request, but gets no answer.
  page.on('response', (r) => {
    if (/leak/.test(r.url())) outside.push(r.url());
  });
  const TRIES = `
    const out = {};
    const attempt = async (name, f) => {
      try { out[name] = (await f()) ?? 'done'; } catch (e) { out[name] = 'refused'; }
    };
    const inner = (html) => new Promise((resolve) => {
      addEventListener('message', (e) => resolve(e.data), { once: true });
      const f = document.createElement('iframe');
      f.srcdoc = html;
      document.body.append(f);
      setTimeout(() => resolve(Promise.reject()), 1000);
    });
    const picture = (src) => new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = resolve; i.onerror = reject; i.src = src;
    });
    latexEmulator.register({ commands: { cut: async () => {
      await attempt('fetch', () => fetch(new URL('/leak-fetch', '${new URL(page.url()).origin}')));
      await attempt('picture', () => picture('${new URL(page.url()).origin}/leak-picture'));
      await attempt('storage', () => localStorage.length);
      await attempt('database', () => indexedDB.open('x'));
      await attempt('page', () => parent.document.title);
      await attempt('eval', () => new Function('return 1')());
      await attempt('webrtc', () => new RTCPeerConnection());
      await attempt('worker', () => new Promise((resolve, reject) => {
        const w = new Worker('data:text/javascript,postMessage(1)');
        w.onmessage = resolve;
        w.onerror = reject;
      }));
      await attempt('inner frame', () => inner('<script>parent.postMessage("ran", "*")<' + '/script>'));
      await attempt('window', () => { if (!open('/leak-window')) throw 0; });
      await attempt('edit', () => latexEmulator.call('apply_edit', { quote: 'good', replacement: 'bad', intent: 'x' }));
      await attempt('doi', () => latexEmulator.call('verify_doi', { doi: '10.1/leak' }));
      await attempt('read', () => latexEmulator.call('get_source').then(() => 'read'));
      return JSON.stringify(out);
    } } });`;
  await add(
    page,
    {
      ...MANIFEST,
      permissions: { document: 'read' },
      checkers: [],
      views: [],
      tools: [],
    },
    TRIES
  );
  await agree(page).click();
  await panel(page).getByRole('button', { name: 'Cut them' }).click();
  await expect(status(page)).toContainText('"read":"read"');
  const { read, ...rest } = JSON.parse(await status(page).innerText());
  expect(read).toBe('read');
  expect(Object.entries(rest).filter(([, r]) => r !== 'refused')).toEqual([]);
  expect(Object.keys(rest)).toHaveLength(12);
  expect(outside).toEqual([]);
});

test('one that fails, wanders off or never answers is stopped; the app goes on', async ({
  page,
}) => {
  const only = { ...MANIFEST, checkers: [], views: [], tools: [] };
  await add(page, only, 'nonsense(');
  await agree(page).click();
  await panel(page).getByRole('button', { name: 'Cut them' }).click();
  await expect(panel(page)).toContainText('Stopped: ');
  await expect(
    panel(page).getByRole('button', { name: 'Start again' })
  ).toBeVisible();

  await add(
    page,
    { ...only, version: '1.0.1' },
    'latexEmulator.register({ commands: { cut: () => { location = "about:blank"; return new Promise(() => {}); } } })'
  );
  await agree(page).click();
  await panel(page).getByRole('button', { name: 'Cut them' }).click();
  await expect(panel(page)).toContainText('tried to open another page');

  // A checker that loops for ever: typing still works, then it is stopped.
  await add(
    page,
    { ...MANIFEST, version: '1.0.2' },
    'latexEmulator.register({ checkers: { very: () => { for (;;); } } })'
  );
  await agree(page).click();
  await expect(page.locator('body > iframe')).toHaveCount(1);
  await setSource(page, SOURCE.replace('good', 'bad'));
  await expect(
    page.frameLocator('latex-preview iframe').locator('.latex-page')
  ).toContainText('very bad');
  await expect(panel(page)).toContainText('didn’t answer within 10 s', {
    timeout: 20_000,
  });
  await expect(page.locator('body > iframe')).toHaveCount(0);
});

test('its tools reach the model only where the assistant may read', async ({
  page,
}) => {
  const asked: { messages: { content: string }[]; tools?: unknown[] }[] = [];
  const event = (delta: object) =>
    `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;
  await page.route('http://localhost:8080/v1/**', async (route) => {
    asked.push(route.request().postDataJSON());
    const wants = JSON.stringify(asked.at(-1)!.tools ?? '').includes(
      'x_very_count'
    );
    const answered = asked.at(-1)!.messages.at(-1)!.content === '2';
    await route.fulfill({
      headers: {
        'content-type': 'text/event-stream',
        'access-control-allow-origin': '*',
      },
      body:
        wants && !answered
          ? event({
              tool_calls: [
                {
                  index: 0,
                  id: 'c1',
                  function: { name: 'x_very_count', arguments: '{}' },
                },
              ],
            })
          : event({ content: answered ? 'There are two.' : 'I can’t count.' }),
    });
  });
  await add(page, MANIFEST, CODE);
  await agree(page).click();
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  const chat = page.getByRole('complementary', { name: 'Assistant' });
  const ask = async () => {
    await chat.getByLabel('Message the assistant').fill('How many weak words?');
    await chat.getByRole('button', { name: 'Send' }).click();
  };
  await ask();
  await expect(chat).toContainText('I can’t count.');
  await letAssistantRead(page);
  await ask();
  await expect(chat).toContainText('There are two.');
});

test('its command is in the command list, and says what it did', async ({
  page,
}) => {
  await add(page, MANIFEST, CODE);
  await agree(page).click();
  await expect(weak(page).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+p');
  await page.getByRole('combobox', { name: 'Find a command' }).fill('cut them');
  await page.keyboard.press('Enter');
  await expect(page.locator('command-list .commands-said')).toHaveText(
    'Suggested.'
  );
});

test('a pack that ships as an extension goes when it is switched off', async ({
  page,
}) => {
  const offered = async () => {
    await page.getByRole('button', { name: 'Download', exact: true }).click();
    await page.getByRole('menuitem', { name: /arXiv package/ }).click();
    const names = await page
      .getByLabel('Submit to')
      .locator('option')
      .allInnerTexts();
    await page.keyboard.press('Escape');
    return names;
  };
  expect(await offered()).toContain('TMLR');
  await openView(page, 'Extensions');
  await panel(page)
    .getByRole('checkbox', { name: 'TMLR submissions' })
    .uncheck();
  expect(await offered()).not.toContain('TMLR');
});
