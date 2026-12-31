// dev/scenarios/tracks/sound.js - scenarios for the sound track: the storm, room acoustics, creature and clock sounds.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// Nobody can listen to these runs, so they read what the engine was asked to do
// (audio.stats counts every sound by name) and the gains and filters it set.
// The levels of the mix itself are measured by tools/audio/check.mjs.

import { scenario } from '../index.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const played = (g, sound) => (g.audio.stats.sample[sound] || 0) + (g.audio.stats.synth[sound] || 0);

// the game running with its recordings in and the context awake
async function begin(t, opts) {
  const g = t.start({ god: true, ...opts });
  await g.audio.whenLoaded();
  for (let i = 0; i < 40 && g.audio.ctx.state !== 'running'; i++) await wait(50);
  t.expect(g.audio.ctx.state, 'the audio context').toBe('running');
  return g;
}

// every one-shot the engine plays, as { sound, x, z }
function listen(g) {
  const heard = [], shot = g.audio._shot;
  g.audio._shot = function (sound, o = {}) {
    heard.push({ sound, x: o.pos && o.pos[0], z: o.pos && o.pos[2] });
    return shot.call(this, sound, o);
  };
  return heard;
}

// ---------------------------------------------------------------- the storm
scenario('sound-thunder', async (t) => {
  const g = await begin(t, { seed: 11 });
  t.freezeNight(); t.clearEnemies();
  t.place(-4.6, 6.5, Math.PI);
  t.step(0.5);
  const thunders = () => ['thunderClap', 'thunderRoll'].reduce((n, s) => n + played(g, s), 0);
  const heard = [], pick = g.audio.bank.pick.bind(g.audio.bank);
  g.audio.bank.pick = (sound) => { const p = pick(sound); if (/^thunder/.test(sound)) heard.push(p && p.buffer); return p; };

  const before = thunders();
  g.world.lightning();
  t.expect(thunders() - before, 'thunder after one flash').toBe(1);

  for (let i = 0; i < 24; i++) g.world.lightning();
  let repeats = 0;
  for (let i = 1; i < heard.length; i++) if (heard[i] === heard[i - 1]) repeats++;
  t.info('recordings', new Set(heard).size);
  t.expect(repeats, 'times the same thunder came twice running').toBe(0);
  t.expect(new Set(heard).size, 'different thunders').toBeGreaterThan(2);
});

scenario('sound-thunder-gives-way', async (t) => {
  const g = await begin(t, { seed: 22 });
  t.freezeNight(); t.clearEnemies();
  t.place(0, 0, 0);
  const level = async () => {
    for (let i = 0; i < 20; i++) { t.step(0.1); await wait(100); }
    return g.audio._thunder.gain.value;
  };
  const alone = await level();
  const e = t.spawn('jeyan', 0, -7);
  e.behave = () => {};           // it only has to be there
  const near = await level();
  e.pos.z = -24;
  const far = await level();
  t.info('thunder', [alone, near, far].map((v) => +v.toFixed(2)));
  t.expect(alone, 'thunder with nobody about').toBeGreaterThan(0.95);
  t.expect(near, 'thunder with Jeyan 7 m away').toBeLessThan(0.4);
  t.expect(far, 'thunder once he is far off').toBeGreaterThan(0.9);
});

scenario('sound-rain-by-room', async (t) => {
  const g = await begin(t, { seed: 12 });
  t.freezeNight(); t.clearEnemies();
  const at = (x, z) => { t.place(x, z, 0); t.step(1); return { ...g.audio.weather }; };
  const w = g.world.windows.find((v) => v.id === 'diningW1');
  const window = at(w.x + w.normal[0] * 0.8, w.z + w.normal[1] * 0.8);
  const room = at(-4, -5.3);
  const hall = at(0, -14);
  const stairs = at(11.5, 3.5);
  t.info('level', [window, room, hall, stairs].map((v) => +v.level.toFixed(2)));
  t.info('hz', [window, room, hall, stairs].map((v) => Math.round(v.hz)));
  t.expect(window.level, 'rain at the window against across the room').toBeGreaterThan(room.level * 1.2);
  t.expect(window.hz, 'and it is brighter there').toBeGreaterThan(room.hz * 1.3);
  t.expect(room.level, 'a room with windows against the hall').toBeGreaterThan(hall.level * 1.5);
  t.expect(stairs.level, 'rain on the cellar stairs').toBeLessThan(0.1);
  t.expect(!!(g.audio._beds.rain && g.audio._beds.pane), 'both rain loops are playing').toBeTruthy();
});

