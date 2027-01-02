import assert from 'node:assert';
import { describe, test } from 'node:test';
import { Device, connect, contentOf, random, settle } from './test-devices.ts';
import { newThread } from '../comments/threads.ts';
import { applyEdits, rejectChanges, replaceText } from '../changes/changes.ts';

const TEXT = 'The cat sat on the mat.\n\nA second paragraph.\n';
const SHA = 'a'.repeat(64);

async function pair() {
  const laptop = new Device('Laptop');
  const phone = new Device('Phone');
  laptop.set('d', TEXT);
  const link = await connect(laptop, phone);
  await settle(laptop, phone);
  return { laptop, phone, link };
}

describe('two devices', () => {
  test('a document reaches the other device, and later edits both ways', async () => {
    const { laptop, phone } = await pair();
    assert.strictEqual(phone.text('d'), TEXT);
    phone.set('d', TEXT.replace('cat', 'dog'));
    await phone.replica.changed();
    await settle(laptop, phone);
    assert.match(laptop.text('d')!, /dog/);
  });

  test('edits made apart are all kept', async () => {
    const { laptop, phone, link } = await pair();
    link.close();
    laptop.set('d', TEXT.replace('cat', 'dog'));
    phone.set('d', TEXT.replace('second', 'third'));
    await connect(laptop, phone);
    await settle(laptop, phone);
    for (const d of [laptop, phone])
      assert.strictEqual(
        d.text('d'),
        'The dog sat on the mat.\n\nA third paragraph.\n'
      );
  });

  test('the same words changed apart: rejecting brings the other back', async () => {
    const { laptop, phone, link } = await pair();
    link.close();
    laptop.set('d', TEXT.replace('cat', 'dog'));
    phone.set('d', TEXT.replace('cat', 'bird'));
    await connect(laptop, phone);
    await settle(laptop, phone);
    const a = laptop.docs.get('d')!.content;
    const b = phone.docs.get('d')!.content;
    assert.deepStrictEqual(a, b);
    assert.strictEqual(a.changes.length, 1);
    const { edits } = rejectChanges(a.changes, () => true);
    assert.deepStrictEqual(
      [a.source, replaceText(a.source, edits)].sort(),
      [TEXT.replace('cat', 'bird'), TEXT.replace('cat', 'dog')].sort()
    );
    assert.match(a.changes[0].note!, /from (Laptop|Phone)\.$/);
    // Accepted on one, it is gone from the other.
    phone.set('d', b.source, { changes: [] });
    await phone.replica.changed();
    await settle(laptop, phone);
    assert.deepStrictEqual(laptop.docs.get('d')!.content.changes, []);
  });

  test('typing while a merge arrives is not lost', async () => {
    const { laptop, phone } = await pair();
    let once = true;
    laptop.typing = () => {
      if (once) laptop.set('d', `${laptop.text('d')}Typed.\n`);
      once = false;
    };
    phone.set('d', TEXT.replace('cat', 'dog'));
    await phone.replica.changed();
    await settle(laptop, phone);
    for (const d of [laptop, phone])
      assert.strictEqual(d.text('d'), `${TEXT.replace('cat', 'dog')}Typed.\n`);
  });

  test('a deletion travels, unless the document was written on', async () => {
    const { laptop, phone, link } = await pair();
    await laptop.remove('d');
    await settle(laptop, phone);
    assert.strictEqual(phone.text('d'), undefined);
    laptop.set('e', TEXT);
    await laptop.replica.changed();
    await settle(laptop, phone);
    link.close();
    await laptop.remove('e');
    phone.set('e', `${TEXT}More.\n`);
    await connect(laptop, phone);
    await settle(laptop, phone);
    for (const d of [laptop, phone])
      assert.strictEqual(d.text('e'), `${TEXT}More.\n`);
  });

  test('a document that is only missing is not a deletion', async () => {
    const { laptop, phone, link } = await pair();
    link.close();
    laptop.docs.clear(); // Its storage couldn't be read.
    laptop.start();
    await connect(laptop, phone);
    await settle(laptop, phone);
    assert.strictEqual(phone.text('d'), TEXT);
  });

  test('comments from both are kept, where their text went', async () => {
    const { laptop, phone, link } = await pair();
    link.close();
    const thread = (id: string, word: string, source: string) => {
      const start = source.indexOf(word);
      return newThread({
        id,
        anchor: { start, end: start + word.length, quote: word },
        author: 'you',
        text: id,
        at: 1,
      });
    };
    laptop.set('d', `New. ${TEXT}`, {
      threads: [thread('a', 'cat', `New. ${TEXT}`)],
    });
    phone.set('d', TEXT, { threads: [thread('b', 'second', TEXT)] });
    await connect(laptop, phone);
    await settle(laptop, phone);
    const { source, threads } = phone.docs.get('d')!.content;
    assert.deepStrictEqual(
      threads.map((t) => source.slice(t.anchor.start, t.anchor.end)),
      ['cat', 'second']
    );
  });

  test('images follow, and one still on its way is not a deletion', async () => {
    const { laptop, phone, link } = await pair();
    laptop.images.set(SHA, 'bytes');
    laptop.set('d', TEXT, { images: { 'plot.png': SHA } });
    await laptop.replica.changed();
    await settle(laptop, phone);
    assert.deepStrictEqual(phone.docs.get('d')!.content.images, {
      'plot.png': SHA,
    });
    link.close();
    // Lost on the way to a third device, which then writes.
    const tablet = new Device('Tablet');
    laptop.images.delete(SHA);
    const second = await connect(laptop, tablet);
    await settle(laptop, tablet);
    assert.deepStrictEqual(tablet.docs.get('d')!.content.images, {});
    tablet.start();
    second.close();
    tablet.set('d', `${TEXT}More.\n`);
    const third = await connect(laptop, tablet);
    await settle(laptop, tablet);
    assert.deepStrictEqual(
      laptop.docs.get('d')!.content.source,
      `${TEXT}More.\n`
    );
    third.close();
    await connect(phone, tablet);
    await settle(phone, tablet);
    assert.deepStrictEqual(tablet.docs.get('d')!.content.images, {
      'plot.png': SHA,
    });
  });

  test('an image taken out is taken out everywhere', async () => {
    const { laptop, phone } = await pair();
    laptop.images.set(SHA, 'bytes');
    laptop.set('d', TEXT, { images: { 'plot.png': SHA } });
    await laptop.replica.changed();
    await settle(laptop, phone);
    phone.images.delete(SHA);
    phone.set('d', TEXT, { images: {} });
    await phone.replica.changed();
    await settle(laptop, phone);
    assert.deepStrictEqual(laptop.docs.get('d')!.content.images, {});
  });

  test('versions are copied, with their labels', async () => {
    const { laptop, phone } = await pair();
    laptop.saved.set('v1', { id: 'v1', documentId: 'd' });
    laptop.set('d', TEXT, { labels: { v1: 'submitted' } });
    await laptop.replica.changed();
    await settle(laptop, phone);
    assert.deepStrictEqual([...phone.saved.keys()], ['v1']);
    phone.set('d', TEXT, { labels: { v1: 'published' } });
    await phone.replica.changed();
    await settle(laptop, phone);
    assert.deepStrictEqual(laptop.docs.get('d')!.content.labels, {
      v1: 'published',
    });
  });

  test('an untouched example is not sent', async () => {
    const laptop = new Device('Laptop');
    const phone = new Device('Phone');
    phone.docs.set('s', { content: contentOf('Example'), starter: true });
    await connect(laptop, phone);
    await settle(laptop, phone);
    assert.strictEqual(laptop.docs.size, 0);
  });

  test('goes quiet once both have the same', async () => {
    const { laptop, phone, link } = await pair();
    const before = link.messages();
    await laptop.replica.changed();
    await phone.replica.changed();
    await settle(laptop, phone);
    assert.strictEqual(link.messages(), before);
  });

  test('nonsense from the other device changes nothing', async () => {
    const { laptop } = await pair();
    for (const m of [
      null,
      7,
      { t: 'state', docs: { d: 4 }, versions: 'x' },
      { t: 'revisions', doc: 'd', head: SHA, list: [{ id: SHA }, 3] },
      { t: 'revisions' },
      { t: 'at', doc: 'd', head: SHA },
      { t: 'image', sha256: SHA, data: 'x' },
      { t: 'want', images: ['x', SHA] },
    ])
      await laptop.replica.receive('Phone', m);
    await laptop.replica.receive('Stranger', { t: 'want', images: [SHA] });
    assert.strictEqual(laptop.text('d'), TEXT);
    assert.deepStrictEqual(laptop.errors, []);
  });

  test('keeps only the history a merge can need', async () => {
    const { laptop, phone } = await pair();
    for (let i = 0; i < 20; i++) {
      laptop.set('d', `${TEXT}${i}\n`);
      await laptop.replica.changed();
      await settle(laptop, phone);
    }
    assert.ok(laptop.store.docs.get('d')!.length <= 3);
    await laptop.replica.forget('Phone');
    assert.deepStrictEqual(laptop.store.rest!.acked, {});
  });

  test('a failure to store is reported, and the next message still works', async () => {
    const { laptop, phone } = await pair();
    const save = laptop.store.save;
    laptop.store.save = async () => {
      throw new Error('full');
    };
    laptop.set('d', `${TEXT}1`);
    await laptop.replica.changed();
    assert.strictEqual(laptop.errors.length, 1);
    laptop.store.save = save;
    laptop.set('d', `${TEXT}2`);
    await laptop.replica.changed();
    await settle(laptop, phone);
    assert.strictEqual(phone.text('d'), `${TEXT}2`);
  });
});

