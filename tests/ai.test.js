// Tests for the AI levels and creature numbers in src/core/ai.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelAt, paramsFor, hauntsFor, roamsToPlayer, PARAMS, ROAM_ROLL_SECS, LONG_HIDE, FOUND_HIDE, LOOKS_INSIDE } from '../src/core/ai.js';
import { makeRng } from '../src/core/rng.js';

const CREATURES = ['peal', 'sickle', 'jeyan', 'cumshas'];
const WALK = 2.7, SPRINT = 4.7;
const LEVELS = Array.from({ length: 20 }, (_, i) => i + 1);

// Written out by hand from the design, one column per hour from 12 AM.
const TABLE = {
  1: { peal: [2, 2, 3, 4, 5, 5], sickle: [0, 0, 0, 0, 0, 0], jeyan: [0, 0, 0, 0, 0, 0], cumshas: [0, 0, 0, 0, 0, 0] },
  2: { peal: [5, 5, 6, 7, 8, 8], sickle: [3, 3, 4, 5, 6, 6], jeyan: [0, 0, 0, 0, 0, 0], cumshas: [0, 0, 0, 0, 0, 0] },
  3: { peal: [6, 6, 7, 8, 9, 9], sickle: [5, 5, 6, 7, 8, 8], jeyan: [4, 4, 5, 6, 7, 7], cumshas: [0, 0, 0, 0, 0, 0] },
  4: { peal: [8, 8, 9, 10, 11, 11], sickle: [7, 7, 8, 9, 10, 10], jeyan: [7, 7, 8, 9, 10, 10], cumshas: [0, 3, 4, 5, 6, 6] },
  5: { peal: [10, 10, 11, 12, 13, 20], sickle: [9, 9, 10, 11, 12, 20], jeyan: [10, 10, 11, 12, 13, 20], cumshas: [10, 10, 11, 12, 13, 20] },
};

test('every level of every creature, every night and hour', () => {
  for (const n of [1, 2, 3, 4, 5]) for (const c of CREATURES) {
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((h) => levelAt(n, c, h)), TABLE[n][c], `night ${n} ${c}`);
  }
});

test('levels change on the hour, not before', () => {
  assert.equal(levelAt(1, 'peal'), 2);
  assert.equal(levelAt(1, 'peal', 1.999), 2);
  assert.equal(levelAt(4, 'cumshas', 0.999), 0);
  assert.equal(levelAt(4, 'cumshas', 1), 3);
  assert.equal(levelAt(5, 'cumshas', 4.999), 13);
  assert.equal(levelAt(5, 'cumshas', 6), 20);
});

test('unknown nights and creatures are absent', () => {
  assert.equal(levelAt(6, 'peal', 3), 0);
  assert.equal(levelAt(1, 'nobody', 3), 0);
});

test('an absent creature has no numbers and a level past the cap reads as the cap', () => {
  for (const c of CREATURES) {
    assert.equal(paramsFor(c, 0), null);
    assert.deepEqual(paramsFor(c, 99), paramsFor(c, 20));
  }
  assert.equal(paramsFor('nobody', 5), null);
});

// +1: a higher number is harder. -1: a lower number is harder.
const HARDER = {
  peal: { driftSpeed: 1, awaySecs: -1, strikeSecs: -1 },
  sickle: { gapSecs: -1, rampPerSec: 1 },
  jeyan: { walkSpeed: 1, windupSecs: -1, chargeSpeed: 1, restSecs: -1 },
  cumshas: { patrolSpeed: 1, huntSpeed: 1, sightRange: 1, sightConeDeg: 1, confirmSecs: -1, searchSecs: 1 },
};

