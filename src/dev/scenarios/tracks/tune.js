// dev/scenarios/tracks/tune.js - scenarios for hiding places and how the creatures and nights play.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

const DT = 1 / 60;

// the house with nobody in it and the night stopped
function quietHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

// record every call of a method, which still runs
function spy(obj, name) {
  const calls = [], original = obj[name];
  obj[name] = function (...args) { calls.push(args); return original.apply(this, args); };
  return calls;
}

// ---------------------------------------------------------------- where to hide (B122)

// From anywhere the player can stand, a hiding place is a short walk away, and none
// of them is the parlor wardrobe, where the screamer waits on Night 3.
scenario('hide-never-far', (t) => {
  const g = quietHouse(t, 801), w = g.world, REACH = 12, out = {};
  const rooms = w.hidingSpots.map((s) => w.roomAt(s.pos.x, s.pos.z));
  t.info('hidingPlaces', rooms);
  t.expect(rooms.length, 'hiding places in the house').toBeGreaterThan(5);
  const painted = w.parlorWardrobe.position;
  t.expect(Math.min(...w.hidingSpots.map((s) => Math.hypot(s.pos.x - painted.x, s.pos.z - painted.z))), 'meters from the middle of the painted wardrobe to a hiding place').toBeGreaterThan(1);
  for (const study of ['locked', 'open']) {
    if (study === 'open') w.unlock('study');
    let far = 0, all = 0;
    for (const name in w.rooms) {
      if (name === 'nursery' || name === 'stair' || (name === 'study' && study === 'locked')) continue;
      const r = w.rooms[name];
      let most = 0;
      for (let x = r.x0 + 0.5; x < r.x1; x += 0.8) for (let z = r.z0 + 0.5; z < r.z1; z += 0.8) {
        if (!w.nav.isFree(x, z, 0.34)) continue;
        const d = Math.min(...w.hidingSpots.map((s) => w.pathDistance(x, z, s.enter.x, s.enter.z, 0.34)));
        if (d === Infinity) continue;      // a pocket behind the furniture
        all++; if (d > REACH) far++;
        most = Math.max(most, d);
      }
      out[`${name}, study ${study}`] = +most.toFixed(1);
      t.expect(most, `the longest walk to a hiding place from the ${name}, study ${study}, meters`).toBeLessThan(REACH + 3.5);   // the far corners
    }
    t.expect(far / all, `share of the floor more than ${REACH} m from one, study ${study}`).toBeLessThan(0.05);
  }
  t.info('longestWalkM', out);
});

// ---------------------------------------------------------------- the tall one (B121)

// Stand somewhere with the back to a room: the first two minutes of it, with
// what it did and what was heard. turn(e) says when the player looks behind them.
function standWith(t, g, { room, yaw, light, turn = null, secs = 120 }) {
  const { player, state, world } = g, p = t.freeSpotIn(room);
  t.clearEnemies();
  player.godMode = false; player.invuln = 0;
  state.health = state.maxHealth; state.flashlightOn = light; state.battery = 100;
  t.place(p.x, p.z, yaw);
  const from = world.spawnPoint(room === 'hall' ? 'dining' : 'hall', 0.4), e = t.spawn('stalker', from.x, from.z);
  const run = { room, hits: [], caught: null, turns: 0, nearest: Infinity, warned: [] };
  let heard = null, facing = yaw, react = null;
  const hurt = player.takeDamage;
  player.takeDamage = function (n, at) { run.hits.push(+s.toFixed(1)); run.warned.push(heard === null ? 0 : +(s - heard).toFixed(1)); return hurt.call(this, n, at); };
  let s = 0;
  for (; s < secs && !state.dead && !state.caught; s += DT) {
    t.step(DT, DT);
    if (e.voice) heard ??= s; else heard = null;
    run.nearest = Math.min(run.nearest, e.distToPlayerXZ({ playerPos: g.camera.position }));
    if (!turn) continue;
    if (react === null && turn(e)) react = s;
    if (react !== null && s - react > 0.7) {      // time to take it in, then half a second to come round
      facing += Math.PI * DT / 0.5; run.t = (run.t || 0) + DT;
      g.camera.rotation.set(0, facing, 0, 'YXZ');
      if (run.t >= 0.5) { run.t = 0; react = null; run.turns++; }
    }
  }
  player.takeDamage = hurt;
  if (state.dead || state.caught) run.caught = +s.toFixed(1);
  run.nearest = +run.nearest.toFixed(1); delete run.t;
  if (g.hud.cardUp()) g.hud.hideCard();
  return run;
}

const PLACES = [['dining', Math.PI], ['hall', Math.PI / 2], ['master', 2], ['foyer', Math.PI]];

for (const [i, [room, yaw]] of PLACES.entries()) scenario(`stalker-takes-who-never-turns-${room}`, (t) => {
  const g = quietHouse(t, 810 + i), run = standWith(t, g, { room, yaw, light: i % 2 === 0 });
  t.info('run', run);
  t.expect(run.caught !== null, `it takes somebody who stands in the ${room} for two minutes and never looks behind them`).toBe(true);
  t.expect(run.hits.length, 'blows it needs').toBe(3);
  t.expect(Math.min(...run.warned), 'seconds its whisper is heard before a blow').toBeGreaterThan(3);
});

