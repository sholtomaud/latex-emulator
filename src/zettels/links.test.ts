import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  blockAt,
  findAgain,
  followText,
  isLost,
  linkTo,
  linksAt,
  parseLinks,
} from './links.ts';
import type { ZettelLink } from './links.ts';

const DOC = `\\documentclass{article}

\\begin{document}
First paragraph,
over two lines.

Second one.

\\end{document}
`;
const Z = { key: 'K1000001', id: '1a', title: 'Energy counts' };
const quotes = (links: ZettelLink[]) => links.map((l) => l.anchor.quote);

describe('blockAt', () => {
  it('is the paragraph around an offset, in the body only', () => {
    const at = DOC.indexOf('over');
    assert.strictEqual(
      blockAt(DOC, at)?.quote,
      'First paragraph,\nover two lines.'
    );
    const { start } = blockAt(DOC, at)!;
    assert.strictEqual(blockAt(DOC, start)?.start, start);
    assert.strictEqual(
      blockAt(DOC, DOC.indexOf('Second') + 11)?.quote,
      'Second one.'
    );
    assert.strictEqual(blockAt(DOC, 3), null);
    assert.strictEqual(blockAt(DOC, DOC.indexOf('Second') - 1), null);
    assert.strictEqual(blockAt(DOC, DOC.length), null);
  });
  it('takes a text without \\begin{document} as all body', () => {
    assert.strictEqual(blockAt('One.\r\n\r\nTwo.', 9)?.quote, 'Two.');
  });
});

describe('a paragraph’s links', () => {
  const at = DOC.indexOf('Second');
  const links = linkTo([], Z, blockAt(DOC, at)!);

  it('are made once', () => {
    assert.strictEqual(links.length, 1);
    assert.strictEqual(linkTo(links, Z, blockAt(DOC, at)!), links);
    assert.deepStrictEqual(linksAt(links, blockAt(DOC, at + 3)), links);
    assert.deepStrictEqual(linksAt(links, blockAt(DOC, 45)), []);
    assert.deepStrictEqual(linksAt(links, null), []);
  });

  it('follow typing before, inside and at the end of it', () => {
    let text = DOC;
    let now = links;
    const type = (next: string) => {
      now = followText(now, text, next);
      text = next;
    };
    type(text.replace('First', 'The very first'));
    assert.deepStrictEqual(quotes(now), ['Second one.']);
    type(text.replace('Second one.', 'Second one. More'));
    type(text.replace('Second', 'A second'));
    assert.deepStrictEqual(quotes(now), ['A second one. More']);
    const { start, end } = now[0].anchor;
    assert.strictEqual(text.slice(start, end), 'A second one. More');
  });

  it('are lost with the paragraph, and come back with it', () => {
    const without = DOC.replace('Second one.\n\n', '');
    const lost = followText(links, DOC, without);
    assert.ok(isLost(lost[0]));
    assert.deepStrictEqual(linksAt(lost, blockAt(without, 45)), []);
    assert.deepStrictEqual(followText(lost, without, DOC), links);
  });

  it('are found again in a text changed elsewhere', () => {
    const moved = DOC.replace('First', 'Second one.\n\nZero.\n\nFirst').replace(
      'lines.\n\nSecond one.',
      'lines.'
    );
    const found = findAgain(links, moved);
    assert.strictEqual(found[0].anchor.start, moved.indexOf('Second'));
    // A paragraph deleted letter by letter isn't found in any word.
    const s = { ...links[0], anchor: { start: 5, end: 5, quote: 'S' } };
    assert.ok(isLost(findAgain([s], moved)[0]));
    // The whole text replaced by one without it.
    assert.ok(isLost(followText(links, DOC, 'Something else.')[0]));
  });
});

it('reads back only what it wrote', () => {
  const links = linkTo([], Z, blockAt(DOC, DOC.indexOf('Second'))!);
  assert.deepStrictEqual(parseLinks(JSON.parse(JSON.stringify(links))), links);
  assert.deepStrictEqual(
    parseLinks([
      null,
      3,
      { key: 'K' },
      { ...links[0], anchor: { start: 'x' } },
    ]),
    []
  );
  assert.deepStrictEqual(parseLinks('x'), []);
});