test('three devices, in any order and with any away, end the same', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = random(seed);
    const devices = ['A', 'B', 'C'].map((n) => new Device(n));
    devices[0].set('d', 'one two three\n\nfour five six\n\nseven eight\n');
    const marks: string[] = [];
    const meet = async (i: number, j: number) => {
      const link = await connect(devices[i], devices[j]);
      await settle(devices[i], devices[j]);
      return link;
    };
    (await meet(0, 1)).close();
    (await meet(1, 2)).close();
    for (let step = 0; step < 12; step++) {
      const d = devices[rnd(3)];
      if (rnd(2)) {
        // A new word somewhere, which must survive in the text or a change.
        const mark = `w${seed}x${step}`;
        marks.push(mark);
        const text = d.text('d')!;
        // After a word, or in place of one that isn't a mark.
        const words = [...text.matchAll(/\S+/g)];
        const word = words[rnd(words.length)];
        const end = word.index + word[0].length;
        const over = rnd(2) && !word[0].startsWith('w');
        const edit = over
          ? { start: word.index, end, text: mark }
          : { start: end, end, text: ` ${mark}` };
        d.set('d', replaceText(text, [edit]), {
          changes: applyEdits(
            d.docs.get('d')!.content.changes,
            text,
            [edit],
            null
          ),
        });
      } else {
        const i = rnd(3);
        const link = await meet(i, (i + 1 + rnd(2)) % 3);
        if (rnd(3)) link.close();
      }
    }
    for (const [i, j] of [
      [0, 1],
      [1, 2],
      [0, 2],
    ])
      await meet(i, j);
    await settle(...devices);
    await settle(...devices);
    const [a, b, c] = devices.map((d) => d.text('d')!);
    assert.strictEqual(a, b, `seed ${seed}`);
    assert.strictEqual(b, c, `seed ${seed}`);
    const all = JSON.stringify(devices[0].docs.get('d')!.content);
    for (const mark of marks)
      assert.ok(all.includes(mark), `seed ${seed}: ${mark} was lost`);
    for (const d of devices) assert.deepStrictEqual(d.errors, []);
  }
});
