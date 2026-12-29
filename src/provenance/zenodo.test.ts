import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeZenodo } from './fake-zenodo.ts';
import {
  findDeposit,
  linkArticle,
  publish,
  putFile,
  readDeposition,
  setMetadata,
  startDraft,
  zenodoProblem,
} from './zenodo.ts';

const file = (path: string) => ({ path, bytes: new Uint8Array([1]) });

describe('Zenodo', () => {
  const setUp = () => {
    const site = new FakeZenodo();
    return {
      site,
      deps: { fetch: site.fetch, token: 'secret', sandbox: false },
    };
  };

  test('a draft reserves a DOI, takes files, and is published', async () => {
    const { site, deps } = setUp();
    const draft = await startDraft(deps);
    assert.equal(draft.doi, `10.5281/zenodo.${draft.id}`);
    assert.equal(draft.published, false);
    await setMetadata(deps, draft.id, { title: 'T' });
    await putFile(deps, draft.bucket, file('a b.tex'));
    assert.deepEqual(
      [...site.deposits.get(draft.id)!.files.keys()],
      ['a b.tex']
    );
    const done = await publish(deps, draft.id);
    assert.equal(done.published, true);
    assert.match(done.conceptDoi, /^10\.5281/);
  });

  test('the next version starts empty and keeps the concept DOI', async () => {
    const { site, deps } = setUp();
    const first = await startDraft(deps);
    await putFile(deps, first.bucket, file('old.tex'));
    const { conceptDoi } = await publish(deps, first.id);
    const second = await startDraft(deps, first.id);
    assert.notEqual(second.id, first.id);
    assert.deepEqual(second.files, []);
    assert.equal(site.deposits.get(second.id)!.files.size, 0);
    // A draft left from before is used, though asking for one is refused.
    assert.equal((await startDraft(deps, first.id)).id, second.id);
    assert.equal((await publish(deps, second.id)).conceptDoi, conceptDoi);
  });

  test('refused with no draft to use, the refusal is what is said', async () => {
    const { site, deps } = setUp();
    const first = await startDraft(deps);
    await publish(deps, first.id);
    site.answers.set(
      `POST /${first.id}/actions/newversion`,
      () => new Response('{"message":"Not the latest."}', { status: 400 })
    );
    await assert.rejects(startDraft(deps, first.id), /Not the latest/);
  });

  test('linking the article keeps what the record says', async () => {
    const { site, deps } = setUp();
    const { id } = await startDraft(deps);
    const related = { identifier: '10.1/x', relation: 'cites' };
    await setMetadata(deps, id, { title: 'T', related_identifiers: [related] });
    await publish(deps, id);
    await linkArticle(deps, id, '10.1/article');
    await linkArticle(deps, id, '10.1/article');
    const { metadata, editing } = site.deposits.get(id)!;
    assert.equal(metadata.title, 'T');
    assert.deepEqual(metadata.related_identifiers, [
      related,
      { identifier: '10.1/article', relation: 'isPreviousVersionOf' },
    ]);
    assert.equal(editing, false);
  });

  test('a link that fails leaves no half-edited record', async () => {
    const { site, deps } = setUp();
    const { id } = await startDraft(deps);
    await publish(deps, id);
    site.answers.set(`PUT /${id}`, () => new Response('', { status: 500 }));
    await assert.rejects(linkArticle(deps, id, '10.1/a'), /having trouble/);
    assert.equal(site.calls.at(-1), `POST /${id}/actions/discard`);
  });

  test('the token goes to Zenodo only', async () => {
    const { site, deps } = setUp();
    await assert.rejects(
      putFile(deps, 'https://evil.example/files', file('x')),
      /another site/
    );
    await assert.rejects(
      putFile({ ...deps, sandbox: true }, 'https://zenodo.org/f', file('x')),
      /another site/
    );
    assert.deepEqual(site.calls, []);
  });

  test('a deposit deleted on Zenodo is null; other failures are not', async () => {
    const { deps } = setUp();
    assert.equal(await findDeposit(deps, 5), null);
    await assert.rejects(findDeposit({ ...deps, token: 'x' }, 5), /token/);
    await assert.rejects(
      startDraft({
        ...deps,
        fetch: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
      /Couldn’t reach zenodo\.org/
    );
  });
});

test('what Zenodo refuses, in words', () => {
  assert.match(zenodoProblem(403, null), /deposit:write/);
  assert.match(zenodoProblem(429, null), /Wait a minute/);
  assert.equal(
    zenodoProblem(400, {
      message: 'Validation error.',
      errors: [
        { field: 'metadata.title', message: 'Too short.' },
        { field: 'metadata.creators', messages: ['Missing.', 'Bad.'] },
        {},
      ],
    }),
    'Zenodo refused: Validation error. title: Too short. creators: Missing. Bad.'
  );
  assert.equal(zenodoProblem(400, '<p>'), 'Zenodo refused (status 400).');
});

test('an answer that is no deposit', () => {
  assert.throws(() => readDeposition(null), /not a deposit/);
  assert.deepEqual(readDeposition({ id: 1, files: [{}, 3] }), {
    id: 1,
    doi: '',
    conceptDoi: '',
    published: false,
    url: '',
    bucket: '',
    latestDraft: '',
    files: [],
  });
});
