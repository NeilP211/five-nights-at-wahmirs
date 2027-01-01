// dev/scenarios/tracks/house.js - scenarios for the house track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

// ============================================================================
// SHELL: doors, the front door, the stairs, windows, the draw call budget
// ============================================================================
import { doorHang, windowSpecs, roomFaces, STAIR, WT } from '../../../world/layout.js';

const DT = 1 / 60;

// the house with nobody in it and the night stopped
function quietHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

// record every hud message
function messages(g) {
  const seen = [], original = g.hud.message;
  g.hud.message = function (text, ...rest) { seen.push(String(text)); return original.call(this, text, ...rest); };
  return seen;
}

// where a leaf's free edge is right now, from the mesh it is drawn as
function leafTip(g, leaf) {
  const mesh = leaf.meshes[0];
  mesh.updateMatrix();
  return new g.THREE.Vector3(1.4, 1, 0).applyMatrix4(mesh.matrix);
}

// stand `d` meters out from the middle of a doorway on side +1 or -1, facing it
function faceDoor(t, door, side, d = 1.0) {
  const x = door.isH ? door.c : door.fixed + side * d, z = door.isH ? door.fixed + side * d : door.c;
  const tx = door.isH ? door.c : door.fixed, tz = door.isH ? door.fixed : door.c;
  t.place(x, z, Math.atan2(x - tx, z - tz));
  t.step(4 * DT, DT);
}

scenario('house-doors-open-and-close', (t) => {
  const g = quietHouse(t, 301), { world, player } = g;
  g.state.items.studyKey = true;   // the study door is unlocked by its key on the first E
  // only the doors may answer E here: the prompt has to pick the door from both sides
  world.interactables = world.interactables.filter((i) => i.door);
  world.hidingSpots.length = 0;
  const swinging = world.doors.filter((d) => !d.isGate && !d.sealed);
  t.expect(swinging.length, 'panel doors that open').toBe(7);
  let presses = 0;
  for (const door of swinging) {
    const hang = doorHang(door.id), mx = door.isH ? door.c : door.fixed, mz = door.isH ? door.fixed : door.c;
    const across = () => (door.isH ? world.los(mx, mz - 1, mx, mz + 1) : world.los(mx - 1, mz, mx + 1, mz));
    const blocked = () => { const p = world.collide(mx, mz, 0.3); return Math.hypot(p.x - mx, p.z - mz) > 0.05; };
    for (const side of [1, -1]) {
      const from = `${door.id} from side ${side}`;
      faceDoor(t, door, side);
      if (!t.expect(player.nearInteract && player.nearInteract.door === door, `${from}: E is offered the door`).toBe(true)) continue;
      t.expect(door.closed && blocked() && !across(), `${from}: shut, it blocks the way and the view`).toBe(true);

      t.pressKey('KeyE'); presses++;
      t.expect(door.closed, `${from}: closed after E`).toBe(false);
      t.expect(blocked(), `${from}: the collider is gone the moment it opens`).toBe(false);
      t.expect(across(), `${from}: open, you can see through`).toBe(true);
      t.step(1.2);
      t.expect(door.angle, `${from}: swung fully open`).toBeCloseTo(1, 0.01);
      const tip = leafTip(g, door.leaves[0]);
      t.expect(world.roomAt(tip.x, tip.z), `${from}: the leaf stands in its own room`).toBe(hang.into);
      t.expect(Math.abs(door.isH ? tip.z - door.fixed : tip.x - door.fixed), `${from}: the leaf clears the doorway`).toBeGreaterThan(1.2);

      t.expect(player.nearInteract && player.nearInteract.door === door, `${from}: E is offered the open door`).toBe(true);
      t.pressKey('KeyE'); presses++;
      t.expect(door.closed, `${from}: closed after a second E`).toBe(true);
      t.expect(blocked() && !across(), `${from}: the collider is back at once`).toBe(true);
      t.step(1.2);
      t.expect(door.angle, `${from}: swung shut`).toBeCloseTo(0, 0.01);
      const shut = leafTip(g, door.leaves[0]);
      t.expect(Math.abs(door.isH ? shut.z - door.fixed : shut.x - door.fixed), `${from}: the shut leaf lies in the wall`).toBeLessThan(0.05);
    }
  }
  t.info('doors', swinging.length); t.info('presses', presses);
});

