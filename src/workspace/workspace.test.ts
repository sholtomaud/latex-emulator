import { describe, test } from 'node:test';
import assert from 'node:assert';
import { Workspace, NEW_DOCUMENT_SOURCE } from './workspace.ts';
import type { WorkspaceState } from './workspace.ts';
import { MemoryRepository } from '../storage/memory-repository.ts';
import { createHash } from 'node:crypto';

function setup(
  options: { repo?: MemoryRepository; activeId?: string | null } = {}
) {
  const repo = options.repo ?? new MemoryRepository();
  let clock = 1000;
  let ids = 0;
  let activeId = options.activeId ?? null;
  const states: WorkspaceState[] = [];
  const workspace = new Workspace(repo, {
    now: () => ++clock,
    newId: () => `doc-${++ids}`,
    prefs: {
      getActiveId: () => activeId,
      setActiveId: (id) => (activeId = id),
    },
    publish: (s) => states.push(s),
  });
  return {
    repo,
    workspace,
    states,
    last: () => states.at(-1)!,
    active: () => activeId,
  };
}

const SAMPLE = { name: 'A Short Example', source: '\\title{A Short Example}' };

describe('Workspace', () => {
  test('first run creates and opens the sample document', async () => {
    const { workspace, last, repo } = setup();
    await workspace.init(SAMPLE);
    assert.strictEqual(last().documents.length, 1);
    assert.strictEqual(last().documents[0].name, 'A Short Example');
    assert.strictEqual(last().activeId, 'doc-1');
    assert.strictEqual(last().activeSource, SAMPLE.source);
    assert.strictEqual((await repo.list()).length, 1);
  });

  test('later runs reopen the remembered document', async () => {
    const repo = new MemoryRepository();
    await repo.put({
      id: 'x',
      name: 'X',
      source: 'x',
      createdAt: 1,
      updatedAt: 5,
    });
    await repo.put({
      id: 'y',
      name: 'Y',
      source: 'y',
      createdAt: 1,
      updatedAt: 9,
    });
    const { workspace, last } = setup({ repo, activeId: 'x' });
    await workspace.init(SAMPLE);
    assert.strictEqual(last().activeId, 'x');
    assert.strictEqual(last().activeSource, 'x');
  });

  test('without a remembered document, the most recently edited one opens', async () => {
    const repo = new MemoryRepository();
    await repo.put({
      id: 'x',
      name: 'X',
      source: 'x',
      createdAt: 1,
      updatedAt: 5,
    });
    await repo.put({
      id: 'y',
      name: 'Y',
      source: 'y',
      createdAt: 1,
      updatedAt: 9,
    });
    const { workspace, last } = setup({ repo, activeId: 'gone' });
    await workspace.init(SAMPLE);
    assert.strictEqual(last().activeId, 'y');
  });

  test('init again re-reads storage: documents removed there are gone', async () => {
    const { workspace, repo, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await repo.delete('doc-1');
    await workspace.init(SAMPLE);
    assert.deepStrictEqual(
      last().documents.map((d) => d.id),
      ['doc-2']
    );
  });

  test('documents are listed most recently edited first', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await workspace.open('doc-1');
    await workspace.save('edited');
    assert.deepStrictEqual(
      last().documents.map((d) => d.id),
      ['doc-1', 'doc-2']
    );
  });

  test('create makes a uniquely named document from the template and opens it', async () => {
    const { workspace, last, active } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await workspace.create();
    assert.deepStrictEqual(
      last()
        .documents.map((d) => d.name)
        .sort(),
      ['A Short Example', 'Untitled', 'Untitled 2']
    );
    assert.strictEqual(last().activeSource, NEW_DOCUMENT_SOURCE);
    assert.strictEqual(active(), last().activeId);
  });

  test('save updates the active document; saving unchanged text is a no-op', async () => {
    const { workspace, repo, states } = setup();
    await workspace.init(SAMPLE);
    await workspace.save('new text');
    assert.strictEqual((await repo.get('doc-1'))!.source, 'new text');
    const count = states.length;
    await workspace.save('new text');
    assert.strictEqual(states.length, count);
  });

  test('a failed save is not mistaken for a saved one: the next save writes again', async () => {
    const { workspace, repo } = setup();
    await workspace.init(SAMPLE);
    const put = repo.put.bind(repo);
    repo.put = async () => {
      throw new Error('The database connection is closing.');
    };
    await assert.rejects(workspace.save('edited'), /closing/);
    repo.put = put;
    await workspace.save('edited');
    assert.strictEqual((await repo.get('doc-1'))?.source, 'edited');
  });

  test('create can start from a name and some text', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create('Cover letter', 'Dear editor');
    assert.strictEqual(last().activeSource, 'Dear editor');
    assert.ok(last().documents.some((d) => d.name === 'Cover letter'));
  });

  test('rename trims, keeps names unique, and ignores empty names', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await workspace.rename('doc-2', '  A Short Example ');
    assert.strictEqual(
      last().documents.find((d) => d.id === 'doc-2')!.name,
      'A Short Example 2'
    );
    await workspace.rename('doc-2', '   ');
    assert.strictEqual(
      last().documents.find((d) => d.id === 'doc-2')!.name,
      'A Short Example 2'
    );
    await workspace.rename('doc-2', 'Paper');
    assert.strictEqual(
      last().documents.find((d) => d.id === 'doc-2')!.name,
      'Paper'
    );
  });

  test('renaming to its own name (any case) keeps it', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.rename('doc-1', 'a short example');
    assert.strictEqual(last().documents[0].name, 'a short example');
  });

  test('deleting the open document opens the next most recent one', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await workspace.delete('doc-2');
    assert.deepStrictEqual(
      last().documents.map((d) => d.id),
      ['doc-1']
    );
    assert.strictEqual(last().activeId, 'doc-1');
  });

  test('deleting the last document leaves a fresh Untitled one', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.delete('doc-1');
    assert.strictEqual(last().documents.length, 1);
    assert.strictEqual(last().documents[0].name, 'Untitled');
    assert.strictEqual(last().activeSource, NEW_DOCUMENT_SOURCE);
  });

  test('deleting another document keeps the open one', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    await workspace.delete('doc-1');
    assert.strictEqual(last().activeId, 'doc-2');
  });

  test('import creates a document named after the file', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.importFile('my_paper.tex', '\\section{X}');
    assert.strictEqual(last().activeSource, '\\section{X}');
    assert.ok(last().documents.some((d) => d.name === 'my paper'));
  });

  test('exportActive gives the file name and exact source', async () => {
    const { workspace } = setup();
    await workspace.init(SAMPLE);
    assert.deepStrictEqual(workspace.exportActive(), {
      fileName: 'a-short-example.tex',
      text: SAMPLE.source,
    });
  });

  test('exportDocument exports any document by id', async () => {
    const { workspace } = setup();
    await workspace.init(SAMPLE);
    await workspace.create();
    assert.deepStrictEqual(workspace.exportDocument('doc-1'), {
      fileName: 'a-short-example.tex',
      text: SAMPLE.source,
    });
    assert.strictEqual(workspace.exportDocument('nope'), null);
  });

  test('opening an unknown id changes nothing', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.open('nope');
    assert.strictEqual(last().activeId, 'doc-1');
  });

  test('operations on unknown ids are ignored', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.rename('nope', 'x');
    await workspace.delete('nope');
    assert.strictEqual(last().documents.length, 1);
  });

  test('the new-document template is a valid article skeleton', () => {
    assert.match(
      NEW_DOCUMENT_SOURCE,
      /\\documentclass\[11pt,a4paper\]\{article\}/
    );
    assert.match(
      NEW_DOCUMENT_SOURCE,
      /\\begin\{document\}[\s\S]*\\end\{document\}/
    );
  });
});

