// dev/scenarios/tracks/bash-shooter.js - scenarios for bugs found by the shooting playtester.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

const DT = 1 / 60;

// a quiet house, every weapon in the bag, the player in the middle of the hall looking down it
function armed(t, seed, weapon = 'pistol') {
  const g = t.start({ seed, god: true }), st = g.state;
  t.freezeNight();
  t.clearEnemies();
  t.place(0, -4, 0);
  for (const w of ['pistol', 'shotgun', 'melee']) st.giveWeapon(w);
  st.ammo.pistol = 9; st.ammo.shotgun = 6; st.reserve.pistol = 40; st.reserve.shotgun = 40;
  g.weapons.select(weapon);
  t.step(1);
  return g;
}

function still(t, type, x, z) {
  const e = t.spawn(type, x, z);
  e.behave = () => {};
  e.facing = e.group.rotation.y = 0;   // toward the player
  return e;
}

function shootAt(g, x, y, z) {
  g.camera.rotation.order = 'YXZ';
  g.camera.lookAt(x, y, z);
  g.camera.updateMatrixWorld(true);
  g.weapons.fire();
}

// Peal, Sickle and a faded stalker cannot be seen or shot, so a bullet has to go
// past them to the shambler behind.
scenario('shooter-unseen-stop-no-bullets', async (t) => {
  const g = armed(t, 901), hits = {};
  await g.loaded;
  for (const type of ['peal', 'sickle', 'stalker']) {
    t.clearEnemies();
    const ghost = still(t, type, 0, -7), foe = still(t, 'shambler', 0, -9);
    ghost.group.visible = type === 'peal' || type === 'sickle';
    t.step(0.6);
    g.state.ammo.pistol = 9;
    const was = foe.health;
    shootAt(g, foe.pos.x, 1.3, foe.pos.z);
    hits[type] = was - foe.health;
    t.expect(hits[type], `damage to a shambler with an unseen ${type} in front of it`).toBeGreaterThan(0);
    t.step(0.6);
  }
  t.info('damage', hits);
});

// The axe makes its meat sound only on something that is there.
scenario('shooter-axe-hits-no-ghosts', (t) => {
  const g = armed(t, 902, 'melee');
  let sounds = 0;
  const was = g.audio.meleeHit;
  g.audio.meleeHit = function (...a) { sounds++; return was.apply(this, a); };
  still(t, 'sickle', 0, -5.5);
  g.camera.lookAt(0, 1.4, -6);
  g.weapons.fire(); t.step(0.7);
  t.expect(sounds, 'hit sounds of an axe swung through an invisible Sickle').toBe(0);
});

// A driven-off Cumshas that is shot again keeps running: it must not glide away
// with its feet planted, roaring.
scenario('shooter-cumshas-flees-on-its-feet', async (t) => {
  const g = armed(t, 903, 'shotgun');
  await g.loaded;
  t.place(0, -10, 0);
  const e = t.spawn('cumshas', 0, -14);
  t.step(0.5);
  shootAt(g, e.pos.x, 1.5, e.pos.z);
  t.expect(e.fleeT, 'seconds it is driven off for').toBeGreaterThan(20);
  t.step(0.6);
  g.weapons.select('pistol'); t.step(0.5);
  g.enemies.shoot(e.pos.clone().setY(1.3), new g.THREE.Vector3(0, 0, -1), 26, 5, { state: g.state, playerPos: g.camera.position });
  let slid = 0, moved = 0;
  for (let i = 0; i < 60 * 8; i++) {
    t.step(DT);
    if (e._v < 1) continue;
    moved++;
    if (e.actor.state === 'stunned') slid++;
  }
  t.info('framesMoving', moved); t.info('framesSlidingInTheRoar', slid);
  t.expect(moved, 'frames it ran').toBeGreaterThan(100);
  t.expect(slid, 'frames it covered ground in the standing roar').toBeLessThan(10);
});