scenario('house-locked-doors-stay-shut', (t) => {
  const g = quietHouse(t, 302), { world, player } = g, said = messages(g);
  world.interactables = world.interactables.filter((i) => i.door);

  // the front door: chained, says so, never opens
  const front = world.interactables.find((i) => i.id === 'front');
  t.expect(!!front, 'the front door answers E').toBe(true);
  t.place(0, front.pos.z - 1.3, Math.PI);
  t.step(4 * DT, DT);
  t.expect(player.nearInteract === front, 'facing the front door, E is offered it').toBe(true);
  t.pressKey('KeyE');
  t.expect(/chain/i.test(said[said.length - 1] || ''), `the front door says it is chained (said: "${said[said.length - 1]}")`).toBe(true);
  t.expect(front.door.closed && front.door.locked, 'the front door stays shut').toBe(true);
  const at = g.camera.position;
  t.expect(world.los(at.x, at.z, 0, front.pos.z + 2), 'no seeing out through the front door').toBe(false);

  // the study without its key, the nursery, the gate before its night
  for (const [id, word] of [['study', /key/i], ['nursery', /nail|board/i], ['gate', /chain|key/i]]) {
    const it = world.interactables.find((i) => i.id === id), door = it.door;
    const side = id === 'study' ? -1 : id === 'nursery' ? 1 : -1;   // the side the player can reach
    faceDoor(t, door, side, id === 'gate' ? 1.4 : 1.0);
    if (!t.expect(player.nearInteract === it, `${id}: E is offered it`).toBe(true)) continue;
    const n = said.length;
    t.pressKey('KeyE');
    t.step(0.5);
    t.expect(said.length > n && word.test(said[said.length - 1]), `${id}: says why it will not open (said: "${said[said.length - 1]}")`).toBe(true);
    t.expect(door.closed && door.angle === 0, `${id}: still shut`).toBe(true);
    const mx = door.isH ? door.c : door.fixed, mz = door.isH ? door.fixed : door.c;
    const p = world.collide(mx, mz, 0.3);
    t.expect(Math.hypot(p.x - mx, p.z - mz) > 0.05, `${id}: still solid`).toBe(true);
  }
});

scenario('house-stairs-go-down', (t) => {
  const g = quietHouse(t, 303), { world, player, camera, state } = g, said = messages(g);
  const { topX, steps, rise, mouth } = STAIR, zone = world.descentZone;
  state.night = 5; state.items.cellarKey = true;

  // standing anywhere on the top landing does not end the game, gate shut or open
  const gateIt = world.interactables.find((i) => i.type === 'gate'), gate = gateIt.door;
  faceDoor(t, gate, -1, 1.4);
  t.expect(player.nearInteract === gateIt, 'E is offered the gate').toBe(true);
  t.pressKey('KeyE');
  t.expect(gate.locked, 'the gate unlocks on Night 5 with the cellar key').toBe(false);
  t.step(1.5);
  t.expect(gate.angle, 'the gate stands open').toBeCloseTo(1, 0.01);
  t.expect(gate.chain.every((m) => !m.visible), 'its chain is off').toBe(true);
  for (const z of [1.6, 3.5, 5.4]) {
    t.place(7.9, z, -Math.PI / 2);
    t.step(0.3);
    t.expect(state.won, `standing on the landing at z ${z} does not end the game`).toBe(false);
    t.expect(camera.position.y, `eye height on the landing at z ${z}`).toBeCloseTo(1.7, 0.02);
  }

  // walk east through the mouth and down
  t.place(7.9, mouth.c, -Math.PI / 2);
  player.locked = true;
  t.keyDown('KeyW');
  const levels = new Set();
  let last = camera.position.y, rose = 0, biggest = 0, frames = 0;
  while (!state.won && frames < 15 * 60) {
    t.step(DT, DT); frames++;
    const { x, z, y } = camera.position;
    if (x > topX + 0.3) levels.add(Math.round(-world.floorY(x, z) / rise));
    rose = Math.max(rose, y - last);
    biggest = Math.max(biggest, last - y);
    last = y;
  }
  t.keyUp('KeyW');
  const { x, z, y } = camera.position;
  t.expect(state.won, 'the walk down ends the game').toBe(true);
  t.expect(x >= zone.minX && x <= zone.maxX && z >= zone.minZ && z <= zone.maxZ, 'it ends in the descent zone').toBe(true);
  t.expect(levels.size, 'treads walked on the way down').toBeGreaterThan(steps - 4);
  t.expect(y, 'eye height at the bottom').toBeLessThan(1.7 - (steps - 4) * rise);
  t.expect(rose, 'the eyes never jump up on the way down').toBeLessThan(0.02);
  t.expect(biggest, 'the eyes never drop more than a few centimeters in one frame').toBeLessThan(0.06);
  t.expect(g.hud.cardKind(), 'the escape card is up').toBe('escape');
  t.info('seconds', +(frames * DT).toFixed(2)); t.info('treads', levels.size); t.info('eyeAtBottom', +y.toFixed(2));
  t.info('said', said.filter((s) => /gate/i.test(s)).length);
});

scenario('house-windows-are-solid', (t) => {
  const g = quietHouse(t, 304), { world } = g, specs = windowSpecs();
  t.expect(world.windows.length, 'windows listed on world.windows').toBe(specs.length);
  for (const w of world.windows) {
    const [fx, fz] = w.facing, inX = w.x - fx * 1.2, inZ = w.z - fz * 1.2, outX = w.x + fx * 1.2, outZ = w.z + fz * 1.2;
    t.expect(world.roomAt(inX, inZ), `${w.id}: its room is behind it`).toBe(w.room);
    t.expect(world.los(inX, inZ, outX, outZ), `${w.id}: no line of sight through the glass`).toBe(false);
    // pressed to the glass from where a player can stand (furniture may stand under the window)
    const from = world.nav.nearestFree(w.x - fx * (WT / 2 + 0.4), w.z - fz * (WT / 2 + 0.4), 0.34);
    const p = world.collide(from.x + fx * 0.3, from.z + fz * 0.3, 0.34);
    t.expect((p.x - w.x) * fx + (p.z - w.z) * fz, `${w.id}: a player pressed toward it stays indoors`).toBeLessThan(-(WT / 2 + 0.33));
    t.expect(world.firstHit(inX, inZ, outX, outZ) < 1, `${w.id}: a shot stops at it`).toBe(true);
    t.expect(world.nav.isFree(outX, outZ, 0.3), `${w.id}: nowhere to stand outside it`).toBe(false);
    t.expect(w.glass && w.glass.w > 0.4 && w.glass.h > 0.6, `${w.id}: has a glass rect for the moonlight`).toBe(true);
  }
  // every solid thing the shell adds is a plain box in world.colliders
  for (const f of world.builtIns) {
    const c = f.collider, mx = (c.minX + c.maxX) / 2, mz = (c.minZ + c.maxZ) / 2, p = world.collide(mx, mz, 0.3);
    t.expect(Math.hypot(p.x - mx, p.z - mz) > 0.1, `the ${f.kind} in the ${f.room} is solid`).toBe(true);
  }
  t.expect(world.nav.isFree(STAIR.topX + 1.5, STAIR.mouth.c - 1.5, 0.3), 'the stair room is solid beside the flight').toBe(false);
  t.info('windows', world.windows.length);
});

