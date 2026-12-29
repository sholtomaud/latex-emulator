import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBase64 } from './bytes.ts';
import { Depositor } from './depositor.ts';
import { detailsFrom } from './details.ts';
import { FakeArchive } from '../archive/fake-archive.ts';
import { FakeZenodo } from './fake-zenodo.ts';
import { MemoryProvenance, ProvenanceRecords } from './provenance-records.ts';
import { HELLO, RANDOM, REPLY } from './test-timestamp.ts';

const details = {
  ...detailsFrom(''),
  title: 'T',
  abstract: 'A',
  creators: [{ name: 'Lee, Ann', orcid: '', affiliation: '' }],
};
const v = (id = 'v1', version = '0.1.0') => ({
  id,
  documentId: 'd',
  version,
  createdAt: 0,
  sha256: HELLO,
});
const file = (path: string) => ({ path, bytes: new Uint8Array([1]) });

function setUp(token = 'secret') {
  const site = new FakeZenodo();
  let clock = 0;
  const records = new ProvenanceRecords(new MemoryProvenance(), () => ++clock);
  const depositor = new Depositor({
    records,
    fetch: (url, init) => site.fetch(url, init),
    random: () => RANDOM,
    now: () => ++clock,
    token: async (sandbox) => (sandbox ? '' : token),
    files: async () => [file('p.tex'), file('refs.bib')],
  });
  const deposit = async (id = 'v1') =>
    (await records.read('d')).versions[id]?.deposit;
  const said = () => depositor.store.getState();
  return { site, records, depositor, deposit, said };
}

