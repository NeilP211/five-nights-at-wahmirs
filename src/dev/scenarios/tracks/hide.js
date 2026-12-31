// dev/scenarios/tracks/hide.js - scenarios for hiding, doors and stairs.
// See ../index.js for how to register one and ../harness.js for the helpers.
// The hiding spots are read from the world, so these follow the furniture.

import { scenario } from '../index.js';
import { STAIR } from '../../../world/layout.js';

const DT = 1 / 60;

// the house with nobody in it and the night stopped
function quietHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  return g;
}

// record every call of a method, which still runs
function spy(obj, name) {
  const calls = [], original = obj[name];
  obj[name] = function (...args) { calls.push(args); return original.apply(this, args); };
  return calls;
}

// stand at a hiding spot's way in, facing it, on free floor
function atSpot(t, spot) {
  const g = t.game(), p = g.world.collide(spot.enter.x, spot.enter.z, 0.34);
  t.place(p.x, p.z, Math.atan2(p.x - spot.pos.x, p.z - spot.pos.z));
  g.player.eyeY = 1.7;
  t.step(6 * DT, DT);
}

function cameraState(g) {
  const c = g.camera;
  return { p: c.position.toArray(), q: c.quaternion.toArray(), fov: c.fov, near: c.near, light: g.state.flashlightOn };
}
// the way out into the room from a spot, as an angle that is never 0
const outOf = ({ pos, enter }) => Math.atan2(enter.x - pos.x, enter.z - pos.z) || 2 * Math.PI;
function expectSame(t, now, was, what) {
  const off = Math.max(...now.p.map((v, i) => Math.abs(v - was.p[i])));
  const dot = Math.abs(now.q.reduce((s, v, i) => s + v * was.q[i], 0));
  t.expect(off, `${what}: how far the camera is from where it stood`).toBeLessThan(1e-6);
  if (!was.out) t.expect(1 - dot, `${what}: how far it is turned from how it looked`).toBeLessThan(1e-9);
  else {                                     // out of a hiding place: level, and facing the room
    const [x, y, z, w] = now.q, fx = -2 * (x * z + w * y), fz = -(1 - 2 * (x * x + y * y));
    t.expect(Math.abs(2 * (y * z - w * x)), `${what}: how far off level it looks`).toBeLessThan(1e-6);
    t.expect(fx * Math.sin(was.out) + fz * Math.cos(was.out), `${what}: it faces the room (1 is straight out)`).toBeGreaterThan(0.85);
  }
  t.expect(now.fov === was.fov && now.near === was.near, `${what}: the lens is as it was`).toBe(true);
  t.expect(now.light, `${what}: the flashlight is as it was`).toBe(was.light);
}
// nothing of a hiding place is left over
function expectOut(t, g, what) {
  t.expect(g.player.hidden || g.state.hidden, `${what}: marked hidden`).toBe(false);
  t.expect(g.player.hideSpot, `${what}: the hiding spot held`).toBe(null);
  t.expect(g.player.hiding.phase, `${what}: the phase`).toBe('');
  const insides = [];
  g.scene.traverse((o) => { if (o.name === 'hide:inside' && o.visible) insides.push(o); });
  t.expect(insides.length, `${what}: insides of furniture still drawn`).toBe(0);
  for (const R of Object.values(g.world.dressing.rooms)) for (const r of R.records) {
    if (r.object && !r.item.when && !r.object.visible) t.fail(`${what}: ${r.item.id || r.model} is still hidden`);
  }
}

// ---------------------------------------------------------------- the view

// draw one frame and return its brightness (0 to 255) at 64 x 36 points
function picture(g) {
  g.postfx.render(DT);
  const c = document.createElement('canvas');
  c.width = 64; c.height = 36;
  const ctx = c.getContext('2d');
  ctx.drawImage(g.renderer.domElement, 0, 0, 64, 36);
  const d = ctx.getImageData(0, 0, 64, 36).data, out = [];
  for (let i = 0; i < d.length; i += 4) out.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
  return out;
}

