// Tests for the five-night rules in src/core/nights.js (run with `npm test`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NIGHTS, nightDone, canTake, gateOpens, canDescend, RESPAWN_ROOM } from '../src/core/nights.js';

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

test('each key stays inert until its own night', () => {
  assert.equal(canTake('studyKey', 1), false);
  assert.equal(canTake('studyKey', 2), true);
  assert.equal(canTake('cellarKey', 2), false);
  assert.equal(canTake('cellarKey', 3), true);
  assert.equal(canTake('pistol', 1), true);
  assert.equal(canTake('battery', 1), true);
});

test('the gate opens and the descent counts only on night 5', () => {
  for (const n of [1, 2, 3, 4]) {
    assert.equal(gateOpens(n, { cellarKey: true }), false, `gate on night ${n}`);
    assert.equal(canDescend(n), false, `descent on night ${n}`);
  }
  assert.equal(gateOpens(5, {}), false);
  assert.equal(gateOpens(5, { cellarKey: true }), true);
  assert.equal(canDescend(5), true);
});

// A player who reads every note and takes every key the rules allow, every
// night, must still find each new night's errand undone when it starts. A
// night starts where the last one's errand finished (dawn does not move you).
test('no night starts with its errand already done, however greedy the player', () => {
  const startRoom = { 1: 'foyer', 2: 'foyer', 3: 'master', 4: 'study', 5: 'foyer' };
  const items = {};
  let notesRead = 0;
  for (let n = 1; n <= 5; n++) {
    assert.equal(nightDone(n, { notesRead, items, room: startRoom[n], won: false }), false, `night ${n} starts done`);
    notesRead = 9;
    for (const k of ['studyKey', 'cellarKey']) if (canTake(k, n)) items[k] = true;
    if (n < 5) assert.equal(gateOpens(n, items) && canDescend(n), false, `the run can be won on night ${n}`);
  }
});

// A catch restarts the night in RESPAWN_ROOM, still carrying what you had when
// the night began, so the restart alone must never finish the errand.
test('dying never completes a night', () => {
  const carried = { 1: {}, 2: {}, 3: { studyKey: true }, 4: { studyKey: true, cellarKey: true }, 5: { studyKey: true, cellarKey: true } };
  for (let n = 1; n <= 5; n++) {
    const facts = { notesRead: n > 1 ? 1 : 0, items: carried[n], room: RESPAWN_ROOM[n], won: false };
    assert.equal(nightDone(n, facts), false, `respawning completes night ${n}`);
  }
});
