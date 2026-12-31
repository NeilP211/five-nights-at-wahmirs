// dev/scenarios/tracks/catch.js - scenarios for the catch scenes (src/catch.js):
// each creature kills a player for real and its scene is measured frame by frame,
// then the awkward places and moments it can happen in.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { faceOf } from '../../../enemies/body.js';
import { SCENES } from '../../../catch.js';

const $ = (id) => document.getElementById(id);
const DT = 1 / 60;
const TYPES = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
const TITLES = {
  shambler: 'A shambler caught you', screamer: 'A screamer caught you', stalker: 'The tall one took you', jeyan: 'Jeyan ran you down',
  cumshas: 'Cumshas found you', peal: 'Peal reached you', sickle: 'Sickle got through',
};
const cardButton = (label) => [...document.querySelectorAll('#cardButtons button')].find((b) => b.textContent.trim().toLowerCase() === label);

// a night with nobody in it and the player at rest, able to be hurt
function quiet(t, seed) {
  const g = t.start({ seed });
  t.clearEnemies();
  t.step(0.2);
  return g;
}

// what a retry has to give back
function look(g) {
  const torch = g.player.flashlight;
  return JSON.stringify({
    fov: g.camera.fov, roll: +g.camera.rotation.z.toFixed(4), cover: getComputedStyle($('catchCover')).display, blood: $('bloodVignette').style.opacity || '1',
    torch: [torch.angle, ...torch.position.toArray(), torch.color.getHex(), torch.visible].map((v) => (typeof v === 'number' ? +v.toFixed(4) : v)),
    caught: g.state.caught, dead: g.state.dead, hidden: g.state.hidden,
  });
}

// how the killer sits in the picture right now
function framing(g, e) {
  const v = faceOf(e, new g.THREE.Vector3()), eye = g.camera.position, far = v.distanceTo(eye);
  const ray = new g.THREE.Raycaster(eye.clone(), v.clone().sub(eye).normalize(), 0.05, far);
  const leaf = g.world.doors.some((d) => (d.leaves || []).some((l) => ray.intersectObjects(l.meshes, false).length));
  const open = !leaf && g.world.los(eye.x, eye.z, v.x, v.z);
  const fx = Math.sin(e.group.rotation.y), fz = Math.cos(e.group.rotation.y), dx = eye.x - v.x, dz = eye.z - v.z;
  const front = Math.hypot(dx, dz) < 0.05 ? 1 : (fx * dx + fz * dz) / Math.hypot(dx, dz);
  g.camera.updateMatrixWorld();
  v.project(g.camera);
  return { far, open, front, x: v.x, y: v.y, ahead: v.z < 1, shown: e.group.visible };
}

// Play the scene under way to its card. Once the view has reached the creature
// its face must be in the middle of the picture, turned to the lens, with
// nothing between, until the black. Returns what was seen.
function watch(t, label, e, { type = e && e.type } = {}) {
  const g = t.game(), s = SCENES[type], out = { bad: 0, first: null, closest: 9 };
  t.expect(g.state.caught, `${label}: a scene plays`).toBe(true);
  t.expect(g.hud.cardUp(), `${label}: a card is up before the scene is over`).toBe(false);
  let time = 0;
  while (!g.hud.cardUp() && time < 4) {
    t.step(DT); time += DT;
    if (!e || g.hud.cardUp() || time < s.turn + 0.15 || time > s.black - DT * 2) continue;
    const f = framing(g, e);
    out.closest = Math.min(out.closest, f.far);
    const good = f.shown && f.open && f.ahead && Math.abs(f.x) < 0.45 && Math.abs(f.y) < 0.6 && f.front > 0.8 && f.far > 0.1 && f.far < 2.6;
    if (!good) { out.bad++; out.first = out.first || { at: +time.toFixed(2), ...f, eye: g.camera.position.toArray().map((v) => +v.toFixed(2)) }; }
  }
  out.secs = +time.toFixed(2); out.closest = +out.closest.toFixed(2);
  if (out.bad) t.fail(`${label}: ${out.bad} frames without its face in the picture, first ${JSON.stringify(out.first)}`);
  if (e) t.expect(out.closest, `${label}: meters from the lens to its face at the nearest`).toBeLessThan(0.7);
  t.expect(time, `${label}: seconds to the card`).toBeGreaterThan(1.1);
  t.expect(time, `${label}: seconds to the card`).toBeLessThan(3);
  t.expect(g.hud.cardKind(), `${label}: the card`).toBe('death');
  t.expect(g.state.dead && !g.state.caught, `${label}: dead, and the scene over, on the card`).toBe(true);
  return out;
}