// Night 4 before one: Cumshas stands asleep. A bullet either wakes it or does
// nothing; it must not leave it stuck in its roar for the rest of the hour.
scenario('shooter-sleeping-cumshas', async (t) => {
  const g = armed(t, 904);
  await g.loaded;
  const e = t.spawn('cumshas', 0, -9);
  e.sleepT = Infinity;
  t.step(1);
  t.expect(e.actor.state, 'asleep').toBe('idle');
  shootAt(g, e.pos.x, 1.4, e.pos.z);
  t.step(6);
  t.info('sixSecondsLater', { state: e.actor.state, sleepT: String(e.sleepT), stagger: e.stagger });
  t.expect(e.actor.state === 'stunned', 'still roaring six seconds after one bullet, asleep').toBe(false);
  // nor may a blast be saved up for when it wakes: it runs now or not at all
  t.clearEnemies();
  const f = t.spawn('cumshas', 0, -9);
  f.sleepT = Infinity;
  g.weapons.select('shotgun'); t.step(1);
  shootAt(g, f.pos.x, 1.4, f.pos.z);
  t.step(6);
  t.expect(f.sleepT > 0 ? f.fleeT : 0, 'seconds of flight waiting for a Cumshas that is still asleep').toBe(0);
});

// a point 0.3 m up on a leg as it is drawn: the middle can be the gap between the two
function shinOf(g, e, out) {
  const meshes = [], ray = new g.THREE.Raycaster(), eye = g.camera.position;
  e.group.updateMatrixWorld(true);
  e.actor.root.traverse((o) => { if (o.isMesh && o.visible) { if (o.isSkinnedMesh) o.boundingSphere = null; meshes.push(o); } });
  for (let x = -0.6; x <= 0.6; x += 0.04) {
    out.set(e.pos.x + x, 0.3, e.pos.z);
    ray.set(eye, out.clone().sub(eye).normalize());
    if (ray.intersectObjects(meshes, false).length) return;
  }
  throw new Error(`no leg found on ${e.type}`);
}

// A shot in the face is a hit, on every one of them, near and far.
scenario('shooter-headshots-count', async (t) => {
  const g = armed(t, 905), missed = [];
  await g.loaded;
  for (const type of ['shambler', 'screamer', 'jeyan', 'cumshas', 'stalker']) for (const d of [2.5, 6]) for (const part of ['face', 'shin']) {
    t.clearEnemies();
    const e = still(t, type, 0, -4 - d);
    if (type === 'stalker') { e.opacity = 0.85; e.mat.opacity = 0.85; }
    t.step(0.6);
    g.state.ammo.pistol = 9;
    let hit = 0;
    e.takeDamage = () => { hit++; };
    const at = new g.THREE.Vector3();
    e.actor.face(at);
    if (part === 'shin') shinOf(g, e, at);
    shootAt(g, at.x, at.y, at.z);
    if (!hit) missed.push(`${type} ${part} at ${d} m (y ${at.y.toFixed(2)})`);
    t.step(0.6);
  }
  t.info('missed', missed);
  t.expect(missed.join(', '), 'dead-on shots that did nothing').toBe('');
});

// The gap after a blast is the gun's, not the hand's: 3 and 1 must not skip it.
scenario('shooter-no-quick-swap', (t) => {
  const rate = (swap) => {
    const g = t.game(), st = g.state;
    st.ammo.shotgun = 6; g.weapons.select('shotgun'); t.step(3);
    const was = st.ammo.shotgun;
    for (let i = 0; i < 180; i++) {
      const n = st.ammo.shotgun;
      g.weapons.fire();
      if (swap && st.ammo.shotgun < n && st.ammo.shotgun > 0) { t.pressKey('Digit1'); t.step(DT); t.pressKey('Digit3'); }
      t.step(DT);
    }
    return was - st.ammo.shotgun;
  };
  armed(t, 906, 'shotgun');
  const plain = rate(false), swapped = rate(true);
  t.info('blastsIn3s', { plain, swapped });
  t.expect(swapped, `blasts in 3 s when tapping 1 and 3 after each (${plain} without)`).toBeLessThan(plain + 1);
});

// a new night, a retry and a new game start in the house as it was: no blood of the last one
scenario('shooter-blood-gone-after-retry', (t) => {
  const g = t.start({ seed: 907, god: true });
  t.step(1);
  t.place(0, -4, 0);
  const e = t.spawn('shambler', 0, -7);
  e.takeDamage(999, { state: g.state });
  t.step(1);
  const shown = () => [...g.world._gore.pools, ...g.world._gore.spatters].filter((m) => m.visible && m.parent).length;
  t.expect(shown(), 'stains after a kill').toBeGreaterThan(0);
  g.night.retryNight(); g.hud.hideNightCard(); t.step(1);
  t.expect(shown(), 'stains left on the floor at 12 AM after RETRY NIGHT').toBe(0);
});