// ---------------------------------------------------------------- space
scenario('sound-rooms', async (t) => {
  const g = await begin(t, { seed: 13 });
  t.freezeNight(); t.clearEnemies();
  const kinds = {};
  for (const name in g.world.rooms) {
    const p = t.freeSpotIn(name);
    t.place(p.x, p.z, 0); t.step(0.5);
    kinds[name] = g.audio.roomKind;
  }
  t.info('kinds', kinds);
  t.expect(kinds.bath, 'the bathroom').toBe('tile');
  t.expect(kinds.stair, 'the cellar stairs').toBe('stone');
  t.expect(kinds.parlor, 'the parlor').toBe('soft');
  t.expect(kinds.hall, 'the hall').toBe('hall');
});

scenario('sound-through-walls', async (t) => {
  const g = await begin(t, { seed: 14 });
  t.freezeNight(); t.clearEnemies();
  for (const d of g.world.doors) if (!d.locked && !d.sealed && !d.isGate) g.world.closeDoor(d);
  t.step(2);
  const door = g.world.doors.find((d) => d.id === 'dining');
  t.place(0.8, -5.25, Math.PI / 2); t.step(0.3);
  const muffled = (x, z) => g.audio._occlusion(x, z);
  t.expect(muffled(0, -12), 'down the open hall').toBe(0);
  t.expect(muffled(-6, -5.25), 'behind the shut dining room door').toBe(1);
  t.expect(muffled(door.fixed, door.c), 'the door itself').toBe(0);
  g.world.openDoor(door); t.step(1);
  t.expect(muffled(-6, -5.25), 'through the open door').toBe(0);
  const corner = muffled(-4, -8.5);
  t.info('roundTheCorner', corner);
  t.expect(corner > 0 && corner < 1, 'round the corner of an open door: in between').toBeTruthy();
  // furniture hides a creature from the eye, not from the ear
  const around = g.world.colliders.filter((c) => c.h > 1.4).map((c) => {
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
    return [{ x: c.minX - 0.4, z }, { x: c.maxX + 0.4, z }, { x, z: c.minZ - 0.4 }, { x, z: c.maxZ + 0.4 }];
  }).flatMap(([w, e, n, s]) => [[w, e], [n, s]]);
  const pair = around.find(([a, b]) => {
    const room = g.world.roomAt(a.x, a.z);
    return room && room === g.world.roomAt(b.x, b.z) && !g.world.los(a.x, a.z, b.x, b.z)
      && g.world.los(a.x, a.z, b.x, b.z, { ignore: (c) => c.h != null });
  });
  t.expect(!!pair, 'a tall piece of furniture with room on both sides').toBeTruthy();
  if (pair) { t.place(pair[0].x, pair[0].z, 0); g.audio.update(0, g.camera); t.expect(muffled(pair[1].x, pair[1].z), 'behind a tall piece of furniture').toBe(0); }
});

// ---------------------------------------------------------------- steps
scenario('sound-floors', async (t) => {
  const g = await begin(t, { seed: 15 });
  t.freezeNight(); t.clearEnemies();
  const got = {}, footstep = g.audio.footstep;
  let last = null;
  g.audio.footstep = function (surface, k) { last = surface; return footstep.call(this, surface, k); };
  g.player.locked = true;
  const walk = (name, x, z) => {
    last = null;
    t.place(x, z, 0); t.keyDown('KeyW'); t.step(0.3); t.keyUp('KeyW'); t.step(0.3);
    got[name] = last;
  };
  walk('foyer tiles', -6, 7); walk('foyer rug', 0, 5); walk('hall boards', 1.6, -7); walk('hall runner', 0, -7);
  walk('kitchen', -8, -12.4); walk('landing', 7.9, 5);
  t.info('steps', got);
  t.expect(JSON.stringify(got), 'the sound of each floor').toBe(JSON.stringify({
    'foyer tiles': 'tile', 'foyer rug': 'carpet', 'hall boards': 'wood', 'hall runner': 'carpet', kitchen: 'tile', landing: 'stone',
  }));
  for (const s of ['stepWood', 'stepTile', 'stepCarpet', 'stepStone']) t.expect(g.audio.stats.sample[s] || 0, s + ' recordings played').toBeGreaterThan(0);
});