scenario('hide-view', (t) => {
  const g = quietHouse(t, 901), { world, player, camera, THREE } = g, ray = new THREE.Raycaster(), out = [];
  g.world.dressing.show();
  camera.aspect = 16 / 9; camera.updateProjectionMatrix();
  t.expect(world.hidingSpots.length, 'hiding spots in the house').toBeGreaterThan(1);
  const turn = (dyaw, dpitch) => {            // the mouse, as PointerLockControls writes it
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    camera.quaternion.setFromEuler(new THREE.Euler(e.x + dpitch, e.y + dyaw, 0, 'YXZ'));
    t.step(3 * DT, DT);
  };
  world.hidingSpots.forEach((spot, i) => {
    const name = `${spot.type} ${i + 1} (${world.roomAt(spot.pos.x, spot.pos.z)})`;
    atSpot(t, spot);
    g.state.flashlightOn = true;
    t.expect(player.nearInteract && player.nearInteract.spot === spot, `${name}: E is offered it from its way in`).toBe(true);
    t.pressKey('KeyE');
    t.step(1);
    t.expect(player.hidden && player.hiding.phase, `${name}: inside after a second`).toBe('held');
    const inside = player.hiding.place && player.hiding.place.group;
    if (!inside || !inside.visible) { t.fail(`${name}: no inside is drawn`); return; }
    t.expect(g.state.flashlightOn, `${name}: the flashlight`).toBe(false);

    // it looks out: the way it faces is the way the player came from
    const look = camera.getWorldDirection(new THREE.Vector3()), dx = spot.enter.x - spot.pos.x, dz = spot.enter.z - spot.pos.z;
    t.expect((look.x * dx + look.z * dz) / Math.hypot(look.x, look.z) / Math.hypot(dx, dz), `${name}: it faces the room (1 is straight at the way in)`).toBeGreaterThan(0.9);

    const pose = (label) => {
      camera.updateMatrixWorld();
      inside.updateMatrixWorld(true);
      const fwd = camera.getWorldDirection(new THREE.Vector3()), luma = picture(g), v = new THREE.Vector2();
      let wood = 0, slit = 0, blocked = 0, nearest = 9, dark = 0;
      for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
        ray.setFromCamera(v.set((x + 0.5) / 32 - 1, 1 - (y + 0.5) / 18), camera);
        ray.near = 0; ray.far = 40;
        const hit = ray.intersectObject(inside, true)[0];
        if (hit) { wood++; dark += luma[y * 64 + x]; nearest = Math.min(nearest, hit.distance * ray.ray.direction.dot(fwd)); continue; }
        slit++;
        // the furniture itself must not stand in the gap
        const piece = player.hiding.place.piece;
        if (piece && piece.object && piece.object.visible) { const h = ray.intersectObject(piece.object, true)[0]; if (h && h.distance < 1.2) blocked++; }
      }
      const share = slit / 2304;
      out.push({ name, label, slit: +share.toFixed(3), nearest: +nearest.toFixed(3), insideLuma: +(dark / Math.max(1, wood)).toFixed(1) });
      t.expect(share, `${name}, ${label}: the share of the view that is the room`).toBeLessThan(0.4);
      t.expect(share, `${name}, ${label}: the share of the view that is the room`).toBeGreaterThan(0.03);
      t.expect(nearest, `${name}, ${label}: the nearest surface, in meters in front of the lens`).toBeGreaterThan(camera.near + 0.02);
      t.expect(dark / Math.max(1, wood), `${name}, ${label}: brightness of the inside (0 to 255)`).toBeLessThan(40);
      t.expect(blocked, `${name}, ${label}: rays through the gap that hit the furniture`).toBe(0);
    };
    pose('ahead');
    const yaw0 = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y;
    for (const [label, y, p] of [['hard left', 3, 0], ['hard right', -3, 0], ['up', 0, 1.4], ['down', 0, -1.4]]) {
      turn(y, p);
      const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      t.expect(Math.abs(Math.atan2(Math.sin(e.y - yaw0), Math.cos(e.y - yaw0))), `${name}, ${label}: how far the head turns`).toBeLessThan(0.7);
      t.expect(Math.abs(e.x), `${name}, ${label}: how far it tilts`).toBeLessThan(0.5);
      pose(label);
      turn(-Math.sign(y) * 0.4 || 0, -Math.sign(p) * 0.3 || 0);
    }
    t.pressKey('KeyE');
    t.step(1);
    expectOut(t, g, name);
  });
  t.info('views', out);
});

// ---------------------------------------------------------------- in and out

