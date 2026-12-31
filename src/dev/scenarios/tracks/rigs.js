// dev/scenarios/tracks/rigs.js - scenarios for the rigs track: the creatures'
// skinned models, their clips, their heights in doorways, their stand-ins and
// what they leave on the GPU. See ../index.js and ../harness.js.

import { scenario } from '../index.js';
import { rig } from '../../../enemies/rig.js';
import { CAST } from '../../../enemies/creature-cast.js';
import { DOOR_H } from '../../../world/layout.js';

// Every track loads before a scenario runs, so waiting here means no scenario
// (of any track) has the creatures change into their models halfway through.
await rig.ready;

const DT = 1 / 60;
const TYPES = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
const LIMIT = 2.4;           // meters: no part of a creature higher than this near a doorway

function emptyHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

const frames = async (g, n) => { const f = g.frame + n; while (g.frame < f) await new Promise((r) => setTimeout(r, 5)); };

// the real skinned surface of a model, in world space: { low, high }
function extent(g, root, stride = 1) {
  const v = new g.THREE.Vector3();
  let low = Infinity, high = -Infinity;
  root.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);          // skinned meshes refresh their bind matrices only here
  root.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += stride) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      low = Math.min(low, v.y); high = Math.max(high, v.y);
    }
  });
  return { low, high };
}

// every mesh of a creature wears one of the three skins, or is part of a stand-in
function bare(root) {
  let n = 0;
  root.traverse((o) => { if (o.isMesh && (o.isSkinnedMesh || o.geometry.attributes._restpos) && !o.material.userData.skin) n++; });
  return n;
}

// ---------------------------------------------------------------- clips