scenario('sound-creature-steps', async (t) => {
  const g = await begin(t, { seed: 16 });
  t.freezeNight(); t.clearEnemies();
  t.place(0, 6, 0);
  const heard = listen(g);
  for (const [type, sound] of [['cumshas', 'cumshasStep'], ['shambler', 'shamblerStep']]) {
    t.clearEnemies();
    const e = t.spawn(type, 0, -20);
    e.sleepT = 0; heard.length = 0;
    let off = 0, walked = 0, x = e.pos.x, z = e.pos.z;
    for (let i = 0; i < 60 * 12; i++) {
      const n = heard.length;
      t.step(1 / 60);
      walked += Math.hypot(e.pos.x - x, e.pos.z - z); x = e.pos.x; z = e.pos.z;
      for (const h of heard.slice(n)) if (h.sound === sound) off = Math.max(off, Math.hypot(h.x - e.pos.x, h.z - e.pos.z));
    }
    const steps = heard.filter((h) => h.sound === sound).length;
    t.info(type, { steps, walked: +walked.toFixed(1), off: +off.toFixed(2) });
    t.expect(steps, `${type} steps over ${walked.toFixed(1)} m`).toBeGreaterThan(walked / 2);
    t.expect(steps, `${type} steps over ${walked.toFixed(1)} m`).toBeLessThan(walked * 2.5 + 2);
    t.expect(off, `${type}: meters between a step and its feet`).toBeLessThan(0.5);
  }
});

scenario('sound-lost-you', async (t) => {
  const g = await begin(t, { seed: 17 });
  t.freezeNight(); t.clearEnemies();
  const e = t.spawn('shambler', 0, -6);
  e.sleepT = 0;
  t.place(0, 0, 0);
  const heard = listen(g), count = (s) => heard.filter((h) => h.sound === s).length;
  t.step(2);
  t.expect(count('shamblerAlert'), 'the cue when it first sees the player').toBe(1);
  t.place(12, 4.5, 0);          // gone: far away behind the gate
  t.step(30);
  t.expect(count('shamblerLost'), 'the cue when it gives up').toBe(1);
});

// ---------------------------------------------------------------- the house and the clock
scenario('sound-house-noises', async (t) => {
  const g = await begin(t, { seed: 18 });
  t.clearEnemies();
  g.enemies.director.update = () => {};
  const p = t.freeSpotIn('nursery') || t.freeSpotIn('foyer');
  t.place(p.x, p.z, 0);
  const files = [], pick = g.audio.bank.pick.bind(g.audio.bank);
  g.audio.bank.pick = (s) => { const r = pick(s); if (['creak', 'knock', 'scratch'].includes(s)) files.push(r.buffer); return r; };
  const heard = listen(g);
  t.step(120);
  const own = heard.filter((h) => ['creak', 'knock', 'scratch'].includes(h.sound));
  t.info('inTwoMinutes', own.length);
  t.expect(own.length, 'house noises in two minutes').toBeGreaterThan(4);
  for (let i = 0; i < 60; i++) g.audio.ambientPunctuation(-12, -20);
  let same = 0, kinds = 0;
  for (let i = 1; i < files.length; i++) if (files[i] === files[i - 1]) same++;
  const all = heard.filter((h) => ['creak', 'knock', 'scratch'].includes(h.sound));
  for (let i = 1; i < all.length; i++) if (all[i].sound !== 'creak' && all[i].sound === all[i - 1].sound) kinds++;
  t.expect(same, 'times one recording came twice running').toBe(0);
  t.expect(kinds, 'times a knock followed a knock, or a scratch a scratch').toBe(0);
  const far = Math.max(...all.map((h) => Math.hypot(h.x - p.x, h.z - p.z)));
  t.expect(far, 'the farthest a house noise was put').toBeLessThan(10.1);
});

