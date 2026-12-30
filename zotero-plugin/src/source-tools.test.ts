import { test } from 'node:test';
import assert from 'node:assert';
import { runTool, ToolError, TOOLS } from './tools.ts';
import { material } from './source-tools.ts';
import { fakePort, IPCC, ODUM } from './fake-port.ts';
import type { PortAnnotation, PortItem } from './port.ts';
import type { FullTextResult, ItemAnnotations } from './protocol.ts';

const SUPPLEMENT: PortItem = {
  ...ODUM,
  key: 'SUPP2345',
  attachments: [
    { key: 'HTML2345', title: 'Snapshot', contentType: 'text/html' },
    { key: 'ZIPF2345', title: 'Data', contentType: 'application/zip' },
    ...ODUM.attachments,
  ],
};
const NOTES: Record<string, PortAnnotation[]> = {
  PDFK2345: [
    {
      key: 'ANNO0001',
      type: 'highlight',
      text: 'Emergy is energy memory.',
      comment: 'His definition.',
      pageLabel: '7',
      tags: ['definition'],
    },
    {
      key: 'ANNO0002',
      type: 'ink',
      text: '',
      comment: '',
      pageLabel: '8',
      tags: [],
    },
  ],
};
const PAGES = [
  'Energy is the currency of systems.',
  'Emergy is energy memory. Solar emjoules measure it.',
  'References',
];
const TEXTS = { PDFK2345: PAGES.join('\f'), HTML2345: '  ' };
const port = () =>
  fakePort([ODUM, IPCC, SUPPLEMENT], [], [], {
    annotations: NOTES,
    texts: TEXTS,
  });
const annotations = async (args: object) =>
  (await runTool(port(), 'get_annotations', args)) as ItemAnnotations;
const fulltext = async (args: object, p = port()) =>
  (await runTool(p, 'get_fulltext', args)) as FullTextResult;
const says = (pattern: RegExp) => (e: unknown) =>
  e instanceof ToolError && pattern.test(e.message);

test('both are read tools', () => {
  for (const name of ['get_annotations', 'get_fulltext'])
    assert.strictEqual(TOOLS.find((t) => t.name === name)?.scope, 'read');
});

test('get_annotations: what the reader marked, with page labels; empty marks left out', async () => {
  assert.deepStrictEqual(await annotations({ key: 'ABCD2345' }), {
    annotations: [
      {
        key: 'ANNO0001',
        attachment: 'PDFK2345',
        type: 'highlight',
        text: 'Emergy is energy memory.',
        comment: 'His definition.',
        pageLabel: '7',
        tags: ['definition'],
      },
    ],
    more: false,
  });
  assert.deepStrictEqual(await annotations({ key: 'WXYZ6789' }), {
    annotations: [],
    more: false,
  });
  await assert.rejects(
    annotations({ key: 'ZZZZ9999' }),
    says(/No item with key ZZZZ9999/)
  );
});

test('get_annotations: at most `limit`, and says when there are more', async () => {
  const many = Array.from({ length: 3 }, (_, i) => ({
    ...NOTES.PDFK2345[0],
    key: `ANNO000${i}`,
  }));
  const r = (await runTool(
    fakePort([ODUM], [], [], { annotations: { PDFK2345: many } }),
    'get_annotations',
    { key: 'ABCD2345', limit: 2 }
  )) as ItemAnnotations;
  assert.strictEqual(r.annotations.length, 2);
  assert.strictEqual(r.more, true);
});

test('get_fulltext: a part at a time, with where the next begins', async () => {
  const first = await fulltext({ key: 'ABCD2345', max_chars: 1000 });
  assert.deepStrictEqual(first, {
    attachment: ODUM.attachments[0],
    length: TEXTS.PDFK2345.length,
    parts: [{ offset: 0, page: 1, text: TEXTS.PDFK2345 }],
    nextOffset: null,
  });
  const long = 'x'.repeat(2500);
  const p = fakePort([ODUM], [], [], { texts: { PDFK2345: long } });
  const a = await fulltext({ key: 'ABCD2345', max_chars: 1000 }, p);
  assert.strictEqual(a.parts[0].text.length, 1000);
  // No page breaks in the text: no page claimed.
  assert.strictEqual(a.parts[0].page, null);
  assert.strictEqual(a.nextOffset, 1000);
  const c = await fulltext(
    { key: 'ABCD2345', max_chars: 1000, offset: 2000 },
    p
  );
  assert.strictEqual(c.parts[0].text.length, 500);
  assert.strictEqual(c.nextOffset, null);
  await assert.rejects(
    fulltext({ key: 'ABCD2345', offset: 2500 }, p),
    says(/2500 characters long/)
  );
});

