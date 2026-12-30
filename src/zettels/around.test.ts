import { describe, it } from 'node:test';
import assert from 'node:assert';
import { graphAround, layOut, matching, sectionAt, seedsIn } from './around.ts';
import { blockAt, linkTo } from './links.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';

const z = (
  id: string,
  title: string,
  links: string[] = [],
  cites: string[] = [],
  body = ''
): ZettelNode => ({
  id,
  key: `KEY${id}`,
  title,
  body,
  tags: [],
  links,
  sources: cites.map((c) => ({ key: c, title: c, citationKey: c })),
});

const KASTEN = [
  z('1', 'Energy'),
  z('1a', 'Emergy', ['2'], ['odum1996']),
  z('1a1', 'Transformity'),
  z('2', 'Limits', ['1a']),
  z('3', 'Unrelated', [], ['smith'], 'A long body about frogs'),
];
const DOC = `\\documentclass{article}
\\begin{document}
\\section{One}
Cites \\cite{odum1996}.

\\section{Two}
About limits.
\\end{document}`;

describe('the section around the caret', () => {
  it('has a title and a range', () => {
    const two = sectionAt(DOC, DOC.indexOf('About'));
    assert.strictEqual(two.title, 'Two');
    assert.strictEqual(sectionAt(DOC, DOC.indexOf('Cites')).title, 'One');
    assert.strictEqual(sectionAt(DOC, DOC.length).title, 'Two');
    assert.strictEqual(sectionAt('', 0).title, 'Document');
  });
  it('draws on the zettels linked to its paragraphs or on works it cites', () => {
    const links = linkTo([], KASTEN[3], blockAt(DOC, DOC.indexOf('About'))!);
    const ids = (at: string) =>
      seedsIn(KASTEN, links, DOC, sectionAt(DOC, DOC.indexOf(at)).range);
    assert.deepStrictEqual(ids('Cites'), ['1a']);
    assert.deepStrictEqual(ids('About'), ['2']);
  });
});

describe('the graph', () => {
  it('has the zettels asked for, their links and their places in the sequence', () => {
    const g = graphAround(KASTEN, ['1a'], 10);
    assert.deepStrictEqual(
      g.nodes.map((n) => [n.id, n.near]),
      [
        ['1a', false],
        ['2', true],
        ['1', true],
        ['1a1', true],
      ]
    );
    assert.deepStrictEqual(g.edges, [
      { from: '1a', to: '2', kind: 'link' },
      { from: '1a', to: '1', kind: 'branch' },
      { from: '1a1', to: '1a', kind: 'branch' },
    ]);
    assert.strictEqual(g.more, 0);
  });
  it('is cut to a size, the ones asked for first', () => {
    const g = graphAround(KASTEN, ['1a', '3', 'gone'], 3);
    assert.deepStrictEqual(
      g.nodes.map((n) => n.id),
      ['1a', '3', '2']
    );
    assert.strictEqual(g.more, 2);
    assert.deepStrictEqual(graphAround(KASTEN, [], 3).nodes, []);
  });
  it('is laid out inside its box, apart, and the same each time', () => {
    const g = graphAround(KASTEN, ['1a', '3'], 10);
    const at = layOut(g, 200, 100, 10);
    assert.deepStrictEqual(layOut(g, 200, 100, 10), at);
    for (const p of at) {
      assert.ok(p.x >= 10 && p.x <= 190, String(p.x));
      assert.ok(p.y >= 10 && p.y <= 90, String(p.y));
      for (const q of at)
        if (p !== q)
          assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 15, `${p.x} ${q.x}`);
    }
    const one = layOut(graphAround([KASTEN[4]], ['3'], 5), 200, 100, 10);
    assert.deepStrictEqual(one, [{ x: 100, y: 50 }]);
  });
});

it('search matches every word, in the ID, title, text or tags', () => {
  const ids = (q: string) => matching(KASTEN, q).map((x) => x.id);
  assert.deepStrictEqual(ids(''), ['1', '1a', '1a1', '2', '3']);
  assert.deepStrictEqual(ids('frogs UNRELATED'), ['3']);
  assert.deepStrictEqual(ids('1a'), ['1a', '1a1']);
  assert.deepStrictEqual(ids('odum1996'), ['1a']);
});
