// dev/scenarios/tracks/creatures.js - scenarios for the creatures track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { wallBoxes, doorSpecs } from '../../../world/layout.js';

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
  // tonight's cast, exactly as the night manager puts it down (Peal walks through
  // walls, and the one in the wardrobe is in there on purpose)
  for (let n = 0; n < 40; n++) {
    t.clearEnemies();
    g.night.startNight(1 + n % 5, { reposition: true });
    for (const e of g.enemies.enemies) if (e.type !== 'peal' && !e.doorstep && roomAround(g, e.pos) < e.radius - 1e-6) wrong('night spawn ' + e.type);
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
  e.pos.set(-2.4, 0, -16); g.camera.position.set(-1.5, 1.7, -11);   // no cabinet stands in this stretch
  t.expect(damage(e, () => shootAt(g, -1.84, 1.7, -16.5)), 'damage from a shot along the other side of his wall').toBe(0);
  // on the hall side, a shot that ends in the wall right beside him, half a meter from his middle, still clips him
  e.pos.set(-1.4, 0, -16);
  t.expect(damage(e, () => shootAt(g, -1.87, 1.7, -16)), 'damage from a shot into the wall beside him').toBeGreaterThan(0);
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
    // both must be able to stand where they are put: a body dropped into furniture that backs
    // onto the wall is pushed out through the wall, which is no fault of the axe
    if (!g.world.nav.isFree(a.x, a.z, 0.3) || !g.world.nav.isFree(b.x, b.z, 0.3)) continue;
    n++;
    if (swing(a, b) > 0) through++;
  }
  for (n = 0; n < SWINGS;) {
    const { a, b } = acrossRoom(g, 2);
    if (roomAround(g, a) < e.radius) continue;   // a creature shoved out of the furniture could leave the axe's reach
    n++;
    if (swing(a, b) === 0) missed++;
  }
  t.info('swings', SWINGS); t.info('throughAWall', through); t.info('missedInTheOpen', missed);
  t.expect(through, 'swings that hit through a wall').toBe(0);
  t.expect(missed, 'swings in the open that hit nothing').toBe(0);

  const inDining = { x: -2.8, z: -5.25 }, inHall = { x: -1.2, z: -5.25 };
  door.locked = true; door.closed = true;     // locked, or it would open for the creature
  t.expect(swing(inDining, inHall), 'axe damage through the closed door').toBe(0);
  door.locked = false; g.world.openDoor(door);
  t.expect(swing(inDining, inHall), 'axe damage through the open door').toBe(40);
});

// ---------------------------------------------------------------- walking

const gap = (g, e) => Math.hypot(e.pos.x - g.camera.position.x, e.pos.z - g.camera.position.z);

// a creature that does nothing but walk to the player
function chaser(t, type, p) {
  const e = t.spawn(type, p.x, p.z);
  e.behave = (dt, ctx) => { e.navMoveToPlayer(e.speed, dt, ctx); };
  return e;
}

// tonight's hunter as it is on Night 4, already on the trail
function hunter(t, p) {
  const e = t.spawn('cumshas', p.x, p.z);
  e.setNight(4); e.activate();
  return e;
}

// Hand e a confirmed sighting of the player, as if it saw them this instant: the
// chases below are about getting there, not about noticing.
function tipOff(g, e) { if (e.brain) e.brain.sighted(g.camera.position.x, g.camera.position.z); }

// Seconds until e has the player in reach with nothing between them, or null
// when it takes longer than `most`.
function secondsToReach(t, g, e, most, dt = 1 / 60) {
  for (let s = 0; s < most; s += dt) {
    tipOff(g, e);
    t.step(dt, dt);
    if (gap(g, e) <= e.attackRange + 0.01 && g.world.los(e.pos.x, e.pos.z, g.camera.position.x, g.camera.position.z)) return s + dt;
  }
  return null;
}

// the free spot `d` meters out from the middle of a doorway, on side 1 or -1
function beyond(t, g, spec, side, d, radius) {
  const x = spec.isH ? spec.c : spec.fixed + side * d, z = spec.isH ? spec.fixed + side * d : spec.c;
  const near = spec.isH ? [spec.c, spec.fixed + side * 0.4] : [spec.fixed + side * 0.4, spec.c];
  const room = g.world.roomAt(...near), p = t.freeSpotIn(room, x, z, radius);
  return { room, x: p.x, z: p.z };
}