scenario('hide-in-and-out', (t) => {
  const g = quietHouse(t, 902), { world, player, state, camera } = g;
  const muffled = spy(g.audio, 'muffle');
  for (const [i, spot] of world.hidingSpots.entries()) for (const light of [true, false]) {
    const name = `${spot.type} ${i + 1}, light ${light ? 'on' : 'off'}`;
    atSpot(t, spot);
    state.flashlightOn = light;
    const was = { ...cameraState(g), out: outOf(spot) };

    // in and out
    t.pressKey('KeyE');
    t.expect(player.hidden && state.hidden, `${name}: hidden the moment E is pressed`).toBe(true);
    let secs = 0, jump = 0, at = camera.position.clone();
    while (player.hiding.phase === 'in' && secs < 3) { t.step(DT, DT); secs += DT; jump = Math.max(jump, at.distanceTo(camera.position)); at.copy(camera.position); }
    t.expect(secs, `${name}: seconds to get in`).toBeGreaterThan(0.25);
    t.expect(secs, `${name}: seconds to get in`).toBeLessThan(0.7);
    t.expect(jump, `${name}: the farthest the camera jumps in one frame`).toBeLessThan(0.45);
    t.expect(/crawl out|step out/i.test(g.hud.promptText.textContent), `${name}: the prompt says how to leave`).toBe(true);
    t.expect(muffled.length && +muffled[muffled.length - 1][0] > 0, `${name}: the world is muffled`).toBe(true);
    t.keyDown('KeyW'); player.locked = true; t.step(0.5); t.keyUp('KeyW'); player.locked = false;
    t.pressKey('KeyF');
    t.step(0.2);
    t.expect(state.flashlightOn, `${name}: the light after F in there`).toBe(false);
    t.pressKey('KeyE');
    t.expect(player.hidden || state.hidden, `${name}: hidden once E is pressed to leave`).toBe(false);
    t.step(1);
    expectSame(t, cameraState(g), was, name);
    expectOut(t, g, name);
    t.expect(+muffled[muffled.length - 1][0], `${name}: muffled after leaving`).toBe(0);

    // E pressed at every moment of the way in and of the way out
    for (let k = 0; k <= 30; k += 3) {
      t.pressKey('KeyE'); t.step(k * DT, DT);
      t.pressKey('KeyE'); t.step(k * DT / 2, DT);
      t.pressKey('KeyE');                     // while leaving: must not start anything over
      t.step(1.2);
      expectSame(t, cameraState(g), was, `${name}, E again after ${k} frames`);
      expectOut(t, g, `${name}, E again after ${k} frames`);
    }

    // paused halfway in, while inside, and halfway out
    t.pressKey('KeyE'); t.step(0.15);
    const pause = (secs) => { g.flow.pause(); const c = cameraState(g); t.pressKey('KeyE'); t.step(secs); expectSame(t, cameraState(g), c, `${name}, paused`); state.paused = false; g.hud.hidePause(); };
    pause(1); t.step(1);
    t.expect(player.hiding.phase, `${name}: in after a pause on the way`).toBe('held');
    pause(1); t.step(0.2);
    t.expect(player.hidden, `${name}: still in after a pause inside`).toBe(true);
    t.pressKey('KeyE'); t.step(0.15);
    pause(1); t.step(1);
    expectSame(t, cameraState(g), was, `${name}, paused on the way out`);
    expectOut(t, g, `${name}, paused on the way out`);
  }
});

