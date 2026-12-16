import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  importReview,
  reviewLink,
  sharedDocument,
  importSummary,
  shareMessage,
  LONG_LINK,
  replyLink,
  replyMessage,
  reviewQuote,
} from './review.ts';

const SOURCE = String.raw`\documentclass{article}
\begin{document}
Energy flows \citep{odum}. Energy flows again.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}`;

describe('sharing a document for review (ADR 0031)', () => {
  test('the document carries only the .bib entries it cites', () => {
    const doc = sharedDocument({
      id: 'd1',
      name: 'Draft',
      source: SOURCE,
      bibSources: {
        refs: '@book{odum, title={A}}\n\n@book{other, title={B}}\n',
        unrelated: '@misc{x, title={X}}',
      },
    });
    assert.deepEqual(Object.keys(doc.bib), ['refs']);
    assert.match(doc.bib.refs, /odum/);
    assert.doesNotMatch(doc.bib.refs, /other/);
    assert.equal(doc.source, SOURCE);
  });

  test('the link: the app’s review page with the fragment', () => {
    assert.equal(
      reviewLink('https://x.github.io', '/latex-emulator/', 'doc=1.abc'),
      'https://x.github.io/latex-emulator/review#doc=1.abc'
    );
    assert.equal(
      reviewLink('http://localhost:5173', '/', 'doc=1.abc'),
      'http://localhost:5173/review#doc=1.abc'
    );
  });

  test('comments are anchored where their quote is', () => {
    const r = importReview(SOURCE, [
      { quote: 'Energy flows', occurrence: 1, text: 'Repeated?' },
      { quote: 'Not in the source', occurrence: 0, text: 'Lost one' },
      { quote: 'x', occurrence: 0, text: '   ' },
    ]);
    assert.equal(r.items.length, 2);
    assert.equal(
      SOURCE.slice(r.items[0].anchor.start, r.items[0].anchor.end),
      'Energy flows'
    );
    assert.equal(r.items[0].anchor.start, SOURCE.indexOf('Energy flows again'));
    assert.equal(r.items[0].text, 'Repeated?');
    // One not found goes on the first line, saying what it was on.
    assert.deepEqual(r.items[1].anchor, {
      start: 0,
      end: '\\documentclass{article}'.length,
      quote: '\\documentclass{article}',
    });
    assert.equal(r.items[1].text, 'On “Not in the source”: Lost one');
    assert.equal(r.unmatched, 1);
  });

  test('the summary', () => {
    assert.equal(
      importSummary('Alex', 'Draft', 3, 1),
      'Added 3 comments from Alex to “Draft”. 1 quote wasn’t found in the source; it is on the first line.'
    );
    assert.equal(
      importSummary('Alex', 'Draft', 1, 0),
      'Added 1 comment from Alex to “Draft”.'
    );
    assert.equal(
      importSummary('', 'Draft', 0, 0),
      'That link had no comments in it.'
    );
  });

  test('sharing says the document is in the link, and warns when it is long', () => {
    assert.equal(
      shareMessage(1200, true),
      'Link copied. Anyone with it can read this document and comment; the document is inside the link, nothing is uploaded.'
    );
    assert.match(shareMessage(1200, false), /^Copy the link below\./);
    assert.match(
      shareMessage(LONG_LINK + 1, true),
      /long link .* may cut it short/
    );
  });

  test('a selection becomes a quote and which copy of it this is', () => {
    assert.deepEqual(
      reviewQuote('1 Energy\nEnergy flows. Energy', '  Energy\n flows '),
      { quote: 'Energy flows', occurrence: 1 }
    );
    assert.equal(reviewQuote('x', '  \n '), null);
    const long = reviewQuote('', 'word '.repeat(200));
    assert.equal(long!.quote.length <= 400, true);
  });

  test('a reply link goes to the app, with the comments in its fragment', () => {
    assert.equal(
      replyLink('https://x.io', '/latex-emulator/', 'comments=1.abc'),
      'https://x.io/latex-emulator/#comments=1.abc'
    );
    assert.equal(replyLink('http://l', '/', 'c'), 'http://l/#c');
    assert.match(replyMessage(2, true), /^Link with your 2 comments copied\./);
    assert.match(
      replyMessage(1, false),
      /^Copy the link below: it has your comment\./
    );
  });
});