function closeDoors(g) {
  for (const d of g.world.doors) if (!d.locked && !d.sealed) { d.closed = true; d.target = 0; }
}

scenario('chase-doorways', (t) => {
  const g = emptyHouse(t, 201), specs = doorSpecs(), failed = [];
  let runs = 0, slowest = { secs: 0 };
  const cross = (id, side, type) => {
    const from = beyond(t, g, specs[id], -side, 3, 0.6), to = beyond(t, g, specs[id], side, 3, 0.4);
    t.clearEnemies(); closeDoors(g);
    t.place(to.x, to.z);
    const e = type === 'cumshas' ? hunter(t, from) : chaser(t, type, from);
    return { e, from, to };
  };
  // locked and sealed doors: it may look for a way round, but never goes through
  for (const id of ['study', 'gate', 'nursery']) {
    for (const side of [1, -1]) {
      const { e, from, to } = cross(id, side, 'cumshas');
      let through = false;
      for (let i = 0; i < 10 * 60; i++) { tipOff(g, e); t.step(1 / 60); through = through || g.world.roomAt(e.pos.x, e.pos.z) === to.room; }
      t.expect(through, `walked through the locked ${id} door from ${from.room}`).toBe(false);
    }
  }
  g.world.unlock('study'); g.world.unlock('gate');
  for (const id in specs) {
    if (id === 'nursery') continue;
    for (const side of [1, -1]) {
      for (const type of ['cumshas', 'shambler', 'jeyan']) {
        const { e, from, to } = cross(id, side, type), secs = secondsToReach(t, g, e, 25);
        runs++;
        if (secs === null) failed.push(`${type} ${from.room} to ${to.room} (${id}), stopped at ${at(e.pos)}`);
        else if (secs > slowest.secs) slowest = { secs: +secs.toFixed(1), type, from: from.room, to: to.room };
      }
    }
  }
  t.info('runs', runs); t.info('failed', failed.length); t.info('slowest', slowest);
  t.expect(failed.slice(0, 8).join('; '), 'doorways a chaser did not get through').toBe('');
});

scenario('chase-rooms', (t) => {
  const g = emptyHouse(t, 202), names = Object.keys(g.world.rooms).filter((n) => n !== 'nursery'), TRIES = 2;
  g.world.unlock('study'); g.world.unlock('gate');
  const failed = [];
  let runs = 0, slowest = { secs: 0 };
  for (const from of names) {
    for (const to of names) {
      if (from === to) continue;
      for (let n = 0; n < TRIES; n++) {
        t.clearEnemies(); closeDoors(g);
        const p = g.world.spawnPoint(to, 0.4), e = hunter(t, g.world.spawnPoint(from, 0.5));
        t.place(p.x, p.z);
        const secs = secondsToReach(t, g, e, 25, 1 / 30);
        runs++;
        if (secs === null) failed.push(`${from} to ${to}: ${at(e.pos)} for a player at ${at(p)}`);
        else if (secs > slowest.secs) slowest = { secs: +secs.toFixed(1), from, to };
      }
    }
  }
  t.info('runs', runs); t.info('reachedPct', +(100 * (runs - failed.length) / runs).toFixed(1)); t.info('slowest', slowest);
  if (failed.length) t.info('failed', failed.slice(0, 8));
  t.expect((runs - failed.length) / runs, 'share of the room pairs the hunter reached the player in').toBeGreaterThan(0.95 - 1e-9);
});