scenario('hide-retry-and-death', (t) => {
  const g = t.start({ seed: 903 }), { world, player, state, camera } = g;
  g.cumbert.update = () => {};
  const upright = (what) => {
    const p = camera.position, e = camera.rotation.clone().reorder('YXZ');
    t.expect(Math.abs(p.y - 1.7), `${what}: eye height off by`).toBeLessThan(0.1);
    t.expect(Math.abs(e.z), `${what}: roll`).toBeLessThan(1e-6);
    t.expect(world.nav.isFree(p.x, p.z, 0.3), `${what}: on free floor`).toBe(true);
    t.expect(state.flashlightOn, `${what}: the flashlight`).toBe(true);
    expectOut(t, g, what);
    g.hud.hideNightCard(); t.step(DT, DT);     // no walking behind the card
    t.keyDown('KeyW'); player.locked = true; t.step(0.4);
    t.expect(player.vel.length(), `${what}: it can walk`).toBeGreaterThan(0.3);
    t.keyUp('KeyW'); player.locked = false;
  };
  for (const [i, spot] of world.hidingSpots.entries()) for (const [when, secs, phase] of [['on the way in', 0.15, 'in'], ['inside', 1, 'held'], ['on the way out', 1.15, 'out']]) {
    const name = `${spot.type} ${i + 1} ${when}`;
    const hide = () => {
      t.clearEnemies(); g.hud.hideNightCard(); player.invuln = 0;
      atSpot(t, spot);
      t.pressKey('KeyE'); t.step(Math.min(secs, 1));
      if (secs > 1) { t.pressKey('KeyE'); t.step(secs - 1); }
      t.expect(player.hiding.phase, `${name}: where it is cut short`).toBe(phase);
    };
    hide();
    g.flow.pause();
    state.paused = false; g.hud.hidePause(); g.flow.retry();
    t.step(DT, DT);
    upright(`${name}, restarted`);

    hide();
    player.takeDamage(500, { x: spot.enter.x, z: spot.enter.z });
    t.expect(state.dead || state.caught, `${name}: dead`).toBe(true);
    t.step(5);
    t.expect(Number.isFinite(camera.position.x + camera.quaternion.w), `${name}: the camera under the death card`).toBe(true);
    g.flow.retry();
    t.step(DT, DT);
    upright(`${name}, retried after dying`);
  }
});

