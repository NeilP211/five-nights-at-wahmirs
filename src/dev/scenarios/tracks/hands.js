// dev/scenarios/tracks/hands.js - scenarios for held items.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

const DT = 1 / 60;
const GUNS = { pistol: 'pistol', shotgun: 'shotgun', melee: 'axe' };   // what the state calls it, what weapons.models does

// a quiet night with every weapon and spare rounds in the bag
function armed(t, seed, weapon = 'pistol') {
  const g = t.start({ seed, god: true }), st = g.state;
  t.freezeNight();
  t.clearEnemies();
  t.place(0, -10, 0);
  for (const w of Object.keys(GUNS)) st.giveWeapon(w);
  st.ammo.pistol = 9; st.ammo.shotgun = 6; st.reserve.pistol = 20; st.reserve.shotgun = 20;
  g.weapons.select(weapon);
  t.step(1);
  return g;
}

const shown = (g) => ['pistol', 'shotgun', 'axe'].filter((k) => g.weapons.models[k].visible).join(' ');

// every call to audio[name] from now on
function heard(g, name) {
  const calls = [], was = g.audio[name];
  g.audio[name] = function (...args) { calls.push(args); return was.apply(this, args); };
  return calls;
}

function count(state) { return JSON.stringify({ ammo: state.ammo, reserve: state.reserve }); }

// ------------------------------------------------------------------- reloads

// the sound gets the weapon and the length of the animation (B112)
scenario('hands-reload-sound', (t) => {
  const g = armed(t, 801), st = g.state, calls = heard(g, 'reload');
  for (const [w, mag] of [['pistol', 9], ['shotgun', 6]]) {
    g.weapons.select(w); t.step(1);
    st.ammo[w] = 1;
    calls.length = 0;
    g.weapons.reload();
    const secs = g.weapons.reloadT;
    t.expect(JSON.stringify(calls), `${w}: what the reload sound is told`).toBe(JSON.stringify([[w, secs]]));
    t.step(secs - 0.05);
    t.expect(st.ammo[w], `${w}: rounds in just before the end`).toBe(1);
    t.step(0.1);
    t.expect(st.ammo[w], `${w}: rounds in after it`).toBe(mag);
  }
});

// a switch drops the reload: the next weapon must not get it, and it must not
// come back for free
scenario('hands-switch-mid-reload', (t) => {
  const g = armed(t, 802), st = g.state;
  for (const [from, to] of [['pistol', 'shotgun'], ['pistol', 'melee'], ['shotgun', 'pistol'], ['shotgun', 'melee']]) {
    g.weapons.select(from); t.step(1);
    st.ammo.pistol = 2; st.ammo.shotgun = 1;
    g.weapons.reload(); t.step(0.4);
    t.expect(g.weapons.reloadT, `${from}: the reload is under way`).toBeGreaterThan(0.1);
    const before = count(st);
    g.weapons.select(to); t.step(3);
    t.expect(count(st), `rounds after ${from} to ${to} half way through`).toBe(before);
    t.expect(g.weapons.reloadT > 0, `${from} to ${to}: a reload left running`).toBe(false);
    t.expect(shown(g), `${from} to ${to}: in the hand`).toBe(GUNS[to]);
  }
});

// both hands are on the phone: the gun goes away, the reload waits, and it
// starts over when the phone is down
scenario('hands-phone-mid-reload', (t) => {
  const g = armed(t, 803), st = g.state;
  st.ammo.pistol = 0;
  g.weapons.reload(); t.step(0.4);
  g.phone.raise(); t.step(4);
  t.expect(shown(g), 'in the hand with the phone up').toBe('');
  t.expect(st.ammo.pistol, 'rounds loaded with both hands on the phone').toBe(0);
  g.phone.lower(); t.step(3);
  t.expect(shown(g), 'in the hand with the phone down').toBe('pistol');
  t.expect(st.ammo.pistol, 'rounds in once the phone is down again').toBe(9);
  t.expect(st.reserve.pistol, 'rounds left over').toBe(11);
});

