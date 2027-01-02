import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMessage,
  authorLabel,
  awaitsDecision,
  canResolve,
  isSuggestedSection,
  newThread,
  parseThreads,
  roleIn,
  setResolved,
  sortThreads,
} from './threads.ts';

const at = 1000;
const t = newThread({
  id: 't1',
  anchor: { start: 5, end: 9, quote: 'word' },
  author: 'you',
  text: '  Unclear?  ',
  at,
});

describe('comment threads', () => {
  test('a new thread: open, its first message trimmed, opened by its author', () => {
    assert.deepEqual(t, {
      id: 't1',
      anchor: { start: 5, end: 9, quote: 'word' },
      openedBy: 'you',
      status: 'open',
      messages: [{ author: 'you', text: 'Unclear?', at }],
      updatedAt: at,
    });
  });

  test('replies add messages; blank ones are ignored', () => {
    const r = addMessage(t, 'assistant', 'It reads as a definition.', 2000);
    assert.equal(r.messages.length, 2);
    assert.equal(r.updatedAt, 2000);
    assert.equal(addMessage(t, 'you', '   ', 3000), t);
  });

  test('the assistant resolves only threads it opened; you resolve any', () => {
    const mine = newThread({
      id: 't2',
      anchor: t.anchor,
      author: 'assistant',
      text: 'Says who?',
      at,
    });
    assert.equal(canResolve(t, 'you'), true);
    assert.equal(canResolve(mine, 'you'), true);
    assert.equal(canResolve(mine, 'assistant'), true);
    assert.equal(canResolve(t, 'assistant'), false);
    assert.equal(setResolved(t, true, 'assistant', 2000), t);
    const done = setResolved(t, true, 'you', 2000);
    assert.equal(done.status, 'resolved');
    assert.equal(setResolved(done, false, 'you', 3000).status, 'open');
  });

  test('order: open threads first, each group in document order', () => {
    const x = (id: string, start: number, status: 'open' | 'resolved') => ({
      ...t,
      id,
      status,
      anchor: { start, end: start + 1, quote: 'q' },
    });
    assert.deepEqual(
      sortThreads([
        x('a', 50, 'resolved'),
        x('b', 40, 'open'),
        x('c', 10, 'resolved'),
        x('d', 5, 'open'),
      ]).map((y) => y.id),
      ['d', 'b', 'c', 'a']
    );
  });

  test('a thread whose text is gone goes to the end of its group', () => {
    const lost = { ...t, id: 'lost', anchor: { start: 0, end: 0, quote: 'q' } };
    const found = {
      ...t,
      id: 'found',
      anchor: { start: 40, end: 45, quote: 'q' },
    };
    assert.deepEqual(
      sortThreads([lost, found]).map((y) => y.id),
      ['found', 'lost']
    );
  });

  test('stored or restored threads are checked; bad ones are dropped', () => {
    const good = JSON.parse(JSON.stringify(t));
    assert.deepEqual(
      parseThreads([good, { id: 3 }, null, { ...good, status: 'x' }]),
      [t]
    );
    const done = addMessage(t, 'review', 'Fine.', at, 0, true);
    assert.deepEqual(parseThreads([done]), [done]);
    assert.deepEqual(parseThreads('nope'), []);
    assert.deepEqual(
      parseThreads([
        { ...good, messages: [{ author: 'mallory', text: 'x', at: 1 }] },
      ]),
      []
    );
  });

  test('the assistant signs with the part of the app it speaks in (ADR 0089)', () => {
    const t = newThread({
      id: 'a1',
      anchor: { start: 0, end: 4, quote: 'Text' },
      author: 'review',
      text: 'Cite this?',
      at,
    });
    assert.equal(t.openedBy, 'assistant');
    assert.deepEqual(t.messages[0], {
      author: 'assistant',
      role: 'review',
      text: 'Cite this?',
      at,
    });
    const more = addMessage(t, 'chat', 'Done.', 2000, 1);
    assert.deepEqual(more.messages.map(authorLabel), [
      'Assistant (Review)',
      'Assistant (Chat)',
    ]);
    assert.equal(
      authorLabel({ author: 'assistant', role: 'plan' }),
      'Assistant (Plan)'
    );
    assert.equal(authorLabel({ author: 'you', name: 'Mac' }), 'You, on Mac');
    // Kept; one this version doesn't know is the assistant's all the same.
    assert.deepEqual(parseThreads(JSON.parse(JSON.stringify([more]))), [more]);
    const odd = structuredClone(t) as unknown as {
      messages: { role: string }[];
    };
    odd.messages[0].role = 'poet';
    assert.equal(authorLabel(parseThreads([odd])[0].messages[0]), 'Assistant');
  });

  test('the assistant answers in the role it had in the thread', () => {
    const on = (author: 'you' | 'assistant' | 'chat', section = false) =>
      newThread({
        id: 'a1',
        anchor: { start: 0, end: 4, quote: 'Text' },
        author,
        text: 'x',
        at,
        ...(section ? { section: { title: 'T', about: '', level: 1 } } : {}),
      });
    assert.equal(roleIn(addMessage(on('chat'), 'you', 'Yes', 2000)), 'chat');
    // From before they had names, and the author's own.
    assert.equal(roleIn(on('assistant')), 'review');
    assert.equal(roleIn(on('you')), 'review');
    assert.equal(roleIn(on('assistant', true)), 'plan');
  });

  test('a reviewer’s thread (ADR 0031): named, kept in storage, resolved only by you', () => {
    const r = newThread({
      id: 'r1',
      anchor: { start: 0, end: 4, quote: 'Text' },
      author: 'reviewer',
      name: 'Alex',
      text: 'Cite this?',
      at,
    });
    assert.deepEqual(r.messages[0], {
      author: 'reviewer',
      name: 'Alex',
      text: 'Cite this?',
      at,
    });
    assert.equal(authorLabel(r.messages[0]), 'Alex');
    assert.equal(authorLabel({ author: 'reviewer', text: '', at }), 'Reviewer');
    assert.equal(authorLabel({ author: 'you', text: '', at }), 'You');
    assert.equal(
      authorLabel({ author: 'assistant', text: '', at }),
      'Assistant'
    );
    assert.deepEqual(parseThreads(JSON.parse(JSON.stringify([r]))), [r]);
    assert.equal(canResolve(r, 'you'), true);
    assert.equal(canResolve(r, 'assistant'), false);
    assert.equal(canResolve(r, 'reviewer'), false);
  });
});