// The empty house: only what the shell built, the flashlight on. Counts every
// draw of a whole frame (the shadow pass and the post stack included).
scenario('house-draw-calls', (t) => {
  const g = quietHouse(t, 305), { world, renderer } = g;
  for (const o of world.group.children) if (!o.userData.shell && !o.isLight) o.visible = false;
  g.state.flashlightOn = true; g.state.battery = 100;
  const views = { foyer: [0, 6.8, 0], hall: [0, -1.5, 0], hallSouth: [0, -24, Math.PI], dining: [-4, -3, 1.9], parlor: [4, -8, -1.3], study: [6, -22, -Math.PI / 2], gate: [3.6, 3.5, -Math.PI / 2], stairs: [7.9, 3.5, -Math.PI / 2] };
  let worst = 0, tris = 0;
  for (const [name, [x, z, yaw]] of Object.entries(views)) {
    t.place(x, z, yaw);
    t.step(3 * DT, DT);
    renderer.info.autoReset = false;
    renderer.info.reset();
    g.postfx.render(DT);
    const calls = renderer.info.render.calls;
    tris = Math.max(tris, renderer.info.render.triangles);
    renderer.info.autoReset = true;
    t.info(name, calls);
    worst = Math.max(worst, calls);
  }
  t.info('mostTriangles', tris);
  t.expect(worst, 'draw calls in the worst view with nobody home (the shell alone was 73, the rest is furniture)').toBeLessThan(320);
});

// B79 and B82: a flat thing on a wall neither fights the wall for the same
// depth nor floats off it. Checked for every upright plane in the world.
scenario('house-flat-things-sit-on-walls', (t) => {
  const g = quietHouse(t, 306), { world } = g;
  let hung = 0;
  for (const o of world.group.children) {
    if (!o.isMesh || o.userData.shell || o.geometry.type !== 'PlaneGeometry' || Math.abs(o.rotation.x) > 1e-3) continue;
    const nx = Math.round(Math.sin(o.rotation.y)), nz = Math.round(Math.cos(o.rotation.y));
    const { x, y, z } = o.position, room = world.roomAt(x + nx * 0.3, z + nz * 0.3);
    if (!room) continue;
    const face = roomFaces(room).find((f) => f.normal[0] === nx && f.normal[1] === nz);
    const off = (x - face.a[0]) * nx + (z - face.a[1]) * nz, m = (x - face.a[0]) * nz - (z - face.a[1]) * nx;
    if (Math.abs(off) > 0.25 || face.openings.some((o2) => m > o2.from && m < o2.to && y > o2.bottom && y < o2.top)) continue;
    hung++;
    const where = `the plane at ${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)} in the ${room}`;
    t.expect(off, `${where}: proud of the wall, not in it`).toBeGreaterThan(0.003);
    t.expect(off, `${where}: against the wall, not floating`).toBeLessThan(0.031);
  }
  t.info('planesOnWalls', hung);
});

// ---------------------------------------------------------------- LIGHT track

// frames drawn since the call, so a change in what is lit has reached the renderer
async function drawn(g, n = 2) {
  const f = g.frame, t0 = performance.now();
  while (g.frame < f + n && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 16));
}

// the lights the renderer counts (a light under anything hidden does not), and
// the shader programs built so far
function lightCensus(g) {
  const n = { point: 0, spot: 0, other: 0 };
  const walk = (o) => {
    if (!o.visible) return;
    if (o.isPointLight) n.point++; else if (o.isSpotLight) n.spot++; else if (o.isLight) n.other++;
    for (const c of o.children) walk(c);
  };
  walk(g.scene);
  return `${n.point} point, ${n.spot} spot, ${n.other} other, ${g.renderer.info.programs.length} programs`;
}

