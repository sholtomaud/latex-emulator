import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * An organisation's own copy (#68, ADR 0065), built by the script an
 * administrator runs and served as they would: plain files, in a folder of
 * the server.
 */

const POLICY = {
  organisation: 'Example Institute',
  contact: 'research-it@example.org',
  services: ['doi'],
  assistant: {
    providers: ['local'],
    localServers: ['https://llm.example.org/v1'],
  },
  library: { resolver: 'https://resolver.example.org/' },
  styles: [{ name: 'Example thesis', sentenceWords: 35 }],
  defaultStyle: 'Example thesis',
  licence: { holder: 'Example Institute', reference: 'EX-1' },
};
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const test = base.extend<{ serve: (policy: object) => Promise<string> }>({
  // Playwright reads the names of the fixtures it needs: page, for none.
  serve: async ({ page: _page }, use) => {
    const made: { server: http.Server; dir: string }[] = [];
    await use(async (policy) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'private-'));
      const out = path.join(dir, 'site');
      const server = http.createServer((req, res) => {
        const { pathname } = new URL(req.url!, 'http://localhost');
        const file = path.join(out, pathname.replace(/^\/latex\//, ''));
        const real = fs.existsSync(file) && fs.statSync(file).isFile();
        const send = real ? file : path.join(out, 'index.html');
        res
          .writeHead(200, {
            'content-type':
              TYPES[path.extname(send)] ?? 'application/octet-stream',
          })
          .end(fs.readFileSync(send));
      });
      made.push({ server, dir });
      await new Promise<void>((done) => server.listen(0, 'localhost', done));
      const { port } = server.address() as AddressInfo;
      const site = `http://localhost:${port}/latex/`;
      const file = path.join(dir, 'policy.json');
      fs.writeFileSync(file, JSON.stringify({ ...policy, site }));
      execFileSync(process.execPath, ['scripts/build-private.ts', file, out]);
      return site;
    });
    for (const { server, dir } of made) {
      server.close();
      server.closeAllConnections();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});
test.skip(
  ({ baseURL }) => !baseURL?.endsWith(':3000'),
  'It is a build of its own: once is enough.'
);

/** Try a request from the page's own code, and past it. */
const request = (page: Page, url: string) =>
  page.evaluate(async (url) => {
    const attempt = async (fetch: typeof window.fetch) => {
      try {
        await fetch(url);
        return 'reached';
      } catch (e) {
        return (e as Error).message;
      }
    };
    // A frame's own fetch isn't wrapped; the CSP it inherits still holds.
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const past = await attempt(
      (frame.contentWindow as typeof window).fetch.bind(frame.contentWindow)
    );
    frame.remove();
    return { app: await attempt(window.fetch), past };
  }, url);

test('it reaches only what the policy names, offers only that, and says so', async ({
  page,
  serve,
}) => {
  const site = await serve(POLICY);
  await page.route(/^https:/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { data: [{ id: 'house-model' }] },
    })
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(site);
  await editorReady(page);

  const bar = page.locator('privacy-bar');
  await expect(bar).toContainText('Connects only to 8 sites');
  await bar.locator('summary').click();
  await expect(bar).toContainText('llm.example.org');
  await expect(bar).toContainText('Licensed to Example Institute, EX-1.');
  await expect(bar).toContainText('Questions: research-it@example.org');
  await bar.locator('summary').click();

  expect(await request(page, 'https://doi.org/10.1/x')).toEqual({
    app: 'reached',
    past: 'reached',
  });
  const refused = await request(page, 'https://api.anthropic.com/v1/models');
  expect(refused.app).toBe(
    'Example Institute’s settings don’t allow requests to api.anthropic.com.'
  );
  expect(refused.past).toBe('Failed to fetch');
  await expect(bar).toContainText('Not allowed here: api.anthropic.com');

  // Only the organisation's server, already filled in.
  await openView(page, 'Assistant setup');
  const setup = page.getByRole('region', { name: 'Assistant setup' });
  await expect(setup.getByRole('group')).toHaveCount(1);
  const address = setup.getByLabel('Local server (llama.cpp) server address');
  await expect(address).toHaveValue('https://llm.example.org/v1');
  await setup
    .getByRole('button', { name: 'Load Local server (llama.cpp) models' })
    .click();
  await expect(setup).toContainText('1 models');
  await address.fill('http://localhost:8080/v1');
  await address.press('Tab');
  await expect(setup).toContainText('Your organisation allows');
  await expect(page.locator('agent-access')).toBeHidden();

  // Extensions are off, the app's own too, as the policy doesn't allow them.
  await openView(page, 'Extensions');
  const off = page.locator('extensions-panel');
  await expect(off).toContainText(
    'Your organisation has turned extensions off.'
  );
  await expect(
    off.getByRole('button', { name: 'Add from a file' })
  ).toBeHidden();
  await expect(off.getByRole('checkbox')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('extensions are offered where the policy allows them', async ({
  page,
  serve,
}) => {
  await page.goto(await serve({ organisation: 'Example', extensions: true }));
  await editorReady(page);
  await openView(page, 'Extensions');
  const panel = page.locator('extensions-panel');
  await expect(
    panel.getByRole('button', { name: 'Add from a file' })
  ).toBeVisible();
  await expect(panel.getByRole('checkbox').first()).toBeVisible();
  await expect(panel).not.toContainText('turned extensions off');
});

test('with nothing allowed, nothing leaves, and the memory is all there is', async ({
  page,
  serve,
}) => {
  const site = await serve({ organisation: 'Example', storage: 'memory' });
  const sent: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(site) && r.url().startsWith('http'))
      sent.push(r.url());
  });
  await page.goto(site);
  await editorReady(page);
  const bar = page.locator('privacy-bar');
  await expect(bar).toContainText('Nothing leaves this device');
  await expect(bar).toContainText('Kept in memory only');
  await openView(page, 'Assistant setup');
  await expect(page.locator('assistant-setup')).toContainText(
    'Your organisation has turned the assistant off.'
  );
  expect(
    await page.evaluate(() => (window as { indexedDB?: unknown }).indexedDB)
  ).toBeUndefined();
  expect(sent).toEqual([]);
});
