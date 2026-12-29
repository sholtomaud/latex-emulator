import { describe, it } from 'node:test';
import assert from 'node:assert';
import { draftParagraph, insertionAt } from './draft.ts';

const doc = (preamble: string) =>
  `\\documentclass{article}\n${preamble}\\begin{document}\nOne.\n\nTwo.\n\\end{document}\n`;
const NATBIB = doc('\\usepackage{natbib}\n');
const source = (citationKey: string) => ({
  key: 'ABCD2345',
  title: 'T',
  citationKey,
});

describe('a zettel as a draft paragraph', () => {
  it('is its claim, its text and a citation of its sources', () => {
    assert.strictEqual(
      draftParagraph(
        {
          title: 'Emergy counts the energy it took',
          body: 'Odum’s 100% measure, $E = mc^2$.\n\nIt is *not* exergy.',
          sources: [source('odum1996'), source('brown2004'), source('')],
        },
        NATBIB
      ),
      "Emergy counts the energy it took.\nOdum's 100\\% measure, $E = mc^2$.\n\nIt is \\emph{not} exergy \\citep{odum1996,brown2004}."
    );
  });
  it('cites with \\cite where natbib isn’t loaded, and not without a source', () => {
    const z = { title: 'Growth has limits?', body: '', sources: [source('k')] };
    assert.strictEqual(
      draftParagraph(z, doc('')),
      'Growth has limits \\cite{k}?'
    );
    assert.strictEqual(
      draftParagraph({ ...z, sources: [] }, NATBIB),
      'Growth has limits?'
    );
  });
  it('keeps LaTeX as written, and what it cites already', () => {
    assert.strictEqual(
      draftParagraph(
        {
          title: 'A claim',
          body: 'As \\citet{odum1996} says, \\emph{so}.',
          sources: [source('odum1996')],
        },
        NATBIB
      ),
      'A claim.\nAs \\citet{odum1996} says, \\emph{so}.'
    );
  });
  it('puts the citation after a list, on its own line', () => {
    assert.match(
      draftParagraph(
        { title: 'A', body: '- one\n- two', sources: [source('k')] },
        NATBIB
      ),
      /\\end\{itemize\}\n\\citep\{k\}\.$/
    );
  });
});

describe('where a paragraph goes', () => {
  const put = (text: string, offset: number) => {
    const e = insertionAt(text, offset, 'NEW');
    assert.strictEqual(
      (text.slice(0, e.start) + e.text + text.slice(e.end)).slice(
        e.at,
        e.at + 3
      ),
      'NEW'
    );
    return text.slice(0, e.start) + e.text + text.slice(e.end);
  };
  it('is after the paragraph pointed at, never inside it', () => {
    assert.strictEqual(
      put(NATBIB, NATBIB.indexOf('ne.')),
      NATBIB.replace('One.', 'One.\n\nNEW')
    );
    assert.strictEqual(
      put(NATBIB, NATBIB.indexOf('Two.')),
      NATBIB.replace('Two.', 'Two.\n\nNEW')
    );
  });
  it('is on the blank line pointed at', () => {
    assert.strictEqual(
      put(NATBIB, NATBIB.indexOf('Two') - 1),
      NATBIB.replace('One.', 'One.\n\nNEW')
    );
  });
  it('stays in the body', () => {
    assert.strictEqual(
      put(NATBIB, NATBIB.length),
      NATBIB.replace('Two.', 'Two.\n\nNEW')
    );
    const empty = '\\begin{document}\n\n\\end{document}';
    assert.strictEqual(
      put(empty, 0),
      '\\begin{document}\nNEW\n\\end{document}'
    );
  });
});