scenario('chase-furniture', (t) => {
  const g = emptyHouse(t, 203), TRIALS = 60, failed = [], byRoom = {};
  const names = ['dining', 'kitchen', 'master', 'parlor', 'bath', 'study', 'foyer'];
  g.world.unlock('study');
  for (let n = 0; n < TRIALS; n++) {
    const type = ['shambler', 'screamer', 'jeyan'][n % 3], room = names[n % names.length], r = { shambler: 0.42, screamer: 0.34, jeyan: 0.6 }[type];
    // two spots of one room with a piece of furniture on the line between them
    let a = null, b = null;
    for (let k = 0; k < 4000; k++) {
      const p = g.world.spawnPoint(room, r), q = g.world.spawnPoint(room, r);
      if (Math.hypot(p.x - q.x, p.z - q.z) < 3 || g.world.nav.segmentClear(p.x, p.z, q.x, q.z, r)) continue;
      a = p; b = q; break;
    }
    if (!a) continue;
    byRoom[room] = (byRoom[room] || 0) + 1;
    t.clearEnemies();
    t.place(b.x, b.z);
    const e = chaser(t, type, a), most = g.world.pathDistance(a.x, a.z, b.x, b.z, r) / e.speed + 2;
    if (secondsToReach(t, g, e, most) === null) failed.push(`${type} in the ${room}, ${at(a)} to ${at(b)}: at ${at(e.pos)} after ${most.toFixed(1)}s`);
  }
  t.info('trialsByRoom', byRoom); t.info('pinned', failed.length);
  t.expect(Object.values(byRoom).reduce((x, y) => x + y, 0), 'trials with furniture in the way').toBeGreaterThan(30);
  t.expect(failed.slice(0, 5).join('; '), 'chasers held up by furniture').toBe('');
});

scenario('chase-stuck', (t) => {
  const g = emptyHouse(t, 206), r = 0.35, w = 0.2, x = 0, z = -12;
  // four crates close around it, too tight to stand in and with no way out
  for (const [x0, x1, z0, z1] of [[-r - w, -r, -r, r], [r, r + w, -r, r], [-r - w, r + w, -r - w, -r], [-r - w, r + w, r, r + w]]) {
    g.world.colliders.push({ minX: x + x0, maxX: x + x1, minZ: z + z0, maxZ: z + z1, door: null, h: 0.9 });
  }
  g.world.rebuildNav();
  t.place(0, -4);
  const e = chaser(t, 'shambler', { x: 0, z: -16 });
  e.pos.set(x, 0, z);
  const secs = secondsToReach(t, g, e, 12);
  t.info('secs', secs && +secs.toFixed(1));
  t.expect(secs !== null, 'a chaser boxed in on all sides gets free and reaches the player').toBe(true);
});

scenario('crowd-spacing', (t) => {
  const g = emptyHouse(t, 204), PLAYER_GAP = 0.45;
  t.place(0, 4);
  const pack = [[-3, 2], [3, 2], [-4, 6], [4, 6], [0, -3]].map(([x, z]) => {
    const p = g.world.nav.nearestFree(x, z, 0.42);
    return t.spawn('shambler', p.x, p.z);
  });
  let spacing = Infinity, close = Infinity, inWall = 0, arrived = 0;
  const look = () => {
    for (let i = 0; i < pack.length; i++) {
      const a = pack[i];
      close = Math.min(close, gap(g, a) - (a.radius + PLAYER_GAP));
      if (roomAround({ world: { colliders: g.world.colliders.filter((c) => !c.door) } }, a.pos) < a.radius - 0.01) inWall++;
      for (let j = i + 1; j < pack.length; j++) {
        const b = pack[j];
        spacing = Math.min(spacing, Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) / (a.radius + b.radius));
      }
    }
  };
  const run = (secs, walk) => {
    for (let i = 0; i < secs * 60; i++) {
      pack.forEach((e) => tipOff(g, e));
      if (walk) walk(i / 60);
      t.step(1 / 60); look();
    }
  };
  run(12);                                                                     // they close in on a player who stands still
  arrived = pack.filter((e) => gap(g, e) < 2.6).length;
  t.info('besideAStandingPlayer', arrived);
  run(16, (s) => { g.camera.position.x = 0; g.camera.position.z = 4 - 1.2 * s; });   // back down the hall, through them and the archway
  run(12, (s) => { g.camera.position.x = -0.5 * Math.min(s, 2); });
  t.info('leastSpacing', +spacing.toFixed(3)); t.info('closestPastStopDistanceM', +close.toFixed(3)); t.info('framesInAWall', inWall);
  t.expect(arrived, 'shamblers that got to the player').toBe(5);
  t.expect(spacing, 'least spacing as a share of the two radii').toBeGreaterThan(0.9);
  t.expect(close, 'meters a creature kept beyond its stop distance').toBeGreaterThan(-0.01);
  t.expect(inWall, 'frames a creature stood in a wall').toBe(0);
});

