import { test, expect } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { connectZotero, fakeZotero } from '../support/zotero.ts';

/**
 * Zettels drafted for the library by the author's local model (ADR 0070
 * §6): what it would do first, a try that writes nothing, then the inbox.
 */

const WORKS = ['One', 'Two', 'Three'].map((title, i) => ({
  key: `WORK000${i + 1}`,
  title,
}));

test('drafts for a library: planned, tried, run into the inbox, and not repeated', async ({
  page,
}) => {
  // Empty: where a library's drafts are wanted most.
  const kasten: Record<string, unknown>[] = [];
  const calls = await fakeZotero(page, ({ method, params }) => {
    if (method === 'zettels/list') return { zettels: kasten };
    if (method === 'library/list') return { items: WORKS };
    const args = params.arguments as Record<string, unknown>;
    if (method === 'library/material')
      return {
        key: params.key,
        title: 'T',
        creators: [],
        year: '',
        // The last has nothing to read.
        abstract: params.key === 'WORK0003' ? '' : 'Emergy is energy memory.',
        annotations: [],
        notes: [],
      };
    if (params.name === 'zettel_create') {
      const id = String(kasten.length + 1);
      kasten.push({
        id,
        key: `KEY0000${id}`,
        title: args.title,
        body: args.body,
        tags: ['zk/inbox', ...(args.tags as string[])],
        links: [],
        sources: (args.sources as string[]).map((key) => ({
          key,
          title: key,
          citationKey: key,
        })),
      });
      return { zettel: { id } };
    }
    return {};
  });
  const asked: string[] = [];
  await page.route('http://localhost:8080/v1/**', async (route) => {
    asked.push(route.request().postData() ?? '');
    const content = JSON.stringify({
      drafts: [
        {
          title: 'Emergy remembers energy',
          body: 'It counts what was used.',
          quote: 'Emergy is energy memory',
        },
        { title: 'Made up', body: 'x', quote: 'words that are not there' },
      ],
    });
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.goto('/');
  await editorReady(page);
  await connectZotero(page);
  await openView(page, 'Zettels');
  const drafts = page.locator('zettel-drafts');
  const button = (name: string) => drafts.getByRole('button', { name });
  await drafts.getByText('Draft zettels from your library').click();
  await expect(drafts).toContainText('http://localhost:8080/v1');

  await button('See what it would do').click();
  await expect(drafts).toContainText('3 works in your library, 3 not drafted');
  expect(asked).toHaveLength(0);

  await button('Try 3 works').click();
  const samples = drafts.getByRole('list', { name: 'Drafts, not saved' });
  await expect(samples).toContainText('Emergy remembers energy');
  await expect(samples).toContainText('From: “Emergy is energy memory”');
  await expect(samples).not.toContainText('Made up');
  expect(calls.some((c) => c.params.name === 'zettel_create')).toBe(false);

  await button('Draft for 3 works').click();
  await expect(drafts).toContainText(
    'Finished: 3 works looked at, 2 drafts in the inbox, 1 with nothing to read.'
  );
  await expect(page.locator('.zettels-inbox')).toContainText('Inbox (2)');
  expect(asked).toHaveLength(4);

  await button('See what it would do').click();
  await expect(drafts).toContainText('1 not drafted yet');
});