test('every number gets harder with every level, in small steps', () => {
  for (const c of CREATURES) {
    assert.deepEqual(Object.keys(HARDER[c]).sort(), Object.keys(PARAMS[c]).sort(), `${c}: all parameters covered`);
    for (const [key, dir] of Object.entries(HARDER[c])) {
      const whole = Math.abs(paramsFor(c, 20)[key] - paramsFor(c, 1)[key]);
      for (const l of LEVELS.slice(1)) {
        const step = (paramsFor(c, l)[key] - paramsFor(c, l - 1)[key]) * dir;
        assert.ok(step > 0, `${c}.${key} at level ${l}`);
        assert.ok(step < whole / 10, `${c}.${key} jumps at level ${l}`);
      }
    }
  }
});

test('Peal is slower than a walk and a ward buys longer than the ward bar needs', () => {
  for (const l of LEVELS) {
    const p = paramsFor('peal', l);
    assert.ok(p.driftSpeed < WALK);
    assert.ok(p.awaySecs >= 10);
    assert.ok(p.strikeSecs >= 1);
  }
});

test('Sickle leaves room for a 3 second reboot', () => {
  for (const l of LEVELS) assert.ok(paramsFor('sickle', l).gapSecs >= 12);
});

test('Jeyan can be outwalked and its charge can be sidestepped at a walk', () => {
  for (const l of LEVELS) {
    const p = paramsFor('jeyan', l);
    assert.ok(p.windupSecs >= 0.7, `windup at level ${l}`);
    assert.ok(p.walkSpeed < WALK);
    assert.ok(p.restSecs >= 2);
    // 0.35 s to react to the stomp, then 2 m sideways, before it covers 4.7 m
    // (the nearest it starts a charge from)
    assert.ok(0.35 + 2 / WALK < p.windupSecs + 4.7 / p.chargeSpeed, `sidestep at level ${l}`);
  }
});

test('Cumshas never outruns a sprint and always takes time to be sure', () => {
  for (const l of LEVELS) {
    const p = paramsFor('cumshas', l);
    assert.ok(p.huntSpeed <= 4.2 && p.huntSpeed < SPRINT, `hunt speed at level ${l}`);
    assert.ok(p.patrolSpeed < WALK);
    assert.ok(p.confirmSecs >= 0.5);
    assert.ok(p.sightConeDeg <= 120, 'you can be behind it');
  }
});

test('the d20 roll sends Cumshas over level times in twenty', () => {
  assert.equal(ROAM_ROLL_SECS, 15);
  for (const l of [0, 1, 4, 20]) {
    assert.equal(LEVELS.filter((face) => roamsToPlayer(l, face)).length, l);
  }
  const rng = makeRng(11);
  let hits = 0;
  for (let i = 0; i < 10000; i++) if (roamsToPlayer(10, rng.int(1, 20))) hits++;
  assert.ok(Math.abs(hits / 10000 - 0.5) < 0.02);
});

test('the lesser haunts of each night', () => {
  assert.deepEqual(hauntsFor(1), [{ type: 'shambler', count: 1, after: 'errand', power: 0.6 }, { type: 'shambler', count: 1, after: ['errand', 3], power: 0.6 }]);
  assert.deepEqual(hauntsFor(2), [{ type: 'stalker', count: 1 }, { type: 'shambler', count: 2, after: 'key', room: 'kitchen' }]);
  assert.deepEqual(hauntsFor(3), [{ type: 'shambler', count: 1 }, { type: 'screamer', count: 1, room: 'parlor' }, { type: 'shambler', count: 1, after: 'key' }]);
  assert.deepEqual(hauntsFor(4), []);
  assert.deepEqual(hauntsFor(5), []);
});

test('nobody looks inside a hiding place on Night 1, nor before the player had a roll to move', () => {
  assert.equal(LOOKS_INSIDE[1], undefined);
  assert.ok(FOUND_HIDE >= LONG_HIDE + ROAM_ROLL_SECS);
  for (const { odds } of Object.values(LOOKS_INSIDE)) assert.ok(odds > 0 && odds < 0.5);
});

test('changing a haunt list does not change the table', () => {
  hauntsFor(1)[0].count = 50;
  assert.equal(hauntsFor(1)[0].count, 1);
});