// a pause and a note both stop the hands where they are
scenario('hands-pause-and-note', (t) => {
  const g = armed(t, 804), st = g.state;
  st.ammo.pistol = 3;
  g.weapons.reload(); t.step(0.3);
  const left = g.weapons.reloadT;
  g.flow.togglePause(true); t.step(3);
  t.expect(g.weapons.reloadT, 'the reload behind the pause menu').toBe(left);
  st.paused = false; g.hud.hidePause();
  g.story.showNote('intro'); t.step(3);
  t.expect(g.weapons.reloadT, 'the reload behind an open note').toBeCloseTo(left, DT * 1.5);
  t.expect(st.ammo.pistol, 'rounds loaded behind them').toBe(3);
  g.story.hide(); t.step(3);
  t.expect(st.ammo.pistol, 'rounds in after both').toBe(9);
});

// ------------------------------------------------------------- other states

// in a wardrobe or under a bed there is nothing in front of the lens
scenario('hands-hidden', (t) => {
  const g = armed(t, 805);
  for (const type of ['wardrobe', 'bed']) {
    const spot = g.world.hidingSpots.find((s) => s.type === type);
    if (!t.expect(spot, `a ${type} to hide in`).toBeTruthy()) continue;
    for (const w of Object.keys(GUNS)) {
      g.weapons.select(w); t.step(1);
      g.player._enterHide(spot); t.step(DT);
      t.expect(Object.values(g.weapons.models).some((m) => m.visible), `${w}: in the picture in the ${type}`).toBe(false);
      t.step(1);
      t.expect(Object.values(g.weapons.models).some((m) => m.visible), `${w}: in the picture a second later`).toBe(false);
      g.player._exitHide(); t.step(1);
      t.expect(shown(g), `${w}: back in the hand`).toBe(GUNS[w]);
    }
  }
});

// a death half way through a reload, and the night it starts over
scenario('hands-death-and-retry', (t) => {
  const g = t.start({ seed: 806 }), st = g.state;
  t.clearEnemies();
  t.expect(shown(g), 'in the hand at the start of Night 1').toBe('');
  for (const w of Object.keys(GUNS)) st.giveWeapon(w);
  st.ammo.shotgun = 1; st.reserve.shotgun = 9;
  g.weapons.select('shotgun'); t.step(1);
  g.weapons.fire(); t.step(DT);
  t.expect(g.weapons.reloadT, 'an empty gun reloads').toBeGreaterThan(0);
  t.step(0.3);
  st.damage(500); t.step(DT * 2);
  t.expect(shown(g), 'in the picture while something has you').toBe('');
  for (let i = 0; i < 600 && !g.hud.cardUp(); i++) t.step(DT);
  t.expect(g.hud.cardUp(), 'the death card').toBe(true);
  g.night.retryNight(); g.hud.hideCard(); t.step(3);
  t.expect(st.dead || st.caught, 'still dead').toBe(false);
  t.expect(st.currentWeapon, 'what the night began with').toBe('none');
  t.expect(shown(g), 'in the hand after the retry').toBe('');
  t.expect(g.weapons.reloadT > 0 || g.weapons.muzzle.intensity > 0, 'a reload or a flash left over').toBe(false);
});

// the hands come up again behind the night card, and with nothing pending
scenario('hands-night-card', (t) => {
  const g = armed(t, 807), st = g.state;
  g.weapons.select('shotgun'); t.step(1);
  st.ammo.shotgun = 1;
  g.weapons.reload(); t.step(0.3);
  g.weapons.sync();
  g.hud.showNightCard('Night 2', '', 3);
  t.expect(g.hud.cardUp(), 'a card is up').toBe(true);
  t.expect(shown(g), 'in the hand after sync()').toBe('shotgun');
  t.expect(g.weapons.reloadT, 'the reload after sync()').toBe(0);
  t.step(4);
  t.expect(st.ammo.shotgun, 'rounds in the gun behind the card').toBe(1);
  g.hud.hideNightCard(); t.step(0.5);
  g.weapons.reload();
  t.expect(g.weapons.reloadT, 'R works after the card').toBeGreaterThan(0);
});

// ----------------------------------------------------------------- the picture

const drawn = async (g, n = 2) => { const f = g.frame; while (g.frame < f + n) await new Promise((r) => setTimeout(r, 10)); };

// lights the renderer counts and shaders built so far (as in light-pool-flat)
function census(g) {
  let lights = 0;
  const walk = (o) => { if (!o.visible) return; if (o.isLight) lights++; o.children.forEach(walk); };
  walk(g.scene);
  return `${lights} lights, ${g.renderer.info.programs.length} programs`;
}

