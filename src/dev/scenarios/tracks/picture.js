// dev/scenarios/tracks/picture.js - scenarios for the picture: frame time, the flashlight, the image.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// Most of these read the pixels the game drew. The light shaders they check are
// only patched on a GPU, so on the software renderer they say so and stop.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';

const W = 320, H = 180;

// the house with everything in it, nobody else about, or null on the software renderer
async function litHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  if (g.postfx.image.software) { t.info('note', 'software renderer: stock light shaders, nothing to check'); return null; }
  await g.loaded;
  await loading.ready;
  await g.world.dressing.ready;
  t.step(0.5);
  return g;
}

// draw a frame now and read it back: { at(x, y) -> [r, g, b], luma(x, y) } in a W by H picture
function picture(g, camera) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0, camera ? { camera } : {});
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);   // same task: the canvas still holds the frame
  const px = ctx.getImageData(0, 0, W, H).data;
  const at = (x, y) => { const o = 4 * (y * W + x); return [px[o], px[o + 1], px[o + 2]]; };
  return { at, luma: (x, y) => { const [r, gr, b] = at(x, y); return 0.2126 * r + 0.7152 * gr + 0.0722 * b; } };
}

// the middle of the picture: its mean, the share of it burnt out to white, and
// its grain (the mean difference between a pixel and its neighbours)
function middle(p, half = 34) {
  let sum = 0, white = 0, grain = 0, n = 0;
  for (let y = H / 2 - half; y < H / 2 + half; y++) for (let x = W / 2 - half; x < W / 2 + half; x++) {
    if (Math.hypot(x - W / 2, y - H / 2) > half) continue;
    const l = p.luma(x, y);
    sum += l; n++;
    if (Math.min(...p.at(x, y)) > 235) white++;
    grain += (Math.abs(l - p.luma(x + 1, y)) + Math.abs(l - p.luma(x, y + 1))) / 2;
  }
  return { mean: sum / n, white: 100 * white / n, grain: grain / n };
}
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(2)]));

// B102: a pale surface about a meter from the flashlight is a lit surface with
// its texture, not a white disc.
scenario('picture-close-wall', async (t) => {
  const g = await litHouse(t, 21);
  if (!g) return;
  const north = 0, east = -Math.PI / 2;
  const walls = {
    'bath tile, north wall': [8.6, -14.8, north, 0],
    'bath tile, high gloss': [9.8, -11.2, east, -0.3],
    'nursery wall': [0, -35.8, north, 0],
    'nursery wall, a step back': [3.3, -33, east, 0],
  };
  for (const [name, [x, z, yaw, pitch]] of Object.entries(walls)) {
    t.place(x, z, yaw);
    g.camera.rotation.x = pitch;
    g.state.battery = 100;
    g.state.flashlightOn = false;
    t.step(1);
    const dark = middle(picture(g));
    g.state.flashlightOn = true;
    t.step(1);
    const lit = middle(picture(g));
    t.info(name, round(lit));
    t.expect(lit.mean, `${name}: how bright the beam makes it`).toBeGreaterThan(dark.mean + 40);
    t.expect(lit.mean, `${name}: mean of the lit patch`).toBeLessThan(190);
    t.expect(lit.white, `${name}: percent of the patch burnt out`).toBeLessThan(0.05);
    t.expect(lit.grain, `${name}: texture left in the patch`).toBeGreaterThan(1.2);
  }
});

// The other half of B102: the beam still carries. A pale card is held up down
// the long hall and must be clearly brighter with the flashlight on.
scenario('picture-beam-reach', async (t) => {
  const g = await litHouse(t, 22);
  if (!g) return;
  const { THREE } = g;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 0.9 }));
  g.scene.add(card);
  const gain = {};
  for (const d of [1, 5, 12, 20]) {
    t.place(0, -1.2, 0);
    card.position.set(0, 1.7, -1.2 - d);
    card.scale.setScalar(Math.min(1, d / 3));
    const seen = [false, true].map((on) => {
      g.state.battery = 100; g.state.flashlightOn = on;
      t.step(1);
      return middle(picture(g), 4).mean;
    });
    gain[d + ' m'] = +(seen[1] - seen[0]).toFixed(1);
  }
  g.scene.remove(card);
  t.info('luma the beam adds to a grey card', gain);
  t.expect(gain['5 m'], 'the beam at 5 m').toBeGreaterThan(60);
  t.expect(gain['12 m'], 'the beam at 12 m').toBeGreaterThan(35);
  t.expect(gain['20 m'], 'the beam at 20 m').toBeGreaterThan(8);
  t.expect(gain['1 m'], 'a card at arm\'s length against one at 5 m').toBeLessThan(gain['5 m'] * 1.25);
});