scenario('rig-clips', (t) => {
  const g = emptyHouse(t, 601), seen = {};
  t.expect(Object.keys(CAST).filter((k) => !rig.has(k)).join(), 'cast members without a model').toBe('');
  t.place(0, 4, 0);

  // Walk a creature down the hall (or hold it) with its fields set by hand, and
  // read the clip it shows. set may return the m/s it walks at.
  const show = (label, type, want, set, secs = 0.6) => {
    t.clearEnemies();
    const e = t.spawn(type, 0, -20);
    if (e.actor.clip !== CAST[e.actor.kind].clips.idle) t.fail(`${type} is not standing the moment it appears (${e.actor.clip})`);
    e.behave = function (dt) { const v = set(this, dt) || 0; this.pos.z += v * dt; this.walkAnim(dt, v ? 1 : 0, 0.3); };
    g.enemies._separate = () => {};
    t.step(secs);
    seen[label] = e.actor && e.actor.clip;
    t.expect(seen[label], label).toBe(want);
    t.expect(bare(e.group), label + ': meshes in their raw material').toBe(0);
    return e;
  };

  // Jeyan's animStates
  for (const [state, want, v] of [['idle', 'idle', 0], ['walk', 'walk', 1.45], ['windup', 'stagger', 0], ['charge', 'sprint', 7.6], ['stunned', 'crouch_idle', 0], ['recover', 'zombie_idle', 0]]) {
    show('jeyan ' + state, 'jeyan', want, (e) => { e.animState = state; return v; });
  }
  // the hunters' states of mind, walking and standing
  const mind = (mode, v) => (e) => { e.brain.mode = mode; if (e.type === 'screamer') e.mode = mode === 'patrol' ? 'dormant' : 'rush'; return v; };
  const table = {
    cumshas: { patrol: ['idle', 'walk'], investigate: ['listen', 'walk'], hunt: ['idle', 'run'], search: ['listen', 'walk'] },
    shambler: { patrol: ['zombie_idle', 'zombie_walk'], investigate: ['zombie_idle', 'zombie_walk'], hunt: ['zombie_idle', 'zombie_walk'], search: ['zombie_idle', 'zombie_walk'] },
    screamer: { patrol: ['crouch_idle', 'zombie_walk'], investigate: ['idle_alert', 'zombie_walk'], hunt: ['idle_alert', 'run'], search: ['idle_alert', 'zombie_walk'] },
  };
  for (const type in table) for (const mode in table[type]) {
    show(`${type} ${mode}, standing`, type, table[type][mode][0], mind(mode, 0));
    show(`${type} ${mode}, walking`, type, table[type][mode][1], mind(mode, 2));
  }
  show('stalker standing', 'stalker', 'idle', (e) => { e.mat.opacity = 0.85; });
  show('stalker walking', 'stalker', 'walk', (e) => { e.mat.opacity = 0.85; return 2.3; });
  show('screamer startled', 'screamer', 'stagger', (e) => { e.startled = 0.4; });
  show('cumshas shot', 'cumshas', 'roar', (e) => { e.stagger = 0.5; });
  show('cumshas driven off', 'cumshas', 'run', (e) => { e.brain.mode = 'patrol'; e.fleeT = 9; return 3; });

  // one-shots: a blow, a hit, and back to what it was doing
  for (const [type, blow] of [['shambler', 'attack_scratch'], ['screamer', 'attack_scratch'], ['jeyan', 'attack_swing'], ['cumshas', 'attack']]) {
    const e = show(`${type} before a blow`, type, seen[{ shambler: 'shambler patrol, standing', screamer: 'screamer hunt, standing', jeyan: 'jeyan idle', cumshas: 'cumshas patrol, standing' }[type]], (x) => { if (x.type === 'screamer') { x.brain.mode = 'hunt'; x.mode = 'rush'; } });
    e.attackCd = e.attackInterval;
    t.step(DT * 2);
    t.expect(e.actor.clip, `${type} landing a blow`).toBe(blow);
    const before = e.actor.state;
    t.step(e.attackInterval);
    t.expect(e.actor.shot, `${type} once the blow is over`).toBe(null);
    t.expect(e.actor.state, `${type} state after the blow`).toBe(before);
  }
  const hurt = show('shambler before it is hit', 'shambler', 'zombie_idle', () => 0);
  hurt.takeDamage(5, { state: g.state });
  t.step(DT * 2);
  t.expect(hurt.actor.clip, 'shambler hit').toBe('hit_react');
  t.info('clips', seen);

  // a blow moves the body whatever the frame rate: the same clip time after a second
  const times = [1 / 30, 1 / 144].map((dt) => {
    let e;                                      // the same one of the three shamblers both times: their walks differ
    do { e = show(`shambler at ${Math.round(1 / dt)} fps`, 'shambler', 'zombie_walk', () => 1.2); } while (e.actor.kind !== 'shambler');
    const a = e.actor._base.action, t0 = a.time;
    t.step(1, dt);
    return ((a.time - t0) % a.getClip().duration + a.getClip().duration) % a.getClip().duration;
  });
  t.info('walkClipSecsAt30And144fps', times.map((x) => +x.toFixed(3)));
  t.expect(Math.abs(times[0] - times[1]), 'difference in clip time after 1 s at 30 and at 144 fps').toBeLessThan(0.05);
});

// the real behavior, start to finish: every animState it passes through and the clip shown in it
scenario('rig-jeyan-charge', (t) => {
  const g = emptyHouse(t, 602), shown = {};
  t.place(0, -11.2, 0);
  const j = t.spawn('jeyan', 0, -18.2);
  g.player.takeDamage = () => {};
  for (let i = 0; i < 6 * 60; i++) {
    t.step(DT, DT);
    const s = j.actor.shot ? 'blow' : j.animState;
    (shown[s] = shown[s] || {})[j.actor.clip] = ((shown[s] || {})[j.actor.clip] || 0) + 1;
  }
  t.info('framesPerClip', shown);
  // a state changes after the clip was picked, so each may lag one frame behind
  for (const [state, clip] of [['windup', 'stagger'], ['charge', 'sprint'], ['recover', 'zombie_idle'], ['blow', 'attack_swing']]) {
    t.expect((shown[state] || {})[clip] || 0, `frames of ${clip} during ${state}`).toBeGreaterThan(3);
  }
});