// B112: a gun going off, a swing, a reload, a switch and the phone cost no new
// light and no new shader
scenario('hands-flat-20-shots', async (t) => {
  const g = armed(t, 808), st = g.state;
  for (let t0 = performance.now(); !g.scene.environment && performance.now() - t0 < 20000;) await new Promise((r) => setTimeout(r, 50));
  await g.loaded;
  t.step(1);
  g.postfx.warm();
  await drawn(g, 3);
  const base = census(g);
  t.info('base', base);
  let brightest = 0, bursts = 0;
  for (let i = 0; i < 20; i++) {
    g.weapons.select(i % 2 ? 'shotgun' : 'pistol'); t.step(0.7);
    st.ammo.pistol = 9; st.ammo.shotgun = 5;
    const left = st.ammo.pistol + st.ammo.shotgun;
    g.weapons.fire();
    t.expect(left - st.ammo.pistol - st.ammo.shotgun, `rounds used by shot ${i + 1}`).toBe(1);
    t.step(DT);
    brightest = Math.max(brightest, g.weapons.muzzle.intensity);
    if (g.weapons.burst.visible) bursts++;
    await drawn(g, 1);
    t.expect(census(g), `during shot ${i + 1}`).toBe(base);
    t.step(0.3);
    t.expect(g.weapons.muzzle.intensity > 0 || g.weapons.burst.visible, `the flash of shot ${i + 1} a third of a second on`).toBe(false);
  }
  t.expect(bursts, 'shots with a burst at the muzzle').toBe(20);
  t.expect(brightest, 'the light of a shot').toBeGreaterThan(10);
  st.ammo.shotgun = 1; g.weapons.reload(); t.step(1); await drawn(g);
  t.expect(census(g), 'during a reload').toBe(base);
  g.weapons.select('melee'); t.step(1); g.weapons.fire(); t.step(0.2); await drawn(g);
  t.expect(census(g), 'during a swing').toBe(base);
  g.phone.raise(); t.step(1); await drawn(g);
  t.expect(census(g), 'with the phone up').toBe(base);
});

// Pixels of the held things in the picture, as the walls leave them (whole:
// false) and with nothing else in the way (whole: true). They are painted flat
// red for it, with their own way of being drawn untouched.
function redPixels(g, root, whole) {
  const { THREE, renderer, scene, camera } = g, w = 320, h = 180;
  const target = new THREE.WebGLRenderTarget(w, h), was = renderer.getRenderTarget(), swapped = [], hiddenOnes = [];
  const red = new THREE.MeshBasicMaterial({ color: 0xff0000, fog: false }), back = scene.background;
  root.traverse((o) => { if (o.isMesh) { swapped.push([o, o.material]); o.material = red; } });
  const held = new Set(swapped.map(([o]) => o));
  scene.background = new THREE.Color(0);
  scene.traverse((o) => { if ((o.isMesh || o.isSprite || o.isPoints || o.isLine) && !held.has(o) && o.visible && whole) { hiddenOnes.push(o); } });
  for (const o of hiddenOnes) o.visible = false;
  root.visible = true;
  for (let o = root; o; o = o.parent) o.visible = true;
  renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
  const px = new Uint8Array(4 * w * h);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
  renderer.setRenderTarget(was);
  for (const o of hiddenOnes) o.visible = true;
  for (const [o, m] of swapped) o.material = m;
  scene.background = back;
  let n = 0, middle = 0;
  for (let i = 0; i < w * h; i++) {
    if (px[4 * i] < 250 || px[4 * i + 1] > 5 || px[4 * i + 2] > 5) continue;
    n++;
    if (Math.abs((i % w) + 0.5 - w / 2) < w * 0.03 && Math.abs(Math.floor(i / w) + 0.5 - h / 2) < h * 0.05) middle++;
  }
  target.dispose(); red.dispose();
  return { n, middle };
}

