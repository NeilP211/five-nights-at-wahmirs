// dev/scenarios/tracks/bash2-regress.js - scenarios for things the regression playtest found.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { freshSnapshot } from '../../../core/nights2.js';

const DT = 1 / 30;

// 12 AM of night n for a player who only did the errands, with the card gone
function nightOf(t, n) {
  const g = t.game();
  g.night.nightStart = freshSnapshot(n);
  g.night.retryNight();
  for (let i = 0; i < 200 && g.hud.cardUp(); i++) g.sim.step(DT);
  return g;
}

// With a gun in the hand (no phone, no hiding place first): press 3, and click
// before the shotgun is all the way up. The click has to count, as it does after
// the phone.
scenario('regress-click-during-a-plain-switch', (t) => {
  const g = t.start({ seed: 2101, god: true }), st = g.state, w = g.weapons;
  t.clearEnemies(); t.freezeNight();
  t.place(0, -5, 0);
  for (const k of ['pistol', 'shotgun']) st.giveWeapon(k);
  const lost = [];
  for (const after of [0, 0.08, 0.15, 0.25, 0.3]) {
    st.ammo.pistol = 9; st.ammo.shotgun = 6; st.reserve.pistol = st.reserve.shotgun = 0;
    st.currentWeapon = 'pistol'; w.sync(); t.step(1.5);
    t.pressKey('Digit3'); t.step(after);
    g.renderer.domElement.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    t.step(1.2);
    if (st.ammo.shotgun === 6) lost.push(after);
  }
  t.expect(lost.join(', '), 'clicks lost, by seconds after pressing 3').toBe('');
});

// Behind furniture, in plain view, on the way to nowhere: the hunter walks up as
// near as it can get and stands there. If it sees the player from an arm's length
// or two for half a minute, it has to strike.
scenario('regress-cumshas-strikes-across-furniture', (t) => {
  const g = t.start({ seed: 2102 }), w = g.world;
  t.freezeNight();
  g.player.locked = true;
  for (const d of w.doors) if (!d.locked && !d.sealed) w.openDoor(d);
  w.unlock('study');
  t.step(1);
  let blows = 0;
  g.player.takeDamage = () => { blows++; };
  const untouched = [];
  for (const [name, x, z] of [['behind the study desk', 10.17, -21.14], ['study corner', 11.44, -25.46], ['parlor corner', 13.45, -9.21], ['back hall corner', -6.51, -28.95], ['dining corner', -5.12, -9.2]]) {
    t.clearEnemies();
    t.place(x, z, 0);
    const from = t.freeSpotIn(w.roomAt(x, z), undefined, undefined, 0.6), e = t.spawn('cumshas', from.x, from.z);
    e.sleepT = 0; e.activate();
    e.brain.sighted(x, z);
    blows = 0;
    let watched = 0;
    for (let s = 0; s < 30 && !blows; s += DT) {
      g.sim.step(DT);
      if (e.brain.sees && Math.hypot(e.pos.x - x, e.pos.z - z) < 2.7) watched += DT;
    }
    t.info(name, blows ? 'struck' : `seen from ${Math.hypot(e.pos.x - x, e.pos.z - z).toFixed(1)} m for ${watched.toFixed(0)} s, never struck`);
    if (!blows && watched > 15) untouched.push(name);
  }
  t.expect(untouched.join(', '), 'places where it stands and stares and never strikes').toBe('');
});

// The glaze of the plates on the dining table throws back single pixels hundreds
// of times brighter than white, and the bloom makes a square flash of each.
scenario('regress-no-square-flash-on-the-dining-table', async (t) => {
  const g = t.start({ seed: 2103, god: true }), { THREE, renderer, scene, camera } = g, W = 960, H = 540;
  t.clearEnemies(); t.freezeNight();
  const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), buf = new Uint16Array(W * H * 4);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  let views = 0, worst = 0;
  const flashes = [];
  for (let x = -12.5; x <= -3; x += 0.25) for (const z of [-2.6, -3, -8, -8.6]) {
    if (!g.world.nav.isFree(x, z, 0.34)) continue;
    t.place(x, z, 0);
    camera.lookAt(-8, 0.8, -5.5);
    g.sim.step(1 / 60, 2);
    renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, buf);
    let peak = 0;
    for (let i = 1; i < buf.length; i += 4) if (buf[i] > peak) peak = buf[i];
    const light = THREE.DataUtils.fromHalfFloat(peak);
    views++; worst = Math.max(worst, light);
    if (light > 100) flashes.push(`${x},${z}`);
  }
  target.dispose();
  t.info('views', { views, flashes: flashes.length, brightest: Math.round(worst) });
  t.expect(flashes.length, 'views of the table with a pixel more than 100 times white').toBe(0);
});

// Night 5, somebody who walked round behind the study desk and stays there in
// plain view, light on, and does nothing but ward Peal: the night has to get them.
scenario('regress-night-five-is-not-safe-behind-the-desk', (t) => {
  t.start({ seed: 8 });
  const g = nightOf(t, 5), st = g.state, x = 10.17, z = -21.14;
  g.player.locked = true;
  t.place(x, z, 0);
  let stared = 0, wards = 0;
  while (!st.dead && !st.caught && g.night.clock.hour < 4.9) {
    g.sim.step(DT);
    const near = (type) => g.enemies.enemies.find((e) => e.type === type && !(e.sleepT > 0) && Math.hypot(e.pos.x - x, e.pos.z - z) < (type === 'peal' ? 4.5 : 2.7));
    if (near('peal') && st.wardCharge >= 25) {
      if (!g.phone.up) t.pressKey('Tab');
      else if (g.phone.upT > 1.05) { g.phone.ward(); wards++; t.pressKey('Tab'); }
    }
    const c = near('cumshas');
    if (c && c.brain.sees) stared += DT;
  }
  t.info('how it went', { hour: +g.night.clock.hour.toFixed(2), health: st.health, wards, stared: Math.round(stared) });
  t.expect(stared > 60 && st.health === 100, 'Cumshas stared for over a minute from 2.7 m or nearer and did no harm').toBe(false);
});
