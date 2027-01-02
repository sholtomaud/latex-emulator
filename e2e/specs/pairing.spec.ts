import { test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { TestRelay } from '../support/relay.ts';
import { openView } from '../support/views.ts';

/**
 * Two devices paired with a code (ADR 0103): two browser contexts, each
 * with its own storage, a real WebRTC connection between them, and the
 * relay inside the test.
 */

const paper = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const START = paper('The cat sat on the mat.\n\nA second paragraph.');

const devices = (page: Page) =>
  page.getByRole('group', { name: 'Your devices' });
const source = (page: Page) =>
  page.evaluate(
    () =>
      (
        document.querySelector('latex-editor') as unknown as {
          value?: string;
        } | null
      )?.value ?? ''
  );

async function device(browser: Browser, relay: TestRelay, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  await relay.serve(context);
  const page = await context.newPage();
  await page.goto('/');
  await editorReady(page);
  return page;
}

async function code(page: Page) {
  await openView(page, 'Storage');
  await devices(page).getByRole('button', { name: 'Pair a device…' }).click();
  await expect(
    devices(page).getByRole('img', { name: 'Pairing code' })
  ).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await devices(page).getByRole('button', { name: 'Copy link' }).click();
  await expect(devices(page).getByRole('status')).toHaveText(/Link copied/);
  return page.evaluate(() => navigator.clipboard.readText());
}

async function pair(browser: Browser, baseURL: string) {
  const relay = new TestRelay();
  const laptop = await device(browser, relay, baseURL);
  await setSource(laptop, START);
  const link = await code(laptop);
  expect(link).toMatch(/#pair=1\.[\w-]{43}$/);
  const phone = await device(browser, relay, baseURL);
  await phone.goto(new URL(link).hash);
  for (const page of [laptop, phone])
    await expect(devices(page).getByText('Connected')).toBeVisible({
      timeout: 20_000,
    });
  await expect.poll(() => source(phone)).toBe(START);
  return { relay, laptop, phone };
}

test('a document reaches a paired device, and edits go both ways', async ({
  browser,
  baseURL,
}) => {
  const { laptop, phone, relay } = await pair(browser, baseURL!);
  // The code is out of the address, and the example nobody wrote is gone.
  expect(phone.url()).not.toContain('pair');
  await openView(phone, 'Explorer');
  await expect(phone.locator('.doc-list > li')).toHaveCount(1);

  await setSource(phone, START.replace('cat', 'dog'));
  await expect.poll(() => source(laptop)).toContain('The dog sat');
  await setSource(laptop, START.replace('cat', 'dog').replace('mat', 'rug'));
  await expect.poll(() => source(phone)).toContain('on the rug');

  // The relay saw only the sealed arrangements, and nothing of the text.
  expect(relay.seen.length).toBeLessThan(12);
  for (const bytes of relay.seen)
    expect(Buffer.from(bytes).toString('latin1')).not.toMatch(/candidate|cat/);
});

test('edits made apart are merged, and a clash can be settled', async ({
  browser,
  baseURL,
}) => {
  // Losing and finding the other device takes the browser some seconds.
  test.slow();
  const { laptop, phone } = await pair(browser, baseURL!);
  await phone.close({ runBeforeUnload: false });
  const context = phone.context();
  await expect(devices(laptop).getByText('Connected')).toBeHidden({
    timeout: 20_000,
  });
  // Offline: the phone's app opens, and finds nobody.
  const away = await context.newPage();
  await away.routeWebSocket(/localhost:9/, (ws) => ws.close());
  await away.goto('/');
  await setSource(
    away,
    START.replace('cat', 'bird').replace('second', 'third')
  );
  await away.waitForTimeout(800);
  await away.close();
  await setSource(laptop, START.replace('cat', 'dog').replace('The', 'One'));

  const back = await context.newPage();
  await back.goto('/');
  // Both the same, with the third paragraph only the phone had.
  await expect
    .poll(
      async () => {
        const [a, b] = [await source(back), await source(laptop)];
        return a === b && b.includes('A third paragraph.');
      },
      { timeout: 20_000 }
    )
    .toBe(true);
  const now = await source(back);
  expect(now).toMatch(/(One dog|The bird) sat on the mat\.\n/);
  const other = now.includes('dog') ? 'The bird' : 'One dog';
  await openView(back, 'Comments');
  // The other wording is one click away, and settles both devices.
  await back
    .getByRole('button', { name: /^Reject/ })
    .first()
    .click();
  await expect.poll(() => source(back)).toContain(`${other} sat`);
  await expect.poll(() => source(laptop)).toContain(`${other} sat`);
});

test('a code pairs one device only, and a removed one gets nothing', async ({
  browser,
  baseURL,
}) => {
  const { laptop, phone } = await pair(browser, baseURL!);
  await devices(laptop)
    .getByRole('button', { name: /^Remove / })
    .click();
  await expect(devices(laptop).getByRole('status')).toHaveText(/Removed/);
  await setSource(laptop, paper('Private now.'));
  await phone.reload();
  await editorReady(phone);
  await phone.waitForTimeout(3000);
  expect(await source(phone)).toBe(START);
});

test('a deleted document goes from the other device too', async ({
  browser,
  baseURL,
}) => {
  const { laptop, phone } = await pair(browser, baseURL!);
  await openView(laptop, 'Explorer');
  await laptop.getByRole('button', { name: 'New document' }).click();
  await setSource(laptop, paper('Short-lived.'));
  await openView(phone, 'Explorer');
  const list = phone.locator('.doc-list > li');
  await expect(list).toHaveCount(2);
  laptop.on('dialog', (d) => void d.accept());
  await laptop.getByRole('button', { name: /^Delete Untitled/ }).click();
  await expect(list).toHaveCount(1);
});

test('without a relay the app doesn’t offer pairing', async ({ page }) => {
  await page.goto('/');
  await openView(page, 'Storage');
  await expect(page.getByRole('region', { name: 'Storage' })).toBeVisible();
  await expect(devices(page)).toBeHidden();
});

test('a link opened in a second tab is pointed to the first', async ({
  browser,
  baseURL,
}) => {
  const relay = new TestRelay();
  const first = await device(browser, relay, baseURL!);
  const link = await code(await device(browser, relay, baseURL!));
  const second = await first.context().newPage();
  await second.goto('/' + new URL(link).hash);
  await editorReady(second);
  await expect(devices(second).getByRole('status')).toHaveText(
    'Use the pairing link in the tab that is already open.'
  );
  // The secret is out of the address, and the link still good.
  expect(second.url()).not.toContain('pair=');
  await first.goto(new URL(link).hash);
  await expect(devices(first).getByText('Connected')).toBeVisible({
    timeout: 20_000,
  });
});
