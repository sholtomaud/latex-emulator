import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { FakeArchive } from '../../src/archive/fake-archive.ts';
import { setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** Archived copies of links and versions (ADR 0061), archive.org mocked. */

async function mockArchive(page: Page) {
  const site = new FakeArchive();
  await page.route('https://archive.org/**', async (route) => {
    if (route.request().isNavigationRequest())
      return route.fulfill({ body: 'The upload page' });
    const res = await site.fetch(route.request().url());
    return route.fulfill({
      status: res.status,
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  return site;
}

const OLD = 'https://old.org/report';
const NEW = 'https://new.org/data';
const TEXT = 'https://tool.org/';

test('cited links are checked, and their copies kept with the references', async ({
  page,
  context,
}) => {
  const site = await mockArchive(page);
  await context.route('https://web.archive.org/**', (route) =>
    route.fulfill({ body: 'Save Page Now' })
  );
  await page.goto('/');
  await setSource(
    page,
    String.raw`\documentclass{article}\begin{document}
\cite{old,new} \url{https://tool.org/}
\bibliography{web}
\end{document}`
  );
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('ArrowDown');
  await openView(page, 'References');
  const input = page.locator('.import-bib-input');
  await input.setInputFiles({
    name: 'web.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      `@misc{old, title = {Old}, url = {${OLD}}}\n@misc{new, title = {New}, url = {${NEW}}}\n`
    ),
  });
  await page.getByText('Cited links', { exact: true }).click();
  const panel = page.locator('cited-links');
  const items = panel.getByRole('listitem');
  await expect(items).toHaveCount(3);
  // Nothing is sent before the click.
  expect(site.asked).toEqual([]);

  site.copies.set(OLD, '20260102030405');
  site.pages.set(OLD, { status_code: 404 });
  site.pages.set(NEW, { status_code: 200 });
  site.copies.set(TEXT, '20260203040506');
  await panel.getByRole('button', { name: 'Check all 3 links' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Checked 3 links: 1 no longer works, 1 has no archived copy.'
  );
  await expect(items.nth(0)).toContainText('No longer works');
  await expect(items.nth(0)).toContainText('Copy of 2026-01-02');
  await expect(items.nth(1)).toContainText('Never archived.');

  // Saving is on the Wayback Machine's own page.
  const opened = context.waitForEvent('page');
  await panel.getByRole('link', { name: `Save a copy: ${NEW}` }).click();
  expect((await opened).url()).toBe(`https://web.archive.org/save/${NEW}`);
  await (await opened).close();
  site.copies.set(NEW, '20261228090000');
  await panel.getByRole('button', { name: `Check again: ${NEW}` }).click();
  await expect(panel).toContainText('Copy of 2026-12-28');

  await panel.getByRole('button', { name: 'Keep all copies' }).click();
  await expect(panel.getByRole('button', { name: /^Keep/ })).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download web.bib' }).click();
  const chunks: Buffer[] = [];
  for await (const c of await (await downloading).createReadStream())
    chunks.push(c as Buffer);
  const bib = Buffer.concat(chunks).toString();
  expect(bib).toContain(
    `archiveurl = {https://web.archive.org/web/20260102030405/${OLD}}`
  );
  expect(bib).toContain('archivedate = {2026-12-28}');

  await panel.getByRole('button', { name: `Insert the copy: ${TEXT}` }).click();
  await expect(
    page.frameLocator('latex-preview iframe').locator('body')
  ).toContainText(
    'https://web.archive.org/web/20260203040506/https://tool.org/'
  );
});

test('a version is uploaded on archive.org’s own page, then found there', async ({
  page,
  context,
}) => {
  const site = await mockArchive(page);
  await context.route('https://archive.org/upload/**', (route) =>
    route.fulfill({ body: 'The upload page' })
  );
  const source = String.raw`\documentclass{article}\title{Light}\author{Ann Lee}\begin{document}\maketitle\end{document}`;
  await page.goto('/');
  await setSource(page, source);
  await openView(page, 'Versions');
  const versions = page.getByRole('region', { name: 'Versions' });
  await versions.getByRole('button', { name: 'Save version' }).click();
  await versions
    .getByRole('button', { name: 'Timestamp or deposit v0.0.1' })
    .click();
  const dialog = page.getByRole('dialog', { name: /^Proof and DOI/ });
  const opened = context.waitForEvent('page');
  await dialog
    .getByRole('link', { name: 'Open archive.org’s upload page' })
    .click();
  const upload = new URL((await opened).url());
  const id = upload.searchParams.get('identifier')!;
  expect(id).toMatch(/^light-v0\.0\.1-[0-9a-f]{8}$/);
  expect(upload.searchParams.get('creator')).toBe('Lee, Ann');
  const address = dialog.getByLabel('The item’s address');
  await expect(address).toHaveValue(`https://archive.org/details/${id}`);

  const look = dialog.getByRole('button', { name: 'Check that it’s there' });
  await look.click();
  await expect(dialog.getByRole('alert')).toContainText('isn’t there yet');
  site.items.set(id, [createHash('sha1').update(source).digest('hex')]);
  await look.click();
  await expect(dialog).toContainText('It holds this exact text.');
  await expect(dialog.getByRole('link', { name: id })).toHaveAttribute(
    'href',
    `https://archive.org/details/${id}`
  );
});
