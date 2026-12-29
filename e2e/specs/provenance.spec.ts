import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { fromBase64 } from '../../src/provenance/bytes.ts';
import { FakeZenodo } from '../../src/provenance/fake-zenodo.ts';
import { RANDOM, REPLY } from '../../src/provenance/test-timestamp.ts';
import { unzip } from '../../src/util/zip.ts';
import fs from 'node:fs';

/** Timestamps and Zenodo deposits (ADR 0060), with both services mocked. */

const cors = { 'access-control-allow-origin': '*' };
const PAPER = String.raw`\documentclass{article}
\title{Light and growth}
\author{Ann Lee}
\begin{document}
\maketitle
\begin{abstract}
Plants grow in light.
\end{abstract}
\end{document}
`;

const versions = (page: Page) => page.getByRole('region', { name: 'Versions' });

async function saveVersion(page: Page, source: string) {
  await page.goto('/');
  await setSource(page, source);
  await openView(page, 'Versions');
  await versions(page).getByRole('button', { name: 'Save version' }).click();
}

const openProof = async (page: Page, version = 'v0.0.1') => {
  await versions(page)
    .getByRole('button', { name: `Timestamp or deposit ${version}` })
    .click();
  const dialog = page.getByRole('dialog', { name: /^Proof and DOI/ });
  await expect(dialog).toBeVisible();
  return dialog;
};

async function mockAuthority(page: Page) {
  const sent: Buffer[] = [];
  // The recorded reply answers this nonce.
  await page.addInitScript((bytes) => {
    const real = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((a: Uint8Array<ArrayBuffer>) => {
      real(a);
      if (a.length === 8) a.set(bytes);
      return a;
    }) as typeof crypto.getRandomValues;
  }, Array.from(RANDOM));
  await page.route('https://timestamp.sigstore.dev/**', (route) => {
    const request = route.request();
    if (request.method() !== 'POST')
      return route.fulfill({
        headers: cors,
        body: '-----BEGIN CERTIFICATE-----\n',
      });
    sent.push(request.postDataBuffer()!);
    return route.fulfill({
      headers: cors,
      body: Buffer.from(fromBase64(REPLY)),
    });
  });
  return sent;
}

test('a version is timestamped, and the evidence downloads', async ({
  page,
}) => {
  const sent = await mockAuthority(page);
  // The recorded reply is for this text.
  await saveVersion(page, 'hello\n');
  const dialog = await openProof(page);
  expect(sent).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Timestamp this version' }).click();
  await expect(dialog).toContainText(
    /timestamp\.sigstore\.dev signed that this text existed on 28 December 2026/
  );
  // The hash and the nonce, and no more.
  expect(sent).toHaveLength(1);
  expect(sent[0]).toHaveLength(69);
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download the evidence' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/-v0\.0\.1-timestamp\.zip$/);
  const files = await unzip(
    new Uint8Array(fs.readFileSync((await download.path())!))
  );
  expect(files.map((f) => f.path)).toHaveLength(4);
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Kept.
  await page.reload();
  await editorReady(page);
  await expect(await openProof(page)).toContainText('28 December 2026');
});

test('with “every version” ticked, saving asks for the timestamp', async ({
  page,
}) => {
  const sent = await mockAuthority(page);
  await saveVersion(page, 'one\n');
  const dialog = await openProof(page);
  await dialog.getByLabel('Timestamp every version I save').check();
  await dialog.getByRole('button', { name: 'Close' }).click();
  expect(sent).toHaveLength(0);
  await setSource(page, 'hello\n');
  await versions(page).getByRole('button', { name: 'Save version' }).click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(await openProof(page, 'v0.0.2')).toContainText('signed that');
});

test('a version goes to Zenodo: draft, PDF with the DOI, publish, cite', async ({
  page,
}) => {
  const site = new FakeZenodo();
  await page.route('https://zenodo.org/api/**', async (route) => {
    const r = route.request();
    const res = await site.fetch(r.url(), {
      method: r.method(),
      headers: await r.allHeaders(),
      ...(r.postData() ? { body: r.postData()! } : {}),
    });
    await route.fulfill({
      status: res.status,
      headers: cors,
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  await saveVersion(page, PAPER);
  const dialog = await openProof(page);
  await expect(dialog.getByLabel('Title')).toHaveValue('Light and growth');
  await expect(dialog.getByLabel('Authors')).toHaveValue('Lee, Ann');
  await expect(dialog.getByLabel('Abstract')).toHaveValue(
    'Plants grow in light.'
  );
  const draft = dialog.getByRole('button', { name: 'Make a draft on Zenodo' });
  await dialog.getByLabel('Authors').fill('Lee, Ann; 0000-0002-1825-0098');
  await draft.click();
  await expect(dialog.getByRole('alert')).toContainText('wrong digit');
  await dialog.getByLabel('Authors').fill('Lee, Ann; 0000-0002-1825-0097; Uni');
  await draft.click();
  await expect(dialog.getByRole('alert')).toContainText('token');
  expect(site.calls).toEqual([]);
  await dialog.getByLabel('Zenodo token').fill('secret');
  await draft.click();
  await expect(dialog.getByRole('status')).toContainText('DOI is reserved');
  const [dep] = site.deposits.values();
  const doi = `10.5281/zenodo.${dep.id}`;
  expect(dep.metadata).toMatchObject({
    title: 'Light and growth',
    creators: [
      { name: 'Lee, Ann', orcid: '0000-0002-1825-0097', affiliation: 'Uni' },
    ],
    version: '0.0.1',
  });

  // The preprint carries the reserved DOI in its footer.
  await page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>(
      'latex-preview iframe'
    )!;
    frame.contentWindow!.print = () => {
      (window as unknown as { stamp: string }).stamp =
        frame.contentDocument!.querySelector(
          'style[data-preprint]'
        )!.textContent!;
    };
  });
  await dialog.getByRole('button', { name: 'Save the PDF' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { stamp?: string }).stamp)
    )
    .toContain(`https://doi.org/${doi}`);
  await dialog.getByLabel('Add that PDF to the draft').setInputFiles({
    name: 'light.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7'),
  });
  await expect(dialog.getByRole('status')).toHaveText(
    'light.pdf is in the draft.'
  );
  expect([...dep.files.keys()]).toEqual([
    expect.stringMatching(/-v0\.0\.1\.tex$/),
    'light.pdf',
  ]);

  // Publishing can't be undone, so it is asked for twice.
  const publish = dialog.getByRole('button', { name: 'Publish on Zenodo' });
  await expect(publish).toBeDisabled();
  await dialog.getByLabel(/can’t be deleted/).check();
  await publish.click();
  await expect(dialog.getByRole('status')).toHaveText(
    `Published: https://doi.org/${doi}`
  );
  expect(dep.published).toBe(true);
  await expect(dialog.getByLabel('Title')).toBeHidden();
  await dialog.getByRole('button', { name: 'Add to my references' }).click();
  await expect(dialog.getByRole('status')).toContainText('\\citep{lee_');

  await dialog.getByLabel('DOI of the published article').fill('10.1000/art');
  await dialog.getByRole('button', { name: 'Link the published' }).click();
  await expect(dialog.getByRole('status')).toContainText('10.1000/art');
  expect(dep.metadata.related_identifiers).toEqual([
    { identifier: '10.1000/art', relation: 'isPreviousVersionOf' },
  ]);
});
