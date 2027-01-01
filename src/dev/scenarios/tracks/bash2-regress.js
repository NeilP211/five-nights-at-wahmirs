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
  const g = t.start({ seed: 2103, god: true }), { THREE, renderer, camera, postfx } = g;
  t.clearEnemies(); t.freezeNight();
  postfx.setSize(960, 540);
  const glow = postfx.bloom.renderTargetBright, W = glow.width, H = glow.height, buf = new Uint16Array(W * H * 4);   // what goes into the bloom
  camera.aspect = W / H; camera.updateProjectionMatrix();
  let views = 0, worst = 0;
  const flashes = [];
  for (let x = -12.5; x <= -3; x += 0.25) for (const z of [-2.6, -3, -8, -8.6]) {
    if (!g.world.nav.isFree(x, z, 0.34)) continue;
    t.place(x, z, 0);
    camera.lookAt(-8, 0.8, -5.5);
    g.sim.step(1 / 60, 2);
    postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
    postfx.render(0, {});
    renderer.readRenderTargetPixels(glow, 0, 0, W, H, buf);
    let peak = 0;
    for (let i = 1; i < buf.length; i += 4) if (buf[i] > peak) peak = buf[i];
    const light = THREE.DataUtils.fromHalfFloat(peak);
    views++; worst = Math.max(worst, light);
    if (light > 100) flashes.push(`${x},${z}`);
  }
  t.info('views', { views, flashes: flashes.length, brightest: Math.round(worst) });
  t.expect(worst, 'light in the brightest pixel (0: the glow was never drawn)').toBeGreaterThan(1);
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

// The east half of the study is a third of the room, and the way in past the
// bucket is too narrow for the two big ones: they stand at the desk and stare.
// The spots are far enough in that no longer arm would do.
scenario('regress-study-has-no-half-they-cannot-enter', (t) => {
  const g = t.start({ seed: 2104 }), w = g.world;
  t.freezeNight();
  g.player.locked = true;
  for (const d of w.doors) if (!d.locked && !d.sealed) w.openDoor(d);
  w.unlock('study');
  t.step(1);
  let blows = 0;
  g.player.takeDamage = () => { blows++; };
  const safe = [];
  for (const type of ['cumshas', 'jeyan']) for (const [x, z] of [[12.5, -24], [12.5, -22], [11.5, -20.5], [11.3, -22.5]]) {
    t.clearEnemies();
    t.place(x, z, 0);
    const e = t.spawn(type, 5, -22);
    e.sleepT = 0;
    if (e.activate) e.activate();
    if (e.brain) e.brain.sighted(x, z);
    blows = 0;
    for (let s = 0; s < 20 && !blows; s += DT) g.sim.step(DT);
    if (!blows) safe.push(`${type} at ${x},${z} from ${Math.hypot(e.pos.x - x, e.pos.z - z).toFixed(1)} m`);
  }
  t.expect(safe.join('; '), 'places in the open where 20 seconds of a hunt end without a blow').toBe('');
});

// A bullet through a window leaves no plaster hole hanging in front of the glass.
scenario('regress-no-bullet-hole-in-front-of-a-window', (t) => {
  const g = t.start({ seed: 2105, god: true }), w = g.world, win = w.windows.find((v) => v.id === 'diningW1');
  t.clearEnemies(); t.freezeNight();
  g.state.giveWeapon('pistol'); g.state.currentWeapon = 'pistol'; g.weapons.sync();
  w.tidy();
  t.place(win.x + 3, win.z, 0);
  t.step(1);
  for (const [across, y] of [[-0.3, 1.5], [0, 1.5], [0.3, 1.9]]) {
    g.state.ammo.pistol = 9;
    g.camera.lookAt(win.x, y, win.z + across);
    g.camera.updateMatrixWorld(true);
    g.weapons.fire();
    t.step(0.5);
  }
  const over = w._gore.marks.filter((m) => m.visible && Math.abs(m.position.x - win.x) < 0.3
    && Math.abs(m.position.z - win.z) < win.width / 2 && m.position.y > win.sill && m.position.y < win.sill + win.height);
  t.expect(over.length, 'holes hanging in the opening of the window').toBe(0);
});