// RETRY NIGHT, then everything as it was before
function retry(t, label, before) {
  const g = t.game(), st = g.state;
  cardButton('retry night').click();
  t.expect(look(g), `${label}: the camera, the light and the screen after a retry`).toBe(before);
  t.expect(g.hud.cardKind(), `${label}: the card after a retry`).toBe('night');
  t.expect(st.health, `${label}: health after a retry`).toBe(st.maxHealth);
  for (const e of g.enemies.enemies) {
    const a = e.actor;
    if (a && (a.root.rotation.x || a.gape != null || a.crane !== 1 || a.grip.k)) t.fail(`${label}: a ${e.type} still holds the pose of the catch`);
  }
  g.hud.hideCard();
  t.step(1);
  t.expect(st.mode, `${label}: the mode a second into the retried night`).toBe('playing');
  t.expect(g.player.flashlight.intensity, `${label}: the flashlight a second into the retried night`).toBeGreaterThan(1);
}

const strike = (g, e) => { g.player.godMode = false; g.player.invuln = 0; g.player.takeDamage(1000, e.pos); };

// ---------------------------------------------------------- one per creature

// Each is left to do it itself: close by, against a player with little health left.
const APPROACH = { shambler: [0, -2.2], screamer: [0, -4], jeyan: [0, -2.6], cumshas: [0, -4], peal: [0.3, -3], stalker: [0, 1.3] };

for (const type of TYPES) {
  scenario('catch-' + type, (t) => {
    const g = quiet(t, 701), st = g.state;
    // On Night 1 Peal only waits close by until the player has warded once (the
    // lesson), so it is left to strike on Night 2.
    if (type === 'peal') { g.night.startNight(2, { reposition: true }); g.hud.hideNightCard(); t.clearEnemies(); t.step(0.2); }
    const before = look(g);
    t.place(0, -12, 0);
    const [dx, dz] = APPROACH[type] || [0, -2], e = t.spawn(type, dx, -12 + dz);
    st.health = 5;
    if (type === 'stalker') { st.flashlightOn = false; e.opacity = e.targetOpacity = 0.85; }
    // Sickle never lays a hand on anyone: the blow is given in its name
    if (type === 'sickle') strike(g, e);
    let waited = 0;
    const others = t.spawn('shambler', 0, -20);
    others.sleepT = 99;
    while (!st.caught && waited < 12) { t.step(DT); waited += DT; }
    t.expect(st.dead, 'dead while the scene plays').toBe(false);
    const stood = others.pos.clone(), battery = st.battery;

    // no key gets through, nothing else moves or hurts
    for (const k of ['KeyF', 'KeyE', 'KeyQ', 'Tab', 'Digit1', 'Escape']) t.pressKey(k);
    t.step(DT);
    t.expect(st.mode, 'the mode while it plays').toBe('caught');
    t.expect(st.paused || g.phone.up || st.pills !== 1, 'a key got through').toBe(false);
    const seen = watch(t, type, e);
    t.expect(others.pos.distanceTo(stood), 'meters another creature moved meanwhile').toBe(0);
    t.expect(st.battery, 'the battery meanwhile').toBe(battery);
    // put down at arm's length, Jeyan swings: the card names the swing, not the charge
    t.expect($('cardTitle').textContent, 'the card names it').toBe(type === 'jeyan' ? 'Jeyan beat you down' : TITLES[type]);
    const tip = $('cardLines').textContent;
    t.expect(tip.length, 'the tip, in characters').toBeGreaterThan(40);
    t.expect(g.flow.save.data.stats.deaths, 'deaths counted').toBe(1);
    t.info('scene', { waited: +waited.toFixed(1), ...seen }); t.info('tip', tip);
    t.step(1);
    t.expect(g.flow.save.data.stats.deaths, 'deaths counted a second later').toBe(1);
    retry(t, type, before);
  });
}