scenario('patrol-rooms', (t) => {
  const g = emptyHouse(t, 205), seen = {}, starts = [['shambler', 'dining'], ['shambler', 'bath'], ['cumshas', 'hall'], ['jeyan', 'kitchen'], ['sickle', 'parlor']];
  const barred = ['study', 'nursery', 'stair'];
  g.camera.position.set(0, 1.7, -35);      // the player is out of sight and earshot in the sealed nursery
  const pack = starts.map(([type, room]) => {
    const p = g.world.spawnPoint(room, 0.6), e = t.spawn(type, p.x, p.z);
    e.tour = [room];
    return e;
  });
  let trespass = 0;
  for (let i = 0; i < 120 * 60; i++) {
    g.state.noise = 0; g.state.flashlightOn = false;
    t.step(1 / 60);
    for (const e of pack) {
      const room = g.world.roomAt(e.pos.x, e.pos.z);
      if (barred.includes(room) && e.type !== 'sickle') trespass++;   // it goes through walls
      if (room && !e.tour.includes(room)) e.tour.push(room);
    }
  }
  pack.forEach((e, i) => { seen[`${starts[i][0]} ${i}`] = e.tour; });
  t.info('rooms', seen);
  t.expect(trespass, 'frames spent behind a locked or sealed door').toBe(0);
  pack.forEach((e, i) => t.expect(e.tour.length, `rooms the ${starts[i][0]} from the ${starts[i][1]} visited in 2 minutes`).toBeGreaterThan(1));
});

// ---------------------------------------------------------------- what they see and hear

// what a hunting creature is doing: patrol, investigate, hunt or search
const mode = (e) => e.brain.mode;

// record every call of the lock-on cue, whichever name it goes by, with whether
// the creature had a clear line to a player in the open at that moment
function cues(g, e) {
  const heard = [];
  for (const name of ['spotted', 'shriek']) {
    g.audio[name] = () => heard.push(!g.state.hidden && g.world.los(e.pos.x, e.pos.z, g.camera.position.x, g.camera.position.z));
  }
  return heard;
}

function hide(g, on) { g.player.hidden = g.state.hidden = on; }

// step until fn() holds; the seconds it took, or null after `most`
function until(t, most, fn, dt = 1 / 60) {
  for (let s = 0; s < most; s += dt) { t.step(dt, dt); if (fn()) return s + dt; }
  return null;
}

scenario('hunter-senses', (t) => {
  const g = emptyHouse(t, 301);
  const e = hunter(t, t.freeSpotIn('dining', -5, -7, 0.6)), heard = cues(g, e);
  let lost = 0;
  g.audio.lostYou = () => { lost++; };
  const trail = [];
  const watch = () => { if (trail[trail.length - 1] !== mode(e)) trail.push(mode(e)); };
  const run = (secs, fn) => until(t, secs, () => { watch(); g.state.battery = 100; return fn && fn(); });

  // two rooms and a closed door away, light on. It stays where it is: this is
  // about what it can sense from there, not about where its patrol takes it.
  e.wander = () => {};
  t.place(0, 4, 0);
  g.state.flashlightOn = true;
  run(60);
  t.info('distanceM', +gap(g, e).toFixed(1)); t.info('after60s', trail.slice());
  t.expect(trail.join(' '), 'what it did in 60 s with the player standing still, light on').toBe('patrol');
  delete e.wander;

  // the player sprints up the hall past the dining room, then hides
  const sprint = () => {
    closeDoors(g);
    const p = t.freeSpotIn('dining', -5, -7, 0.6);
    e.pos.set(p.x, 0, p.z);
    e._patrol = null; e._restT = 9;   // it rests here, instead of walking off to a patrol target chosen before the move
    t.place(0, 4, 0); g.state.stamina = 100; g.player.locked = true;
    trail.length = heard.length = lost = 0;
    t.keyDown('KeyW'); t.keyDown('ShiftLeft');
    const secs = run(6, () => mode(e) !== 'patrol');
    t.info('noticedAtM', +gap(g, e).toFixed(1));
    t.expect(secs !== null && gap(g, e) < 10, 'it notices a sprint within 10 m').toBe(true);
    t.keyUp('KeyW'); t.keyUp('ShiftLeft');
  };
  sprint();
  hide(g, true);
  run(40, () => trail.length > 1 && mode(e) === 'patrol');
  t.info('hiding', trail.slice());
  t.expect(trail.filter((m, i) => i || m !== 'patrol').join(' '), 'after a sprint and no sighting').toBe('investigate search patrol');
  t.expect(heard.length, 'lock-on cues without a sighting').toBe(0);
  t.expect(lost, 'giving up is heard').toBe(1);

  // the same, but the player stays in the hall until it has seen them for 2 s
  hide(g, false);
  sprint();
  const found = run(20, () => mode(e) === 'hunt');
  t.expect(found !== null, 'it finds a player who stays').toBe(true);
  run(2);
  hide(g, true);
  run(40, () => mode(e) === 'patrol');
  t.info('staying', trail.slice()); t.info('cues', heard.length); t.info('cuesWithAClearLine', heard.filter(Boolean).length);
  t.expect(trail.filter((m, i) => i || m !== 'patrol').join(' '), 'after a sprint and a sighting').toBe('investigate hunt search patrol');
  t.expect(heard.length, 'lock-on cues for one sighting').toBe(1);
  t.expect(heard.every(Boolean), 'the cue came with a clear line').toBe(true);
  t.expect(lost, 'giving up is heard').toBe(1);
});