// ---------------------------------------------------------------- feet and heads

scenario('rig-doorway', (t) => {
  const g = emptyHouse(t, 603), w = g.world, out = {};
  const spec = Object.values(w._doorSpecs).filter((s) => s.w >= 1.2)[0], x = spec.isH ? spec.c : spec.fixed, z = spec.isH ? spec.fixed : spec.c;
  t.expect(DOOR_H, 'the lintel').toBeGreaterThan(LIMIT);
  t.place(x + 3, z + 3, 0);
  g.enemies._separate = () => {};

  const ids = new Set();
  for (const type of ['shambler', 'shambler', 'shambler', ...TYPES.slice(1, 6), 'sickle']) {
    const e = t.spawn(type, x, z), a = e.actor, kind = a.kind;
    if (ids.has(kind)) { e.removeMe = true; continue; }
    ids.add(kind);
    e.pos.set(x, 0, z);
    e.behave = () => {};
    let low = Infinity, high = -Infinity, hover = 0;
    // every clip it has, start to end, standing in the doorway and staring at the player
    for (const [state, info] of a.clips.size ? a.clips : [['idle', null]]) {
      if (state === 'death') continue;            // measured below, on the floor
      a.reset({});
      a.play(state, 2);
      const secs = info ? info.clip.duration : 1;
      for (let k = 0; k <= 12; k++) {
        if (a._base) a._base.action.timeScale = 1;
        a.update(k ? secs / 12.001 : 1e-4, g.camera.position);
        const at = extent(g, a.root, 3);
        low = Math.min(low, at.low); high = Math.max(high, at.high);
        hover = Math.max(hover, info && info.floor === null ? at.low : 0);   // a run leaves the floor
      }
    }
    out[kind] = { low: +low.toFixed(3), high: +high.toFixed(3), hover: +hover.toFixed(3) };
    t.expect(high, `${kind}: its highest point in any clip`).toBeLessThan(LIMIT);
    t.expect(low, `${kind}: its lowest point in any clip`).toBeGreaterThan(-0.02);
    t.expect(hover, `${kind}: how far its feet leave the floor`).toBeLessThan(0.05);
    t.clearEnemies();
  }

  // and the real walk: through the same doorway on their own feet
  const nx = spec.isH ? 0 : 1, nz = spec.isH ? 1 : 0;
  for (const type of ['shambler', 'screamer', 'jeyan', 'cumshas', 'stalker']) {
    const e = t.spawn(type, x - nx * 1.2, z - nz * 1.2);
    let high = 0, low = 9, near = 0;
    e.behave = function (dt) { this.group.visible = true; this.mat.opacity = 0.85; this.navMoveTo(x + nx * 1.3, z + nz * 1.3, 1.6, dt); this.walkAnim(dt, 1, 0.3); };
    for (let i = 0; i < 180; i++) {
      t.step(DT, DT);
      if (i % 6 || Math.hypot(e.pos.x - x, e.pos.z - z) > 1) continue;
      const at = extent(g, e.actor.root, 5);
      high = Math.max(high, at.high); low = Math.min(low, at.low); near++;
    }
    out[type + ' walking'] = { low: +low.toFixed(3), high: +high.toFixed(3), near };
    t.expect(near, `${type}: samples within a meter of the doorway`).toBeGreaterThan(3);
    t.expect(high, `${type}: its highest point walking through`).toBeLessThan(LIMIT);
    t.expect(low, `${type}: its lowest point walking through`).toBeGreaterThan(-0.045);   // a toe can dip 4 cm, depending on where in the stride the sample falls
    t.clearEnemies();
  }
  t.info('meters', out);
});

