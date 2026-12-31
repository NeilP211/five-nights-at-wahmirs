// Tests for tonight's gate and keys in src/core/nights.js (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canTake, gateOpens, canDescend, holdGate, KEY_NIGHT } from '../src/core/nights.js';

const KEY = { cellarKey: true };

test('each key stays inert until its own night', () => {
  assert.deepEqual(KEY_NIGHT, { studyKey: 2, cellarKey: 3 });
  assert.equal(canTake('studyKey', 1), false);
  assert.equal(canTake('studyKey', 2), true);
  assert.equal(canTake('cellarKey', 2), false);
  assert.equal(canTake('cellarKey', 3), true);
  assert.equal(canTake('pistol', 1), true);
});

test('the gate opens and the descent counts only on night 5, with the key', () => {
  for (const n of [1, 2, 3, 4]) {
    assert.equal(gateOpens(n, KEY), false, `gate on night ${n}`);
    assert.equal(canDescend(n), false, `descent on night ${n}`);
  }
  assert.equal(gateOpens(5, {}), false);
  assert.equal(gateOpens(5, undefined), false);
  assert.equal(gateOpens(5, KEY), true);
  assert.equal(canDescend(5), true);
});

test('a held gate stays shut on night 5 until it is let go', () => {
  holdGate(true);
  assert.equal(gateOpens(5, KEY), false);
  assert.equal(canDescend(5), false);
  holdGate(false);
  assert.equal(gateOpens(5, KEY), true);
});