// B65: the light count and the shader program count stay flat through 20
// flashlight toggles, a raised phone and a teleport tour of every room, so
// nothing recompiles (the freeze on the first flashlight-off, the hitches
// between rooms).
scenario('light-pool-flat', async (t) => {
  const g = t.start({ seed: 3, god: true });
  t.freezeNight();
  t.clearEnemies();
  // everything that changes the shaders on arrival: the environment map and,
  // when the asset loader exists, the models
  for (let t0 = performance.now(); !g.scene.environment && performance.now() - t0 < 20000;) await new Promise((r) => setTimeout(r, 50));
  const loading = await import('../../../loading.js').catch(() => null);
  const ready = loading && (loading.ready || (loading.loading && loading.loading.ready) || (loading.default && loading.default.ready));
  if (ready) await ready;
  t.step(2);
  g.postfx.warm();   // the game does this itself on a GPU; the software renderer of the test run waits to be asked
  await drawn(g, 3);

  const base = lightCensus(g);
  t.info('lights', base);
  const torch = g.player.flashlight;
  for (let i = 0; i < 20; i++) {
    g.state.battery = 100;
    g.player.toggleFlashlight();
    t.step(0.4);
    await drawn(g);
    t.expect(lightCensus(g), `lights and programs after flashlight toggle ${i + 1}`).toBe(base);
    t.expect(torch.visible, 'the flashlight is never hidden').toBe(true);
    if (g.state.flashlightOn) t.expect(torch.intensity, 'the flashlight, on').toBeGreaterThan(1);
    else t.expect(torch.intensity, 'the flashlight, off').toBeLessThan(0.1);
  }
  for (const name of Object.keys(g.world.rooms)) {
    const p = t.freeSpotIn(name);
    if (!t.expect(p, `a free spot in the ${name}`).toBeTruthy()) continue;
    t.place(p.x, p.z, 0);
    t.step(0.6);
    await drawn(g);
    t.expect(lightCensus(g), `lights and programs in the ${name}`).toBe(base);
    const s = g.world.lightStats();
    t.expect(s.assignedPoints, `pool lights handed out in the ${name}`).toBeGreaterThan(0);
  }
  g.phone.raise();
  t.step(1);
  await drawn(g);
  t.expect(lightCensus(g), 'lights and programs with the phone up').toBe(base);
  g.phone.lower();
  t.step(1);
});

// B46 and the battery: about three minutes a cell, a beam that sags and
// gutters under 20 percent, and a beam that drops to a low level while the
// phone is up and comes back when it is lowered.
scenario('flashlight-battery-and-phone', (t) => {
  const g = t.start({ seed: 4, god: true });
  t.freezeNight();
  t.clearEnemies();
  const torch = g.player.flashlight;
  const s = g.world.playerStart.pos;
  t.place(s.x, s.z, 0);
  g.state.flashlightOn = true;
  g.state.battery = 100;
  t.step(60);
  t.expect(g.state.battery, 'battery after a minute of light').toBeCloseTo(100 - 100 / 3, 1);
  const full = torch.intensity;
  t.expect(full, 'the beam on a good cell').toBeGreaterThan(10);

  g.phone.raise();
  t.step(1.5);
  t.expect(g.state.phoneUp, 'the phone is up').toBe(true);
  t.expect(torch.intensity, 'the beam with the phone up').toBeLessThan(full * 0.2);
  t.expect(torch.intensity, 'the beam with the phone up is not out').toBeGreaterThan(0);
  g.phone.lower();
  t.step(1.5);
  t.expect(torch.intensity, 'the beam with the phone down again').toBeGreaterThan(full * 0.9);

  // a dying cell: dimmer than a good one at every moment, and never steady
  g.state.battery = 12;
  t.step(0.5);
  let lo = Infinity, hi = 0;
  for (let i = 0; i < 180; i++) {
    g.state.battery = 12;
    t.step(1 / 60);
    lo = Math.min(lo, torch.intensity); hi = Math.max(hi, torch.intensity);
  }
  t.expect(hi, 'the brightest a dying beam gets').toBeLessThan(full * 0.85);
  t.expect(hi - lo, 'how much a dying beam flickers').toBeGreaterThan(full * 0.1);
  t.info('beam', { full: +full.toFixed(1), dyingLow: +lo.toFixed(1), dyingHigh: +hi.toFixed(1) });
});

// B69 and B70: the scene is drawn with 4x MSAA, and after a window resize (the
// fullscreen change) the bloom is still sized from device pixels, not CSS ones.
scenario('image-msaa-and-resize', async (t) => {
  const g = t.start({ seed: 5, god: true });
  t.freezeNight();
  const fx = g.postfx;
  // a software renderer (the headless test run) is given none; tools/perf.mjs prints the real GPU's
  t.expect(fx.sceneTarget.samples, 'MSAA samples on the scene target').toBe(fx.image.software ? 0 : 4);
  const check = (when) => {
    // device pixels times the scene scale (never below half: that would be CSS pixels at ratio 2)
    const device = window.innerWidth * g.renderer.getPixelRatio();
    t.expect(fx.sceneTarget.width / device, `scene target width over device pixels ${when}`).toBeGreaterThan(0.5);
    t.expect(fx.sceneTarget.width / device, `scene target width over device pixels ${when}`).toBeLessThan(1.01);
    t.expect(fx.bloom.renderTargetBright.width, `bloom width ${when}`).toBe(Math.round(fx.sceneTarget.width / 2));
    t.expect(fx.bloom.renderTargetBright.height, `bloom height ${when}`).toBe(Math.round(fx.sceneTarget.height / 2));
  };
  check('at load');
  window.dispatchEvent(new Event('resize'));
  await drawn(g);
  check('after a resize');
  t.info('targets', { scene: `${fx.sceneTarget.width}x${fx.sceneTarget.height}`, bloom: `${fx.bloom.renderTargetBright.width}x${fx.bloom.renderTargetBright.height}`, pixelRatio: g.renderer.getPixelRatio() });
});

