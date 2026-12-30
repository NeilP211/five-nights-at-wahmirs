// dev/scenarios/tracks/creatures.js - scenarios for the creatures track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { wallBoxes } from '../../../world/layout.js';

// the example: start the game, let 20 simulated seconds pass, expect a clean run
scenario('boot-idle', (t) => {
  const g = t.start({ seed: 1 });
  t.step(20);
  t.expect(g.sim.time, 'game time after 20 simulated seconds').toBeCloseTo(20, 0.01);
  t.expect(t.errors.length, 'console errors').toBe(0);
  t.info('night', g.state.night);
  t.info('creatures', g.enemies.enemies.length);
});

// ---------------------------------------------------------------- walls, doors and furniture

const between = (lo, hi) => lo + Math.random() * (hi - lo);

// the game with nobody in it and god mode on
function emptyHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  return g;
}

// A dummy to look from or hit: it stands where it is put and never dies.
function dummy(t, type, x, z) {
  const e = t.spawn(type, x, z);
  e.update = () => {};
  e.health = 1e6;
  return e;
}

// Two spots with a solid piece of wall between them: the line from a to b
// crosses the middle of the wall at a point inside the run. near and far bound
// how far each spot is from the middle of the wall.
function acrossWall(g, near, far) {
  const runs = wallBoxes().filter((b) => b.solid);
  for (;;) {
    const w = runs[Math.floor(Math.random() * runs.length)];
    const at = between(w.c - w.len / 2, w.c + w.len / 2);
    const da = between(near, far), db = between(near, far), slope = between(-1.5, 1.5);
    const spot = (d) => (w.isH ? { x: at + slope * d, z: w.fixed + d } : { x: w.fixed + d, z: at + slope * d });
    const a = spot(da), b = spot(-db);
    if (g.world.roomAt(a.x, a.z) && g.world.roomAt(b.x, b.z)) return Math.random() < 0.5 ? { a, b } : { a: b, b: a };
  }
}

const boxDistance = (x, z, c) => Math.hypot(Math.max(c.minX - x, 0, x - c.maxX), Math.max(c.minZ - z, 0, z - c.maxZ));

// Two spots in one room with nothing near the line between them, checked every
// centimeter so the check owes nothing to the code it tests.
function acrossRoom(g, most) {
  const names = Object.keys(g.world.rooms);
  for (;;) {
    const r = g.world.rooms[names[Math.floor(Math.random() * names.length)]];
    const a = { x: between(r.x0, r.x1), z: between(r.z0, r.z1) }, b = { x: between(r.x0, r.x1), z: between(r.z0, r.z1) };
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.01);
    if (d < 1 || d > most) continue;
    let clear = true;
    for (let i = 0; i <= n && clear; i++) {
      const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      clear = g.world.colliders.every((c) => boxDistance(x, z, c) > 0.05);
    }
    if (clear) return { a, b };
  }
}

const context = (g) => ({ state: g.state, camera: g.camera, player: g.player, playerPos: g.camera.position });
const doorNamed = (g, id) => g.world.interactables.find((i) => i.id === id).door;
const at = (p) => `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`;

scenario('sight-walls', (t) => {
  const g = emptyHouse(t, 101), PAIRS = 2000;
  const looks = ['shambler', 'jeyan', 'cumshas'].map((type) => dummy(t, type, 0, -10));
  const sees = (e, a, b) => { e.pos.set(a.x, 0, a.z); g.camera.position.set(b.x, 1.7, b.z); return e.canSeePlayer(context(g)); };
  let through = 0, missed = 0, first = '';
  for (let i = 0; i < PAIRS; i++) {
    const { a, b } = acrossWall(g, 0.5, 3.5);
    if (sees(looks[i % 3], a, b)) { through++; first = first || `${at(a)} to ${at(b)}`; }
  }
  for (let i = 0; i < PAIRS; i++) {
    const { a, b } = acrossRoom(g, 13);
    if (!sees(looks[i % 3], a, b)) missed++;
  }
  t.info('pairs', PAIRS); t.info('seenThroughAWall', through); t.info('missedInTheOpen', missed);
  t.expect(through, `creatures that saw through a wall (first: ${first})`).toBe(0);
  t.expect(missed, 'creatures that missed a player in plain view').toBe(0);
});

scenario('sight-doors', (t) => {
  const g = emptyHouse(t, 102), door = doorNamed(g, 'dining');
  const hits = [];
  g.player.takeDamage = (n) => hits.push(n);
  t.place(0, -5.25, Math.PI / 2);
  g.camera.updateMatrixWorld();
  const e = dummy(t, 'shambler', -5, -5.25);
  t.expect(door.closed, 'the dining door starts closed').toBe(true);
  t.expect(e.canSeePlayer(context(g)), 'sees through the closed door').toBe(false);
  t.expect(e.isLookedAt(context(g)), 'is seen through the closed door').toBe(false);

  // close enough to strike, with the closed door between them
  g.camera.position.x = -1.4; e.pos.x = -2.7;
  t.expect(e.tryAttack(1 / 60, context(g)), 'strikes through the closed door').toBe(false);
  t.expect(hits.length, 'hits through the closed door').toBe(0);

  g.world.openDoor(door);
  t.expect(e.tryAttack(1 / 60, context(g)), 'strikes through the open door').toBe(true);
  g.camera.position.x = 0; e.pos.x = -5;
  t.expect(e.canSeePlayer(context(g)), 'sees through the open door').toBe(true);
  t.expect(e.isLookedAt(context(g)), 'is seen through the open door').toBe(true);

  // furniture: only what stands taller than 1.2 m hides anyone
  const crate = { minX: -3.4, maxX: -3, minZ: -6, maxZ: -4.5, door: null, h: 0.9 };
  g.world.colliders.push(crate);
  t.expect(e.canSeePlayer(context(g)), 'sees over a 0.9 m crate').toBe(true);
  crate.h = 1.8;
  t.expect(e.canSeePlayer(context(g)), 'sees through a 1.8 m crate').toBe(false);
  delete crate.h;
  t.expect(e.canSeePlayer(context(g)), 'sees through a crate of no stated height').toBe(false);
});
