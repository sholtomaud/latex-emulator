import { createHash } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import type { LaunchOptions, Page, Route } from '@playwright/test';
import { ENGINE_API, INDEX } from '../../src/dictation/model.ts';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Dictation (#242, ADR 0085), from turning it on to words in the text. The
 * files are small stand-ins and the worker is a fake that hears the same
 * words each time; the real ones are tested by `npm run test:dictation`.
 */

// Chromium's own fake microphone, which beeps.
const test = base.extend<object, { launchOptions: LaunchOptions }>({
  launchOptions: [
    ({ launchOptions }, use) =>
      use({
        ...launchOptions,
        args: [
          '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream',
        ],
      }),
    { scope: 'worker' },
  ],
});

// A service worker would fetch the files itself, past the stand-ins.
test.use({ serviceWorkers: 'block' });

const FILES = [
  { name: 'tinyasr.wasm', role: 'engine', size: 1000 },
  { name: 'tinyasr-relaxed.wasm', role: 'engine-relaxed', size: 1000 },
  { name: 'pauses.bin', role: 'pauses', size: 1000 },
  { name: 'english.bin', role: 'model', size: 2000 },
].map((f) => ({ ...f, body: Buffer.alloc(f.size, f.name) }));

const WORKER = `
let pieces = 0;
const say = (events) => postMessage({ type: 'heard', events });
onmessage = ({ data: m }) => {
  if (m.type === 'load')
    postMessage(m.files.model.length === 2000 ? { type: 'loaded' } : { type: 'failed', message: 'not the model' });
  else if (m.type === 'start') pieces = 0;
  else if (m.type === 'audio') {
    pieces++;
    if (pieces === 1) say([{ type: 'partial', open: [{ text: 'We' }], tail: [{ text: 'show' }] }]);
    if (pieces === 4) say([{ type: 'commit', words: [{ text: 'We' }, { text: 'keep' }, { text: '95%.' }] }]);
  } else {
    say([{ type: 'commit', words: [{ text: 'And' }, { text: 'more.' }] }]);
    postMessage({ type: 'stopped' });
  }
};`;

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nIt is.\n\\end{document}\n';

/** Serves the model; `english` answers for its largest file. */
async function serveModel(page: Page, english?: (r: Route) => Promise<void>) {
  await page.route('**/dictation/*', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1);
    if (name === INDEX)
      return route.fulfill({
        json: {
          api: ENGINE_API,
          files: FILES.map(({ name, role, size, body }) => ({
            name,
            role,
            bytes: size,
            sha256: createHash('sha256').update(body).digest('hex'),
          })),
        },
      });
    const file = FILES.find((f) => f.name === name);
    if (!file) return route.fallback();
    if (file.role === 'model' && english) return english(route);
    return route.fulfill({ body: file.body });
  });
  await page.route('**/*dictation.worker*', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: WORKER })
  );
}

const panel = (page: Page) => page.getByRole('region', { name: 'Extensions' });
const strip = (page: Page) => page.locator('.dictation-strip');
const microphone = (page: Page) =>
  page.getByRole('button', { name: 'Dictate', exact: true });
const source = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function turnOn(page: Page) {
  await openView(page, 'Extensions');
  await panel(page).getByRole('checkbox', { name: 'Dictation' }).check();
}

test('turning it on downloads the model, with the share done, once', async ({
  page,
}) => {
  let go = () => {};
  const waiting = new Promise<void>((resolve) => (go = resolve));
  let fetched = 0;
  await serveModel(page, async (route) => {
    fetched++;
    await waiting;
    await route.fulfill({ body: FILES[3].body });
  });
  await page.goto('/');
  await editorReady(page);
  await expect(microphone(page)).toBeHidden();
  await turnOn(page);
  // Two of the three files are here: 2000 of 4000 bytes.
  for (const place of [strip(page), panel(page)]) {
    await expect(
      place.getByRole('progressbar', { name: 'Speech model download' })
    ).toHaveAttribute('value', '50');
    await expect(place).toContainText('Downloading the speech model: 50%');
  }
  await expect(microphone(page)).toContainText('50%');
  go();
  await expect(panel(page)).toContainText('Ready.');
  await expect(strip(page)).toBeHidden();

  await page.reload();
  await editorReady(page);
  await expect(microphone(page)).toHaveAttribute('title', /Dictate at/);
  expect(fetched).toBe(1);
});

test('what is said is written at the cursor, and the last of it after stopping', async ({
  page,
}) => {
  await serveModel(page);
  await page.goto('/');
  await setSource(page, SOURCE);
  await turnOn(page);
  await expect(panel(page)).toContainText('Ready.');
  await page.locator('latex-editor .view-line', { hasText: 'It is.' }).click();
  await page.keyboard.press('End');

  await microphone(page).click();
  await expect(microphone(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(strip(page).getByRole('status')).toHaveText('Listening:');
  await expect(strip(page)).toContainText('We show');
  await expect
    .poll(() => source(page))
    .toBe(SOURCE.replace('It is.', 'It is. We keep 95\\%.'));
  // The shortcut stops it.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('d');
  await expect
    .poll(() => source(page))
    .toBe(SOURCE.replace('It is.', 'It is. We keep 95\\%. And more.'));
  await expect(microphone(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(strip(page)).toBeHidden();
});

test('a download that fails says so, and can be tried again', async ({
  page,
}) => {
  let good = false;
  await serveModel(page, (route) =>
    good
      ? route.fulfill({ body: FILES[3].body })
      : route.fulfill({ body: FILES[3].body.subarray(0, 700) })
  );
  await page.goto('/');
  await editorReady(page);
  await turnOn(page);
  await expect(strip(page)).toContainText('cut short or damaged');
  good = true;
  await strip(page).getByRole('button', { name: 'Try again' }).click();
  await expect(panel(page)).toContainText('Ready.');

  // Switched off, nothing of it is left on the screen.
  await panel(page).getByRole('checkbox', { name: 'Dictation' }).uncheck();
  await expect(microphone(page)).toBeHidden();
});

test('a copy of the app without the model says so', async ({ page }) => {
  await page.route('**/dictation/files.json', (route) =>
    route.fulfill({ status: 404 })
  );
  await page.goto('/');
  await editorReady(page);
  await turnOn(page);
  await expect(strip(page)).toContainText('comes without the speech model');
});
