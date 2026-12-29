import { test, expect } from '@playwright/test';

/** The CSP's list of hosts is a promise, so nothing may go around it. */
test('a socket or a request to a host the CSP doesn’t name is refused', async ({
  page,
}) => {
  await page.goto('/');
  const refused = (what: 'socket' | 'fetch', url: string) =>
    page.evaluate(
      ([what, url]) =>
        new Promise<boolean>((resolve) => {
          document.addEventListener(
            'securitypolicyviolation',
            () => resolve(true),
            { once: true }
          );
          setTimeout(() => resolve(false), 1500);
          if (what === 'socket') new WebSocket(url);
          else void fetch(url).catch(() => {});
        }),
      [what, url]
    );
  expect(await refused('fetch', 'https://attacker.example/')).toBe(true);
  expect(await refused('socket', 'wss://attacker.example/')).toBe(true);
  expect(await refused('socket', 'ws://attacker.example/')).toBe(true);
});