// From as close as the player can stand, on every side they can get in from:
// the eyes go down before they go under, and never through the mattress.
scenario('hide-under-not-through', (t) => {
  const g = quietHouse(t, 909), { world, player, camera } = g, out = [];
  g.world.dressing.show(); t.step(0.2);
  for (const [i, spot] of world.hidingSpots.entries()) {
    atSpot(t, spot); t.pressKey('KeyE'); t.step(1);
    const { place } = player.hiding, { low, x: cx, z: cz } = place;
    t.pressKey('KeyE'); t.step(1);
    if (!low) continue;
    let tried = 0, highest = 0;
    for (let k = 0; k < 32; k++) {
      const a = k / 32 * Math.PI * 2;
      const p = world.collide(cx + Math.sin(a) * 0.1 + (spot.enter.x - cx) * 0.6 + Math.sin(a), cz + (spot.enter.z - cz) * 0.6 + Math.cos(a), 0.34);
      if (Math.hypot(p.x - spot.enter.x, p.z - spot.enter.z) > 1.5 || place.outside(p.x, p.z) > 0.5 || place.outside(p.x, p.z) < 0.05) continue;
      t.place(p.x, p.z, Math.atan2(p.x - spot.pos.x, p.z - spot.pos.z)); player.eyeY = 1.7; t.step(6 * DT, DT);
      if (!player.nearInteract || player.nearInteract.spot !== spot) continue;
      tried++;
      const was = { ...cameraState(g), out: outOf(spot) };
      const watch = () => { for (let n = 0; n < 40; n++) { t.step(DT, DT); if (player.hiding.phase && place.outside(camera.position.x, camera.position.z) < 0.02) highest = Math.max(highest, camera.position.y); } };
      t.pressKey('KeyE'); watch();
      t.pressKey('KeyE'); watch();
      expectSame(t, cameraState(g), was, `${spot.type} ${i + 1} from ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
    }
    out.push({ spot: `${spot.type} ${i + 1}`, tried, highest: +highest.toFixed(2) });
    t.expect(tried, `${spot.type} ${i + 1}: places to go in from, right beside it`).toBeGreaterThan(1);
    t.expect(highest, `${spot.type} ${i + 1}: the highest the eyes are inside its outline`).toBeLessThan(0.42);
  }
  t.info('beds', out);
});

// A catch scene or a tool takes the camera: it only sets player.hidden to false.
scenario('hide-given-up-from-outside', (t) => {
  const g = quietHouse(t, 910), { world, player, state, camera } = g;
  const muffled = spy(g.audio, 'muffle');
  for (const [i, spot] of world.hidingSpots.entries()) for (const [phase, secs] of [['in', 0.15], ['held', 1]]) {
    const name = `${spot.type} ${i + 1}, taken over while '${phase}'`;
    atSpot(t, spot); state.flashlightOn = true;
    t.pressKey('KeyE'); t.step(secs);
    t.expect(player.hiding.phase, `${name}: the phase`).toBe(phase);
    const was = cameraState(g);
    player.hidden = false;
    expectSame(t, { ...cameraState(g), light: was.light }, was, `${name}: the camera is left alone`);
    expectOut(t, g, name);
    t.expect(player.nearInteract, `${name}: what E acts on before the next look round`).toBe(null);
    t.expect(state.flashlightOn, `${name}: the light is back`).toBe(true);
    t.expect(+muffled[muffled.length - 1][0], `${name}: muffled`).toBe(0);
    t.pressKey('KeyE');                       // before the next frame: nothing to act on, and no throw
    t.expect(player.hidden, `${name}: hidden after E`).toBe(false);
    t.place(spot.enter.x, spot.enter.z, 0); t.step(0.3);
  }
});

// ---------------------------------------------------------------- what they know

scenario('hide-seen-going-in', (t) => {
  const g = quietHouse(t, 904), { world, player, state } = g, out = [];
  player.godMode = false;
  // a few meters out from the way in, on free floor with a clear line to it; far: as far as the room lets it
  const post = (spot, far = false) => {
    const dx = spot.enter.x - spot.pos.x, dz = spot.enter.z - spot.pos.z, a0 = Math.atan2(dx, dz);
    for (const d of far ? [9, 8.5, 8, 7.5, 7, 6.5, 6, 5.5, 5] : [4, 3.5, 3, 2.5]) for (const a of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
      const x = spot.enter.x + Math.sin(a0 + a) * d, z = spot.enter.z + Math.cos(a0 + a) * d;
      if (world.nav.isFree(x, z, 0.6) && world.los(x, z, spot.enter.x, spot.enter.z) && world.roomAt(x, z) === world.roomAt(spot.enter.x, spot.enter.z)) return { x, z };
    }
    return null;
  };
  for (const [i, spot] of world.hidingSpots.entries()) for (const type of ['cumshas', 'shambler', 'jeyan', 'jeyan from afar']) for (const seen of [true, false]) {
    const name = `${type}, ${spot.type} ${i + 1}, ${seen ? 'watching' : 'behind a wall'}`, far = type === 'jeyan from afar';
    if (far && !seen) continue;
    t.clearEnemies();
    state.health = state.maxHealth; state.dead = false; player.invuln = player.foundT = 0;   // each run is on its own: the last one closed this place for a while
    atSpot(t, spot);
    const p = seen ? post(spot, far) : world.spawnPoint(world.roomAt(spot.enter.x, spot.enter.z) === 'parlor' ? 'kitchen' : 'parlor', 0.6);
    if (!p && far) continue;     // the hall is not that wide
    if (!p) { t.fail(`${name}: nowhere to stand it`); continue; }
    const e = t.spawn(type.split(' ')[0], p.x, p.z);
    if (e.activate) e.activate();
    if (seen) {
      e.facing = Math.atan2(spot.enter.x - p.x, spot.enter.z - p.z);
      if (e.brain) for (let k = 0; k < 90 && e.brain.mode !== 'hunt'; k++) t.step(DT, DT); else t.step(2 * DT, DT);
      if (e.brain) t.expect(e.brain.mode, `${name}: it is on to the player`).toBe('hunt');
    } else e.wander = () => {};
    const hits = [], hurt = player.takeDamage;
    player.takeDamage = function (n, from) { hits.push({ hidden: state.hidden }); return hurt.call(this, Math.min(n, 5), from); };
    t.pressKey('KeyE');
    let secs = 0, charges = +(e.mode === 'windup'), mode = e.mode;
    while (secs < (far ? 25 : 15) && !(hits.length && !state.hidden)) {
      t.step(DT, DT); secs += DT;
      if (e.mode !== mode) { mode = e.mode; if (mode === 'windup') charges++; }
    }
    player.takeDamage = hurt;
    out.push({ name, hits: hits.length, secs: +secs.toFixed(1), from: +Math.hypot(p.x - spot.enter.x, p.z - spot.enter.z).toFixed(1), charges });
    if (seen) {
      t.expect(hits.some((h) => h.hidden), `${name}: it gets the player while they are in there`).toBe(true);
      t.expect(charges, `${name}: charges at the furniture`).toBeLessThan(2);
      t.expect(state.hidden, `${name}: still hidden after that`).toBe(false);
      t.clearEnemies(); t.step(1);
      expectOut(t, g, name);
      t.expect(world.nav.isFree(g.camera.position.x, g.camera.position.z, 0.3), `${name}: back on the floor`).toBe(true);
    } else {
      t.expect(hits.length, `${name}: hits`).toBe(0);
      t.expect(state.hidden, `${name}: still hidden`).toBe(true);
      t.pressKey('KeyE'); t.step(1);
    }
  }
  t.info('runs', out);

  // one that walks past later finds nobody, and is heard: breath and heart rise
  const spot = world.hidingSpots.find((s) => s.type === 'wardrobe');
  t.clearEnemies(); atSpot(t, spot);
  t.pressKey('KeyE'); t.step(4);
  const calm = state.fear, p = post(spot);
  const e = t.spawn('shambler', p.x, p.z);
  e.wander = () => {};
  t.step(3);
  t.expect(e.brain.mode, 'one that comes later').toBe('patrol');
  t.info('fear', [calm, state.fear].map((v) => +v.toFixed(2)));
  t.expect(state.fear, 'fear with one close by').toBeGreaterThan(calm + 0.15);
});

// A chest he can see over but not run through stands between Jeyan and the
// wardrobe. He may charge into it once; after that he walks round it.
scenario('jeyan-walks-to-a-hiding-place', (t) => {
  const g = quietHouse(t, 912), { world, player, state } = g, spot = world.hidingSpots.find((s) => s.type === 'wardrobe');
  player.godMode = false;
  const dx = spot.enter.x - spot.pos.x, dz = spot.enter.z - spot.pos.z, l = Math.hypot(dx, dz), room = world.roomAt(spot.enter.x, spot.enter.z);
  let p = null;
  for (let d = 10; d > 7 && !p; d -= 0.5) {
    const at = world.nav.nearestFree(spot.enter.x + dx / l * d, spot.enter.z + dz / l * d, 0.6, 1);
    if (at && world.roomAt(at.x, at.z) === room && world.los(at.x, at.z, spot.enter.x, spot.enter.z)) p = at;
  }
  if (!p) { t.fail('nowhere to stand him'); return; }
  const mx = spot.enter.x + (p.x - spot.enter.x) * 0.6, mz = spot.enter.z + (p.z - spot.enter.z) * 0.6;
  world.colliders.push({ minX: mx - 0.4, maxX: mx + 0.4, minZ: mz - 0.7, maxZ: mz + 0.7, h: 0.6 });
  world.rebuildNav();
  atSpot(t, spot);
  const e = t.spawn('jeyan', p.x, p.z);
  e.facing = Math.atan2(-dx, -dz);
  t.step(2 * DT, DT);
  let charges = 0, mode = 'idle', secs = 0, got = false;
  const hurt = player.takeDamage;
  player.takeDamage = function (n, from) { got = got || state.hidden; return hurt.call(this, 1, from); };
  t.pressKey('KeyE');
  for (; secs < 40 && !got; secs += DT) { t.step(DT, DT); if (e.mode !== mode) { mode = e.mode; if (mode === 'windup') charges++; } }
  player.takeDamage = hurt;
  t.info('run', { from: +Math.hypot(p.x - spot.enter.x, p.z - spot.enter.z).toFixed(1), charges, secs: +secs.toFixed(1), got });
  t.expect(got, 'he gets the player out of the wardrobe').toBe(true);
  t.expect(charges, 'charges at the chest').toBeLessThan(2);
});

// ---------------------------------------------------------------- stairs and doors

scenario('creature-on-the-stairs', (t) => {
  const g = quietHouse(t, 905), { world, player, state, camera } = g;
  state.night = 5; state.items.cellarKey = true;
  world.unlock('gate');
  const { topX, steps, run, mouth } = STAIR, out = {};
  for (const type of ['cumshas', 'shambler', 'jeyan']) {
    t.clearEnemies();
    t.place(topX + (steps - 3) * run, mouth.c, Math.PI / 2);
    t.step(0.6);
    const e = t.spawn(type, 4, mouth.c);
    if (e.activate) e.activate();
    let off = 0, lowest = 0, jump = 0, was = 0;
    for (let k = 0; k < 14 * 60 && e.pos.x < topX + 1.6; k++) {
      if (e.brain) e.brain.sighted(camera.position.x, camera.position.z);
      t.step(DT, DT);
      off = Math.max(off, Math.abs(e.pos.y - world.floorY(e.pos.x, e.pos.z)));
      jump = Math.max(jump, Math.abs(e.pos.y - was)); was = e.pos.y;
      lowest = Math.min(lowest, e.pos.y);
    }
    out[type] = { off: +off.toFixed(2), lowest: +lowest.toFixed(2), jump: +jump.toFixed(3) };
    t.expect(lowest, `${type}: how low it goes on the flight`).toBeLessThan(-0.7);
    t.expect(off, `${type}: the farthest its feet are from the tread`).toBeLessThan(0.25);
    t.expect(jump, `${type}: the farthest it drops in one frame`).toBeLessThan(0.12);
    // and a shot at its chest hits it there
    const n = spy(e, 'takeDamage');
    e.behave = () => {};
    t.step(0.3);
    const from = camera.position, dir = new g.THREE.Vector3(e.pos.x, e.pos.y + 1.2, e.pos.z).sub(from).normalize();
    g.enemies.shoot(from, dir, 1, 20, { state, player, world, playerPos: from, camera, audio: g.audio, hud: g.hud });
    t.expect(n.length, `${type}: a shot at its chest on the stairs`).toBe(1);
  }
  t.info('byType', out);
});

scenario('locked-gate-rattles', (t) => {
  const g = quietHouse(t, 906), { world, player, state } = g;
  const it = world.interactables.find((i) => i.type === 'gate'), gate = it.door, sounds = spy(g.audio, 'door');
  for (const [label, night, key] of [['without the key', 1, false], ['with the key, too early', 3, true]]) {
    state.night = night; state.items.cellarKey = key;
    const p = t.standNear(it);
    t.place(p.x, p.z, p.yaw); t.step(DT, DT);
    t.expect(player.nearInteract === it, `${label}: E is offered the gate`).toBe(true);
    const mesh = gate.leaves[0].meshes[0], still = mesh.rotation.y;
    let shook = 0;
    sounds.length = 0;
    t.pressKey('KeyE');
    for (let k = 0; k < 40; k++) { t.step(DT, DT); shook = Math.max(shook, Math.abs(mesh.rotation.y - still)); }
    t.expect(shook, `${label}: how far the bars shake, in radians`).toBeGreaterThan(0.004);
    t.expect(mesh.rotation.y, `${label}: at rest again`).toBeCloseTo(still, 1e-6);
    t.expect(gate.closed && gate.locked, `${label}: still shut`).toBe(true);
    t.expect(sounds.some((a) => a[1] === 'locked'), `${label}: it is heard to rattle`).toBe(true);
  }
});

// A retry shuts the doors at once: what is drawn must be shut too.
scenario('retry-shuts-the-doors', (t) => {
  const g = quietHouse(t, 911), { world, state } = g, gate = world.doors.find((d) => d.isGate), door = world.doors.find((d) => !d.locked && !d.sealed);
  const leaves = (d) => d.leaves.map((l) => l.meshes[0].rotation.y), shut = [leaves(gate), leaves(door)];
  t.expect(gate.chain.every((m) => m.visible), 'the gate starts chained').toBe(true);
  world.unlock('gate'); world.openDoor(door); t.step(2);
  t.expect(gate.chain.some((m) => m.visible), 'chained once unlocked').toBe(false);
  t.expect(Math.abs(leaves(gate)[0] - shut[0][0]), 'how far the gate swung').toBeGreaterThan(1);
  const heard = spy(g.audio, 'doorAt');
  state.doorsUnlocked.delete('gate');
  door.closed = true; t.step(1); world.openDoor(door);    // opened on the very frame of the retry: that is not news after it
  g.night.active = true; g.flow.retry(); t.freezeNight(); t.clearEnemies(); t.step(2 * DT, DT);
  t.expect(gate.closed && gate.locked, 'the gate is shut and locked').toBe(true);
  t.expect(gate.chain.every((m) => m.visible), 'and chained').toBe(true);
  leaves(gate).forEach((v, i) => t.expect(v, `gate leaf ${i + 1} stands shut`).toBeCloseTo(shut[0][i], 1e-6));
  leaves(door).forEach((v) => t.expect(v, `the ${door.id} door stands shut`).toBeCloseTo(shut[1][0], 1e-6));
  t.expect(heard.length, 'doors heard to open after the retry').toBe(0);
});

scenario('close-door-prompt', (t) => {
  const g = quietHouse(t, 907), { world, player } = g, prompt = () => (g.hud.prompt.classList.contains('show') ? g.hud.promptText.textContent : '');
  world.interactables = world.interactables.filter((i) => i.door);
  world.hidingSpots.length = 0;
  let walked = 0, shown = 0, faced = 0;
  for (const door of world.doors.filter((d) => !d.isGate && !d.sealed && !d.locked)) {
    t.expect(door.closed, `${door.id} starts shut`).toBe(true);
    world.toggleDoor(door); t.step(1.5);
    for (const side of [1, -1]) {
      for (let d = 1.8; d >= -1.8; d -= 0.1) {      // straight through, looking ahead
        const x = door.isH ? door.c : door.fixed + side * d, z = door.isH ? door.fixed + side * d : door.c;
        const yaw = door.isH ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        t.place(x, z, yaw); t.step(DT, DT);
        walked++;
        if (/close/i.test(prompt())) { shown++; if (shown < 4) t.fail(`${door.id}: "${prompt()}" at ${d.toFixed(1)} m while walking through`); }
        if (Math.abs(d) < 0.15) t.expect(!!player.nearInteract, `${door.id}: E offered while standing in the doorway`).toBe(false);
      }
    }
    // facing the leaf itself, from the free side of it
    const leaf = door.leaves[0], a = leaf.yaw + leaf.swing, mx = leaf.x + Math.cos(a) * 0.75, mz = leaf.z - Math.sin(a) * 0.75;
    const to = door.isH ? [door.c, mz] : [mx, door.c], n = Math.hypot(to[0] - mx, to[1] - mz);
    const p = { x: mx + (to[0] - mx) / n * 1.1, z: mz + (to[1] - mz) / n * 1.1 };
    t.place(p.x, p.z, Math.atan2(p.x - mx, p.z - mz)); t.step(DT, DT);
    t.expect(prompt(), `${door.id}: facing the open leaf`).toBe('Close door');
    if (prompt() === 'Close door') faced++;
    t.pressKey('KeyE'); t.step(1.5);
    t.expect(door.closed, `${door.id}: shut after E`).toBe(true);
  }
  t.info('steps', walked); t.info('promptsWhileWalkingThrough', shown); t.info('leavesFaced', faced);
  t.expect(shown, 'frames with the Close prompt while walking through').toBe(0);
});

scenario('creature-doors-are-heard', (t) => {
  const g = quietHouse(t, 908), { world } = g, heard = spy(g.audio, 'doorAt'), played = spy(g.audio, 'playAt'), atHead = spy(g.audio, 'door');
  const near = (a, d) => Math.hypot(a[0] - (d.isH ? d.c : d.fixed), a[1] - (d.isH ? d.fixed : d.c)) < 0.1;
  t.place(0, 6, 0);
  for (const type of ['shambler', 'cumshas', 'jeyan']) for (const id of ['dining', 'bath']) {
    t.clearEnemies();
    for (const d of world.doors) if (!d.locked && !d.sealed) d.closed = true;
    t.step(1.5);
    const door = world.doors.find((d) => d.id === id);
    const [x, z] = door.isH ? [door.c, door.fixed - 3] : [door.fixed - 3, door.c];
    const e = t.spawn(type, x, z), to = door.isH ? [door.c, door.fixed + 3] : [door.fixed + 3, door.c];
    heard.length = played.length = atHead.length = 0;
    e.behave = function (dt) { if (type === 'jeyan') this._smashDoors(); this.navMoveTo(to[0], to[1], this.speed, dt); };
    for (let k = 0; k < 8 * 60 && door.closed; k++) t.step(DT, DT);
    t.step(0.5);
    const name = `${type} at the ${id} door`;
    t.expect(door.closed, `${name}: shut`).toBe(false);
    const there = heard.filter((a) => near(a, door)).length + played.filter((a) => a[0] === 'jeyanCrash' && near([a[1], a[3]], door)).length;
    t.expect(there, `${name}: sounds that come from the door`).toBeGreaterThan(0);
    t.expect(there, `${name}: sounds that come from the door`).toBeLessThan(3);
    t.expect(atHead.length, `${name}: door sounds at the player's own head`).toBe(0);
  }
});
