import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkspaceSnapshot } from '../workspace/backup.ts';
import { newPaper } from '../career/submissions.ts';
import { sha256Hex } from '../workspace/versions.ts';
import { fromPaper, toPaper } from './paper.ts';
import type { LatexPaper } from '../embed/api.ts';

const NAME = 'Toilet cistern';
const bare: LatexPaper = {
  id: 'model-1',
  name: NAME,
  source: 'The text.',
  bibFiles: { refs: '@book{odum}' },
  workspace: null,
  images: {},
};
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44,
  0x52, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0, 0, 0, 0, 0,
]);

async function snapshot(): Promise<WorkspaceSnapshot> {
  const digest = await crypto.subtle.digest('SHA-256', PNG);
  const sha256 = Buffer.from(digest).toString('hex');
  return {
    documents: [
      {
        id: 'letter',
        name: 'Cover letter',
        source: 'Dear editor',
        createdAt: 2,
        updatedAt: 9,
      },
      {
        id: 'model-1',
        name: NAME,
        source: 'The text, edited.',
        createdAt: 1,
        updatedAt: 5,
      },
    ],
    versions: [
      {
        id: 'v1',
        documentId: 'model-1',
        version: '0.0.1',
        createdAt: 3,
        sha256: await sha256Hex('The text.'),
        source: 'The text.',
      },
    ],
    bibFiles: [{ name: 'refs', source: '@book{odum2}', updatedAt: 4 }],
    images: [
      {
        id: 'model-1/photo.png',
        documentId: 'model-1',
        name: 'photo.png',
        sha256,
        updatedAt: 4,
      },
    ],
    blobs: [{ sha256, bytes: PNG }],
  };
}

describe('a paper kept by the host', () => {
  test('a paper with only its text needs nothing else kept', async () => {
    const { backup, problem } = await fromPaper(bare, 7);
    assert.equal(problem, false);
    assert.deepEqual(backup.documents, [
      {
        id: 'model-1',
        name: NAME,
        source: 'The text.',
        createdAt: 7,
        updatedAt: 7,
      },
    ]);
    assert.deepEqual(
      backup.bibFiles.map((b) => [b.name, b.source]),
      [['refs', '@book{odum}']]
    );
    const kept = toPaper({ ...backup, blobs: [] }, 'model-1', NAME);
    assert.deepEqual(kept, bare);
  });

  test('records that say nothing are not kept either', () => {
    const at = { createdAt: 1, updatedAt: 1 };
    const kept = toPaper(
      {
        documents: [{ id: 'p', name: NAME, source: 'x', ...at }],
        versions: [],
        bibFiles: [],
        images: [],
        blobs: [],
        comments: [{ documentId: 'p', threads: [], updatedAt: 3 }],
        changes: [
          {
            documentId: 'p',
            source: '',
            tracking: false,
            changes: [],
            updatedAt: 3,
          },
        ],
      },
      'p',
      NAME
    );
    assert.equal(kept.workspace, null);
  });

  test('everything that goes with it comes back, and its text is kept once', async () => {
    const s = await snapshot();
    const kept = toPaper(s, 'model-1', NAME);
    assert.equal(kept.source, 'The text, edited.');
    assert.deepEqual(kept.bibFiles, { refs: '@book{odum2}' });
    assert.ok(!kept.workspace!.includes('The text, edited.'));
    assert.ok(!kept.workspace!.includes('odum2'));
    assert.deepEqual(Object.keys(kept.images), [s.blobs[0].sha256]);

    const { backup, problem } = await fromPaper(kept, 20);
    assert.equal(problem, false);
    // The paper first, whichever was edited last.
    assert.deepEqual(
      backup.documents.map((d) => [d.id, d.source]),
      [
        ['model-1', 'The text, edited.'],
        ['letter', 'Dear editor'],
      ]
    );
    assert.deepEqual(backup.versions, s.versions);
    assert.deepEqual(backup.images, s.images);
    assert.equal(backup.blobs[0].info.type, 'png');
  });

  test('a renamed paper keeps its name', async () => {
    const s = await snapshot();
    s.documents[1].name = 'My paper';
    const { backup } = await fromPaper(toPaper(s, 'model-1', NAME), 20);
    assert.equal(backup.documents[0].id, 'model-1');
    assert.equal(backup.documents[0].name, 'My paper');
  });

  test('a paper the host copied is another one, with all that goes with it', async () => {
    const s = await snapshot();
    const at = (documentId: string) => ({ documentId, updatedAt: 1 });
    const kept = toPaper(
      {
        ...s,
        changes: [
          { ...at('model-1'), source: 'x', tracking: true, changes: [] },
        ],
        aiUse: [
          { ...at('letter'), source: '', blocks: [], versions: [], since: 1 },
        ] as unknown as WorkspaceSnapshot['aiUse'],
        provenance: [{ ...at('model-1'), versions: {} }],
        papers: [newPaper('model-1', NAME), newPaper('elsewhere', 'Other')],
        outreach: [
          { ...at('model-1'), pieces: {} },
        ] as unknown as WorkspaceSnapshot['outreach'],
      },
      'model-1',
      NAME
    );
    const { backup, problem } = await fromPaper({ ...kept, id: 'copy' }, 20);
    assert.equal(problem, false);
    assert.deepEqual(
      backup.documents.map((d) => d.id),
      ['copy', 'copy:letter']
    );
    assert.deepEqual(
      backup.images.map((i) => [i.id, i.documentId]),
      [['copy/photo.png', 'copy']]
    );
    assert.equal(backup.versions[0].documentId, 'copy');
    assert.equal(backup.changes![0].documentId, 'copy');
    assert.equal(backup.aiUse![0].documentId, 'copy:letter');
    assert.equal(backup.provenance![0].documentId, 'copy');
    assert.equal(backup.outreach![0].documentId, 'copy');
    // One without a document here is left alone.
    assert.deepEqual(
      backup.papers!.map((p) => p.id),
      ['copy', 'elsewhere']
    );
    // Once the host has it, it stays as it is.
    const again = await fromPaper(
      toPaper({ ...backup, blobs: s.blobs }, 'copy', NAME),
      20
    );
    assert.deepEqual(again.backup.documents, backup.documents);
  });

  test('the same workspace is kept as the same text', async () => {
    const a = toPaper(await snapshot(), 'model-1', NAME);
    const later = await snapshot();
    later.documents[1].updatedAt = 99;
    assert.equal(toPaper(later, 'model-1', NAME).workspace, a.workspace);
  });

  test('what can’t be read leaves the text to work on, and says so', async () => {
    const newer = toPaper(await snapshot(), 'model-1', NAME).workspace!;
    for (const workspace of [
      '{',
      newer.replace('"version": 1', '"version": 2'),
      newer.replace(/"documents": \[[\s\S]*?\n \]/, '"documents": []'),
    ]) {
      const { backup, problem } = await fromPaper({ ...bare, workspace }, 7);
      assert.equal(problem, true);
      assert.deepEqual(
        backup.documents.map((d) => d.source),
        ['The text.']
      );
    }
  });

  test('without the paper there is nothing to keep', async () => {
    assert.throws(() =>
      toPaper(
        { documents: [], versions: [], bibFiles: [], images: [], blobs: [] },
        'model-1',
        NAME
      )
    );
  });
});