// what the lamp of `room` adds to the floor strip [x0, x1, z0, z1] seen from above
function lampOn(g, t, handle, [x0, x1, z0, z1]) {
  const { THREE } = g;
  const cam = new THREE.OrthographicCamera((x0 - x1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, (z0 - z1) / 2, 0.01, 6);
  cam.position.set((x0 + x1) / 2, 1.5, (z0 + z1) / 2);
  cam.up.set(0, 0, -1);
  cam.lookAt(cam.position.x, 0, cam.position.z);
  cam.updateMatrixWorld();
  const read = (strength) => {
    handle.setStrength(strength);
    t.step(1);
    const p = picture(g, cam), out = [];
    for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) out.push(p.luma(x, y));
    return out;
  };
  const off = read(0), on = read(400);
  handle.setStrength(0);
  let most = 0, sum = 0;
  off.forEach((v, i) => { most = Math.max(most, on[i] - v); sum += on[i] - v; });
  return { most: +most.toFixed(1), mean: +(sum / off.length).toFixed(1) };
}

// B108: a lamp lights nothing on the far side of a wall, and still shines out
// through a doorway that stands open.
scenario('picture-lamps-stay-in-their-rooms', async (t) => {
  const g = await litHouse(t, 23);
  if (!g) return;
  const { world } = g, rig = world.rig;
  g.state.flashlightOn = false;
  world._light.storm.wait = 1e9;
  const door = (id) => world.doors.find((d) => d.id === id);
  // one bare lamp in the kitchen, its strength ours to set, every other lamp out
  for (const f of rig.fixtures) f.handle.setOn(false);
  const lamp = rig.addFixture({ room: 'kitchen', kind: 'bulb', pos: [-8, 2.2, -12], color: 0xffffff, strength: 0, range: 12, priority: 1e6 });
  t.place(-6, -12, 0);
  door('kitchen').closed = true;
  t.step(2);

  const hall = [-1.8, -0.2, -16, -10];           // the hall floor, behind the kitchen's east wall
  const master = [-13, -9.2, -19, -17.2];        // the bedroom floor, behind its north wall, clear of the door
  const dining = [-9, -7, -9.5, -7.5];           // the dining room floor in front of the kitchen door
  t.expect(lampOn(g, t, lamp, [-9, -7, -14, -12]).mean, 'the lamp on its own floor').toBeGreaterThan(60);
  for (const [name, strip] of Object.entries({ hall, master, dining })) {
    const seen = lampOn(g, t, lamp, strip);
    t.info(`${name}, doors shut`, seen);
    t.expect(seen.most, `kitchen lamp on the ${name} floor with the doors shut`).toBeLessThan(1.5);
  }
  world.openDoor(door('kitchen'));
  t.step(2);
  const open = lampOn(g, t, lamp, dining);
  t.info('dining, kitchen door open', open);
  t.expect(open.mean, 'kitchen lamp on the dining room floor through the open door').toBeGreaterThan(15);
  // a door on the swing lets light past its free edge only: the leaf still hides the rest
  const leaf = door('kitchen'), across = [-9.5, -6.5, -9.2, -8.7], half = [];
  leaf.angle = 0.3;
  const hold = world.update;
  world.update = function (dt, ctx) { leaf.angle = 0.3; hold.call(this, dt, ctx); leaf.angle = 0.3; };
  for (const [x0, x1] of [[across[0], -8], [-8, across[1]]]) half.push(lampOn(g, t, lamp, [x0, x1, across[2], across[3]]).mean);
  world.update = hold;
  t.info('dining, door a third open: west and east half of the doorway', half);
  const { doorHang } = await import('../../../world/layout.js');
  const [shut, free] = doorHang('kitchen').hinge === 'lo' ? half : [half[1], half[0]];
  t.expect(free, 'light past the free edge of a door on the swing').toBeGreaterThan(2);
  t.expect(shut, 'light through its leaf').toBeLessThan(free * 0.25);
  t.step(2);
  // beside the doorway the wall still stops it
  const beside = lampOn(g, t, lamp, [-13, -11, -9.5, -8.6]);
  t.info('dining, beside the open door', beside);
  t.expect(beside.most, 'kitchen lamp on the dining room floor beside the doorway').toBeLessThan(1.5);
});