describe('Workspace versions', () => {
  test('the first saved patch is 0.0.1, with the hash of the exact source', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    const v = await workspace.saveVersion();
    assert.strictEqual(v.version, '0.0.1');
    assert.strictEqual(v.created, true);
    assert.strictEqual(
      v.sha256,
      createHash('sha256').update(SAMPLE.source, 'utf8').digest('hex')
    );
    assert.deepStrictEqual(
      last().versions.map((x) => x.version),
      ['0.0.1']
    );
  });

  test('saving unchanged text as a patch reuses the latest version, and says so', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    const a = await workspace.saveVersion();
    const b = await workspace.saveVersion('patch');
    assert.strictEqual(b.id, a.id);
    assert.strictEqual(b.created, false);
    assert.strictEqual(last().versions.length, 1);
  });

  test('changes bump the patch; minor and major bump on request', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.saveVersion();
    await workspace.save('edit 1');
    await workspace.saveVersion();
    await workspace.saveVersion('minor'); // explicit bump even without edits
    await workspace.save('edit 2');
    await workspace.saveVersion('major');
    assert.deepStrictEqual(
      last().versions.map((x) => x.version),
      ['1.0.0', '0.1.0', '0.0.2', '0.0.1']
    );
  });

  test('versions belong to their document and load when it opens', async () => {
    const { workspace, last } = setup();
    await workspace.init(SAMPLE);
    await workspace.saveVersion('minor');
    await workspace.create();
    assert.deepStrictEqual(last().versions, []);
    await workspace.open('doc-1');
    assert.deepStrictEqual(
      last().versions.map((x) => x.version),
      ['0.1.0']
    );
  });

  test('a version exports as a .tex file named with its version', async () => {
    const { workspace } = setup();
    await workspace.init(SAMPLE);
    const v = await workspace.saveVersion('minor');
    await workspace.save('later edit');
    assert.deepStrictEqual(workspace.exportVersion(v.id), {
      fileName: 'a-short-example-v0.1.0.tex',
      text: SAMPLE.source,
    });
    assert.strictEqual(workspace.exportVersion('nope'), null);
  });

  test('a preprint of a version carries its source, stamp and file title', async () => {
    const { workspace } = setup();
    await workspace.init(SAMPLE);
    const v = await workspace.saveVersion('minor');
    const p = workspace.preprintOf(v.id)!;
    assert.strictEqual(p.source, SAMPLE.source);
    assert.strictEqual(p.title, 'a-short-example-v0.1.0-preprint');
    assert.deepStrictEqual(p.stamp, {
      version: '0.1.0',
      date: v.createdAt,
      sha256: v.sha256,
    });
    assert.strictEqual(workspace.preprintOf('nope'), null);
  });

  test('a version can be labelled, relabelled and unlabelled; the label is stored', async () => {
    const { workspace, last, repo } = setup();
    await workspace.init(SAMPLE);
    const v = await workspace.saveVersion('major');
    await workspace.setVersionLabel(v.id, '  submitted ');
    assert.strictEqual(last().versions[0].label, 'submitted');
    assert.strictEqual(
      (await repo.listVersions('doc-1'))[0].label,
      'submitted'
    );
    // The text and its hash don't change: same version, new status.
    await workspace.setVersionLabel(v.id, 'published');
    assert.strictEqual(last().versions[0].label, 'published');
    assert.strictEqual(last().versions[0].sha256, v.sha256);
    await workspace.setVersionLabel(v.id, '');
    assert.strictEqual(last().versions[0].label, undefined);
    assert.strictEqual((await repo.listVersions('doc-1'))[0].label, undefined);
    // Unknown versions are ignored.
    await workspace.setVersionLabel('nope', 'x');
  });

  test('a label goes in the download name, the preprint title and stamp', async () => {
    const { workspace } = setup();
    await workspace.init(SAMPLE);
    const v = await workspace.saveVersion('major');
    await workspace.setVersionLabel(v.id, 'Under Review');
    assert.strictEqual(
      workspace.exportVersion(v.id)!.fileName,
      'a-short-example-v1.0.0-under-review.tex'
    );
    const p = workspace.preprintOf(v.id)!;
    assert.strictEqual(p.title, 'a-short-example-v1.0.0-under-review');
    assert.strictEqual(p.stamp.label, 'Under Review');
    // "preprint" isn't said twice.
    await workspace.setVersionLabel(v.id, 'preprint');
    assert.strictEqual(
      workspace.preprintOf(v.id)!.title,
      'a-short-example-v1.0.0-preprint'
    );
  });

  test('versions read from a project folder join the history, newest first', async () => {
    const { workspace, last, repo } = setup();
    await workspace.init(SAMPLE);
    await workspace.saveVersion('minor'); // 0.1.0, already here
    const sha = (s: string) =>
      createHash('sha256').update(s, 'utf8').digest('hex');
    const added = await workspace.importVersions([
      {
        version: '0.2.0',
        createdAt: 5000,
        sha256: sha('two'),
        source: 'two',
        label: 'submitted',
      },
      { version: '0.1.0', createdAt: 5, sha256: sha('other'), source: 'other' },
      { version: '0.0.1', createdAt: 3, sha256: sha('one'), source: 'one' },
    ]);
    assert.strictEqual(added, 2);
    assert.deepStrictEqual(
      last().versions.map((x) => [x.version, x.label]),
      [
        ['0.2.0', 'submitted'],
        ['0.1.0', undefined],
        ['0.0.1', undefined],
      ]
    );
    const stored = await repo.listVersions('doc-1');
    assert.deepStrictEqual(
      stored.map((x) => x.version),
      ['0.2.0', '0.1.0', '0.0.1']
    );
    // The version already here keeps its own text.
    assert.strictEqual(
      stored.find((x) => x.version === '0.1.0')!.source,
      SAMPLE.source
    );
    // The next version follows the newest, wherever it came from.
    await workspace.save('edit');
    assert.strictEqual((await workspace.saveVersion()).version, '0.2.1');
  });

  test('deleting a document deletes its versions', async () => {
    const { workspace, repo } = setup();
    await workspace.init(SAMPLE);
    await workspace.saveVersion();
    await workspace.create();
    await workspace.delete('doc-1');
    assert.deepStrictEqual(await repo.listVersions('doc-1'), []);
  });
});

test('refresh reads what another device changed', async () => {
  const { workspace, last, repo } = setup();
  await workspace.init(SAMPLE);
  const open = last().activeId!;
  const other = { name: 'B', source: 'b', createdAt: 1, updatedAt: 1 };
  await repo.put({ id: 'b', ...other });
  await repo.put({ ...(await repo.get(open))!, source: 'from the phone' });
  await workspace.refresh();
  assert.strictEqual(last().activeId, open);
  assert.strictEqual(last().activeSource, 'from the phone');
  await repo.delete(open);
  await workspace.refresh();
  assert.strictEqual(last().activeId, 'b');
  await repo.delete('b');
  await workspace.refresh();
  assert.strictEqual(last().documents.length, 1);
});