scenario('stalker-spares-who-turns', (t) => {
  const g = quietHouse(t, 820), out = [];
  // one turns at the first whisper, one only once it stands at their back
  for (const [who, turn] of [['at the whisper', (e) => !!e.voice], ['at the last moment', (e) => e.backT > 0]]) for (const [room, yaw] of PLACES) {
    const run = standWith(t, g, { room, yaw, light: false, turn });
    out.push({ who, ...run });
    t.expect(run.hits.length, `blows on somebody in the ${room} who turns ${who}`).toBe(0);
    t.expect(run.turns, `times they had to turn in the ${room}`).toBeGreaterThan(0);
  }
  t.info('runs', out);
});

// The light finds it as well, a hidden player is left alone, and it never turns up in plain view.
scenario('stalker-rules', (t) => {
  const g = quietHouse(t, 821), { world: w, player, state } = g;
  const p = t.freeSpotIn('hall', 0, -12);
  t.place(p.x, p.z, 0);
  let e = t.spawn('stalker', 0, -16);
  e.opacity = e.targetOpacity = 0.85;
  t.step(0.1);
  t.expect(e.mode, 'looked at').toBe('vanish');
  t.step(1);
  t.expect(e.group.visible, 'to be seen a second later').toBe(false);
  t.step(10);
  t.expect(e.mode, 'ten seconds later').toBe('vanish');
  let inView = 0, near = Infinity;
  for (let i = 0; i < 200; i++) {
    const c = t.freeSpotIn(['hall', 'dining', 'foyer', 'master', 'parlor'][i % 5]);
    t.place(c.x, c.z, i);
    if (!e._reposition({ playerPos: g.camera.position, camera: g.camera })) continue;
    near = Math.min(near, Math.hypot(e.pos.x - c.x, e.pos.z - c.z));
    const dx = e.pos.x - c.x, dz = e.pos.z - c.z;
    if (-Math.sin(i) * dx - Math.cos(i) * dz > 0 && w.los(e.pos.x, e.pos.z, c.x, c.z)) inView++;
  }
  t.expect(inView, 'times it turned up in front of the player').toBe(0);
  t.expect(near, 'the nearest it turns up, meters').toBeGreaterThan(4.9);

  // a player in a wardrobe
  t.clearEnemies();
  const spot = w.hidingSpots.find((s) => s.type === 'wardrobe');
  t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
  t.step(0.1); t.pressKey('KeyE'); t.step(1);
  t.expect(state.hidden, 'hidden').toBe(true);
  player.godMode = false; state.health = 100;
  const q = w.spawnPoint(w.roomAt(spot.enter.x, spot.enter.z), 0.4);
  e = t.spawn('stalker', q.x, q.z);
  t.step(40);
  t.expect(state.health, 'health after 40 s in there with it in the room').toBe(100);
});

// ---------------------------------------------------------------- Jeyan's timer

// attackInterval is the time between his swings when nothing else holds him, and on
// a night he still gets the rest the director gives him after one that landed.
scenario('jeyan-swing-timer', (t) => {
  const g = quietHouse(t, 830), { player } = g, gaps = {};
  const swings = (e, secs) => {
    const at = [], hurt = player.takeDamage;
    let s = 0;
    player.takeDamage = () => { at.push(s); };
    for (; s < secs; s += DT) t.step(DT, DT);
    player.takeDamage = hurt;
    return at.slice(1).map((v, i) => +(v - at[i]).toFixed(2));
  };
  t.place(0, -12, 0);
  let e = t.spawn('jeyan', 0, -13.5);
  gaps.alone = swings(e, 12);
  t.expect(gaps.alone.length, 'swings seen').toBeGreaterThan(3);
  for (const gap of gaps.alone) t.expect(gap, 'seconds between two swings').toBeCloseTo(e.attackInterval, 0.05);

  g.night.active = true; g.night.startNight(3); g.hud.hideCard(); g.night.clock.update = () => {};
  for (const x of g.enemies.enemies.slice()) if (x.type !== 'jeyan') x.removeMe = true;
  e = g.enemies.enemies.find((x) => x.type === 'jeyan');
  t.place(0, -12, 0); e.pos.set(0, 0, -13.5); e.sleepT = 0;
  gaps.night3 = swings(e, 25);
  t.expect(gaps.night3.length, 'swings seen on Night 3').toBeGreaterThan(2);
  const rest = g.enemies.director.params.jeyan.restSecs;
  for (const gap of gaps.night3) t.expect(gap, 'seconds between two swings on Night 3').toBeCloseTo(rest, 0.2);
  t.info('gapsSecs', gaps); t.info('restSecs', +rest.toFixed(2));
});