// the foot on the floor stays where it is while the body moves over it
scenario('rig-footslide', (t) => {
  const g = emptyHouse(t, 604), out = {};
  t.place(0, 4, 0);
  g.enemies._separate = () => {};
  for (const [label, type, speed, mode, most] of [
    ['shambler patrol', 'shambler', 0.9, 'patrol', 0.25], ['shambler hunt', 'shambler', 1.5, 'hunt', 0.25], ['screamer rush', 'screamer', 5.3, 'hunt', 0.25],
    ['stalker', 'stalker', 2.3, null, 0.25], ['jeyan walk', 'jeyan', 1.45, 'walk', 0.25], ['jeyan charge', 'jeyan', 7.6, 'charge', 0.25],
    ['cumshas patrol', 'cumshas', 2.07, 'patrol', 0.25], ['cumshas hunt', 'cumshas', 2.95, 'hunt', 0.35], ['cumshas hunt on Night 5', 'cumshas', 4.23, 'hunt', 0.35]]) {
    const e = t.spawn(type, 0, -26);
    e.behave = function (dt) {
      if (this.brain) this.brain.mode = mode; else if (mode) this.animState = mode;
      if (type === 'stalker') this.mat.opacity = 0.85;
      this.pos.z += speed * dt; this.facing = this.group.rotation.y = 0;
    };
    t.step(0.6);
    // the balls of the feet, frame by frame; a foot carries the body while it is within 3 cm of its lowest and falls behind it
    const feet = ['ball_l', 'ball_r'].map((n) => e.actor.bones[n]), v = new g.THREE.Vector3(), track = [[], []];
    for (let i = 0; i < 120; i++) {
      t.step(DT, DT);
      feet.forEach((b, k) => { b.updateWorldMatrix(true, false); track[k].push(v.setFromMatrixPosition(b.matrixWorld).clone()); });
    }
    let slid = 0, n = 0;
    for (const f of track) {
      const floor = Math.min(...f.map((p) => p.y)) + 0.03;
      for (let i = 1; i < f.length; i++) {
        const v = (f[i].z - f[i - 1].z) / DT;
        if (f[i].y < floor && f[i - 1].y < floor && v < speed) { slid += v; n++; }   // one that overtakes the body is dragged along, not stood on
      }
    }
    out[label] = +Math.abs(slid / n / speed).toFixed(2);
    t.expect(out[label], `${label}: how fast the planted foot slides, as a part of its speed`).toBeLessThan(most);
    t.clearEnemies();
  }
  t.info('slidePartOfSpeed', out);
});

// ---------------------------------------------------------------- death

scenario('rig-death', async (t) => {
  const g = emptyHouse(t, 605), w = g.world, r = w.rooms.hall, out = {};
  for (const type of ['shambler', 'screamer', 'jeyan']) {
    // its back to the east wall of the hall
    const x = r.x1 - 0.9, z = -12, e = t.spawn(type, x, z);
    t.place(x - 2.5, z, -Math.PI / 2);
    e.behave = function () { this.facing = this.group.rotation.y = -Math.PI / 2; };
    t.step(0.3);
    e.pos.x = Math.min(e.pos.x, r.x1 - e.radius - 0.05);
    e.takeDamage(9999, { state: g.state });
    t.expect(e.alive, `${type} alive`).toBe(false);
    t.step(3);
    t.expect(e.actor.clip, `${type} clip`).toBe('death');
    const v = new g.THREE.Vector3().setFromMatrixPosition((e.actor.bones.head.updateWorldMatrix(true, false), e.actor.bones.head.matrixWorld));
    const at = extent(g, e.actor.root, 3);
    out[type] = { headY: +v.y.toFixed(2), headToWallM: +(r.x1 - v.x).toFixed(2), low: +at.low.toFixed(3), high: +at.high.toFixed(2) };
    t.expect(v.y, `${type}: height of its head on the floor`).toBeLessThan(0.5);
    t.expect(v.x, `${type}: its head, against the wall at ${r.x1.toFixed(2)}`).toBeLessThan(r.x1);
    t.expect(at.low, `${type}: its lowest point lying down`).toBeGreaterThan(-0.03);
    t.step(6);
    t.expect(g.enemies.enemies.length, `${type}: bodies left 9 s later`).toBe(0);
  }
  t.info('lying', out);
});