test('a suggested section is kept in storage; a malformed one is dropped', () => {
  const section = { title: 'Methods', about: 'How.', level: 1, after: 'x' };
  const s = newThread({
    id: 's',
    anchor: t.anchor,
    author: 'assistant',
    text: 'New section: Methods',
    at,
    section,
  });
  const added = {
    ...s,
    section: { title: 'M', about: '', level: 2, added: true },
  };
  assert.deepEqual(parseThreads(JSON.parse(JSON.stringify([s, added]))), [
    s,
    added,
  ]);
  const [odd] = parseThreads([{ ...s, section: { title: 1 } }]);
  assert.equal(odd.section, undefined);
  assert.equal(isSuggestedSection(s), true);
  assert.equal(isSuggestedSection(added as typeof s), false);
  assert.equal(isSuggestedSection(setResolved(s, true, 'you', 2)), false);
});

describe('settling the assistant’s suggestions (ADR 0083)', () => {
  const by = (author: 'you' | 'assistant') =>
    newThread({ id: 's', anchor: t.anchor, author, text: 'Add a table.', at });

  test('a suggestion waits until the assistant has changed the text for it', () => {
    const s = by('assistant');
    assert.equal(awaitsDecision(s), true);
    const approved = addMessage(s, 'you', 'Approved.', 2000);
    // Not done yet: a failed attempt can be approved again.
    assert.equal(awaitsDecision(approved), true);
    const asked = addMessage(approved, 'assistant', 'Which data?', 3000);
    assert.equal(awaitsDecision(asked), true);
    const done = addMessage(approved, 'assistant', 'Added it.', 3000, 1);
    assert.equal(done.messages.at(-1)!.edits, 1);
    assert.equal(awaitsDecision(done), false);
    // A new suggestion after that waits again.
    const more = addMessage(done, 'assistant', 'A caption too?', 4000);
    assert.equal(awaitsDecision(more), true);
  });

  test('nothing to decide without the assistant, or once resolved', () => {
    assert.equal(awaitsDecision(by('you')), false);
    const s = by('assistant');
    assert.equal(awaitsDecision(setResolved(s, true, 'you', 2000)), false);
  });

  test('how many changes a message made is kept in storage', () => {
    const done = addMessage(by('assistant'), 'assistant', 'Done.', 2000, 2);
    assert.deepEqual(parseThreads(JSON.parse(JSON.stringify([done]))), [done]);
    const odd = { ...done, messages: [{ ...done.messages[0], edits: 'x' }] };
    assert.deepEqual(parseThreads([odd]), []);
  });
});
