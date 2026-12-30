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

// A dummy to look from or hit: it stands where it is put, and its health only
// counts the damage it was dealt (Cumshas shrugs his off).
function dummy(t, type, x, z) {
  const e = t.spawn(type, x, z);
  e.update = () => {};
  e.takeDamage = (n) => { e.health -= n; };
  return e;
}

// Two spots with a solid piece of wall between them: the line from a to b
// crosses the middle of the wall at a point inside the run, at least `margin`
// from its ends. near and far bound how far each spot is from the wall's middle.
function acrossWall(g, near, far, margin = 0) {
  const runs = wallBoxes().filter((b) => b.solid && b.len > 2 * margin);
  for (;;) {
    const w = runs[Math.floor(Math.random() * runs.length)];
    const at = between(w.c - w.len / 2 + margin, w.c + w.len / 2 - margin);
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

// how far a spot is from the nearest box, whether a door is open or not
const roomAround = (g, p) => Math.min(...g.world.colliders.map((c) => boxDistance(p.x, p.z, c)));

scenario('spawn-points', (t) => {
  const g = emptyHouse(t, 103), w = g.world, POINTS = 500, bad = {};
  const wrong = (key) => { bad[key] = (bad[key] || 0) + 1; };
  const check = (key, name, p, radius) => {
    if (!p || w.roomAt(p.x, p.z) !== name || roomAround(g, p) < radius - 1e-6) wrong(key);
  };
  for (const name in w.rooms) {
    for (let i = 0; i < POINTS; i++) {
      check(`randomPoint ${name}`, name, w.randomPoint(name), 0.45);
      if (w.spawnPoint) check(`spawnPoint ${name}`, name, w.spawnPoint(name, 0.45), 0.45);
    }
  }
  // tonight's cast, exactly as the night manager puts it down (Peal walks through walls)
  for (let n = 0; n < 40; n++) {
    t.clearEnemies();
    g.night.startNight(1 + n % 5, { reposition: true });
    for (const e of g.enemies.enemies) if (e.type !== 'peal' && roomAround(g, e.pos) < e.radius - 1e-6) wrong('night spawn ' + e.type);
  }
  g.hud.hideNightCard(); t.freezeNight(); t.clearEnemies();
  t.info('pointsPerRoom', POINTS); t.info('bad', bad);
  t.expect(Object.values(bad).reduce((a, b) => a + b, 0), 'spots that touch a wall, a door or furniture').toBe(0);
  if (!w.spawnPoint) { t.fail('world.spawnPoint is missing'); return; }

  // keeping away from the player, and a room too small to do so
  const from = { x: -8, z: -9.7, d: 5 };
  let near = 0;
  for (let i = 0; i < POINTS; i++) { const p = w.spawnPoint('dining', 0.45, { minDistFrom: from }); if (Math.hypot(p.x - from.x, p.z - from.z) < 5) near++; }
  t.expect(near, 'spots closer than minDistFrom allows').toBe(0);
  check('far', 'stair', w.spawnPoint('stair', 0.45, { minDistFrom: { x: 10, z: 3.5, d: 50 } }), 0.45);
  t.expect(bad.far, 'a distance no spot in the room can keep still gives a spot in the room').toBe(undefined);
});

scenario('nav-distance', (t) => {
  const g = emptyHouse(t, 104), w = g.world;
  const dining = [0, -5.25, -6, -4], nursery = [0, -28, 0, -33];
  // dining is one doorway away; the way round to the study is behind a lock
  t.expect(w.pathDistance(...dining, 0.45), 'hall to dining').toBeGreaterThan(Math.hypot(6, 1.25) - 1e-6);
  t.expect(w.pathDistance(...dining, 0.45), 'hall to dining').toBeLessThan(9);
  t.expect(w.pathDistance(...nursery, 0.45), 'into the sealed nursery').toBe(Infinity);
  t.expect(w.pathDistance(0, -20, 8, -22, 0.45), 'into the locked study').toBe(Infinity);
  w.unlock('study');
  t.expect(w.pathDistance(0, -20, 8, -22, 0.45), 'into the study once it is open').toBeLessThan(25);
  t.expect(w.pathDistance(NaN, 0, 0, 0, 0.45), 'from nowhere').toBe(Infinity);

  // new furniture counts once the grid is baked again
  const wall = { minX: -2, maxX: 2, minZ: -13, maxZ: -12, door: null };
  const before = w.pathDistance(0, -10, 0, -15, 0.45);
  w.colliders.push(wall);
  const t0 = performance.now();
  w.rebuildNav();
  t.info('rebuildMs', Math.round(performance.now() - t0));
  t.info('hallM', +before.toFixed(1)); t.info('hallBlockedM', +w.pathDistance(0, -10, 0, -15, 0.45).toFixed(1));
  t.expect(before, 'straight down the hall').toBeCloseTo(5, 0.01);
  t.expect(w.pathDistance(0, -10, 0, -15, 0.45), 'the way round a blocked hall').toBeGreaterThan(20);
});

// ---------------------------------------------------------------- weapons

// fire the weapon in hand straight at (x, y, z), ready or not
function shootAt(g, x, y, z) {
  const w = g.weapons;
  w.cd = w.reloadT = 0;
  g.state.ammo.pistol = 9; g.state.ammo.shotgun = 6;
  g.camera.lookAt(x, y, z);
  w.fire();
}

function arm(g) {
  g.state.weapons.pistol = g.state.weapons.shotgun = g.state.weapons.melee = true;
}

// what one action takes off a creature's health
function damage(e, act) { const hp = e.health; act(); return hp - e.health; }

scenario('shots-walls', (t) => {
  const g = emptyHouse(t, 105), SHOTS = 500;
  arm(g);
  const marks = ['shambler', 'jeyan', 'cumshas'].map((type) => dummy(t, type, 0, -10));
  const only = (i) => { marks.forEach((m, k) => { m.alive = k === i % 3; }); return marks[i % 3]; };
  let through = 0, missed = 0;
  for (let i = 0; i < SHOTS; i++) {
    g.weapons.select(i % 2 ? 'shotgun' : 'pistol');
    const e = only(i), y = 1.2 * e.scale;
    let { a, b } = acrossWall(g, 0.8, 3.5, 0.8);   // no pellet may stray through an archway
    e.pos.set(a.x, 0, a.z); g.camera.position.set(b.x, 1.7, b.z);
    if (damage(e, () => shootAt(g, a.x, y, a.z)) > 0) through++;
    ({ a, b } = acrossRoom(g, 13));
    e.pos.set(a.x, 0, a.z); g.camera.position.set(b.x, 1.7, b.z);
    if (damage(e, () => shootAt(g, a.x, y, a.z)) === 0) missed++;
  }
  t.info('shots', SHOTS); t.info('throughAWall', through); t.info('missedInTheOpen', missed);
  t.expect(through, 'shots that hit through a wall').toBe(0);
  t.expect(missed, 'shots in the open that hit nothing').toBe(0);

  // Jeyan leans on the bedroom side of the hall wall; a shot along the hall side
  // passes closer to him than the wall is thick
  g.weapons.select('pistol');
  const e = only(1);
  e.pos.set(-2.75, 0, -20); g.camera.position.set(-1.5, 1.7, -12);
  t.expect(damage(e, () => shootAt(g, -1.84, 1.7, -20.5)), 'damage from a shot along the other side of his wall').toBe(0);
  // on the hall side, a shot that ends in the wall right beside him still clips him
  e.pos.set(-1.25, 0, -20);
  t.expect(damage(e, () => shootAt(g, -1.87, 1.7, -20.3)), 'damage from a shot into the wall beside him').toBeGreaterThan(0);
});

scenario('shots-doors', (t) => {
  const g = emptyHouse(t, 106), door = doorNamed(g, 'dining');
  arm(g);
  const e = dummy(t, 'shambler', -5, -5.25);
  t.place(0, -5.25, Math.PI / 2);
  for (const gun of ['pistol', 'shotgun']) {
    g.weapons.select(gun);
    door.closed = true;
    t.expect(damage(e, () => shootAt(g, -5, 1.2, -5.25)), `${gun} damage through the closed door`).toBe(0);
    g.world.openDoor(door);
    t.expect(damage(e, () => shootAt(g, -5, 1.2, -5.25)), `${gun} damage through the open door`).toBeGreaterThan(0);
  }
  // the wall behind the creature stops the bullet, not the creature behind that wall
  const far = dummy(t, 'shambler', -5, -11.5);
  e.pos.set(-5, 0, -8.5); g.camera.position.set(-5, 1.7, -4);
  g.weapons.select('pistol');
  e.alive = false;
  t.expect(damage(far, () => shootAt(g, -5, 1.2, -11.5)), 'damage to a creature in the next room').toBe(0);
  e.alive = true;
  t.expect(damage(e, () => shootAt(g, -5, 1.2, -11.5)), 'damage to the creature in this one').toBeGreaterThan(0);
});

scenario('axe-walls', (t) => {
  const g = emptyHouse(t, 107), door = doorNamed(g, 'dining'), SWINGS = 200;
  arm(g);
  g.weapons.select('melee');
  const e = dummy(t, 'shambler', 0, -10);
  // one whole swing, wind up to follow through, from b at a creature at a
  const swing = (a, b) => {
    e.pos.set(a.x, 0, a.z); g.camera.position.set(b.x, 1.7, b.z);
    g.camera.lookAt(a.x, 1.7, a.z);
    return damage(e, () => { g.weapons.cd = 0; g.weapons.fire(); t.step(0.25); });
  };
  let through = 0, missed = 0, n = 0;
  while (n < SWINGS) {
    const { a, b } = acrossWall(g, 0.5, 1.2);
    if (Math.hypot(a.x - b.x, a.z - b.z) > 2) continue;
    n++;
    if (swing(a, b) > 0) through++;
  }
  for (n = 0; n < SWINGS; n++) { const { a, b } = acrossRoom(g, 2); if (swing(a, b) === 0) missed++; }
  t.info('swings', SWINGS); t.info('throughAWall', through); t.info('missedInTheOpen', missed);
  t.expect(through, 'swings that hit through a wall').toBe(0);
  t.expect(missed, 'swings in the open that hit nothing').toBe(0);

  const inDining = { x: -2.8, z: -5.25 }, inHall = { x: -1.2, z: -5.25 };
  door.locked = true; door.closed = true;     // locked, or it would open for the creature
  t.expect(swing(inDining, inHall), 'axe damage through the closed door').toBe(0);
  door.locked = false; g.world.openDoor(door);
  t.expect(swing(inDining, inHall), 'axe damage through the open door').toBe(40);
});