// Blood is lit by the room: in the dark it is dark.
scenario('shooter-blood-does-not-glow', async (t) => {
  const g = armed(t, 908);
  if (g.postfx.image.software) return;
  await g.loaded;
  const mean = () => {
    g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
    g.postfx.render(0);
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(g.renderer.domElement, 0, 0, 160, 90);
    const px = x.getImageData(65, 35, 30, 20).data;
    let r = 0;
    for (let i = 0; i < px.length; i += 4) r += px[i];
    return r / (px.length / 4);
  };
  for (const lamp of g.world.lights) lamp.on = false;
  g.state.flashlightOn = false;
  t.place(0, -10, 0);
  g.camera.lookAt(0, 0, -12); t.step(2);
  g.weapons.select('melee'); t.step(1);
  const before = mean();
  for (let i = 0; i < 3; i++) g.world.bloodSpatter(0, -12, 1.4);
  t.step(0.2);
  const after = mean();
  t.info('redInTheDark', { before: +before.toFixed(1), after: +after.toFixed(1) });
  t.expect(after - before, 'red added to an unlit floor by a splash of blood, 0 to 255').toBeLessThan(40);
});

// No shot from a gun that is still out of the picture after the phone went down.
scenario('shooter-no-shot-before-the-gun-is-up', (t) => {
  const g = armed(t, 909);
  g.phone.raise(); t.step(1);
  t.pressKey('Tab'); t.step(DT);
  t.expect(g.weapons.models.pistol.visible, 'the pistol, one frame after the phone went down').toBe(false);
  const was = g.state.ammo.pistol;
  g.weapons.fire();
  t.expect(was - g.state.ammo.pistol, 'rounds fired by a pistol that is not in the hand yet').toBe(0);
});

// what the audio engine is asked for in the world while fn runs, by name
function soundsDuring(g, fn) {
  const names = [], was = {};
  for (const k of ['playAt', 'play', 'stinger', 'shriek', 'jeyanRoar']) {
    was[k] = g.audio[k];
    g.audio[k] = function (...a) { names.push(typeof a[0] === 'string' ? a[0] : k); return was[k].apply(this, a); };
  }
  fn();
  Object.assign(g.audio, was);
  return names;
}

// Something that dies can be heard to die: more than the wet tick every hit makes.
scenario('shooter-deaths-are-heard', (t) => {
  const g = armed(t, 910), heard = {};
  for (const type of ['shambler', 'screamer', 'jeyan']) {
    t.clearEnemies();
    const e = still(t, type, 0, -7);
    e.health = 1;
    g.state.ammo.pistol = 9; t.step(0.5);
    heard[type] = soundsDuring(g, () => { shootAt(g, e.pos.x, type === 'screamer' ? 0.6 : 1.3, e.pos.z);   // she crouches
      t.step(2.5); });
    t.expect(e.alive, `${type} alive`).toBe(false);
    t.expect(heard[type].some((n) => n !== 'wetStep' && n !== 'bodyFall'), `${type}: a death cry among ${JSON.stringify(heard[type])}`).toBe(true);
    t.expect(heard[type].includes('bodyFall'), `${type}: the body hitting the floor among ${JSON.stringify(heard[type])}`).toBe(true);
  }
  t.info('heard', heard);
});

// A bullet in a wall leaves a mark or at least makes a sound where it lands.
scenario('shooter-bullets-land-somewhere', (t) => {
  const g = armed(t, 911);
  t.place(-1.2, -12, Math.PI / 2); t.step(1);
  const count = () => { let n = 0; g.scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isSprite) n++; }); return n; };
  const before = count();
  const sounds = soundsDuring(g, () => { g.weapons.fire(); t.step(1.2); });
  t.info('left', { things: count() - before, sounds });
  t.expect(count() > before || sounds.length > 0, 'a mark on the wall or an impact sound').toBe(true);
});