scenario('hunter-walls', (t) => {
  const g = emptyHouse(t, 302), TRIALS = 2000, DT30 = 1 / 30, out = {};
  const ctx = { ...context(g), phone: g.phone, hud: g.hud, audio: g.audio };
  for (const type of ['cumshas', 'shambler']) {
    t.clearEnemies();
    const e = type === 'cumshas' ? hunter(t, { x: 0, z: -10 }) : t.spawn(type, 0, -10), heard = cues(g, e);
    e.navMoveTo = () => 5; e.navMoveToPlayer = () => 5; e.wander = () => {};      // it stays behind its wall
    let hunts = 0, n = 0;
    while (n < TRIALS / 2) {
      const { a, b } = acrossWall(g, 0.7, 3.5);
      if (!g.world.nav.isFree(a.x, a.z, 0.6) || !g.world.nav.isFree(b.x, b.z, 0.4) || g.world.los(a.x, a.z, b.x, b.z)) continue;
      n++;
      e.brain.reset();
      e.pos.set(a.x, 0, a.z);
      e.facing = Math.atan2(b.x - a.x, b.z - a.z);
      g.camera.position.set(b.x, 1.7, b.z);
      g.camera.lookAt(a.x, 1.7, a.z);
      g.state.flashlightOn = true;
      const loud = n % 2 === 0;                      // half of them stamp their feet as well
      let hunting = false;
      for (let i = 0; i < 30; i++) {
        if (loud) g.enemies.noise(b.x, b.z, 12, 'sprint');
        g.enemies.update(DT30, ctx);
        hunting = hunting || mode(e) === 'hunt';
      }
      if (hunting) hunts++;
    }
    out[type] = { trials: n, hunts, cues: heard.length };
    t.expect(hunts, `hunts a ${type} began through a wall`).toBe(0);
    t.expect(heard.length, `cues a ${type} gave through a wall`).toBe(0);
  }
  t.info('byType', out);
});

scenario('hunter-pistol', (t) => {
  const g = emptyHouse(t, 303);
  arm(g);
  g.weapons.select('pistol');
  g.state.ammo.pistol = 9; g.state.reserve.pistol = 10;
  t.place(0, -1, 0);
  const e = hunter(t, { x: 0, z: -24 }), start = gap(g, e), was = e.takeDamage;
  let hits = 0, shots = 0, secs = 0;
  e.takeDamage = function (...args) { hits++; return was.apply(this, args); };
  const left = () => g.state.ammo.pistol + g.state.reserve.pistol;
  while (left() > 0 && secs < 30) {
    const n = left();
    g.camera.lookAt(e.pos.x, 1.5, e.pos.z);
    g.weapons.fire();
    t.step(1 / 60); secs += 1 / 60;
    shots += n - left();             // one may go off in the step: a click waits for the gun to come up
  }
  const closed = start - gap(g, e);
  t.info('shots', shots); t.info('hits', hits); t.info('secs', +secs.toFixed(1)); t.info('closedM', +closed.toFixed(1));
  t.expect(shots, 'shots fired').toBe(19);
  t.expect(hits, 'hits').toBeGreaterThan(14);
  t.expect(closed, 'meters it closed under fire').toBeGreaterThan(6);
});

