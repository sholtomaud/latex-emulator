import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EditProposals, aboutEdit, changedPart, locateQuote } from './edits.ts';
import type { ProposedEdit } from './edits.ts';

const SRC = 'We maintain it.\nWe maintain that and maintain this.\nDone.';

const edit = (over: Partial<ProposedEdit> = {}): ProposedEdit => ({
  start: 3,
  end: 11,
  quote: 'maintain',
  text: 'keep',
  reason: 'Shorter.',
  status: 'pending',
  ...over,
});

/** Proposals over a string that plays the editor. */
function make(source = SRC, editable = true) {
  const doc = { source };
  const settled: string[] = [];
  const proposals = new EditProposals({
    source: () => doc.source,
    replace: (r) => {
      if (!editable) return false;
      doc.source =
        doc.source.slice(0, r.start) + r.text + doc.source.slice(r.end);
      // The editor reports the edit back, as Monaco does.
      proposals.applyEdits([
        {
          offset: r.start,
          removed: r.end - r.start,
          inserted: r.text.length,
        },
      ]);
      return true;
    },
    settled: (e) => settled.push(`${e.quote}→${e.status}`),
  });
  return { doc, proposals, settled };
}

describe('finding the text an edit quotes', () => {
  test('a quote that occurs once', () => {
    assert.deepEqual(locateQuote(SRC, 'Done'), { start: 52, end: 56 });
  });
  test('several: the line decides; the lines are named when it is missing', () => {
    assert.deepEqual(locateQuote(SRC, 'maintain it', 1), { start: 3, end: 14 });
    assert.deepEqual(locateQuote(SRC, 'maintain', 1), { start: 3, end: 11 });
    assert.match(
      (locateQuote(SRC, 'maintain') as { problem: string }).problem,
      /occurs 3 times, on lines 1, 2: give the line/
    );
  });
  test('several on the line, none on it, or not there at all', () => {
    assert.match(
      (locateQuote(SRC, 'maintain', 2) as { problem: string }).problem,
      /2 times on line 2: quote more/
    );
    assert.match(
      (locateQuote(SRC, 'maintain', 3) as { problem: string }).problem,
      /occurs 3 times, on lines 1, 2/
    );
    for (const q of ['absent', ''])
      assert.match(
        (locateQuote(SRC, q) as { problem: string }).problem,
        /not found/
      );
  });
  test('a wrong line doesn’t matter when the quote is unique', () => {
    assert.deepEqual(locateQuote(SRC, 'Done', 1), { start: 52, end: 56 });
  });
});

describe('what changes between two texts', () => {
  test('whole words, with the common start and end apart', () => {
    assert.deepEqual(changedPart('We maintain it.', 'We keep it.'), {
      before: 'We ',
      removed: 'maintain',
      added: 'keep',
      after: ' it.',
    });
  });
  test('part of a word counts as the word', () => {
    assert.deepEqual(changedPart('the systems are', 'the system is'), {
      before: 'the ',
      removed: 'systems are',
      added: 'system is',
      after: '',
    });
  });
  test('something only added, only removed, or repeated', () => {
    assert.deepEqual(changedPart('a b', 'a new b'), {
      before: 'a ',
      removed: '',
      added: 'new ',
      after: 'b',
    });
    assert.deepEqual(changedPart('very very big', 'very big'), {
      before: 'very ',
      removed: 'very ',
      added: '',
      after: 'big',
    });
  });
});

describe('EditProposals', () => {
  test('applying replaces the text, once', () => {
    const { doc, proposals, settled } = make();
    const e = edit();
    proposals.add(e);
    assert.deepEqual(proposals.pending(), [e]);
    assert.equal(proposals.apply(e), 'applied');
    assert.match(doc.source, /^We keep it\./);
    assert.equal(proposals.apply(e), 'applied');
    assert.match(doc.source, /^We keep it\./);
    assert.deepEqual(settled, ['maintain→applied']);
    assert.deepEqual(proposals.pending(), []);
  });

  test('its reason goes with it, for track changes', () => {
    let note = '';
    const proposals = new EditProposals({
      source: () => SRC,
      replace: (r) => {
        note = r.note;
        return true;
      },
      settled: () => {},
    });
    const e = edit();
    proposals.add(e);
    proposals.apply(e);
    assert.equal(note, 'Shorter.');
  });

  test('a pending edit follows edits made before it', () => {
    const { doc, proposals } = make();
    const first = edit();
    const last = edit({ start: 52, end: 56, quote: 'Done', text: 'Finished' });
    proposals.add(first);
    proposals.add(last);
    proposals.apply(first);
    assert.equal(proposals.apply(last), 'applied');
    assert.match(doc.source, /\nFinished\.$/);
  });

  test('text that has changed is left alone: never another copy of it', () => {
    const { doc, proposals, settled } = make();
    const e = edit();
    proposals.add(e);
    // The author rewrites the word; the same word is still on line 2.
    doc.source = SRC.replace('maintain', 'mxintain');
    assert.equal(proposals.apply(e), 'gone');
    assert.equal(doc.source, SRC.replace('maintain', 'mxintain'));
    assert.deepEqual(settled, ['maintain→gone']);
  });

  test('dismissing changes nothing', () => {
    const { doc, proposals } = make();
    const e = edit();
    proposals.add(e);
    proposals.dismiss(e);
    assert.equal(e.status, 'dismissed');
    proposals.dismiss(e);
    assert.equal(proposals.apply(e), 'dismissed');
    assert.equal(doc.source, SRC);
  });

  test('an editor that can’t take the edit leaves it pending', () => {
    const { proposals, settled } = make(SRC, false);
    const e = edit();
    proposals.add(e);
    assert.equal(proposals.apply(e), 'pending');
    assert.deepEqual(settled, []);
  });

  test('a conversation opened again: pending edits are found by place, else by a unique quote', () => {
    const { proposals } = make();
    const same = edit();
    const moved = edit({ start: 0, end: 4, quote: 'Done' });
    const ambiguous = edit({ start: 0, end: 8 });
    const done = edit({ status: 'applied' });
    proposals.open([same, moved, ambiguous, done]);
    assert.deepEqual(proposals.pending(), [same, moved]);
    assert.equal(moved.start, 52);
    assert.equal(ambiguous.status, 'gone');
  });

  test('the text replaced wholesale: the same rule', () => {
    const { doc, proposals } = make();
    const e = edit({ start: 52, end: 56, quote: 'Done' });
    proposals.add(e);
    doc.source = 'Done.';
    proposals.relocate();
    assert.equal(e.start, 0);
  });
});

test('a reply to a proposed edit says which one it is about (ADR 0092)', () => {
  const edit = {
    start: 0,
    end: 6,
    quote: 'Energy',
    text: 'Emergy',
    reason: '',
    status: 'pending' as const,
  };
  assert.equal(
    aboutEdit(edit, ' Why? '),
    'About your suggested edit, “Energy” to “Emergy”:\n\nWhy?'
  );
  assert.match(aboutEdit({ ...edit, text: '' }, 'Why?'), /deleting “Energy”:/);
  const long = aboutEdit({ ...edit, quote: 'word '.repeat(200) }, 'Why?');
  assert.ok(long.length < 500, String(long.length));
});
