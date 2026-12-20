// Tests for the five-night rules in src/core/nights.js (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NIGHTS, nightDone } from '../src/core/nights.js';

const fresh = { notesRead: 0, items: {}, room: 'foyer', won: false };

test('there are five nights, each with a card, an intro, an objective and a cast', () => {
  assert.deepEqual(Object.keys(NIGHTS).map(Number), [1, 2, 3, 4, 5]);
  for (const n of [1, 2, 3, 4, 5]) {
    const d = NIGHTS[n];
    assert.ok(d.sub && d.intro && d.objective, `night ${n} copy`);
    assert.ok(Array.isArray(d.cast) && d.cast.length > 0, `night ${n} cast`);
  }
});

test('the cast only grows from night to night', () => {
  for (let n = 2; n <= 5; n++) {
    for (const c of NIGHTS[n - 1].cast) assert.ok(NIGHTS[n].cast.includes(c), `${c} stays on night ${n}`);
  }
});

test('night 1 ends on the first note read', () => {
  assert.equal(nightDone(1, fresh), false);
  assert.equal(nightDone(1, { ...fresh, notesRead: 1 }), true);
});

test('night 2 ends with the study key and night 3 with the cellar key', () => {
  assert.equal(nightDone(2, fresh), false);
  assert.equal(nightDone(2, { ...fresh, items: { studyKey: true } }), true);
  assert.equal(nightDone(3, { ...fresh, items: { studyKey: true } }), false);
  assert.equal(nightDone(3, { ...fresh, items: { cellarKey: true } }), true);
});

test('night 4 needs the cellar key carried into the foyer', () => {
  assert.equal(nightDone(4, { ...fresh, items: { cellarKey: true }, room: 'study' }), false);
  assert.equal(nightDone(4, { ...fresh, room: 'foyer' }), false);
  assert.equal(nightDone(4, { ...fresh, items: { cellarKey: true }, room: 'foyer' }), true);
});

test('night 5 ends only with the escape', () => {
  assert.equal(nightDone(5, { ...fresh, items: { cellarKey: true } }), false);
  assert.equal(nightDone(5, { ...fresh, won: true }), true);
  assert.equal(nightDone(6, { ...fresh, won: true }), false);
});