scenario('hunter-axe', (t) => {
  const g = emptyHouse(t, 304), caught = [];
  arm(g);
  g.weapons.select('melee');
  g.player.takeDamage = () => caught.push(g.sim.time);
  t.place(0, -10, 0);
  const e = hunter(t, { x: 0, z: -13 });
  let hits = 0;
  const was = e.takeDamage;
  e.takeDamage = function (...args) { hits++; return was.apply(this, args); };
  until(t, 10, () => { g.camera.lookAt(e.pos.x, 1.7, e.pos.z); g.weapons.fire(); return false; });
  t.info('axeHits', hits); t.info('catchesIn10s', caught.length);
  t.expect(hits, 'axe hits').toBeGreaterThan(5);
  t.expect(caught.length, 'catches through 10 s of axe swings').toBeGreaterThan(5);
});

scenario('hunter-shotgun', (t) => {
  const g = emptyHouse(t, 305), runs = [];
  arm(g);
  for (const [px, pz, ex, ez] of [[0, -10, 0, -14], [0, -14, 0, -10], [-8, -8.3, -4, -8.3], [-3, 4, 1, 4], [6, -12, 10, -12]]) {
    t.clearEnemies(); closeDoors(g);
    t.place(px, pz, 0);
    const e = hunter(t, { x: ex, z: ez }), caught = [];
    g.player.takeDamage = () => caught.push(g.sim.time);
    e.facing = Math.atan2(px - ex, pz - ez);
    g.weapons.select('shotgun');
    const from = +gap(g, e).toFixed(1);
    shootAt(g, e.pos.x, 1.5, e.pos.z);
    let hunts = 0, nearest = Infinity, away = 0, s = 0;
    until(t, 30, () => {
      s += 1 / 60; g.state.battery = 100; g.state.flashlightOn = true;
      if (mode(e) === 'hunt') hunts++;
      if (s > 5) nearest = Math.min(nearest, gap(g, e));
      away = Math.max(away, gap(g, e));
      return false;
    });
    runs.push({ from, nearestAfter5s: +nearest.toFixed(1), farthest: +away.toFixed(1), caught: caught.length, huntFrames: hunts });
  }
  t.info('runs', runs);
  for (const r of runs) {
    t.expect(r.huntFrames, 'frames it hunted in the 30 s after a blast').toBe(0);
    t.expect(r.caught, 'catches in the 30 s after a blast').toBe(0);
    t.expect(r.nearestAfter5s, 'nearest it came from 5 s to 30 s after a blast').toBeGreaterThan(5);
  }
  // from farther off it only staggers
  t.clearEnemies(); t.place(0, -4, 0);
  const e = hunter(t, { x: 0, z: -14 });
  shootAt(g, 0, 1.5, -14);
  t.step(1);
  t.expect(mode(e) !== 'patrol', 'a blast from 10 m only draws it').toBe(true);
});

scenario('hunter-patience', (t) => {
  const g = emptyHouse(t, 306), took = {};
  const measure = (e) => {
    t.place(0, -10, 0); hide(g, false);
    t.step(1.5);
    t.expect(mode(e), 'it hunts a player in plain view').toBe('hunt');
    hide(g, true);
    let near = null;
    until(t, 60, () => { if (near === null && Math.hypot(e.pos.x, e.pos.z + 10) < 1.5) near = g.sim.time; return mode(e) === 'patrol'; });
    return +(g.sim.time - near).toFixed(1);
  };
  const spawn = () => { t.clearEnemies(); const e = hunter(t, { x: 0, z: -16 }); e.facing = 0; return e; };
  for (const secs of [4, 8, 16]) {
    const e = spawn();
    e.brain.searchPatience = secs;
    took[secs] = measure(e);
    t.expect(took[secs], `seconds it searched with a patience of ${secs} s`).toBeCloseTo(secs, 1);
  }
  t.info('searchedSecs', took);
});

// ---------------------------------------------------------------- night starts

