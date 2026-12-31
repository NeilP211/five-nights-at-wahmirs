// dev/scenarios/tracks/bash-visual.js - scenarios for things the visual inspector measured.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// Each of these fails on the build the inspector looked at, and says what it
// measured. The two that read pixels need the GPU: on the software renderer
// they say so and stop.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';

const W = 320, H = 180;

// the house with everything in it and nobody else about
async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await g.loaded;
  await loading.ready;
  await g.world.dressing.ready;
  t.step(0.5);
  return g;
}

// draw a frame now and read it back, W by H: { at(x, y) -> [r, g, b], luma(x, y) }
function picture(g) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0, {});
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);   // same task: the canvas still holds the frame
  const px = ctx.getImageData(0, 0, W, H).data;
  const at = (x, y) => { const o = 4 * (y * W + x); return [px[o], px[o + 1], px[o + 2]]; };
  return { at, luma: (x, y) => { const [r, gr, b] = at(x, y); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; } };
}

// percent of the whole picture burnt out to white, and the mean of a disc in its middle
function burnt(p) {
  let white = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.min(...p.at(x, y)) > 235) white++;
  return 100 * white / (W * H);
}
function middle(p, half = 16) {
  let sum = 0, n = 0;
  for (let y = H / 2 - half; y < H / 2 + half; y++) for (let x = W / 2 - half; x < W / 2 + half; x++) { sum += p.luma(x, y); n++; }
  return sum / n;
}

// how much light a material gives off whatever shines on it, 0 to about 1: an
// unlit material shows its whole color, a lit one only what it emits
function ownLight(m) {
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  if (m.isMeshBasicMaterial) return Math.max(lum(m.color), 0.3) * (m.opacity == null ? 1 : m.opacity);
  return m.emissive ? lum(m.emissive) * (m.emissiveIntensity == null ? 1 : m.emissiveIntensity) : 0;
}

// The pool under a creature that dies is drawn with an unlit material and the
// spatter under one that is hit has a red emissive of 2.1, so both glow neon red
// in a dark hall with the flashlight off (seen in every death, lit or not).
scenario('visual-blood-takes-the-light', async (t) => {
  const g = await dressedHouse(t, 31);
  g.state.flashlightOn = false;
  t.place(0, -21.4, 0);
  g.camera.rotation.x = -0.72;        // the floor 2 m ahead, at the dark end of the hall
  t.step(1);
  const gpu = !g.postfx.image.software;
  const before = gpu ? middle(picture(g)) : 0;
  const e = t.spawn('shambler', 0, -23.4);
  e.sleepT = 99;
  e.takeDamage(1, g.weapons._ctx());        // a spatter
  e.takeDamage(99999, g.weapons._ctx());    // the pool
  t.step(0.3);
  const gore = g.world._gore;
  const pools = gore.pools.map((m) => ownLight(m.material)), spatters = gore.spatters.map((m) => ownLight(m.material));
  t.info('own light', { pools: Math.max(...pools), spatters: Math.max(...spatters) });
  t.expect(gore.pools.length, 'pools on the floor after a death').toBeGreaterThan(0);
  t.expect(Math.max(...pools), 'light the death pool gives off by itself (0 is none)').toBeLessThan(0.15);
  t.expect(Math.max(...spatters), 'light the spatter gives off by itself (0 is none)').toBeLessThan(0.15);
  if (!gpu) { t.info('note', 'software renderer: the pixels were not read'); return; }
  e.group.visible = false;            // the floor under it, not the body
  const after = middle(picture(g));
  t.info('floor in the dark, before and with blood on it', { before: +before.toFixed(1), after: +after.toFixed(1) });
  t.expect(after, 'brightness of the bloodied floor with the light off (the bare floor was ' + before.toFixed(1) + ')').toBeLessThan(before + 20);
});

// The glass over the master bedroom dresser (where the study key lies, and the
// first thing in view when Night 4 begins) burns out to a white slab with a
// green halo when seen at an angle, with the flashlight on or off.
scenario('visual-master-mirror', async (t) => {
  const g = await dressedHouse(t, 32);
  if (g.postfx.image.software) { t.info('note', 'software renderer: the pixels were not read'); return; }
  const glass = g.world.dressing.rooms.master.records.find((r) => r.item.kit === 'mirror');
  t.expect(!!glass, 'the master bedroom has its mirror').toBe(true);
  if (!glass) return;
  const views = {
    'from the bed side': [-9.2, -19.8, Math.PI * 0.72],
    'where Night 4 begins': [-7.25, -21.5, Math.PI],
  };
  const v = new g.THREE.Vector3();
  for (const [name, [x, z, yaw]] of Object.entries(views)) {
    for (const light of [false, true]) {
      t.place(x, z, yaw);
      g.state.battery = 100;
      g.state.flashlightOn = light;
      t.step(1);
      const p = picture(g);
      g.camera.updateMatrixWorld();
      // points over the pane, inside its frame: how many of them are white?
      let white = 0, n = 0;
      for (let i = 0; i < 7; i++) for (let k = 0; k < 9; k++) {
        v.set(glass.x - 0.21 + 0.07 * i, glass.y + 0.2 + 0.06 * k, glass.z).project(g.camera);
        const px = Math.round((v.x + 1) / 2 * W), py = Math.round((1 - v.y) / 2 * H);
        if (v.z > 1 || px < 0 || px >= W || py < 0 || py >= H) continue;
        n++;
        if (Math.min(...p.at(px, py)) > 235) white++;
      }
      const share = n ? 100 * white / n : 0;
      t.info(`${name}, light ${light ? 'on' : 'off'}`, { 'percent of the pane white': +share.toFixed(0), 'percent of the picture white': +burnt(p).toFixed(2) });
      t.expect(n, `${name}: points of the pane in the picture`).toBeGreaterThan(20);
      t.expect(share, `${name}, flashlight ${light ? 'on' : 'off'}: percent of the mirror's pane burnt out to white`).toBeLessThan(20);
    }
  }
});