test('get_fulltext: PDFs before snapshots, files without text skipped, or the attachment asked for', async () => {
  const p = port();
  const r = await fulltext({ key: 'SUPP2345' }, p);
  assert.strictEqual(r.attachment.key, 'PDFK2345');
  assert.deepStrictEqual(
    p.calls.filter((c) => c.startsWith('text')),
    ['text PDFK2345']
  );
  await assert.rejects(
    fulltext({ key: 'SUPP2345', attachment: 'HTML2345' }),
    says(/no text Zotero can read/)
  );
  await assert.rejects(
    fulltext({ key: 'SUPP2345', attachment: 'NOPE2345' }),
    says(/no attachment NOPE2345/)
  );
  await assert.rejects(
    fulltext({ key: 'WXYZ6789' }),
    says(/no text Zotero can read/)
  );
  await assert.rejects(fulltext({ key: 'ZZZZ9999' }), says(/No item with key/));
});

test('get_fulltext with a query: the passages with most of its words, in reading order, with pages', async () => {
  const filler = 'Nothing to see in this sentence. '.repeat(60);
  const text = `Energy alone. ${filler}\fOnly memory here. ${filler}\fEmergy is energy memory. ${filler}`;
  const p = fakePort([ODUM], [], [], { texts: { PDFK2345: text } });
  const r = await fulltext(
    { key: 'ABCD2345', query: 'Emergy, energy MEMORY', max_chars: 1000 },
    p
  );
  assert.strictEqual(r.nextOffset, null);
  assert.ok(r.parts.reduce((n, x) => n + x.text.length, 0) <= 1000);
  const best = r.parts.find((x) => x.text.includes('Emergy is energy memory.'));
  assert.strictEqual(best?.page, 3);
  assert.strictEqual(
    text.slice(best!.offset, best!.offset + best!.text.length),
    best!.text
  );
  const none = await fulltext({ key: 'ABCD2345', query: 'photosynthesis' }, p);
  assert.deepStrictEqual(none.parts, []);
  await assert.rejects(
    fulltext({ key: 'ABCD2345', query: '…' }, p),
    says(/words to look for/)
  );
});

test('material: abstract, marks and the reader’s own notes, not an agent’s', async () => {
  const port = fakePort(
    [{ ...ODUM, fields: { ...ODUM.fields, abstractNote: 'On emergy.' } }],
    [],
    [],
    {
      annotations: {
        PDFK2345: [
          { ...MARK, key: 'M1', text: 'Emergy is memory', comment: 'Nice' },
          { ...MARK, key: 'M2', text: '', comment: '' },
        ],
      },
    }
  );
  await port.addChildNote(ODUM.key, '<p>Read <b>twice</b></p>', []);
  await port.addChildNote(ODUM.key, '<p>A model’s</p>', ['added-by-ai']);
  assert.deepStrictEqual(await material(port, ODUM.key), {
    key: ODUM.key,
    title: ODUM.fields.title,
    creators: ['Odum, Howard T.'],
    year: '1996',
    abstract: 'On emergy.',
    annotations: [
      { text: 'Emergy is memory', comment: 'Nice', pageLabel: '3' },
    ],
    notes: ['Read twice'],
  });
  const bare = await material(fakePort([IPCC]), IPCC.key);
  assert.deepStrictEqual([bare.abstract, bare.annotations], ['', []]);
  await assert.rejects(material(port, 'ZZZZ9999'), /No item/);
});

const MARK: PortAnnotation = {
  key: '',
  type: 'highlight',
  text: '',
  comment: '',
  pageLabel: '3',
  tags: [],
};
