// Tests for src/loading.js: progress, the ready promise and failed loads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loading } from '../src/loading.js';

test('loading counts tracked work, reports progress and resolves ready once all of it is in', async () => {
  const seen = [];
  const stop = loading.onChange((l) => seen.push(l.progress));
  let finishA, failB;
  const a = new Promise((r) => { finishA = r; });
  const b = new Promise((_, r) => { failB = r; });
  loading.track(a, 'a');
  loading.track(b, 'b').catch(() => {});
  assert.equal(loading.done, false);
  assert.equal(loading.pending, 2);

  // a LoadingManager stand-in: assets.js hooks the real one the same way
  const manager = { itemStart() {}, itemEnd() {}, itemError() {} };
  loading.watch(manager);
  manager.itemStart('x.jpg');
  assert.equal(loading.pending, 3);

  finishA();
  await a;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(loading.done, false, 'still waiting on b and x.jpg');
  assert.ok(loading.progress > 0.3 && loading.progress < 0.4);

  failB(new Error('gone'));
  manager.itemError('x.jpg');
  manager.itemEnd('x.jpg');
  await loading.ready;
  assert.equal(loading.done, true);
  assert.equal(loading.progress, 1);
  assert.deepEqual(loading.failed, ['x.jpg', 'b']);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1], 'progress never goes down');
  stop();
});