// ------------------------------------------------------------ awkward places

scenario('catch-anywhere', (t) => {
  const g = quiet(t, 711), w = g.world, before = look(g), seen = {};
  const door = w.doors.find((d) => !d.locked && !d.sealed && !d.isGate);
  const [nx, nz] = door.isH ? [0, 1] : [1, 0], px = door.isH ? door.c : door.fixed, pz = door.isH ? door.fixed : door.c;
  const spots = {
    'from behind': () => { t.place(0, -12, 0); return [0, -10.4]; },
    'in a doorway': () => { w.openDoor(door); t.place(px, pz, door.isH ? 0 : Math.PI / 2); return [px + nx * 1.6, pz + nz * 1.6]; },
    'through a doorway': () => { w.openDoor(door); t.place(px + nx * 1.1, pz + nz * 1.1, 0); return [px - nx * 0.8, pz - nz * 0.8]; },
    'behind a wall': () => { t.place(-1.0, -12, 0); return [-2.6, -12]; },
    'nose to a wall': () => { t.place(-1.1, -12, Math.PI / 2); return [0.4, -12]; },
    'on the stairs': () => { t.place(10.2, 3.5, -Math.PI / 2); return [8.9, 3.5]; },
    'at the foot of the stairs': () => { t.place(11.2, 3.5, Math.PI / 2); return [12, 3.5]; },
  };
  for (const [i, hs] of w.hidingSpots.entries()) {
    spots[`hiding ${i + 1} (${hs.type})`] = () => { t.place(hs.enter.x, hs.enter.z, 0); g.player._enterHide(hs); return [hs.enter.x + 0.9, hs.enter.z]; };
  }
  for (const name of Object.keys(w.rooms)) if (name !== 'stair') {
    spots['corner of the ' + name] = () => { const r = w.rooms[name], p = t.freeSpotIn(name, r.x0 + 0.6, r.z0 + 0.6, 0.36); t.place(p.x, p.z, 0.7); return [p.x + 1.1, p.z + 1.1]; };
  }
  for (const [where, stand] of Object.entries(spots)) for (const type of TYPES) {
    const [x, z] = stand();
    t.step(0.6);
    const e = t.spawn(type, x, z);
    e.pos.set(x, 0, z);
    strike(g, e);
    g.enemies.clearAll = () => {};      // the retry below is not this one's business
    t.step(DT);
    delete g.enemies.clearAll;
    const s = watch(t, `${type} ${where}`, e);
    seen[where] = Math.max(seen[where] || 0, s.closest);
    cardButton('retry night').click();
    g.hud.hideCard();
    t.clearEnemies();
    t.step(DT);
  }
  t.expect(look(g), 'the camera, the light and the screen after all of them').toBe(before);
  t.info('closestFace', seen);
});

// ----------------------------------------------------------- awkward moments

scenario('catch-hands-full', (t) => {
  const g = quiet(t, 712), st = g.state, before = look(g);
  // the phone up
  t.place(0, -12, 0);
  g.phone.raise(); t.step(1);
  let e = t.spawn('jeyan', 0, -13.6);
  strike(g, e); t.step(0.5);
  t.expect(g.phone.up || st.phoneUp || g.phone.t > 0.05, 'the phone is still in the picture half a second in').toBe(false);
  watch(t, 'with the phone up', e);
  retry(t, 'with the phone up', before);

  // half way through a reload
  t.clearEnemies(); t.place(0, -12, 0);
  st.giveWeapon('pistol'); st.currentWeapon = 'pistol'; st.ammo.pistol = 3; st.reserve.pistol = 9;
  g.weapons.select('pistol'); g.weapons.reload(); t.step(0.3);
  t.expect(g.weapons.reloadT, 'seconds of the reload left').toBeGreaterThan(0.1);
  e = t.spawn('shambler', 0, -13.4);
  strike(g, e); t.step(DT * 2);
  t.expect(Object.values(g.weapons.models).some((m) => m.visible), 'the gun is in the picture').toBe(false);
  watch(t, 'half way through a reload', e);
  retry(t, 'half way through a reload', before);
  t.expect(g.weapons.reloadT > 0 || g.weapons.muzzle.intensity > 0, 'a reload or a muzzle flash left over').toBe(false);
});