scenario('night-start', (t) => {
  const g = t.start({ seed: 1 }), w = g.world, RUNS = 20, SAFE = 12;
  const nearest = { 1: 99, 2: 99, 3: 99, 4: 99, 5: 99 };
  let watched = 0, hunterWalk = 99, pealAt = 99, firstHit = 99, hits = 0, stirred = 0;
  const hurt = g.player.takeDamage;
  for (let n = 1; n <= RUNS; n++) {
    for (const night of [1, 2, 3, 5, 4]) {
      t.seedRandom(1000 * night + n);
      g.night.startNight(night, { reposition: true });
      g.hud.hideNightCard();
      const p = g.camera.position;
      for (const e of g.enemies.enemies) {
        nearest[night] = Math.min(nearest[night], gap(g, e));
        if (w.los(e.pos.x, e.pos.z, p.x, p.z)) watched++;
        if (e.type === 'peal') pealAt = Math.min(pealAt, gap(g, e));
        if (e.type === 'cumshas') hunterWalk = Math.min(hunterWalk, w.pathDistance(e.pos.x, e.pos.z, p.x, p.z, e.radius));
      }
    }
    // the player stands still at the start of Night 4
    const t0 = g.sim.time, e = g.enemies.enemies.find((x) => x.type === 'cumshas'), x = e.pos.x, z = e.pos.z;
    g.player.takeDamage = () => { hits++; firstHit = Math.min(firstHit, g.sim.time - t0); };
    t.step(15);
    if (hits) t.info('hitInRun', n);
    t.step(4.9);
    if (Math.hypot(e.pos.x - x, e.pos.z - z) > 0.01) stirred++;
    g.player.takeDamage = hurt;
  }
  for (const k in nearest) nearest[k] = +nearest[k].toFixed(1);
  t.info('runs', RUNS); t.info('nearestAtStartM', nearest); t.info('inSightAtStart', watched);
  t.info('leastHunterWalkM', +hunterWalk.toFixed(1)); t.info('leastPealM', +pealAt.toFixed(1)); t.info('firstHitSecs', +firstHit.toFixed(1));
  for (const k in nearest) t.expect(nearest[k], `nearest creature at the start of Night ${k}`).toBeGreaterThan(SAFE - 0.01);
  t.expect(watched, 'creatures in plain view at a night start').toBe(0);
  t.expect(hunterWalk, 'the least walk from the hunter to the player').toBeGreaterThan(17.99);
  t.expect(pealAt, 'the nearest Peal').toBeGreaterThan(17.99);
  t.expect(firstHit, 'seconds before the first hit on a player who stands still on Night 4').toBeGreaterThan(15);
  t.expect(stirred, 'runs in which the hunter moved in its first 19.9 s').toBe(0);
});

scenario('haunts', (t) => {
  const g = t.start({ seed: 307, god: true }), w = g.world, of = (type) => g.enemies.enemies.filter((e) => e.type === type);
  const begin = (n) => { g.night.startNight(n, { reposition: true }); g.hud.hideNightCard(); };
  begin(1);
  t.expect(of('stalker').length, 'stalkers on Night 1').toBe(0);
  begin(2);
  const s = of('stalker')[0];
  t.expect(of('stalker').length, 'stalkers on Night 2').toBe(1);
  if (s) {
    let shown = 0, bad = 0;
    until(t, 120, () => { shown = Math.max(shown, s.opacity); return false; });   // it first stirs 40 s into the night
    for (let i = 0; i < 200; i++) { s._reposition(context(g)); if (!w.nav.isFree(s.pos.x, s.pos.z, s.radius)) bad++; }
    t.info('stalkerOpacity', +shown.toFixed(2)); t.info('badStalkerSpots', bad);
    t.expect(shown, 'how solid it gets in the first two minutes').toBeGreaterThan(0.3);
    t.expect(bad, 'spots it moves to that touch a wall or furniture').toBe(0);
  }

  // Night 3: something waits in the parlor wardrobe
  begin(3);
  const at0 = w.parlorWardrobe.position, inside = of('screamer').filter((e) => Math.hypot(e.pos.x - at0.x, e.pos.z - at0.z) < 0.5);
  t.info('screamers', of('screamer').length);
  t.expect(inside.length, 'screamers inside the parlor wardrobe').toBe(1);
  const e = inside[0];
  if (!e) return;
  g.enemies.enemies.slice().forEach((x) => { if (x !== e) x.removeMe = true; });
  g.state.phoneSabotage = 0;
  const wait = (label, x, z) => { t.place(x, z, -Math.PI / 2); t.step(4); t.expect(e.mode, `${label}`).toBe('dormant'); };
  wait('a player 5 m in front of it', at0.x - 5, at0.z);
  wait('a player 2.5 m away in the bathroom, a wall between', at0.x - 1.7, at0.z - 2);
  t.place(at0.x - 2.9, at0.z, -Math.PI / 2);
  t.step(0.5);
  t.expect(e.mode, 'a player 2.9 m in front of it').toBe('dormant');
  g.camera.position.x = at0.x - 2.7;
  t.step(0.1);
  t.expect(e.mode, 'a player 2.7 m in front of it').toBe('rush');
  t.expect(e.group.visible, 'it can be seen').toBe(true);
  t.expect(w.nav.isFree(e.pos.x, e.pos.z, e.radius), 'it stands on free floor').toBe(true);
  const secs = until(t, 3, () => gap(g, e) < e.attackRange);
  t.info('burstToReachSecs', secs && +secs.toFixed(2));
  t.expect(secs !== null, 'it reaches the player').toBe(true);
});