// ================================================================ DRESS
// Scenarios for the dressing: furniture colliders, pickups and notes, room
// counts, draw calls, loading and the pooled blood. Keep this block together.

import { loading } from '../../../loading.js';
import { textureStats } from '../../../assets.js';
import { LINKS, DOORS, doorSpecs } from '../../../world/layout.js';
import { KEY_NIGHT } from '../../../core/nights.js';
import { restoreWorld } from '../../../worldstate.js';
import { doorClearances, overlap } from '../../../world/placement.js';

// the house with nobody in it, god mode on, every model in
async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await loading.ready;
  await g.world.dressing.ready;
  return g;
}

const frames = (g, n) => new Promise((done) => {
  const until = g.frame + n;
  const tick = () => (g.frame >= until ? done() : setTimeout(tick, 4));
  tick();
});

// stand where a player would, look at it, give the scan a moment
function goTo(t, g, target, label) {
  const at = t.standNear(target);
  if (!at) { t.fail(`${label}: nowhere to stand within reach, in its room, with a clear line to it`); return false; }
  t.place(at.x, at.z, at.yaw);
  t.step(0.1);
  return true;
}

// Every pickup and note can be walked to, is the thing E picks from there, and
// is taken (or read) with E. The two keys only on their nights.
scenario('dress-pickups-reachable', async (t) => {
  const g = await dressedHouse(t, 3);
  const w = g.world;
  const label = (it) => `${it.type} ${it.item || it.noteId} in the ${w.roomAt(it.pos.x, it.pos.z)}`;
  const things = w.interactables.filter((i) => i.type === 'pickup' || i.type === 'note');
  t.expect(things.filter((i) => i.type === 'note').length, 'notes in the house').toBe(9);
  t.expect(things.filter((i) => i.type === 'pickup').length, 'pickups in the house').toBeGreaterThan(11);

  const use = (it) => {
    if (!goTo(t, g, it, label(it))) return;
    if (!t.expect(g.player.nearInteract === it, `${label(it)}: is what E picks from where the player stands`).toBeTruthy()) return;
    t.step(0.35);   // nobody turns from one thing to the next faster
    t.pressKey('KeyE');
    t.step(0.05);
    if (it.type === 'note') {
      t.expect(g.story.isOpen(), `${label(it)}: opens with E`).toBeTruthy();
      t.pressKey('KeyE');
      t.step(0.05);
      t.expect(g.story.isOpen(), `${label(it)}: closes with E`).toBeFalsy();
    } else {
      t.expect(!!it.taken && it.object.visible === false && !w.interactables.includes(it), `${label(it)}: is taken with E`).toBeTruthy();
    }
  };
  const key = (it) => {
    const night = KEY_NIGHT[it.item];
    g.state.night = night - 1;
    if (!goTo(t, g, it, label(it))) return;
    t.expect(g.player.nearInteract === it, `${label(it)}: offered a night early`).toBeFalsy();
    t.pressKey('KeyE');
    t.step(0.05);
    t.expect(!!it.taken, `${label(it)}: taken a night early`).toBeFalsy();
    if (g.story.isOpen()) g.story.hide();             // E read the note beside it instead
    g.state.night = night;
    restoreWorld(w, g.state);                         // a night start puts the key in the room
    use(it);
  };

  const inStudy = (it) => w.roomAt(it.pos.x, it.pos.z) === 'study';
  for (const it of things.filter((i) => !inStudy(i) && !KEY_NIGHT[i.item])) use(it);
  key(things.find((i) => i.item === 'studyKey'));
  t.expect(t.standNear(things.find((i) => i.item === 'cellarKey')), 'a way to the cellar key while the study is locked').toBe(null);
  g.state.doorsUnlocked.add('study');                 // as the key does it, so the next night start leaves it open
  w.unlock('study');
  t.step(1);
  for (const it of things.filter((i) => inStudy(i) && !KEY_NIGHT[i.item])) use(it);
  key(things.find((i) => i.item === 'cellarKey'));
  t.info('taken or read', things.length);
});

