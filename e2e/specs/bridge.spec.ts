import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { start } from '../../src/bridge/main.ts';
import { BRIDGE_PORT } from '../../src/bridge/protocol.ts';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Agents on this computer (ADR 0055): the app and the real bridge. Tests run
 * side by side, so each has its own bridge on a free port, and the page's
 * requests to the usual port are passed on. What the browser checks before
 * it sends them (CORS) is in src/bridge/bridge.test.ts.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\n\\section{Aims}\nEnergy flows downhill.\n\\end{document}\n';

const test = base.extend<{
  bridge: { port: number; code(): string; restart(): Promise<void> };
}>({
  bridge: async ({ page }, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'));
    const said: string[] = [];
    const options = {
      file: path.join(dir, 'bridge.json'),
      say: (t: string) => said.push(t),
      waits: { poll: 500, app: 1000, call: 5000 },
    };
    let running = await start({ ...options, port: 0 });
    const { port } = running;
    await page.route(`http://127.0.0.1:${BRIDGE_PORT}/**`, async (route) => {
      const req = route.request();
      try {
        const res = await fetch(
          req.url().replace(String(BRIDGE_PORT), String(port)),
          {
            method: req.method(),
            headers: {
              ...(await req.allHeaders()),
              origin: new URL(page.url()).origin,
            },
            body: req.postData(),
          }
        );
        await route.fulfill({
          status: res.status,
          headers: Object.fromEntries(res.headers),
          body: await res.text(),
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    await use({
      port,
      code: () => said.findLast((s) => /\d{3} \d{3}/.test(s))!.slice(-7),
      async restart() {
        await running.close();
        running = await start({ ...options, port });
      },
    });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await running.close();
    fs.rmSync(dir, { recursive: true });
  },
});

const section = (page: Page) => page.getByRole('region', { name: 'Agents' });
const local = (page: Page) =>
  section(page).getByRole('group', { name: 'Agents on this computer' });

async function connect(page: Page, code: string) {
  await local(page).getByLabel('Enter the code').fill(code);
  await local(page).getByRole('button', { name: 'Connect' }).click();
  await expect(local(page).getByRole('status')).toContainText('Connected');
}

/** Add an agent; its address and token, from the command shown. */
async function addAgent(page: Page, name: string) {
  await local(page).getByLabel('Name of the new agent').fill(name);
  await local(page).getByRole('button', { name: 'Add an agent' }).click();
  const command = local(page).getByText('claude mcp add');
  await expect(command).toBeVisible();
  return /Bearer (\S+)"/.exec((await command.textContent())!)![1];
}

async function call(port: number, token: string, name: string, args = {}) {
  // A restart closes the connection kept from the call before.
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  }).catch(() => null);
  if (!res?.ok) return { status: res?.status ?? 0, text: '', failed: true };
  const { result } = await res.json();
  return {
    status: 200,
    text: result.content[0].text as string,
    failed: result.isError === true,
  };
}

test('an agent on this computer proposes an edit once it is allowed to', async ({
  page,
  bridge,
}) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'Assistant setup');
  await local(page).getByLabel('Enter the code').fill('000 000');
  await local(page).getByRole('button', { name: 'Connect' }).click();
  await expect(local(page).getByRole('status')).toContainText(
    'That isn’t the code'
  );
  await connect(page, bridge.code());
  const token = await addAgent(page, 'Claude Code');

  const refused = await call(bridge.port, token, 'get_outline');
  expect(refused.failed).toBe(true);
  expect(refused.text).toContain('Assistant setup');
  await section(page)
    .getByRole('combobox', { name: 'Claude Code' })
    .selectOption('Read, comment and propose edits');
  const made = await call(bridge.port, token, 'propose_edit', {
    quote: 'downhill',
    replacement: 'down gradients',
    intent: 'More exact.',
  });
  expect(JSON.parse(made.text)).toMatchObject({ status: 'proposed' });

  await openView(page, 'Comments');
  await expect(
    page.locator('change-card').filter({ visible: true })
  ).toContainText('Claude Code: More exact.');

  await openView(page, 'Assistant setup');
  await section(page).getByText('2 calls on this document').click();
  await section(page)
    .getByRole('button', { name: 'Remove Claude Code' })
    .click();
  await expect
    .poll(async () => (await call(bridge.port, token, 'check')).status)
    .toBe(401);
});

test('the app finds the bridge again after a restart, and a remembered one after a reload', async ({
  page,
  bridge,
}) => {
  // Without a password manager the token is encrypted on the device.
  await page.addInitScript(() =>
    Object.defineProperty(window, 'PasswordCredential', { value: undefined })
  );
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Assistant setup');
  await local(page).getByLabel('Remember this connection').check();
  await connect(page, bridge.code());
  const token = await addAgent(page, 'Codex');
  await section(page)
    .getByRole('combobox', { name: 'Codex' })
    .selectOption('Read');
  await bridge.restart();
  await expect
    .poll(async () => (await call(bridge.port, token, 'get_outline')).failed)
    .toBe(false);

  await page.reload();
  await editorReady(page);
  await expect
    .poll(async () => (await call(bridge.port, token, 'get_outline')).failed)
    .toBe(false);
  await openView(page, 'Assistant setup');
  await local(page).getByRole('button', { name: 'Disconnect' }).click();
  await expect(local(page).getByLabel('Enter the code')).toBeVisible();
  // The stand-in for the network keeps the page's last request a moment.
  await expect
    .poll(async () => (await call(bridge.port, token, 'get_outline')).text, {
      timeout: 15_000,
    })
    .toContain('isn’t open');
});

test('the bridge can be downloaded', async ({ page, request }) => {
  await page.goto('/');
  await openView(page, 'Assistant setup');
  const link = local(page).getByRole('link', { name: 'Get the bridge' });
  const file = await request.get(
    new URL((await link.getAttribute('href'))!, page.url()).href
  );
  expect(await file.text()).toContain('LaTeX Emulator bridge');
});