describe('Depositor', () => {
  test('timestamps a version, whichever document is open by then', async () => {
    const { site, records, depositor, said } = setUp();
    await records.open('other');
    site.fetch = async () =>
      new Response(fromBase64(REPLY) as Uint8Array<ArrayBuffer>);
    const d = new Depositor({
      records,
      fetch: (url, init) => site.fetch(url, init),
      random: () => RANDOM,
      now: () => 0,
      token: async () => '',
      files: async () => [],
    });
    assert.equal(await d.timestamp(v()), true);
    assert.match(d.store.getState().status, /v0\.1\.0 is timestamped/);
    const proof = (await records.read('d')).versions.v1.timestamp!;
    assert.equal(proof.reply, REPLY);
    assert.deepEqual(await records.stamp('d', 'v1'), {
      timestampedAt: proof.at,
    });
    assert.equal(records.store.getState().record!.documentId, 'other');
    assert.equal(said().status, '');
    depositor.clear();
  });

  test('draft, PDF, publish; the next version continues it', async () => {
    const { site, records, depositor, deposit, said } = setUp();
    await records.open('d');
    assert.equal(await depositor.draft(v(), details, false), true);
    const draft = (await deposit())!;
    assert.equal(draft.published, false);
    assert.deepEqual(draft.files, ['p.tex', 'refs.bib']);
    assert.match(said().status, new RegExp(`reserved: ${draft.doi}`));
    // Printed on the PDF before it is sent.
    assert.deepEqual(await records.stamp('d', 'v1'), { doi: draft.doi });
    await depositor.addFile(v(), file('p.pdf'));
    await depositor.addFile(v(), file('p.pdf'));
    assert.deepEqual((await deposit())!.files, ['p.tex', 'refs.bib', 'p.pdf']);
    assert.equal(await depositor.publish(v()), true);
    const first = (await deposit())!;
    assert.equal(first.published, true);
    assert.equal(said().status, `Published: https://doi.org/${first.doi}`);
    assert.equal(await depositor.draft(v(), details, false), false);
    assert.match(said().problem, /published already/);
    assert.equal(await depositor.addFile(v(), file('x')), false);

    assert.equal(await depositor.linkArticle(v('v2'), '10.1/a'), false);
    assert.equal(await depositor.linkArticle(v(), '10.1/a'), true);
    assert.equal(
      records.store.getState().record!.details!.articleDoi,
      '10.1/a'
    );

    await depositor.draft(v('v2', '0.2.0'), details, false);
    await depositor.publish(v('v2'));
    const second = (await deposit('v2'))!;
    assert.notEqual(second.doi, first.doi);
    assert.equal(second.conceptDoi, first.conceptDoi);
    assert.equal(site.deposits.size, 2);
  });

  test('says what is missing before anything is sent', async () => {
    const { site, depositor, said } = setUp();
    await depositor.draft(v(), { ...details, title: '', abstract: '' }, false);
    assert.equal(said().problem, 'Zenodo needs a title and an abstract first.');
    await depositor.draft(v(), details, true);
    assert.match(said().problem, /Zenodo Sandbox token/);
    assert.deepEqual(site.calls, []);
    depositor.clear();
    assert.equal(said().problem, '');
  });

  test('a try that failed half way is taken up again', async () => {
    const { site, depositor, deposit, said } = setUp();
    let fail = true;
    const { fetch } = site;
    site.fetch = async (url, init) =>
      fail && url.includes('/files/')
        ? new Response('', { status: 500 })
        : fetch(url, init);
    assert.equal(await depositor.draft(v(), details, false), false);
    assert.match(said().problem, /having trouble/);
    const { id } = (await deposit())!;
    fail = false;
    assert.equal(await depositor.draft(v(), details, false), true);
    assert.equal((await deposit())!.id, id);
    assert.equal(site.deposits.size, 1);
  });

  test('a draft deleted or published on Zenodo itself', async () => {
    const { site, depositor, deposit, said } = setUp();
    await depositor.draft(v(), details, false);
    const { id } = (await deposit())!;
    site.deposits.delete(id);
    assert.equal(await depositor.publish(v()), false);
    assert.match(said().problem, /no longer on Zenodo/);
    await depositor.draft(v(), details, false);
    const next = (await deposit())!;
    assert.notEqual(next.id, id);
    site.deposits.get(next.id)!.published = true;
    assert.equal(await depositor.publish(v()), true);
    assert.equal(site.calls.at(-1), `GET /${next.id}`);

    await depositor.draft(v('v2'), details, false);
    const two = (await deposit('v2'))!;
    site.deposits.get(two.id)!.published = true;
    assert.equal(await depositor.draft(v('v2'), details, false), false);
    assert.equal((await deposit('v2'))!.published, true);
  });

  test('one step at a time', async () => {
    const { depositor } = setUp();
    const first = depositor.draft(v(), details, false);
    assert.equal(await depositor.publish(v()), false);
    depositor.clear();
    assert.equal(await first, true);
  });

  test('an archive.org item counts once it holds the version’s .tex', async () => {
    const { site, records, depositor, said } = setUp();
    const archive = new FakeArchive();
    site.fetch = archive.fetch;
    assert.equal(await depositor.findItem(v(), 'p-1'), false);
    assert.match(said().problem, /isn’t there yet/);
    archive.items.set('p-1', ['other']);
    assert.equal(await depositor.findItem(v(), 'p-1'), false);
    assert.match(said().problem, /exactly the \.tex of v0\.1\.0/);
    const zenodo = { doi: 'x' } as never;
    await records.setProof('d', 'v1', { deposit: zenodo });
    // SHA-1 of the byte 01, which both files hold; the last name wins.
    archive.items.set('p-1', ['bf8b4530d8d246dd74ac53a13471bba17941dff7']);
    const d = new Depositor({
      records,
      fetch: archive.fetch,
      random: () => RANDOM,
      now: () => 9,
      token: async () => '',
      files: async () => [file('p.tex')],
    });
    assert.equal(await d.findItem(v(), 'p-1'), true);
    assert.match(d.store.getState().status, /p\.tex/);
    assert.deepEqual((await records.read('d')).versions.v1.archive, {
      id: 'p-1',
      at: 9,
      same: ['p.tex'],
    });
  });
});
