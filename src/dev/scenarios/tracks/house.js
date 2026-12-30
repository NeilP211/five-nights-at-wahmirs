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
  t.expect(!document.getElementById('escapeScreen').classList.contains('hidden'), 'the escape screen is up').toBe(true);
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
    const p = world.collide(w.x - fx * (WT / 2 + 0.05), w.z - fz * (WT / 2 + 0.05), 0.34);
    t.expect((p.x - w.x) * fx + (p.z - w.z) * fz, `${w.id}: a player pressed to it stays indoors`).toBeLessThan(-(WT / 2 + 0.33));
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
  t.expect(worst, 'draw calls in the worst empty-house view').toBeLessThan(220);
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