// Nose to a wall, a door and a corner: the wall takes no bite out of what is
// held. In the open it stays out of the middle of the picture.
scenario('hands-against-a-wall', async (t) => {
  const g = armed(t, 809), r = g.world.rooms.dining, seen = {};
  await g.loaded;
  const spots = {
    open: [0, -2, 0],
    wall: [-10.5, r.z1 - 0.5, Math.PI],
    corner: [r.x0 + 0.5, r.z1 - 0.5, Math.PI * 0.75],
  };
  for (const [where, [x, z, yaw]] of Object.entries(spots)) {
    t.place(x, z, yaw);
    for (const w of ['pistol', 'shotgun', 'melee', 'phone', 'torch']) {
      if (w === 'phone') g.phone.raise(); else { g.phone.lower(); g.weapons.select(w === 'torch' ? 'pistol' : w); }
      t.step(1.5);
      g.camera.updateMatrixWorld(true);
      const root = w === 'phone' ? g.phone.group : g.weapons.models[w === 'torch' ? 'torch' : GUNS[w]];
      const cut = redPixels(g, root, false), whole = redPixels(g, root, true);
      seen[`${where} ${w}`] = `${cut.n}/${whole.n}`;
      t.expect(whole.n, `${where}: pixels of the ${w}`).toBeGreaterThan(300);
      t.expect(whole.n - cut.n, `${where}: pixels of the ${w} lost behind something`).toBeLessThan(1);
      if (where === 'open' && w !== 'phone') t.expect(whole.middle, `pixels of the ${w} in the middle of the picture`).toBe(0);
      if (w === 'shotgun') t.expect(g.weapons.near > 0.5, `${where}: the shotgun is pulled back`).toBe(where !== 'open');
    }
    g.phone.lower(); t.step(1);
  }
  t.info('pixels', seen);
});

// -------------------------------------------------------------------- motion

scenario('hands-motion', (t) => {
  const g = armed(t, 810), st = g.state, w = g.weapons;
  const at = (k = 'pistol') => w.models[k].position.clone();
  const drift = (secs, act, k) => { let far = 0; const from = at(k); for (let i = 0; i < secs * 60; i++) { if (act) act(i); t.step(DT); far = Math.max(far, at(k).distanceTo(from)); } return +far.toFixed(4); };
  t.place(0, 4, 0); t.step(1);
  const still = drift(2);
  const turning = drift(0.4, () => { g.camera.rotation.y += 0.04; });
  t.place(0, 5, 0); t.step(1);
  g.player.locked = true; g.player.setHeld('forward', true);
  const walking = drift(1.5);
  g.player.releaseAll(); g.player.locked = false; t.step(1);
  t.info('drift', { still, turning, walking });
  t.expect(turning, 'meters it trails in a turn').toBeGreaterThan(still * 2);
  t.expect(walking, 'meters it swings in a walk').toBeGreaterThan(still * 1.5);

  // the view jumps with a shot and comes back to the same aim
  for (const gun of ['pistol', 'shotgun']) {
    w.select(gun); t.step(1.5);
    st.ammo[gun] = 6;
    const pitch = g.camera.rotation.x;
    w.fire();
    let top = 0;
    for (let i = 0; i < 90; i++) { t.step(DT); top = Math.max(top, g.camera.rotation.x - pitch); }
    t.info(gun + 'Kick', +top.toFixed(4));
    t.expect(top, `${gun}: radians the view jumps`).toBeGreaterThan(0.008);
    t.expect(g.camera.rotation.x, `${gun}: the aim after it`).toBeCloseTo(pitch, 1e-3);
  }

  // two barrels: a break after every second shell, none after the first
  st.ammo.shotgun = 6; w.pairT = 0; w.cd = 0;
  w.fire(); t.expect(w.pairT > 0, 'opened after one shot').toBe(false);
  t.step(1); w.fire(); t.expect(w.pairT > 0, 'opened after two').toBe(true);
  t.expect(st.ammo.shotgun, 'shells left').toBe(4);
  t.step(1.5); w.fire(); t.expect(st.ammo.shotgun, 'and it fires again').toBe(3);
});

// B21: the static smears the screen's own picture with nothing swallowed
scenario('phone-static', (t) => {
  const g = armed(t, 811), ph = g.phone;
  ph.raise(); t.step(1);
  const px = () => ph.ctx.getImageData(0, 0, ph.cv.width, ph.cv.height).data.reduce((a, b) => a + b, 0);
  g.state.phoneSabotage = 0; ph._draw();
  const clean = px();
  for (let i = 0; i < 400; i++) ph._glitch(1);
  t.expect(px() !== clean, 'the static shows').toBe(true);
  t.expect(/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(ph._glitch.toString() + ph.constructor.toString()), 'an empty catch block in phone.js').toBe(false);
});