// ---------------------------------------------------------------- memory

scenario('rig-restarts', async (t) => {
  const g = t.start({ seed: 606, god: true }), { memory } = g.renderer.info, counts = [], secs = [];
  await g.loaded;   // the furniture arrives room by room: count only once the house is whole
  for (let n = 0; n <= 10; n++) {
    const t0 = performance.now();
    g.night.startNight(5, { reposition: true });
    secs.push(performance.now() - t0);
    g.hud.hideNightCard();
    // everyone awake, on stage and drawn, wherever the camera looks
    for (const e of g.enemies.enemies) { e.sleepT = 0; e.group.traverse((o) => { o.frustumCulled = false; }); }
    t.step(1.5);
    for (const e of g.enemies.enemies) { e.group.visible = true; if (e.actor) e.actor.root.visible = true; }
    await frames(g, 3);
    counts.push([memory.textures, memory.geometries]);
  }
  t.info('texturesAndGeometries', counts);
  t.info('nightStartMs', secs.map((s) => +s.toFixed(1)));
  const [first, last] = [counts[1], counts[10]];
  t.expect(last[0] - first[0], 'textures gained from restart 1 to 10').toBeLessThan(3);
  t.expect(last[1] - first[1], 'geometries gained from restart 1 to 10').toBeLessThan(1);
});

// ---------------------------------------------------------------- loading

scenario('rig-fallback', async (t) => {
  const g = emptyHouse(t, 607), out = {};
  const meshes = (e) => { let n = 0; e.group.traverse((o) => { if (o.isMesh) n++; }); return n; };
  const cast = () => TYPES.map((type, i) => {
    const e = t.spawn(type, (i % 2) * 1.2 - 0.6, -8 - i * 2);
    e.sleepT = 0;
    return e;
  });
  const run = async (label) => {
    const all = cast();
    t.place(0, -4, 0);
    t.step(4);
    await frames(g, 2);
    out[label] = all.map((e) => `${e.type}: ${e.actor ? e.actor.kind : meshes(e) + ' shapes'}`);
    t.expect(all.reduce((n, e) => n + bare(e.group), 0), `${label}: meshes in their raw material`).toBe(0);
    return all;
  };

  // nothing arrives
  await rig.load(() => Promise.reject(new Error('blocked')));
  const alone = await run('all blocked');
  t.expect(alone.some((e) => e.actor), 'creatures with a model').toBe(false);
  t.expect(alone.filter((e) => !['peal', 'sickle'].includes(e.type)).every((e) => meshes(e) > 10), 'solid creatures with a stand-in').toBe(true);
  const victim = alone.find((e) => e.type === 'shambler');
  victim.takeDamage(9999, { state: g.state });
  t.step(3);
  t.expect(g.enemies.enemies.includes(victim), 'a dead stand-in still in the house after 3 s').toBe(false);

  // the files come after all, while they are walking about
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), get = (file) => loader.loadAsync('./assets/creatures/' + file);
  t.clearEnemies();
  let go;
  const gate = new Promise((r) => { go = r; });
  const loading = rig.load((file) => gate.then(() => get(file)));
  const waiting = await run('still loading');
  go();
  await loading;
  await frames(g, 2);
  t.step(0.5);
  t.expect(waiting.filter((e) => !e.gone && !e.actor).length, 'creatures still in their stand-in once the models are there').toBe(0);
  t.expect(waiting.every((e) => e.gone || e.group.children.length === 1), 'stand-ins taken off').toBe(true);

  // one file fails: only those who need it go without
  t.clearEnemies();
  await rig.load((file) => (file === 'humanoid_f.glb' ? Promise.reject(new Error('blocked')) : get(file)));
  const some = await run('humanoid_f.glb blocked');
  t.expect(some.filter((e) => !e.actor).map((e) => e.type).join(), 'who has no model without humanoid_f.glb').toBe('screamer');
  t.info('bodies', out);
});
