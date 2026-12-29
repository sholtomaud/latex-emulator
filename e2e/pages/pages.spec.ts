import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setSource } from '../support/editor.ts';

/** Load once and wait for the service worker's control; returns its scope. */
async function install(page: Page): Promise<string> {
  await page.goto('./');
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, {
          once: true,
        })
      );
    return new URL(reg.scope).pathname;
  });
}

/**
 * GitHub Pages deployment checks. Locally these run against the Pages build
 * (`npm run build:pages`) served under /latex-emulator/ with a Pages-style
 * 404.html fallback. After a deploy, CI reruns them against the live site
 * by setting PAGES_URL.
 */
test.describe('github pages', () => {
  test('the app boots under the repo sub-path with no errors', async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
    });
    page.on('requestfailed', (req) =>
      problems.push(`requestfailed: ${req.url()}`)
    );
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().endsWith('/'))
        problems.push(`${res.status()}: ${res.url()}`);
    });

    await page.goto('./');
    await expect(page.locator('app-shell')).toBeVisible();
    await expect(
      page.frameLocator('latex-preview iframe').locator('.latex-page p').first()
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(problems).toEqual([]);
  });

  test('assets are served from the repo sub-path', async ({ page }) => {
    const base = new URL('./', test.info().project.use.baseURL!).pathname;
    const scripts: string[] = [];
    page.on('request', (req) => {
      if (req.resourceType() === 'script')
        scripts.push(new URL(req.url()).pathname);
    });
    await page.goto('./');
    await expect(page.locator('app-shell')).toBeVisible();
    expect(scripts.length).toBeGreaterThan(0);
    for (const path of scripts) expect(path.startsWith(base)).toBe(true);
  });

  test('deep links fall back to the app and show its 404 route', async ({
    page,
  }) => {
    await page.goto('./no/such/page');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      '404 - Page Not Found'
    );
  });

  test('citations resolve under the sub-path (the .bst styles load)', async ({
    page,
  }) => {
    await page.goto('./');
    await setSource(
      page,
      '\\documentclass{article}\n\\usepackage{natbib}\n\\begin{document}\nSee \\citep{knuth_texbook_1984}.\n\\bibliographystyle{plainnat}\n\\bibliography{references}\n\\end{document}'
    );
    await expect(
      page.frameLocator('latex-preview iframe').locator('article p').first()
    ).toHaveText('See [Knuth, 1984].');
  });

  test('works offline after one visit, under the repo sub-path (ADR 0021)', async ({
    page,
    context,
  }) => {
    const scope = await install(page);
    expect(scope).toBe(
      new URL('./', test.info().project.use.baseURL!).pathname
    );

    await context.setOffline(true);
    // Any address under the app is answered by the cached app, offline:
    // an unknown one gets the app's own not-found page, not a network error.
    await page.goto('./some/deep/link');
    await expect(
      page.getByRole('heading', { name: '404 - Page Not Found' })
    ).toBeVisible();
    await page.goto('./');
    await expect(page.locator('app-shell')).toBeVisible();
    await expect(
      page.frameLocator('latex-preview iframe').locator('.latex-page p').first()
    ).toBeVisible();
    await expect(page.locator('latex-editor .monaco-editor')).toBeVisible();
  });

  // Locally e2e/support/uplift/ stands in for the cockpit; the live site has
  // the real one, added by deploy.yml.
  test('the cockpit opens at uplift/ for someone who has the app installed (ADR 0042)', async ({
    page,
  }) => {
    await install(page);
    for (const address of ['./uplift/', './uplift']) {
      await page.goto(address);
      await expect(page).toHaveTitle(/Agentic Uplift/);
    }
    // Its data is always the server's, never a copy the app kept.
    const { status, repository, cached } = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return {
        status: response.status,
        repository: (await response.json()).repository,
        cached: (await caches.match(url)) !== undefined,
      };
    }, new URL('./uplift/data/status.json', test.info().project.use.baseURL!).href);
    expect(status).toBe(200);
    expect(repository).toBeTruthy();
    expect(cached).toBe(false);
  });

  // Locally e2e/support/feeds/ stands in; the live site has the day's own.
  test('the public feeds are served, and never kept by the service worker (ADR 0068)', async ({
    page,
  }) => {
    await install(page);
    const url = new URL('./feeds/', test.info().project.use.baseURL!).href;
    for (const file of ['grants.json', 'tenders.json', 'consultations.json']) {
      const { feed, cached } = await page.evaluate(async (address) => {
        const response = await fetch(address);
        return {
          feed: response.ok ? await response.json() : null,
          cached: (await caches.match(address)) !== undefined,
        };
      }, url + file);
      expect(feed?.version, file).toBe(1);
      expect(feed.sources.length, file).toBeGreaterThan(0);
      expect(feed.items.length, file).toBeGreaterThan(0);
      expect(cached, file).toBe(false);
    }
  });

  test('a page can load the published components from embed/ (ADR 0033)', async ({
    page,
    request,
  }) => {
    const types = await request.get('./embed/latex-emulator.d.ts');
    expect(await types.text()).toContain('interface LatexWorkbenchElement');

    // A bare page on this origin that knows only the published URLs, under
    // the CSP docs/embedding.md asks hosts for.
    const host = new URL('./host-page', test.info().project.use.baseURL!).href;
    await page.route(host, (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'content-security-policy':
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:",
        },
        body: `<!doctype html>
          <link rel="stylesheet" href="embed/monaco.css">
          <script type="module" src="embed/latex-emulator.js"></script>
          <latex-workbench style="height: 600px"></latex-workbench>`,
      })
    );
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) problems.push(`${res.status()}: ${res.url()}`);
    });
    await page.goto(host);
    await page.evaluate(async () => {
      await customElements.whenDefined('latex-workbench');
      const paper = document.querySelector('latex-workbench')!;
      paper.images = {
        'levels.svg': new Blob([
          '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"><path d="M0 48L96 0" stroke="blue"/></svg>',
        ]),
      };
      paper.value =
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\n\\end{document}\n';
      await paper.insertFigure({ name: 'levels.svg', title: 'Levels' });
    });
    await expect(
      page
        .frameLocator('latex-workbench iframe')
        .getByRole('img', { name: 'levels.svg' })
    ).toBeVisible();
    await expect(page.locator('latex-workbench .monaco-editor')).toBeVisible();
    expect(problems).toEqual([]);
  });
});