scenario('sound-clock', async (t) => {
  const g = await begin(t, { seed: 19 });
  const strikes = [], dawn = g.audio.dawn.bind(g.audio), strike = g.audio.clockStrike.bind(g.audio);
  let dawns = 0;
  g.audio.clockStrike = (n, x, z) => { strikes.push(n); strike(n, x, z); };
  g.audio.dawn = () => { dawns++; dawn(); };
  g.night.errandDone = () => true;
  g.state.notesRead.add('dining'); g.night.tonight.phoneRaised = true; g.enemies.wards++;
  for (let h = 1; h <= 6; h++) { g.night.clock.skipTo(h); t.step(0.1); }
  t.step(1);
  t.expect(JSON.stringify(strikes), 'the hours struck').toBe('[1,2,3,4,5,6]');
  t.expect(dawns, 'the dawn sound').toBe(1);
  t.expect(g.audio._loops.size > 0 && [...g.audio._loops].some((h) => h.name === 'clockTick'), 'the grandfather clock ticks').toBeTruthy();
});

// ---------------------------------------------------------------- housekeeping
// A page nobody has clicked, or a browser that put the sound to sleep: nothing
// may throw, pile up, or come out all at once when the sound wakes.
scenario('sound-asleep', async (t) => {
  const g = await begin(t, { seed: 20 });
  t.step(1);
  await g.audio.ctx.suspend();
  await wait(1200);            // past the moment after a click in which sounds may still queue
  let started = 0;
  const start = AudioScheduledSourceNode.prototype.start, startB = AudioBufferSourceNode.prototype.start;
  AudioScheduledSourceNode.prototype.start = function (...a) { started++; return start.apply(this, a); };
  AudioBufferSourceNode.prototype.start = function (...a) { started++; return startB.apply(this, a); };
  g.player.locked = true;
  t.keyDown('KeyW'); t.step(3); t.keyUp('KeyW');
  for (let i = 0; i < 20; i++) { g.world.lightning(); g.audio.gunshot(); g.audio.wardPulse(); g.audio.phoneReboot(); g.audio.stinger('jump'); g.audio.ambientPunctuation(1, 1); g.audio.clockStrike(3, 0, 0); g.audio.footstep('water', 1); }
  t.step(20);
  t.expect(started, 'one-shots queued while the sound is asleep').toBeLessThan(8);   // creature loops may still begin
  AudioScheduledSourceNode.prototype.start = start; AudioBufferSourceNode.prototype.start = startB;
  await g.audio.ctx.resume();
  const n = played(g, 'pistolShot');
  g.audio.gunshot();
  t.expect(played(g, 'pistolShot') - n, 'a shot once it is awake').toBe(1);
});

// Count what is alive: sources started and not ended, and nodes connected and
// not disconnected. Installed before the game starts its sound.
function census() {
  const nodes = new Set(), sources = new Set();
  const connect = AudioNode.prototype.connect, disconnect = AudioNode.prototype.disconnect;
  AudioNode.prototype.connect = function (...a) { nodes.add(this); return connect.apply(this, a); };
  AudioNode.prototype.disconnect = function (...a) { if (!a.length) nodes.delete(this); return disconnect.apply(this, a); };
  for (const C of [AudioScheduledSourceNode, AudioBufferSourceNode]) {
    const start = C.prototype.start;
    C.prototype.start = function (...a) {
      if (!sources.has(this)) { sources.add(this); this.addEventListener('ended', () => { sources.delete(this); nodes.delete(this); }); }
      return start.apply(this, a);
    };
  }
  // A sped-up night plays minutes of sound in seconds, more than the audio thread
  // can render. A recording that does not loop always ends by itself, so ending it
  // early changes nothing about what it leaves behind; loops and tones are left alone.
  const ringing = () => [...sources].filter((s) => s.buffer && !s.loop);
  return { nodes, sources, ringing, now: () => ({ nodes: nodes.size, sources: sources.size }) };
}

