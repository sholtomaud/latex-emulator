import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onDeleted } from './deleted-documents.ts';
import { hostedStore } from './hosted-store.ts';
import { workspaceStore } from './workspace-store.ts';

const show = (...ids: string[]) =>
  workspaceStore.setState({
    documents: ids.map((id) => ({ id, name: id, createdAt: 0, updatedAt: 0 })),
  });

test('a document the author deletes is forgotten, not one the host puts away', () => {
  show('a');
  const gone: string[] = [];
  onDeleted((id) => gone.push(id));
  show('a', 'letter');
  show('a');
  assert.deepEqual(gone, ['letter']);

  // The host opens another paper, and later the first again.
  for (const id of ['b', 'a']) {
    hostedStore.setState({ opening: true });
    show(id);
    hostedStore.setState({ opening: false });
  }
  assert.deepEqual(gone, ['letter']);
  show();
  assert.deepEqual(gone, ['letter', 'a']);
});