// Night 3 at a walk, from where the night starts: the line about the house has
// to come with the slam and the dying lamps, not after every line before it.
scenario('regress-house-line-comes-with-the-key', (t) => {
  t.start({ seed: 2106, god: true });
  const g = nightOf(t, 3), w = g.world, cam = g.camera;
  t.clearEnemies();
  g.player.locked = true;
  let time = 0, taken = null, house = null;
  const step = () => {
    g.sim.step(DT); time += DT;
    const el = document.getElementById('subtitle'), text = el.classList.contains('show') ? el.textContent : '';
    if (taken !== null && house === null && text.startsWith('The house exhales')) house = time - taken;
  };
  const go = (find) => {
    const it = w.interactables.find(find), to = t.standNear(it), look = [to.x, to.z, to.yaw];
    const path = w.nav.findPath(cam.position.x, cam.position.z, to.x, to.z, { radius: 0.36 });
    t.keyDown('KeyW');
    for (const q of path.points.slice(1)) for (let k = 0; k < 900 && Math.hypot(cam.position.x - q.x, cam.position.z - q.z) > 0.12; k++) {
      cam.rotation.set(0, Math.atan2(cam.position.x - q.x, cam.position.z - q.z), 0, 'YXZ');
      const n = g.player.nearInteract;
      if (n && n.type === 'door' && n.door.closed && !n.door.locked) t.pressKey('KeyE');
      step();
    }
    t.keyUp('KeyW');
    t.place(...look);
    for (let s = 0; s < 0.8; s += DT) step();   // the time it takes to look at the thing
    t.pressKey('KeyE');
    t.info(String(it.item || it.id), +time.toFixed(1));
    step();
  };
  go((i) => i.type === 'door' && i.id === 'study');
  go((i) => i.item === 'shotgun');
  go((i) => i.item === 'cellarKey');
  taken = time;
  t.expect(g.state.items.cellarKey, 'the key in hand').toBe(true);
  for (let s = 0; s < 40; s += DT) step();
  t.info('house line, seconds after the key', house === null ? 'never' : +house.toFixed(1));
  t.expect(house !== null && house < 5, 'the line about the house comes within 5 seconds of the slam').toBe(true);
});

// The pistol and a note lie side by side: a second press a moment after the
// first is a double press, not a wish to read.
scenario('regress-double-e-on-the-pistol-opens-no-note', (t) => {
  const g = t.start({ seed: 2107, god: true });
  t.clearEnemies(); t.freezeNight();
  const p = t.standNear(g.world.interactables.find((i) => i.item === 'pistol'));
  t.place(p.x, p.z, p.yaw);
  t.step(0.1);
  t.expect(g.player.nearInteract && g.player.nearInteract.item, 'what E offers').toBe('pistol');
  t.pressKey('KeyE'); t.step(0.15); t.pressKey('KeyE'); t.step(0.05);
  t.expect(!!g.state.weapons.pistol, 'the pistol taken').toBe(true);
  t.expect(!!g.state.reading, 'a note opened by the second press').toBe(false);
});

// Jeyan sees the player across a table. One crash into it is the charge going
// wrong; after that he has to come round it, not ram it until morning.
scenario('regress-jeyan-does-not-ram-a-table-for-ever', (t) => {
  const g = t.start({ seed: 2108 });
  t.clearEnemies(); t.freezeNight();
  g.player.locked = true;
  let blows = 0;
  g.player.takeDamage = () => { blows++; };
  const stuck = [];
  for (const [x, z, fromX, fromZ] of [[-3.4, -5.1, -10.2, -2.3], [-11.2, -6.9, -5.7, -6.0], [-10.1, -3.0, -3.8, -7.9]]) {
    t.clearEnemies();
    t.place(x, z, 0);
    const e = t.spawn('jeyan', fromX, fromZ);
    e.sleepT = 0;
    blows = 0;
    let crashes = 0, was = '';
    for (let s = 0; s < 30 && !blows; s += DT) {
      g.sim.step(DT);
      if (e.mode !== was) { was = e.mode; if (was === 'stunned') crashes++; }
    }
    if (!blows) stuck.push(`player at ${x},${z}: ${crashes} crashes, still ${Math.hypot(e.pos.x - x, e.pos.z - z).toFixed(1)} m off`);
  }
  t.expect(stuck.join('; '), 'hunts across the dining table that never get anywhere in 30 seconds').toBe('');
});
