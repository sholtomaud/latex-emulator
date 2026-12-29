import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import type { CDPSession, Page } from '@playwright/test';
import { start } from '../../src/bridge/main.ts';
import { BRIDGE_PORT } from '../../src/bridge/protocol.ts';
import { noPasswordManager } from '../support/credentials.ts';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Remembered keys locked with a passkey or by the system's keychain (#105,
 * ADR 0066). The passkey is Chromium's own virtual authenticator, with the
 * PRF extension; the bridge is the real one, with a keychain in memory.
 */

const setup = (page: Page) =>
  page.getByRole('region', { name: 'Assistant setup' });
const key = (page: Page) =>
  setup(page).getByLabel('Claude (Anthropic) API key');
const where = (page: Page) => setup(page).getByLabel('Keep remembered keys');

async function open(page: Page) {
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Assistant setup');
}

async function remember(page: Page, value: string) {
  await key(page).fill(value);
  await key(page).press('Tab');
  await setup(page)
    .getByRole('checkbox', { name: 'Remember the Claude (Anthropic) key' })
    .check();
}

/** The rows the browser holds: never the key itself. */
const rows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('latex-emulator-secrets');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const all = req.result
            .transaction('secrets')
            .objectStore('secrets')
            .getAllKeys();
          all.onsuccess = () => {
            req.result.close();
            resolve(all.result.map(String));
          };
        };
      })
  );

async function passkeys(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send(
    'WebAuthn.addVirtualAuthenticator',
    {
      options: {
        protocol: 'ctap2',
        ctap2Version: 'ctap2_1',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        hasPrf: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    }
  );
  return { cdp, id: authenticatorId };
}

// After a reload the app's service worker controls the page, and then
// page.route sometimes misses a request, so the mocks here aren't reached.
test.use({ serviceWorkers: 'block' });

test('a passkey locks the remembered keys, and opens them once a session', async ({
  page,
}) => {
  await noPasswordManager(page);
  await passkeys(page);
  await open(page);
  await remember(page, 'sk-ant-test');
  await expect.poll(() => rows(page)).toEqual(['vault']);

  await where(page).selectOption('on this device, locked with a passkey');
  await expect(setup(page)).toContainText('Done.');
  // The copy that needed no passkey is gone.
  expect(await rows(page)).toEqual(['passkey']);

  await page.reload();
  await editorReady(page);
  await openView(page, 'Assistant setup');
  await expect(key(page)).toHaveValue('');
  // The user cancels: nothing opens, and nothing is lost. (The virtual
  // authenticator stays blocked after one failed fingerprint, so the
  // refusal is stood in for.)
  await page.evaluate(() => {
    const real = navigator.credentials.get;
    navigator.credentials.get = async () => {
      navigator.credentials.get = real;
      throw new DOMException('Cancelled', 'NotAllowedError');
    };
  });
  const use = setup(page).getByRole('button', { name: 'Use saved keys' });
  await use.click();
  await expect(setup(page)).toContainText('the keys stay locked');
  await use.click();
  await expect(key(page)).toHaveValue('sk-ant-test');

  // Back to how it was.
  await where(page).selectOption('on this device (stored encrypted)');
  await expect(setup(page)).toContainText('Done.');
  expect(await rows(page)).toEqual(['vault']);
});

test('without its passkey the keys are given up, not left in the way', async ({
  page,
}) => {
  await noPasswordManager(page);
  const { cdp, id } = await passkeys(page);
  await open(page);
  await remember(page, 'sk-ant-test');
  await where(page).selectOption('on this device, locked with a passkey');
  await expect(setup(page)).toContainText('Done.');
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId: id });
  await page.reload();
  await editorReady(page);
  await openView(page, 'Assistant setup');
  await setup(page).getByRole('button', { name: 'Use saved keys' }).click();
  await setup(page)
    .getByRole('button', { name: 'Forget the locked keys' })
    .click();
  await expect(setup(page)).toContainText('Enter your keys again.');
  expect(await rows(page)).toEqual([]);
  await remember(page, 'sk-ant-new');
  await expect.poll(() => rows(page)).toEqual(['vault']);
});

test('the system’s keychain locks them, through the bridge', async ({
  page,
}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'));
  const said: string[] = [];
  const kept = new Map<string, string>();
  const bridge = await start({
    file: path.join(dir, 'bridge.json'),
    port: 0,
    say: (t) => said.push(t),
    waits: { poll: 500, app: 1000, call: 5000 },
    keychain: {
      async key(origin, create) {
        if (!kept.has(origin) && create)
          kept.set(origin, Buffer.alloc(32, 7).toString('base64'));
        return kept.get(origin) ?? null;
      },
    },
  });
  await page.route(`http://127.0.0.1:${BRIDGE_PORT}/**`, async (route) => {
    const req = route.request();
    try {
      const res = await fetch(
        req.url().replace(String(BRIDGE_PORT), String(bridge.port)),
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
  try {
    await noPasswordManager(page);
    await open(page);
    await remember(page, 'sk-ant-test');
    const agents = page.getByRole('group', { name: 'Agents on this computer' });
    await agents
      .getByLabel('Enter the code it shows')
      .fill(said.findLast((s) => /\d{3} \d{3}/.test(s))!.slice(-7));
    await agents.getByRole('button', { name: 'Connect' }).click();
    await expect(agents).toContainText('Connected to the bridge');

    await where(page).selectOption('on this device, locked by its keychain');
    await expect(setup(page)).toContainText('Done.');
    expect((await rows(page)).sort()).toEqual(['bridge-token', 'keychain']);
    expect([...kept.keys()]).toEqual([new URL(page.url()).origin]);

    // The bridge is there: they open by themselves.
    await page.reload();
    await editorReady(page);
    await openView(page, 'Assistant setup');
    await expect(key(page)).toHaveValue('sk-ant-test');

    // The keychain has lost it: said, and nothing is overwritten.
    kept.clear();
    await page.reload();
    await editorReady(page);
    await openView(page, 'Assistant setup');
    await expect(setup(page)).toContainText(
      'isn’t in this computer’s keychain'
    );
    await expect(key(page)).toHaveValue('');
    expect(await rows(page)).toContain('keychain');
  } finally {
    await bridge.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
