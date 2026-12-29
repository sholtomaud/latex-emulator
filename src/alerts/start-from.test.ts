import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Opportunity } from '../feeds/feed.ts';
import { TEMPLATES } from '../templates/templates.ts';
import { templateFor } from './start-from.ts';

const from = (o: Partial<Opportunity>) =>
  templateFor({
    id: 'x:1',
    kind: 'grant',
    title: '',
    funder: '',
    ...o,
  } as Opportunity);

test('an opportunity starts from its funder’s template, when there is one', () => {
  const nih = 'National Institutes of Health';
  const cases: [Partial<Opportunity>, string][] = [
    [{ kind: 'tender' }, 'tender'],
    [{ id: 'eu-portal:ERC-2027-STG' }, 'erc-2027-b1'],
    [{ id: 'eu-portal:ERC-2028-STG' }, ''],
    [{ funder: 'U.S. National Science Foundation' }, 'nsf'],
    [{ funder: 'National Science Foundation', kind: 'fellowship' }, ''],
    [{ funder: nih, title: 'Sleep (R01 Clinical Trial Optional)' }, 'nih-r01'],
    [{ funder: nih, title: 'Sleep (R21)' }, 'nih-r21'],
    [{ funder: nih, title: 'Sleep (U01)' }, ''],
    [{ funder: 'Defra' }, ''],
  ];
  for (const [o, id] of cases) {
    assert.equal(from(o), id);
    if (id) assert.ok(TEMPLATES.some((t) => t.id === id));
  }
});
