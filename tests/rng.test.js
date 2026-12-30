// Tests for the seeded random source in src/core/rng.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../src/core/rng.js';

const draw = (rng, n) => Array.from({ length: n }, () => rng.next());

test('the same seed gives the same numbers and another seed does not', () => {
  assert.deepEqual(draw(makeRng(42), 20), draw(makeRng(42), 20));
  assert.notDeepEqual(draw(makeRng(42), 20), draw(makeRng(43), 20));
});

test('it is mulberry32: known first values', () => {
  assert.equal(makeRng(0).next(), 1144304738 / 4294967296);
  assert.equal(makeRng(1).next(), 2693262067 / 4294967296);
});

test('next and range stay inside their bounds and average out', () => {
  const rng = makeRng(7);
  let sum = 0;
  for (let i = 0; i < 20000; i++) {
    const v = rng.next();
    assert.ok(v >= 0 && v < 1);
    sum += v;
    const r = rng.range(-2, 3);
    assert.ok(r >= -2 && r < 3);
  }
  assert.ok(Math.abs(sum / 20000 - 0.5) < 0.01);
});

test('int covers both ends evenly, like a d20', () => {
  const rng = makeRng(3);
  const seen = new Array(21).fill(0);
  for (let i = 0; i < 20000; i++) seen[rng.int(1, 20)]++;
  assert.equal(seen[0], 0);
  for (let f = 1; f <= 20; f++) assert.ok(seen[f] > 800 && seen[f] < 1200, `face ${f}: ${seen[f]}`);
});

test('pick reaches every entry and shuffle keeps them all without touching the list', () => {
  const rng = makeRng(9);
  const list = ['a', 'b', 'c', 'd'];
  assert.equal(new Set(Array.from({ length: 200 }, () => rng.pick(list))).size, 4);
  const mixed = Array.from({ length: 50 }, () => rng.shuffle(list));
  for (const m of mixed) assert.deepEqual([...m].sort(), list);
  assert.ok(new Set(mixed.map(String)).size > 10);
  assert.deepEqual(list, ['a', 'b', 'c', 'd']);
});

test('chance 0 never happens and chance 1 always does', () => {
  const rng = makeRng(5);
  for (let i = 0; i < 1000; i++) {
    assert.equal(rng.chance(0), false);
    assert.equal(rng.chance(1), true);
  }
});