scenario('hunter-light', (t) => {
  const g = emptyHouse(t, 308), out = {};
  // 14 m up the hall, farther than it can see, with its back to the player
  const watch = (label, on, shut) => {
    t.clearEnemies();
    t.place(0, -4, 0);
    g.state.flashlightOn = on; g.state.battery = 100;
    const e = hunter(t, { x: 0, z: -18 });
    e.wander = () => {};
    e.facing = Math.PI;
    if (shut) g.world.colliders.push({ minX: -2, maxX: 2, minZ: -11, maxZ: -10.8, door: null });
    t.step(1);
    if (shut) g.world.colliders.pop();
    out[label] = mode(e);
  };
  watch('inTheBeam', true); watch('lightOff', false); watch('wallBetween', true, true);
  t.info('after1s', out);
  t.expect(out.inTheBeam, 'the hunter standing in the beam').toBe('investigate');
  t.expect(out.lightOff, 'the hunter with the light off').toBe('patrol');
  t.expect(out.wallBetween, 'the hunter with a wall in the beam').toBe('patrol');
});

// A player who walks onto a creature standing against a wall shoves it. The
// shove must never carry it across the wall into the next room (the far side
// of a thin wall is otherwise the shortest way out of the overlap).
scenario('shove-not-through-walls', (t) => {
  const g = emptyHouse(t, 131), w = g.world, hall = w.rooms.hall;
  let tried = 0;
  const through = [];
  for (const type of ['shambler', 'screamer', 'jeyan', 'cumshas']) {
    for (let z = hall.z0 + 2; z < hall.z1 - 2; z += 1.7) {
      for (const side of [-1, 1]) {
        const wallX = side > 0 ? hall.x1 : hall.x0;
        if (w.los(wallX - side, z, wallX + side, z)) continue;   // a doorway here: not a wall
        t.clearEnemies();
        const e = dummy(t, type, wallX - side * 0.3, z);
        const at = w.collide(e.pos.x, e.pos.z, e.radius, { forEnemy: true });
        e.pos.set(at.x, 0, at.z);
        if (w.roomAt(e.pos.x, e.pos.z) !== 'hall') continue;
        // from the middle of the hall, straight at it and on into the wall
        t.place(wallX - side * 1.7, z, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        g.player.locked = true;
        t.keyDown('KeyW'); t.step(1.5); t.keyUp('KeyW');
        tried++;
        if (w.roomAt(e.pos.x, e.pos.z) !== 'hall') through.push(`${type} at z ${z.toFixed(1)}, ${side > 0 ? 'east' : 'west'} wall, ended in ${w.roomAt(e.pos.x, e.pos.z) || 'no room'}`);
      }
    }
  }
  t.info('shoves', tried);
  t.info('through', through.slice(0, 6));
  t.expect(tried, 'shoves tried along the hall walls').toBeGreaterThan(20);
  t.expect(through.length, 'creatures shoved through a wall').toBe(0);
});