// Three nights in a row, so anything a night leaves behind shows three times over.
scenario('sound-full-night-no-leaks', async (t) => {
  const count = census();
  const g = await begin(t, { seed: 21 });
  const ctx = g.audio.ctx, direct = g.enemies.director.update, begun = performance.now(), awake = ctx.currentTime;
  t.clearEnemies();
  t.place(0, 6, 0); t.step(1);
  await wait(4000);
  const base = count.now();
  const rooms = Object.keys(g.world.rooms).filter((r) => r !== 'stair');
  g.night.errandDone = () => true;
  g.player.locked = true;

  for (let night = 1; night <= 3; night++) {
    // a whole Night 4 with everything in it, many times as fast
    g.enemies.director.update = direct;
    g.night.startNight(4);
    g.hud.hideNightCard();
    t.keyDown('KeyW');
    let most = 0, old = [];
    for (let s = 0; s < g.night.clock.hourSecs * 6 - 5; s += 5) {
      const p = t.freeSpotIn(rooms[Math.floor(s / 5) % rooms.length]);
      if (p) t.place(p.x, p.z, s);
      t.step(5, 1 / 30);
      if (s % 40 === 0) { g.audio.gunshot(); g.phone.toggle(); g.audio.wardPulse(); g.audio.reload('pistol', 1); g.audio.phoneReboot(); g.audio.phoneRebootDone(); }
      most = Math.max(most, count.now().sources);
      for (const src of old) src.stop();
      old = count.ringing();
      await wait(60);
    }
    t.keyUp('KeyW');
    t.expect(g.night.clock.hour, 'the hour it got to').toBeGreaterThan(5);
    g.enemies.clearAll();
    g.enemies.director.update = () => {};
    g.state.phoneSabotage = 0;
    t.clearEnemies();   // whoever is still about keeps its own loop: that is not a leak
    t.place(0, 6, 0);
    t.step(2);
    g.audio.setStatic(0.001);   // the phone's static is built the first time it is needed: make sure it was

    for (const src of count.ringing()) src.stop();
    for (let i = 0; i < 40 && count.now().sources > base.sources + 1; i++) await wait(250);
    await wait(700);        // stopped loops are taken apart half a second later
    const end = count.now();
    t.info('night ' + night, { most, sources: end.sources, nodes: end.nodes });
    // that static is kept for good: one source and its gain, however many nights
    t.expect(end.sources, `live sources after night ${night}`).toBe(base.sources + 1);
    t.expect(end.nodes, `connected nodes after night ${night}`).toBe(base.nodes + 2);
  }
  t.info('base', base);
  t.info('audio clock behind the wall clock, seconds', +((performance.now() - begun) / 1000 - (ctx.currentTime - awake)).toFixed(1));
});

// ---------------------------------------------------------------- what must stop
// the level, 0 to 1, coming out of a node right now (the page is muted, not the graph)
function meter(g, node) {
  const an = g.audio.ctx.createAnalyser(), data = new Float32Array(an.fftSize = 2048);
  node.connect(an);
  return async (ms) => {
    let peak = 0;
    for (const until = performance.now() + ms; performance.now() < until; await wait(20)) {
      an.getFloatTimeDomainData(data);
      for (const v of data) peak = Math.max(peak, Math.abs(v));
    }
    return peak;
  };
}

