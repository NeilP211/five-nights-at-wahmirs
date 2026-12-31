// Tests for what creatures hear, see and do about it in src/core/perception.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOISE, hears, inCone, inSight, inBeam, lightLead, Hunter } from '../src/core/perception.js';
import { losClear } from '../src/core/geom.js';
import { makeRng } from '../src/core/rng.js';

const DT = 1 / 60;
const open = () => true, wall = () => false;
const EYE = { x: 0, z: 0, facing: 0 };          // looks toward +z
const SIGHT = { range: 16, coneDeg: 110 };
const at = (x, z, more = {}) => ({ x, z, hidden: false, lit: false, ...more });
const nobody = at(0, -100);
// run a hunter for `secs`, returning the events with their times
function run(h, secs, facts, eye = EYE) {
  const events = [];
  for (let i = 1; i <= Math.round(secs / DT); i++) {
    const e = h.sense(DT, eye, { player: nobody, los: open, ...facts });
    if (e) events.push([e, i * DT]);
  }
  return events;
}
const secsToSpot = (player, opts) => run(new Hunter(opts), 5, { player })[0]?.[1];

test('noises carry the distances of the design, half as far through a wall', () => {
  assert.deepEqual(NOISE, { crouch: 1.5, walk: 5, sprint: 12, door: 8, gunshot: 30, phone: 2 });
  for (const radius of Object.values(NOISE)) {
    const n = { x: 3, z: 4, radius };
    assert.equal(hears(n, 3 + radius - 0.01, 4), true);
    assert.equal(hears(n, 3 + radius + 0.01, 4), false);
    for (const blocked of [true, wall]) {
      assert.equal(hears(n, 3 + radius / 2 - 0.01, 4, blocked), true);
      assert.equal(hears(n, 3 + radius / 2 + 0.01, 4, blocked), false);
    }
    assert.equal(hears(n, 3 + radius - 0.01, 4, open), true);
  }
});

test('the cone is 110 degrees across and ends at the range', () => {
  const p = (deg, d) => ({ x: Math.sin(deg * Math.PI / 180) * d, z: Math.cos(deg * Math.PI / 180) * d });
  for (const side of [1, -1]) {
    assert.equal(inCone(EYE, p(54 * side, 10), 16, 110), true);
    assert.equal(inCone(EYE, p(56 * side, 10), 16, 110), false);
  }
  assert.equal(inCone(EYE, p(0, 15.9), 16, 110), true);
  assert.equal(inCone(EYE, p(0, 16.1), 16, 110), false);
  assert.equal(inCone({ x: 0, z: 0, facing: Math.PI }, p(180, 10), 16, 110), true);
});

test('sight needs a clear line and a player who is not hidden', () => {
  assert.equal(inSight(EYE, at(0, 8), SIGHT, open), true);
  assert.equal(inSight(EYE, at(0, 8), SIGHT, wall), false);
  assert.equal(inSight(EYE, at(0, 8, { hidden: true }), SIGHT, open), false);
  assert.equal(inSight(EYE, at(0, 1, { hidden: true }), SIGHT, open), false);
  assert.equal(inSight(EYE, at(0, -8), SIGHT, open), false, 'behind it');
  assert.equal(inSight(EYE, at(0, -1.5), SIGHT, open), true, 'right behind it');
  assert.equal(inSight(EYE, at(0, -1.5), SIGHT, wall), false, 'right behind it, through a wall');
});

test('a sighting takes the confirm time, less when near or lit', () => {
  assert.ok(Math.abs(secsToSpot(at(0, 10)) - 0.6) < 0.03);
  assert.ok(Math.abs(secsToSpot(at(0, 10), { confirmSecs: 1.2 }) - 1.2) < 0.03);
  assert.ok(Math.abs(secsToSpot(at(0, 10, { lit: true })) - 0.3) < 0.03);
  assert.ok(secsToSpot(at(0, 2)) < 0.3);
  assert.equal(secsToSpot(at(0, 17)), undefined);
  assert.equal(secsToSpot(at(0, 10, { hidden: true })), undefined);
});

test('glimpses drain away and never add up to a sighting', () => {
  const h = new Hunter();
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(run(h, 0.4, { player: at(0, 10) }), []);
    run(h, 0.5, {});
    assert.equal(h.meter, 0);
  }
  assert.equal(h.mode, 'patrol');
});

test('a crouched player takes longer to make out, unless their light is on, and is looked for down there', () => {
  assert.ok(Math.abs(secsToSpot(at(0, 10, { crouched: true })) - 1) < 0.03);
  assert.ok(Math.abs(secsToSpot(at(0, 10, { crouched: true, lit: true })) - 0.3) < 0.03);
  const overTheTable = (ax, az, bx, bz, low) => !low;
  assert.equal(inSight(EYE, at(0, 5), SIGHT, overTheTable), true);
  assert.equal(inSight(EYE, at(0, 5, { crouched: true }), SIGHT, overTheTable), false);
});