// No furniture collider stands more than 5 cm inside a wall, a doorway
// clearance (0.7 m in front of each door) or another piece, and a 1.1 m wide
// body can walk between every pair of doorways of every room.
scenario('dress-colliders-clear', async (t) => {
  const g = await dressedHouse(t, 4);
  const w = g.world;
  const dress = w.colliders.filter((c) => c.dress);
  t.expect(dress.length, 'furniture colliders').toBeGreaterThan(80);
  const clear = doorClearances();
  let worst = 0;
  for (const a of dress) {
    for (const c of clear) {
      const d = overlap(a, c);
      if (d > 0.05) t.fail(`${a.dress} ${a.what} is ${d.toFixed(2)} m into the clearance of doorway ${c.id}`);
    }
    for (const b of w.colliders) {
      if (b === a || b.door || (b.dress && dress.indexOf(b) < dress.indexOf(a))) continue;
      const d = overlap(a, b);
      worst = Math.max(worst, d);
      if (d > 0.05) t.fail(`${a.dress} ${a.what} overlaps ${b.dress ? b.what : 'a wall'} by ${d.toFixed(2)} m`);
    }
    t.expect(a.h > 0.1 && a.h < 3.4, `${a.dress} ${a.what}: top height ${a.h}`).toBeTruthy();
  }
  t.info('worst overlap (m)', +worst.toFixed(3));

  // a point just inside `room` at each of its doorways
  const specs = Object.values(doorSpecs());
  const inside = (room, p) => {
    const s = specs.find((d) => Math.abs((d.isH ? d.c : d.fixed) - p[0]) < 0.01 && Math.abs((d.isH ? d.fixed : d.c) - p[1]) < 0.01);
    const r = w.rooms[room], step = WT / 2 + 0.75;
    if (s.isH) return { x: s.c, z: s.fixed + (r.z0 + r.z1 > 2 * s.fixed ? step : -step), id: s.id };
    return { x: s.fixed + (r.x0 + r.x1 > 2 * s.fixed ? step : -step), z: s.c, id: s.id };
  };
  let pairs = 0;
  for (const room in w.rooms) {
    // a sealed doorway never opens: nobody walks to it
    const doors = LINKS.filter((l) => l[0] === room || l[1] === room).map((l) => inside(room, l[2])).filter((d) => !DOORS.sealed.includes(d.id));
    for (const d of doors) t.expect(w.nav.isFree(d.x, d.z, 0.55), `${room}: 0.55 m of room just inside doorway ${d.id}`).toBeTruthy();
    for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) {
      const a = doors[i], b = doors[j];
      const path = w.nav.findPath(a.x, a.z, b.x, b.z, { radius: 0.55, canPassDoor: () => false });
      pairs++;
      if (!path || path.partial) t.fail(`${room}: no 1.1 m wide way from doorway ${a.id} to doorway ${b.id}`);
    }
  }
  t.info('doorway pairs walked', pairs);
});

// Every room has at least 10 placed objects (the foyer and the hall 15), every
// one of them arrived, and each room has something to name it by.
scenario('dress-rooms-furnished', async (t) => {
  const g = await dressedHouse(t, 5);
  const D = g.world.dressing;
  t.expect(loading.failed.length, 'files that did not load: ' + loading.failed.join(', ')).toBe(0);
  const counts = {};
  for (const [name, R] of Object.entries(D.rooms)) {
    counts[name] = R.objects;
    t.expect(R.objects, `objects in the ${name}`).toBeGreaterThan(name === 'foyer' || name === 'hall' ? 14 : 9);
    t.expect(R.dressed, `the ${name} is dressed`).toBeTruthy();
    for (const r of R.records) {
      if (r.kind === 'model' && !r.instanced) t.expect(!!r.object, `${name}: ${r.model} arrived`).toBeTruthy();
      if (r.kind === 'pickup') t.expect(r.group.children.length > 1, `${name}: pickup ${r.item.pickup} has a mesh`).toBeTruthy();
    }
    t.expect(R.group.children.some((c) => c.isMesh && c.name.startsWith('kit:')), `${name}: merged kit meshes`).toBeTruthy();
  }
  t.info('objects', counts);
  t.info('build ms', D.timing);
});

// The furniture colliders exist when the World constructor returns, before any
// model file has arrived and before the first frame: the list taken there is
// the list after loading, and the nav grid was baked with it.
scenario('dress-colliders-before-first-frame', async (t) => {
  const g = t.start({ seed: 6, god: true });
  t.freezeNight();
  const w = g.world, D = w.dressing;
  const now = () => JSON.stringify(w.colliders.filter((c) => c.dress).map((c) => [c.minX, c.maxX, c.minZ, c.maxZ, c.h]));
  t.expect(D.syncColliders.length, 'furniture colliders made in the constructor').toBeGreaterThan(80);
  t.expect(now() === JSON.stringify(D.syncColliders), 'colliders now are the ones from the constructor').toBeTruthy();
  await loading.ready;
  await D.ready;
  t.step(1);
  t.expect(now() === JSON.stringify(D.syncColliders), 'colliders after loading are the ones from the constructor').toBeTruthy();
  t.expect(w.colliders.length, 'collider count after loading').toBe(D.colliders);
  const table = w.colliders.find((c) => c.dress === 'dining' && c.what === 'table');
  t.expect(w.nav.isFree((table.minX + table.maxX) / 2, (table.minZ + table.maxZ) / 2, 0.3), 'the nav grid lets a creature stand in the dining table').toBeFalsy();
  t.expect(w.los(-8.2, -3.2, -8.2, -7.2), 'a creature sees over the dining table').toBeTruthy();
  const hutch = w.colliders.find((c) => c.dress === 'dining' && c.what === 'hutch');
  t.expect(w.los((hutch.minX + hutch.maxX) / 2, hutch.maxZ + 0.5, (hutch.minX + hutch.maxX) / 2, hutch.minZ - 0.5), 'a creature sees through the tall hutch').toBeFalsy();
});