// Who walks back out of his reach while the arm is up is missed; who stays is hit.
scenario('jeyan-swing-can-be-left', (t) => {
  const g = quietHouse(t, 831), { player, state, camera } = g, out = {};
  player.godMode = false; player.locked = true;
  for (const backs of [true, false]) {
    t.clearEnemies(); state.health = 100; player.invuln = 0; player.releaseAll();
    t.place(0, -12, 0); t.step(0.2);
    const e = t.spawn('jeyan', 0, -14.6);          // walks up, in front of them
    let up = 0;
    for (let s = 0; s < 6 && !(up && e.mode !== 'swing'); s += DT) {
      if (e.mode === 'swing') { up += DT; player.setHeld('back', backs); }
      t.step(DT, DT);
    }
    out[backs ? 'backs off' : 'stays'] = { armUpSecs: +up.toFixed(2), health: state.health, away: +e.distToPlayerXZ({ playerPos: camera.position }).toFixed(2) };
    t.expect(up, 'seconds the arm is up before it lands').toBeCloseTo(0.5, 0.05);
    t.expect(state.health, backs ? 'health of a player who backs off' : 'health of one who stays').toBe(backs ? 100 : 38);
  }
  player.releaseAll(); player.locked = false;
  t.info('runs', out);
});

// ---------------------------------------------------------------- hiding too long

// Night 3 from inside one wardrobe: the player is told in words, nobody looks inside
// before then, whoever does is heard and stands at the doors first, and it happens once.
scenario('hide-too-long', (t) => {
  const g = quietHouse(t, 840), { world: w, player, state } = g, spots = w.hidingSpots.filter((s) => s.type === 'wardrobe');
  const get = (spot) => {
    if (state.hidden) { t.pressKey('KeyE'); t.step(1); }
    t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
    t.step(0.1); t.pressKey('KeyE'); t.step(0.5);
  };
  const away = () => { for (const e of g.enemies.enemies) { const p = w.spawnPoint('foyer', 0.6); e.pos.set(p.x, 0, p.z); e.sleepT = 0; e.attackCd = 5; if (e.brain) e.brain.reset(); } };
  const begin = (n, seed) => {
    if (state.hidden) player.hidden = false;
    t.seedRandom(seed);
    g.night.active = true; g.night.startNight(n); g.hud.hideCard();
    g.night.clock.update = () => {};                    // 12 AM for as long as it takes
    for (const e of g.enemies.enemies) if (e.type !== 'jeyan' && e.type !== 'shambler') e.removeMe = true;
    if (!g.enemies.enemies.some((e) => e.type === 'shambler')) t.spawn('shambler', 0, -20);
    away();
    player.godMode = false;
  };
  const said = [], message = g.hud.message.bind(g.hud);
  g.hud.message = (text, secs) => { said.push(text); message(text, secs); };
  // sit there for `secs`: when they were told, when they were struck, and how long something had stood at the doors
  const sit = (spot, secs, move = false) => {
    const run = { told: null, struck: [], stood: [] }, hurt = player.takeDamage;
    let s = 0, at = 0;
    said.length = 0;
    player.takeDamage = function () { run.struck.push(+s.toFixed(1)); run.stood.push(+at.toFixed(1)); if (state.hidden) this._dragOut(); };
    for (; s < secs; s += DT) {
      t.step(DT, DT);
      const here = player.hideSpot;
      at = here && g.enemies.enemies.some((e) => Math.hypot(e.pos.x - here.enter.x, e.pos.z - here.enter.z) < 2.3) ? at + DT : 0;
      if (run.told === null && said.some((x) => x.startsWith('You have been in here too long'))) { run.told = +s.toFixed(1); if (move) { away(); get(spots[(spots.indexOf(spot) + 1) % spots.length]); } }
      if (run.struck.length && !state.hidden) { away(); get(spot); }
    }
    player.takeDamage = hurt;
    return run;
  };
  const hall = spots.find((s) => w.roomAt(s.pos.x, s.pos.z) === 'hall'), out = {};
  begin(3, 1); get(hall);
  out.stays = sit(hall, 330);
  t.expect(out.stays.told, 'seconds until they are told (later when somebody stands near the way out)').toBeGreaterThan(74);
  t.expect(out.stays.struck[0] - out.stays.told, 'seconds to get away once told').toBeGreaterThan(19.5);
  t.expect(out.stays.struck.length, 'times somebody looks inside in five and a half minutes').toBe(1);
  t.expect(out.stays.struck[0], 'seconds until somebody does').toBeGreaterThan(95);
  t.expect(out.stays.stood[0], 'seconds it stood at the doors before that').toBeGreaterThan(4.5);

  begin(3, 2); get(hall);
  out.moves = sit(hall, 120, true);
  t.expect(out.moves.struck.length, 'blows on somebody who moves to another place when told, in two minutes').toBe(0);

  for (const n of [1, 4]) {
    begin(n, 3); get(hall);
    out[`night${n}`] = sit(hall, 200);
    t.expect(out[`night${n}`].struck.length, `times somebody looks inside on Night ${n}`).toBe(0);
    t.expect(out[`night${n}`].told, `told on Night ${n}`).toBe(null);
  }
  t.info('runs', out);
});
