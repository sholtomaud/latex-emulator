import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { findRequirements } from './requirements.ts';

const TENDER = `Invitation to Tender: River Monitoring
Contents
1 Introduction ........ 2
3 Technical requirements ........ 5

1 Introduction
The Council is seeking a supplier. The Council will award one contract.

3 Technical requirements
3.1 The supplier must provide hourly readings from every
gauge, and shall keep them for five years.
3.2 Tenderers should describe their experience of similar work.
3.3 Describe your method (maximum 500 words).
(a) Bidders must hold ISO 9001 certification.
(b) The system may use mobile networks.

4. Pricing
Suppliers are required to complete the pricing schedule. Not to exceed 2 pages.
• Prices must exclude VAT.
`;

describe('findRequirements', () => {
  const found = findRequirements(TENDER);

  test('each clause that asks for something is one requirement', () => {
    assert.deepStrictEqual(
      found.map((r) => [r.id, r.kind, r.heading]),
      [
        ['3.1', 'must', '3 Technical requirements'],
        ['3.2', 'should', '3 Technical requirements'],
        ['3.3', 'must', '3 Technical requirements'],
        ['3.3(a)', 'must', '3 Technical requirements'],
        ['R1', 'must', '4. Pricing'],
        ['R2', 'must', '4. Pricing'],
      ]
    );
  });

  test('lines a PDF broke are joined, and the number is not in the text', () => {
    assert.strictEqual(
      found[0].text,
      'The supplier must provide hourly readings from every gauge, and shall keep them for five years.'
    );
    assert.strictEqual(found[5].text, 'Prices must exclude VAT.');
  });

  test('a length limit in the clause comes with it', () => {
    assert.strictEqual(found[2].limit, '500 words');
    assert.strictEqual(found[4].limit, '2 pages');
    assert.strictEqual(found[0].limit, undefined);
  });
});

test('what the buyer promises to do isn’t asked of the bidder', () => {
  assert.deepStrictEqual(
    findRequirements(
      '1.1 The Authority shall pay invoices in 30 days.\n1.2 We will not accept late tenders.\n1.3 The Buyer must receive tenders by noon, and tenderers must sign them.'
    ).map((r) => r.id),
    ['1.3']
  );
});

test('the same number twice gets a second name', () => {
  assert.deepStrictEqual(
    findRequirements(
      '1 You must do A.\n\n1 You must do B.\n\n(a) You must C.'
    ).map((r) => r.id),
    ['1', '1-2', '1(a)']
  );
});

test('nothing asked, nothing found', () => {
  assert.deepStrictEqual(findRequirements('Hello.\n\nA letter.'), []);
});

test('a line that broke before a number is not a clause', () => {
  assert.deepStrictEqual(
    findRequirements(
      '2.1 The supplier must keep records for\n5 years after that.'
    ).map((r) => [r.id, r.text]),
    [['2.1', 'The supplier must keep records for 5 years after that.']]
  );
});