scenario('catch-two-at-once', (t) => {
  const g = quiet(t, 713), before = look(g);
  t.place(0, -12, 0);
  const jeyan = t.spawn('jeyan', 0, -13.8), sh = t.spawn('shambler', 0.6, -13.2), peal = t.spawn('peal', -0.5, -13);
  g.player.godMode = false; g.player.invuln = 0;
  g.player.takeDamage(1000, jeyan.pos);
  g.player.invuln = 0;
  g.player.takeDamage(1000, sh.pos);
  t.step(DT);
  t.expect(sh.group.visible || peal.group.visible, 'the others stand in the picture').toBe(false);
  watch(t, 'two at once', jeyan);
  t.expect($('cardTitle').textContent, 'the first to land its blow is named').toBe(TITLES.jeyan);
  retry(t, 'two at once', before);

  // Peal is flung across the house the moment she has struck, and is still the one that did it
  t.clearEnemies(); t.place(0, -12, 0);
  const p = t.spawn('peal', 0, -13), near = t.spawn('shambler', 0, -16);
  near.sleepT = 99;
  g.player.godMode = false; g.player.invuln = 0;
  g.player.takeDamage(1000, p.pos);
  p.pushBack(0, -12);
  t.step(DT);
  watch(t, 'Peal, already gone', p);
  t.expect($('cardTitle').textContent, 'Peal is named with a shambler nearer').toBe(TITLES.peal);
  t.expect($('cardLines').textContent.includes('Sickle'), 'Sickle is blamed with a clean phone').toBe(false);
  retry(t, 'Peal, already gone', before);
});

scenario('catch-behind-a-lying-radar', (t) => {
  const g = quiet(t, 717);
  t.place(0, -12, 0);
  const e = t.spawn('cumshas', 0, -13.5);
  g.state.phoneSabotage = 0.9;
  strike(g, e); t.step(3);
  t.expect($('cardTitle').textContent, 'the one that struck is named').toBe(TITLES.cumshas);
  t.expect($('cardLines').textContent.includes('Sickle was in the phone'), 'the card says the radar was lying').toBe(true);
});

scenario('catch-always-ends', (t) => {
  const g = quiet(t, 714), before = look(g);
  const kill = (type) => { t.clearEnemies(); t.place(0, -12, 0); const e = t.spawn(type, 0, -13.5); strike(g, e); t.step(DT); return e; };

  // taken out of the house half way
  let e = kill('cumshas');
  t.step(0.7); e.remove(); g.enemies.enemies.length = 0;
  watch(t, 'removed half way', null, { type: 'cumshas' });
  t.expect($('cardTitle').textContent, 'it is named all the same').toBe(TITLES.cumshas);
  retry(t, 'removed half way', before);

  // no model: the stand-in, or nothing at all
  for (const type of TYPES) {
    t.clearEnemies(); t.place(0, -12, 0);
    e = t.spawn(type, 0, -13.5);
    const body = e.actor; body.root.removeFromParent(); e.actor = null;
    if (type === 'peal' || type === 'sickle') e.parts = { core: e.parts.core }; else e.buildStandIn();
    strike(g, e); t.step(DT);
    watch(t, `${type} without its model`, type === 'peal' || type === 'sickle' ? null : e, { type });
    t.expect($('cardTitle').textContent, `${type} without its model is named`).toBe(TITLES[type]);
    retry(t, `${type} without its model`, before);
  }

  // an error in the middle of it
  e = kill('jeyan');
  t.step(0.3);
  e.actor.update = () => { throw new Error('a broken clip'); };
  const warn = console.warn; console.warn = () => {};
  t.step(DT * 2);
  console.warn = warn;
  t.expect(g.hud.cardKind(), 'the card after an error in the scene').toBe('death');
  delete e.actor.update;
  retry(t, 'an error', before);

  // no creature at all
  t.clearEnemies(); t.place(0, -12, 0);
  g.player.godMode = false; g.player.invuln = 0; g.player.lastHurt = null;
  g.state.damage(1000); t.step(DT);
  watch(t, 'nobody', null, { type: 'unknown' });
  t.expect($('cardTitle').textContent, 'nobody to name').toBe('The house took you');
  retry(t, 'nobody', before);
});