const census = (g) => {
  const n = { point: 0, spot: 0, other: 0 };
  g.scene.traverseVisible((o) => { if (o.isLight) n[o.isPointLight ? 'point' : o.isSpotLight ? 'spot' : 'other']++; });
  return `${n.point} point, ${n.spot} spot, ${n.other} other, ${g.renderer.info.programs.length} programs`;
};

// Lightning: the sky and the room flash on the same frames, and a strike adds no
// light and builds no shader.
scenario('picture-lightning', async (t) => {
  const g = t.start({ seed: 24, god: true });
  t.freezeNight();
  t.clearEnemies();
  await g.loaded;
  if (g.world.dressing.ready) await g.world.dressing.ready;
  const { world, postfx } = g, rig = world.rig;
  world._light.storm.wait = 1e9;
  t.place(-9, -3, Math.PI / 2);          // the dining room, facing its windows
  t.step(1);
  postfx.warm();
  postfx.render(0);
  const base = census(g), rest = rig.hemi.intensity;
  t.info('lights', base);
  const sky = world.exterior && world.exterior.materials.sky.uniforms.flash;
  t.expect(sky, 'the sky has a flash').toBeTruthy();
  if (!sky) return;
  for (const strength of [undefined, 0.22, 1]) {
    world.lightning(strength);
    const room = [], out = [];
    for (let i = 0; i < 80; i++) {
      t.step(1 / 60);
      room.push(rig.hemi.intensity - rest);
      out.push(sky.value);
      if (i % 4 === 0) { postfx.render(0); t.expect(census(g), `lights and programs ${i} frames into a strike`).toBe(base); }
    }
    const top = Math.max(...room);
    t.expect(top, 'the room flashes').toBeGreaterThan(0.3);
    t.expect(Math.max(...out), 'the sky flashes').toBeGreaterThan(0.9);
    const apart = Math.max(...room.map((v, i) => Math.abs(v / top - out[i])));
    t.expect(apart, 'the most the two are apart on any frame').toBeLessThan(0.06);
    // two flashes: up, down, up again
    const dip = Math.min(...out.slice(4, 14));
    t.expect(dip, 'dark between the two flashes').toBeLessThan(0.5);
    t.expect(Math.max(...out.slice(10, 20)), 'the second flash').toBeGreaterThan(dip + 0.2);
    t.expect(out[79], 'the sky afterwards').toBe(0);
    t.expect(room[79], 'the room afterwards').toBeCloseTo(0, 1e-6);
  }
});