scenario('sound-pause-menu', async (t) => {
  const g = await begin(t, { seed: 23 });
  t.freezeNight(); t.clearEnemies();
  t.place(0, 6, 0); t.step(0.5);
  const growl = g.audio.loopAt('jeyanGrowl', 0, 1.7, 3), breath = g.audio.loopAt('entityBreath', 1, 1.6, 4);
  g.audio.setHeartbeat(0.9);
  t.step(0.5);
  const tick = [...g.audio._loops].find((h) => h.name === 'clockTick');
  const creatures = meter(g, g.audio.bus.creatures.dry), clock = meter(g, tick.voice.panner), body = meter(g, g.audio.bus.body.dry), bed = meter(g, g.audio.ambientGain), all = [creatures, clock, body, bed];
  const levels = async () => { const r = await Promise.all(all.map((m) => m(1500))); return { creatures: r[0], clock: r[1], body: r[2], bed: r[3] }; };
  g.audio.reload('pistol', 3);   // its last two sounds are still to come

  const before = await levels();
  g.flow.togglePause(true);
  t.step(0.1);
  await wait(600);
  t.step(0.1);
  const waiting = g.audio._reloadParts.length;
  const paused = await levels();
  t.info('playing', before); t.info('paused', paused);
  t.expect(before.creatures, 'a growl and a breath before the pause').toBeGreaterThan(0.01);
  t.expect(before.clock, 'the clock before the pause').toBeGreaterThan(0.0001);
  t.expect(paused.creatures, 'creatures under the pause menu').toBeLessThan(before.creatures / 1000);
  t.expect(paused.clock, 'the clock under the pause menu').toBeLessThan(before.clock / 1000);
  t.expect(paused.body, 'heart and breath under the pause menu').toBeLessThan(0.0001);
  t.expect(paused.bed, 'the quiet bed under the pause menu').toBeGreaterThan(0.0001);
  t.expect(waiting, 'reload sounds that wait for the game').toBeGreaterThan(0);

  g.state.paused = false; g.hud.hidePause();   // RESUME needs the mouse, which a headless page has not got
  t.step(0.1);
  const after = await levels();
  t.info('playing again', after);
  t.expect(after.creatures, 'creatures after the pause').toBeGreaterThan(before.creatures / 4);
  t.expect(after.clock, 'the clock after the pause').toBeGreaterThan(before.clock / 4);
  t.expect(g.audio._reloadParts.filter((p) => p.src).length, 'reload sounds that play on').toBe(waiting);
  growl.stop(); breath.stop();
});

scenario('sound-reload-cancelled', async (t) => {
  const count = census();
  const g = await begin(t, { seed: 25 });
  t.freezeNight(); t.clearEnemies();
  await wait(1500);
  const base = count.now(), level = meter(g, g.audio._reloadOut), nodes = count.now().nodes;

  for (const kind of ['pistol', 'shotgun']) {
    g.audio.reload(kind, 1);
    const whole = await level(1700);
    g.audio.reload(kind, 1);
    await wait(200);         // the first sound is out, two are to come
    g.audio.stopReload();
    await wait(150);
    const cut = await level(1500);
    t.info(kind, { whole, cut });
    t.expect(whole, `a ${kind} reload that runs its course`).toBeGreaterThan(0.01);
    t.expect(cut, `a ${kind} reload after it was dropped`).toBeLessThan(0.0001);
  }
  g.audio.reload('pistol', 1);
  t.expect(await level(1700), 'the next reload').toBeGreaterThan(0.01);
  await wait(500);
  t.expect(count.now().sources, 'live sources').toBe(base.sources);
  t.expect(count.now().nodes, 'connected nodes').toBe(nodes);
});


// The game drops a reload when the phone comes up or another weapon is drawn.
scenario('sound-reload-dropped', async (t) => {
  const g = await begin(t, { seed: 27 });
  t.freezeNight(); t.clearEnemies(); t.place(0, 6, 0);
  g.state.weapons.pistol = g.state.weapons.melee = true;
  g.weapons.select('pistol'); t.step(1);
  const level = meter(g, g.audio._reloadOut);
  const drop = { 'another weapon': () => g.weapons.select('melee'), phone: () => g.phone.toggle() };
  for (const how in drop) {
    if (g.state.phoneUp) g.phone.lower();
    g.weapons.select('pistol'); t.step(1.5); await wait(1500);
    g.state.ammo.pistol = 1; g.state.reserve.pistol = 20;
    g.weapons.reload();
    t.expect(g.audio._reloadParts.length, 'reload sounds under way').toBe(3);
    t.step(0.2); await wait(200);
    drop[how](); t.step(0.1); await wait(150);
    t.expect(await level(1300), `the reload after ${how}`).toBeLessThan(0.0001);
  }
});
