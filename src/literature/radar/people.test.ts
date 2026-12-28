import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activePeople } from './people.ts';
import { paper } from '../test-paper.ts';

const lee = {
  name: 'Ann Lee',
  orcid: '0000-0001-2345-6789',
  institution: 'MIT',
};
const kim = { name: 'Bo Kim', institution: 'MIT' };

test('who published on it lately, from public records, by group; not the author', () => {
  const people = activePeople(
    [
      paper({
        title: 'New',
        year: '2026',
        authors: [lee, kim, { name: 'Me Self' }],
      }),
      paper({
        title: 'Newer',
        year: '2025',
        authors: [{ ...lee, name: 'A. Lee' }],
      }),
      paper({ title: 'Old', year: '2010', authors: [{ name: 'Old Hand' }] }),
      paper({ title: 'Undated', authors: [{ name: 'No Date' }] }),
    ],
    { since: 2024, not: ['me self'] }
  );
  assert.deepEqual(people, {
    groups: 1,
    people: [
      { ...lee, papers: ['New', 'Newer'] },
      { ...kim, papers: ['New'] },
    ],
  });
});

test('of a long author list, the first and the last', () => {
  const authors = ['A A', 'B B', 'C C', 'D D', 'E E'].map((name) => ({ name }));
  assert.deepEqual(
    activePeople([paper({ year: '2026', authors })], {
      since: 2024,
      not: [],
    }).people.map((p) => p.name),
    ['A A', 'E E']
  );
});
