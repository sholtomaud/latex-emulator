import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changesProtected,
  parseFindings,
  retryMessage,
} from './model-findings.ts';

describe('parseFindings', () => {
  test('reads the object, whatever is around it, and drops what isn’t a finding', () => {
    const reply = `Here:\n\`\`\`json\n${JSON.stringify({
      findings: [
        { quote: 'a', problem: ' one\n two ' },
        { quote: 'b', problem: 'x', replacement: 'b' },
        { quote: ' ', problem: 'x' },
        { quote: 'never read', problem: 'x' },
      ],
    })}\n\`\`\``;
    assert.deepEqual(parseFindings(reply), [
      { quote: 'a', problem: 'one two' },
      { quote: 'b', problem: 'x' },
    ]);
    assert.deepEqual(
      parseFindings('{"findings":[null,{"quote":1,"problem":"x"}]}'),
      []
    );
  });

  test('null for anything else', () => {
    for (const r of ['', 'No problems.', '{"findings": 3}', '{bad}'])
      assert.equal(parseFindings(r), null);
  });
});

describe('changesProtected', () => {
  test('words may change; citations, formulas, environments and numbers may not', () => {
    assert.equal(
      changesProtected('since $x$ is 3 \\cite{a}', 'as $x$ is 3 \\cite{a}'),
      null
    );
    for (const [a, b, what] of [
      ['see \\citep[p.~3]{a}', 'see \\citep{a}', 'citations'],
      ['as \\eqref{e} says', 'as it says', 'citations'],
      ['so $x$', 'so $y$', 'formulas'],
      ['so \\(x\\)', 'so', 'formulas'],
      ['\\begin{quote}a', 'a', 'environments'],
      ['1,200 cows', '1200 cows', 'numbers'],
    ])
      assert.match(changesProtected(a, b)!, new RegExp(what));
  });
});

test('retryMessage names each failure, or asks for JSON', () => {
  assert.match(retryMessage([{ quote: 'q', why: 'w' }]), /- “q”: w\./);
  assert.match(retryMessage([]), /only the JSON/);
});