// Draw calls and triangles looking around every room, against the budget of
// 500 draw calls, then the heaviest view again with one of every creature in it.
scenario('dress-draw-calls', async (t) => {
  const g = await dressedHouse(t, 7);
  const w = g.world, info = g.renderer.info;
  // Without a GPU a frame of the dressed house takes seconds: look two ways
  // across the foyer only, and leave the cast out.
  const software = w.dressing.hidden;
  w.dressing.show();
  g.state.flashlightOn = true; g.state.battery = 100;
  const measure = async (x, z, yaw) => {
    t.place(x, z, yaw);
    t.step(0.05);
    await frames(g, 1);
    info.autoReset = false; info.reset();
    await frames(g, 1);
    const out = { calls: info.render.calls, tris: info.render.triangles };
    info.autoReset = true;
    return out;
  };
  const rooms = {};
  let worst = { calls: 0 };
  for (const name in w.rooms) {
    if (name === 'nursery') continue;                 // sealed: nobody stands in it
    if (software && name !== 'foyer') continue;
    const spot = t.freeSpotIn(name);
    let most = { calls: 0, tris: 0 };
    const ways = software ? 2 : 8;
    for (let k = 0; k < ways; k++) {
      const yaw = k * 2 * Math.PI / ways;
      const m = await measure(spot.x, spot.z, yaw);
      if (m.calls > most.calls) most = m;
      if (m.calls > worst.calls) worst = { ...m, room: name, x: spot.x, z: spot.z, yaw };
    }
    rooms[name] = most.calls + ' calls, ' + Math.round(most.tris / 1000) + 'k tris';
    t.expect(most.calls, `draw calls in the ${name}`).toBeLessThan(501);
  }
  t.info('heaviest view per room', rooms);
  if (software) { t.info('note', 'software renderer: foyer only, no cast'); return; }

  // the whole cast, three meters ahead in the heaviest view
  const types = ['shambler', 'screamer', 'stalker', 'cumshas', 'peal', 'sickle', 'jeyan'];
  types.forEach((type, i) => {
    const a = worst.yaw + (i - 3) * 0.16;
    const p = w.nav.nearestFree(worst.x - Math.sin(a) * 3.2, worst.z - Math.cos(a) * 3.2, 0.3, 3) || worst;
    const e = t.spawn(type, p.x, p.z);
    if (e) { e.update = () => {}; e.group.visible = true; }
  });
  await new Promise((r) => setTimeout(r, 2500));      // their model files
  const cast = await measure(worst.x, worst.z, worst.yaw);
  t.info('heaviest view', `${worst.room}: ${worst.calls} calls, with the cast ${cast.calls} calls, ${Math.round(cast.tris / 1000)}k tris`);
  t.expect(cast.calls, 'draw calls in the heaviest view with the cast').toBeLessThan(501);
  t.info('shader programs', info.programs.length);
});

// loading.js reaches 1 and resolves once every model and texture is in (B71),
// and each texture image is held once however many materials use it (B68).
scenario('dress-loading-ready', async (t) => {
  const g = t.start({ seed: 8, god: true });
  t.freezeNight();
  const seen = [];
  loading.onChange((l) => seen.push(l.progress));
  await loading.ready;
  t.expect(loading.done, 'loading.done').toBeTruthy();
  t.expect(loading.progress, 'loading.progress').toBe(1);
  t.expect(loading.pending, 'files still pending').toBe(0);
  t.expect(loading.failed.length, 'files that failed: ' + loading.failed.join(', ')).toBe(0);
  t.expect(seen.every((p, i) => i === 0 || p >= seen[i - 1]), 'progress never goes down').toBeTruthy();
  const D = g.world.dressing;
  t.expect(Object.values(D.rooms).every((R) => R.dressed), 'every room is dressed when loading.ready resolves').toBeTruthy();

  const m = g.world.mats;
  t.expect(m.wall.map !== m.ceil.map && m.wall.map.source === m.ceil.map.source, 'wall and ceiling share one plaster image').toBeTruthy();
  t.expect(m.wall.map.source.data, 'the shared image has arrived').toBeTruthy();
  const stats = textureStats();
  t.expect(stats.textures, 'textures made from files').toBeGreaterThan(stats.images);
  // one upload per image: every texture of a file points at the same source
  const sources = new Map();
  g.scene.traverse((o) => {
    for (const mat of [].concat(o.material || [])) for (const key of ['map', 'normalMap', 'roughnessMap']) {
      const tex = mat[key];
      if (!tex || !tex.source || !tex.source.data || !tex.source.data.src) continue;
      const url = tex.source.data.src;
      if (!sources.has(url)) sources.set(url, new Set());
      sources.get(url).add(tex.source);
    }
  });
  for (const [url, set] of sources) t.expect(set.size, 'copies of ' + url.split('/').pop()).toBe(1);
  t.info('images', stats.images);
  t.info('textures sharing them', stats.textures);
});

// Blood: a long fight makes no new materials, textures or geometry (B67).
scenario('dress-blood-pooled', async (t) => {
  const g = await dressedHouse(t, 9);
  const w = g.world, mem = g.renderer.info.memory;
  for (let i = 0; i < 80; i++) w.bloodSpatter(0, 4, 0.7);
  for (let i = 0; i < 30; i++) w._floorDecal('blood', 1, 4, 2, i * 29 % 89 + 1);
  t.step(0.2);
  await frames(g, 2);
  const before = { geometries: mem.geometries, textures: mem.textures, children: w.group.children.length };
  for (let i = 0; i < 400; i++) w.bloodSpatter(Math.random() * 4 - 2, 4 + Math.random(), 0.5 + Math.random());
  for (let i = 0; i < 200; i++) w._floorDecal('blood', Math.random() * 4 - 2, 5, 2, i * 29 % 89 + 1);
  t.step(0.2);
  await frames(g, 2);
  t.expect(mem.geometries, 'geometries after 400 more hits').toBe(before.geometries);
  t.expect(mem.textures, 'textures after 400 more hits').toBe(before.textures);
  t.expect(w.group.children.length, 'meshes in the world after 400 more hits').toBe(before.children);
  const mats = new Set(w._gore.spatters.map((s) => s.material));
  t.expect(mats.size, 'spatter materials').toBeLessThan(5);
  t.expect(w._gore.spatters.length, 'spatter meshes').toBe(60);
});