test('the light leads a creature only inside the beam or in view of the lit patch', () => {
  const light = { x: 0, z: 0, dx: 0, dz: 1, range: 22, cos: 0.82, spot: { x: 0, z: 9 } };
  const away = { x: 0, z: 6, facing: 0 }, beside = { x: 6, z: 6, facing: -1.2 }, turned = { x: 6, z: 6, facing: 1.2 };
  assert.equal(inBeam(light, away, open), true);
  assert.equal(inBeam(light, away, wall), false);
  assert.equal(inBeam(light, { x: 0, z: 23 }, open), false);
  assert.deepEqual(lightLead(light, away, SIGHT, open), { x: 0, z: 0 });
  assert.deepEqual(lightLead(light, beside, SIGHT, open), { x: 0, z: 9 }, 'sees the patch, not the holder');
  assert.equal(lightLead(light, turned, SIGHT, open), null);
  assert.equal(lightLead(light, beside, SIGHT, wall), null);
  assert.equal(lightLead(null, away, SIGHT, open), null);
});

test('a faint noise: investigate, search, give up, patrol', () => {
  const h = new Hunter({ searchPatience: 6 });
  const far = { x: 0, z: -10, radius: 12, kind: 'sprint' };
  assert.equal(h.sense(DT, EYE, { player: nobody, noises: [far], los: open }), null);
  assert.equal(h.mode, 'investigate');
  assert.deepEqual(h.goal, { x: 0, z: -10 });
  run(h, 2, {});
  assert.equal(h.mode, 'investigate');
  h.arrive();
  assert.equal(h.mode, 'search');
  const events = run(h, 10, {});
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'gaveUp');
  assert.ok(Math.abs(events[0][1] - 6) < 0.05);
  assert.equal(h.mode, 'patrol');
});

test('the search lasts as long as the patience it was given', () => {
  for (const searchPatience of [3, 6, 12.5]) {
    const h = new Hunter({ searchPatience });
    h.sighted(0, 5); h.arrive();
    assert.ok(Math.abs(run(h, 20, {})[0][1] - searchPatience) < 0.05);
  }
});

test('a hunt goes to where the player was last seen, not to where they are', () => {
  const h = new Hunter();
  assert.equal(run(h, 1, { player: at(0, 10) })[0][0], 'spotted');
  assert.equal(h.sees, true);
  run(h, 1, { player: at(3, 10), los: wall });
  assert.equal(h.mode, 'hunt');
  assert.equal(h.sees, false);
  assert.deepEqual(h.goal, { x: 0, z: 10 });
});

test('a noise close by in the open starts a hunt with no sighting; through a wall it does not', () => {
  const step = { x: 0, z: -4, radius: NOISE.walk, kind: 'walk' };
  const h = new Hunter();
  assert.equal(h.sense(DT, EYE, { player: at(0, -4), noises: [step], los: open }), null);
  assert.equal(h.mode, 'hunt');
  assert.equal(h.sees, false);
  const run2 = { ...step, radius: NOISE.sprint }, h2 = new Hunter();
  h2.sense(DT, EYE, { player: at(0, -4), noises: [run2], los: wall });
  assert.equal(h2.mode, 'investigate');
});

test('one sighting is one spotted event, until the player was really lost', () => {
  const h = new Hunter(), seen = { player: at(0, 8) };
  assert.equal(run(h, 3, seen).length, 1);
  run(h, 1, {});                                   // behind a pillar for a second
  h.arrive();
  assert.equal(run(h, 2, seen).length, 0);
  run(h, 4, {});
  assert.equal(run(h, 2, seen).length, 1);
});

test('a lead that goes nowhere is dropped', () => {
  const h = new Hunter();
  h.sighted(0, 50);
  assert.equal(run(h, 60, {})[0][0], 'gaveUp');
});

test('with a wall between them nothing it does starts from sight', () => {
  const rng = makeRng(7), box = [{ minX: -50, maxX: 50, minZ: -0.15, maxZ: 0.15 }];
  const los = (ax, az, bx, bz) => losClear(ax, az, bx, bz, box);
  for (let i = 0; i < 2000; i++) {
    const h = new Hunter(), eye = { x: rng.range(-8, 8), z: rng.range(0.4, 8), facing: rng.range(-4, 4) };
    const player = at(rng.range(-8, 8), rng.range(-8, -0.4), { lit: true });
    const light = { x: player.x, z: player.z, dx: 0, dz: 1, range: 22, cos: 0.82, spot: { x: player.x, z: -0.2 } };
    const noises = [{ x: player.x, z: player.z, radius: NOISE.sprint, kind: 'sprint' }];
    for (let k = 0; k < 60; k++) assert.equal(h.sense(DT, eye, { player, noises, light, los }), null);
    assert.notEqual(h.mode, 'hunt');
  }
});

test('a crouched player\'s light leads nobody to them over furniture that hides them, only to the wall it reaches', () => {
  const light = { x: 0, z: 0, dx: 0, dz: 1, range: 22, cos: 0.82, spot: { x: 0, z: 9 } };
  const overTheChair = (ax, az, bx, bz, low) => !low;       // higher than the light held down there, lower than one held standing
  const ahead = { x: 0, z: 6, facing: Math.PI }, turned = { x: 0, z: 6, facing: 0 };
  const goal = (eye, more) => { const h = new Hunter(); h.sense(DT, eye, { player: at(0, 0, { lit: true, ...more }), light, los: overTheChair }); return h.mode === 'patrol' ? null : h.goal; };
  assert.deepEqual(goal(ahead), { x: 0, z: 0 }, 'standing');
  assert.equal(goal(ahead, { crouched: true }), null);
  assert.deepEqual(goal(turned, { crouched: true }), { x: 0, z: 9 }, 'the lit wall is still noticed');
});