// B118: a creature that moves under a lamp with a shadow gets a new shadow every
// frame; with nobody near, the map is left alone most of the time.
scenario('picture-creature-shadow', async (t) => {
  const g = await litHouse(t, 25);
  if (!g) return;
  const { world } = g;
  g.state.flashlightOn = false;
  t.place(-8, -1.8, 0);
  t.step(2);
  const lamp = world.rig.spots.find((s) => s.owner && s.owner.def.room === 'dining' && s.owner.def.kind === 'chandelier');
  if (!t.expect(lamp, 'the dining room chandelier has a shadow slot').toBeTruthy()) return;
  const redraws = () => { let n = 0; for (let i = 0; i < 30; i++) { t.step(1 / 60); if (lamp.light.shadow.needsUpdate) n++; g.postfx.render(0); } return n; };
  const alone = redraws();
  const e = t.spawn('shambler', -5, -4);
  e.behave = function (dt) { this.pos.x += dt * 0.5; this.group.visible = true; };
  t.step(0.1);
  const walked = redraws();
  t.info('shadow maps drawn in 30 frames', { alone, walked });
  t.expect(walked, 'redraws with a creature under the lamp').toBe(30);
  t.clearEnemies();
  // one in the kitchen, behind the wall and outside the beam, does not cost a redraw
  const far = t.spawn('shambler', -12.5, -15);
  far.behave = function () { this.group.visible = true; };
  t.step(0.5);
  const away = redraws();
  t.info('with a creature outside the beam', away);
  t.expect(away, 'redraws with a creature outside the beam').toBeLessThan(16);
  t.expect(alone, 'redraws with nobody there').toBeLessThan(16);
});

// what each creature's own code would do to be seen: the hunters that fade in
// and the two ghosts start out invisible
function show(e) {
  e.behave = function () {
    this.group.visible = true;
    if (this.mat) this.mat.opacity = 1;
    if (this.type === 'peal' || this.type === 'sickle') this.parts.core.material.opacity = 0.17;
  };
}
// the draws one frame takes, shadow maps and all
function draws(g) {
  const { info } = g.renderer;
  info.autoReset = false; info.reset();
  g.postfx.render(0);
  info.autoReset = true;
  return info.render.calls;
}

// B109: nothing is built or uploaded the first time it is seen. Raising the
// phone, looking all round every room, drawing each weapon and meeting each
// creature must find every shader, texture and mesh already on the GPU, from the
// loading screen alone (main.js hands rig.prewarm the postfx.stage). Counts,
// not milliseconds: a shared GPU cannot fail it. The times are in the info.
scenario('picture-nothing-built-late', async (t) => {
  const g = await litHouse(t, 26);
  if (!g) return;
  const { world, postfx, renderer, weapons } = g, { memory } = renderer.info;
  g.state.flashlightOn = true;
  world._light.storm.wait = 1e9;
  t.step(1);
  postfx.render(0);
  const count = () => ({ programs: renderer.info.programs.length, textures: memory.textures, meshes: memory.geometries });
  const gl = renderer.getContext(), px = new Uint8Array(4);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // the warm up itself is over
  let was = count(), worst = { ms: 0 };
  const look = (what, frames = 3) => {
    for (let i = 0; i < frames; i++) {
      const t0 = performance.now();
      t.step(1 / 60);
      postfx.render(1 / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const ms = performance.now() - t0;
      if (ms > worst.ms) worst = { what, ms: +ms.toFixed(1) };
    }
    const now = count();
    for (const k in now) t.expect(now[k] - was[k], `${k} made late: ${what}`).toBe(0);
    was = now;
  };
  g.phone.raise();
  look('the first phone raise', 10);
  g.phone.lower();
  t.step(1);
  for (const name of ['stair', ...Object.keys(world.rooms).filter((n) => n !== 'stair')]) {
    const p = name === 'stair' ? { x: 7.9, z: 3.5 } : t.freeSpotIn(name);
    for (let k = 0; k < 4; k++) { t.place(p.x, p.z, k * Math.PI / 2); look(`the ${name}, turned ${k * 90} degrees`); }
  }
  t.place(0, -4, 0);
  for (const w of ['pistol', 'shotgun', 'melee']) {
    g.state.giveWeapon(w);
    weapons.select(w);
    t.step(0.8);   // the old one goes down, the new one comes up
    t.expect(weapons.models[w === 'melee' ? 'axe' : w].visible, `the ${w} is in hand`).toBe(true);
    look('the ' + w);
  }
  for (const type of ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle']) {
    const without = draws(g);
    show(t.spawn(type, 0, -7));
    look('the first ' + type, 6);
    t.expect(draws(g), `draws with the ${type} in view`).toBeGreaterThan(without);
    t.clearEnemies();
  }
  t.info('longest frame', worst);
});