// The broken primitive props are gone (B72 to B84): what stands there now is a
// real model or kit piece, on the floor or on its table, not in a wall.
scenario('dress-props-real', async (t) => {
  const g = await dressedHouse(t, 10);
  const w = g.world, D = w.dressing;
  const rec = (room, id) => D.rooms[room].records.find((r) => r.item.id === id);
  const tris = (obj) => { let n = 0; obj.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; };
  const world = (obj) => new g.THREE.Box3().setFromObject(obj);

  // B72: everything laid on the dining table lies on it, inside its edge
  const table = rec('dining', 'table'), top = world(table.object);
  let laid = 0;
  for (const r of D.rooms.dining.records) {
    if (r.base !== table) continue;
    laid++;
    t.expect(r.x > top.min.x && r.x < top.max.x && r.z > top.min.z && r.z < top.max.z, `dining: ${r.model || r.kit} is over the table`).toBeTruthy();
    t.expect(r.y > 0.7 && r.y < 0.95, `dining: ${r.model || r.kit} rests at table height (${r.y.toFixed(2)})`).toBeTruthy();
  }
  t.expect(laid, 'things laid on the dining table').toBeGreaterThan(7);

  // B81: tables are table height
  for (const R of Object.values(D.rooms)) for (const r of R.records) {
    if (r.model && w.dressing && r.kind === 'model' && !r.base && /table|console|desk/.test(r.model) && (r.item.on || 'floor') === 'floor') {
      t.expect(r.top, `${R.name}: top of ${r.model}`).toBeLessThan(0.96);
    }
  }

  // B73, B74: the bath basin stands on the floor against the wall, the mirror hangs in front of the wall
  const sink = world(rec('bath', 'sink').object);
  t.expect(sink.min.y, 'bath basin: foot height').toBeCloseTo(0, 0.02);
  t.expect(sink.max.y, 'bath basin: rim height').toBeGreaterThan(0.8);
  t.expect(sink.min.x, 'bath basin: back against the west wall').toBeCloseTo(w.rooms.bath.x0 + WT / 2, 0.06);
  const cabinet = D.rooms.bath.records.find((r) => r.kit === 'medicineCabinet');
  t.expect(cabinet.x, 'bath mirror: in front of the wall face').toBeGreaterThan(w.rooms.bath.x0 + WT / 2);
  t.expect(D.rooms.bath.group.children.some((c) => c.name === 'kit:mirror'), 'bath mirror glass is drawn').toBeTruthy();

  // B76: the fire axe is a model, on the wall, takeable
  const axe = w.axePickup;
  t.expect(tris(axe.object), 'triangles in the fire axe').toBeGreaterThan(1000);
  const ab = world(axe.object.children.find((c) => c.isGroup));
  t.expect(ab.min.x, 'fire axe: clear of the wall face').toBeGreaterThan(w.rooms.kitchen.x0 + WT / 2 - 0.01);
  t.expect(ab.max.y - ab.min.y, 'fire axe: length on the wall').toBeGreaterThan(0.5);

  // B80: the sofa, the armchair and the tub are textured pieces, not black boxes
  for (const [room, id] of [['parlor', 'sofa'], ['parlor', 'piano'], ['master', 'bed'], ['study', 'desk']]) {
    const r = rec(room, id);
    let textured = false;
    r.object.traverse((o) => { if (o.isMesh && o.material.map) textured = true; });
    t.expect(textured && tris(r.object) > 800, `${room} ${id} is a textured model`).toBeTruthy();
  }
  t.expect(D.rooms.bath.group.children.some((c) => c.name === 'kit:enamel'), 'the tub has its enamel').toBeTruthy();

  // B84: what lies in the kitchen is a body under a sheet, and it is gone after the change
  const body = w.kitchenBody;
  t.expect(tris(body), 'triangles in the sheeted body').toBeGreaterThan(1500);
  const bb = world(body);
  t.expect(bb.max.y, 'sheeted body: height').toBeGreaterThan(0.2);
  t.expect(Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z), 'sheeted body: length').toBeGreaterThan(1.6);
  t.expect(body.visible, 'the body lies there before the change').toBeTruthy();
  w.applyChange();
  t.expect(body.visible, 'the body is gone after the change').toBeFalsy();
  t.expect(D.conditional.filter((r) => r.item.when === 'changed').every((r) => r.group.visible), 'the smears appear after the change').toBeTruthy();

  // the wardrobe the screamer waits in has a doorstep
  const wd = w.parlorWardrobe;
  t.expect(!!w.nav.nearestFree(wd.position.x + Math.sin(wd.rotation.y) * 0.8, wd.position.z + Math.cos(wd.rotation.y) * 0.8, 0.45), 'free floor in front of the parlor wardrobe').toBeTruthy();
});