scenario('catch-pause', (t) => {
  const g = quiet(t, 715), st = g.state, before = look(g);
  t.place(0, -12, 0);
  let e = t.spawn('stalker', 0, -10.5);
  strike(g, e); t.step(1);
  // Esc lets the mouse go, which is what pauses the game
  g.player.controls.dispatchEvent({ type: 'unlock' });
  t.expect(st.paused, 'paused when the mouse is let go in the middle of a scene').toBe(true);
  t.step(DT);
  const held = [...g.camera.position.toArray(), ...g.camera.quaternion.toArray(), ...e.pos.toArray()].join();
  t.step(5);
  t.expect([...g.camera.position.toArray(), ...g.camera.quaternion.toArray(), ...e.pos.toArray()].join(), 'the picture after 5 s of pause').toBe(held);
  t.expect(g.hud.cardUp(), 'a card came up behind the pause menu').toBe(false);
  t.expect(getComputedStyle($('pauseScreen')).display !== 'none', 'the pause menu shows').toBe(true);
  $('btnResume').click();
  t.expect(st.paused, 'paused after RESUME').toBe(false);
  watch(t, 'resumed', e);
  retry(t, 'resumed', before);

  // RESTART NIGHT from that pause
  t.clearEnemies(); t.place(0, -12, 0);
  e = t.spawn('cumshas', 0, -13.5);
  strike(g, e); t.step(0.8);
  g.flow.pause();
  $('btnRestart').click(); $('btnRestart').click();
  t.expect(look(g), 'the camera, the light and the screen after a restart half way').toBe(before);
  t.expect(g.hud.cardKind(), 'the card after a restart half way').toBe('night');
  t.step(5);
  t.expect(g.hud.cardKind(), 'a death card out of nowhere').toBe(null);
  t.expect(st.mode, 'the mode after a restart half way').toBe('playing');
});

// the lighting has a fixed pool: a scene may not add a light or build a shader
scenario('catch-lights-flat', async (t) => {
  const g = quiet(t, 716);
  await g.loaded;
  const drawn = async (n = 2) => { const f = g.frame + n, t0 = performance.now(); while (g.frame < f && performance.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 10)); };
  const census = () => {
    let lights = 0;
    g.scene.traverseVisible((o) => { if (o.isLight) lights++; });
    // the shadow pass shares one small material between everything and rebuilds it in whatever order it meets them: not counted
    const built = g.renderer.info.programs.filter((p) => !p.cacheKey.includes('depth,highp'));
    return `${lights} lights, ${built.length} shaders`;
  };
  t.place(0, -12, 0);
  t.step(1);
  g.postfx.warm();
  await drawn(3);
  const base = census();
  t.info('before', base);
  for (const type of TYPES) {
    t.clearEnemies(); t.place(0, -12, 0);
    const e = t.spawn(type, 0, -13.5);
    strike(g, e); t.step(DT);
    for (let k = 0; k < 12 && !g.hud.cardUp(); k++) {
      await drawn(1);
      if (!t.expect(census(), `lights and shaders ${(k * 0.2).toFixed(1)} s into the ${type} scene`).toBe(base)) break;
      t.step(0.2);
    }
    t.step(1);
    g.flow.retry(); g.hud.hideCard();
  }
});