// The dining room seen from its two doors with the flashlight off: the chandelier
// showed in the parquet as a hard white ball that read as a lit thing lying on the
// floor. Nothing in the lower part of the picture (floor, rug, chair legs) is a
// lamp, so nothing there may be burnt out.
scenario('visual-dining-floor-sheen', async (t) => {
  const g = await dressedHouse(t, 34), w = g.world;
  if (g.postfx.image.software) { t.info('note', 'software renderer: the pixels were not read'); return; }
  for (const d of w.doors) { if (d.sealed) continue; d.locked = false; d.lockedBy = null; w.openDoor(d); }
  t.step(1.5);
  const views = { 'from the hall door': [-2.7, -5.25, Math.PI / 2], 'from the kitchen door': [-8, -11.4, Math.PI] };
  for (const [name, [x, z, yaw]] of Object.entries(views)) {
    t.place(x, z, yaw);
    g.state.flashlightOn = false;
    g.camera.rotation.x = -0.25;
    t.step(0.5);
    const p = picture(g);
    let most = 0, white = 0;
    for (let y = Math.round(H * 0.6); y < H; y++) for (let x = 0; x < W; x++) {
      const low = Math.min(...p.at(x, y));
      most = Math.max(most, low);
      if (low > 235) white++;
    }
    t.info(name, { 'brightest point of the floor (255 is white)': most, 'white points': white });
    t.expect(most, `${name}: the brightest point of the floor (255 is burnt out)`).toBeLessThan(215);
  }
});

// Everything that is a model of its own stands on something: the floor, a
// table top, a shelf. Rays go down from just above its lowest level; it floats
// if nothing is within 2 cm under any of them, and it is sunk if its lowest
// point is more than 3 cm under the floor.
scenario('visual-nothing-floats', async (t) => {
  const g = await dressedHouse(t, 33), w = g.world, T = g.THREE;
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0), p = new T.Vector3();
  ray.camera = g.camera;
  w.group.updateMatrixWorld(true);
  const inside = (o, root) => { for (let n = o; n; n = n.parent) if (n === root) return true; return false; };
  const floating = [], sunk = [];
  let checked = 0;
  for (const [room, R] of Object.entries(w.dressing.rooms)) {
    for (const r of R.records) {
      const on = r.item.on || 'floor';
      if (!r.object || on === 'wall' || on === 'ceiling' || r.kind === 'pickup') continue;
      checked++;
      const b = new T.Box3().setFromObject(r.object), what = `${room} ${r.item.id || r.item.model} at ${r.x.toFixed(2)}, ${r.z.toFixed(2)}`;
      if (b.min.y < w.floorY(r.x, r.z) - 0.03) { sunk.push(`${what}: ${(-100 * (b.min.y - w.floorY(r.x, r.z))).toFixed(1)} cm into the floor`); continue; }
      let gap = Infinity;
      for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) {
        p.set(b.min.x + (b.max.x - b.min.x) * (0.1 + 0.2 * i), b.min.y + 0.02, b.min.z + (b.max.z - b.min.z) * (0.1 + 0.2 * k));
        ray.set(p, down); ray.far = 1.5;
        const hit = ray.intersectObject(w.group, true).find((h) => !inside(h.object, r.group) && !(h.object.material && h.object.material.transparent));
        if (hit) gap = Math.min(gap, hit.distance - 0.02);
      }
      if (gap > 0.02) floating.push(`${what}: ${gap === Infinity ? 'nothing under it' : (100 * gap).toFixed(1) + ' cm above what is under it'}`);
    }
  }
  t.info('checked', checked); t.info('floating', floating); t.info('sunk', sunk);
  t.expect(checked, 'models checked').toBeGreaterThan(150);
  for (const f of floating) t.fail('floats: ' + f);
  for (const s of sunk) t.fail('sunk: ' + s);
});

// The page names no icon, so every load asks for /favicon.ico, gets a 404 and
// leaves an error in the console before the title is up.
scenario('visual-page-icon', (t) => {
  t.expect(!!document.querySelector('link[rel~="icon"]'), 'index.html names an icon (else the browser asks for /favicon.ico and logs a 404)').toBe(true);
});