// The E prompt does not lie over the middle of the raised phone, where the radar is.
scenario('shooter-prompt-clear-of-the-radar', async (t) => {
  const g = armed(t, 912);
  const it = g.world.interactables.find((i) => i.item === 'pills'), s = t.standNear(it);
  t.place(s.x, s.z, s.yaw);
  t.step(0.5);
  g.phone.raise(); t.step(1);
  await new Promise((r) => setTimeout(r, 600));   // the prompt fades on the wall clock
  const el = document.getElementById('interactPrompt'), css = getComputedStyle(el), r = el.getBoundingClientRect();
  const c = new g.THREE.Vector3();
  g.camera.updateMatrixWorld(true);
  const box = new g.THREE.Box3().setFromObject(g.phone.screen);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    c.set(x, y, z).project(g.camera);
    const px = (c.x + 1) / 2 * innerWidth, py = (1 - c.y) / 2 * innerHeight;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  const shown = css.display !== 'none' && css.visibility !== 'hidden' && +css.opacity > 0.1;
  const over = r.left < x1 && r.right > x0 && r.top < y1 && r.bottom > y0;
  t.info('prompt', { text: el.innerText, cls: el.className, shown, over });
  t.expect(shown && over, 'the prompt covers the phone screen').toBe(false);
});

// Pellets spread: a blast does less from across the hall than from close by, and
// does not stop dead at some distance.
scenario('shooter-shotgun-falls-off', (t) => {
  const g = armed(t, 913, 'shotgun'), hits = {};
  t.place(0, 0, 0);
  for (const d of [2, 12, 17]) {
    t.clearEnemies();
    const e = still(t, 'shambler', 0, -d);
    t.step(1);
    let n = 0;
    e.takeDamage = () => { n++; };
    for (let i = 0; i < 20; i++) {
      g.state.ammo.shotgun = 5; g.weapons.cd = g.weapons.reloadT = 0;
      shootAt(g, e.pos.x, 1.3, e.pos.z);
    }
    hits[d] = n / 20;
  }
  t.info('pelletsOf8', hits);
  t.expect(hits[12], 'pellets of 8 that land at 12 m').toBeLessThan(hits[2]);
  t.expect(hits[17], 'pellets of 8 that land at 17 m').toBeGreaterThan(0);
});

// She comes out of the parlor wardrobe, so its doors are open once she is out.
scenario('shooter-wardrobe-opens', (t) => {
  const g = armed(t, 914), wd = g.world.parlorWardrobe, doors = [];
  wd.traverse((o) => { if (/^door_(left|right)$/.test(o.name)) doors.push(o); });
  t.expect(doors.length, 'doors on the parlor wardrobe').toBe(2);
  const shut = doors.map((d) => d.rotation.y);
  const e = t.spawn('screamer', wd.position.x, wd.position.z);
  e.hideIn(wd);
  t.place(e.doorstep.x + Math.sin(wd.rotation.y) * 1.6, e.doorstep.z + Math.cos(wd.rotation.y) * 1.6);
  t.step(0.5);
  t.expect(e.group.visible, 'she is out').toBe(true);
  const swung = Math.max(...doors.map((d, i) => Math.abs(d.rotation.y - shut[i])));
  t.expect(swung, 'radians the widest door has swung').toBeGreaterThan(0.5);
});

// The page asks for nothing that is not there: a browser fetches /favicon.ico by itself
// unless the page names an icon.
scenario('shooter-page-has-an-icon', async (t) => {
  const named = document.querySelector('link[rel~="icon"]');
  t.expect(!!named || (await fetch('/favicon.ico')).ok, 'an icon the browser can load').toBe(true);
});

// The figure that stands in the hall for a moment is a stalker, and a stalker
// that is shot vanishes: it must not stand there taking bullets.
scenario('shooter-figure-vanishes-when-shot', (t) => {
  const g = armed(t, 915), f = g.enemies.director.figure(0, -12);
  t.step(0.8);
  g.state.ammo.pistol = 9;
  t.expect(f.opacity, 'how solid it stands there').toBeGreaterThan(0.7);
  shootAt(g, f.pos.x, 1.3, f.pos.z);
  t.expect(g.state.ammo.pistol, 'rounds left after the shot').toBe(8);
  t.step(0.6);
  t.expect(f.opacity, 'how solid it still is 0.6 s after it was shot').toBeLessThan(0.4);
});
