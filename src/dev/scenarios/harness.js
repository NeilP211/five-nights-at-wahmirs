// dev/scenarios/harness.js - helpers for scripted, fixed-timestep repros. A
// scenario starts the game with start(), then drives it with step(): the frame
// loop stops ticking and every step is one tick of a fixed dt on the sim clock
// (window.__ashgrove.sim), so a run is repeatable and far faster than real
// time. expect() collects failures instead of throwing, so one run reports
// everything that is wrong.
//
// Not covered by the sim clock: setTimeout callbacks (a few delayed audio cues
// and the "you were caught" line) still fire on the wall clock, and the player
// only walks when player.locked is true (set it by hand to script movement).

// what index.js publishes as window.__scenario
export const result = { done: false, name: null, ok: false, failures: [], info: {} };

// console errors, uncaught errors and unhandled rejections seen so far; each
// one also becomes a failure when the scenario ends
export const errors = [];

export function game() { return window.__ashgrove; }

// record a failure and carry on
export function fail(message) { result.failures.push(String(message)); }

// attach a measured value to the result (shown by tools/scenarios.mjs)
export function info(key, value) { result.info[key] = value; }

// start collecting errors into `errors` (index.js calls this once)
export function watchErrors() {
  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => errors.push('unhandled rejection: ' + String((e.reason && e.reason.message) || e.reason)));
  const consoleError = console.error.bind(console);
  console.error = (...args) => { errors.push(args.map(String).join(' ')); consoleError(...args); };
}

// swap Math.random for a seeded mulberry32; returns a function that restores it
export function seedRandom(n) {
  const original = Math.random;
  let a = n >>> 0;
  Math.random = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => { Math.random = original; };
}

// Start the game without pointer lock, hide the night card and take the sim
// off the frame loop (from here only step() advances the game). opts.seed seeds
// Math.random first, so the night's spawns repeat; opts.god turns god mode on.
// The dev panel and its test keys are switched off so pressKey() cannot hit one.
export function start(opts = {}) {
  const g = game();
  if (opts.seed != null) seedRandom(opts.seed);
  g.sim.paused = true;
  g.sim.time = 0;
  if (g.dev) { g.dev.enabled = false; g.dev.panel.style.display = 'none'; }
  g.startDev();
  g.hud.hideNightCard();
  if (opts.god) g.player.godMode = true;
  return g;
}

// advance the game by `seconds` of simulated time in fixed steps of dt
export function step(seconds, dt = 1 / 60) {
  game().sim.step(dt, Math.round(seconds / dt));
}

// stand the player at (x, z) facing yaw, at rest
export function place(x, z, yaw = 0) {
  const g = game();
  g.tp(x, z, yaw);
  g.player.vel.set(0, 0, 0);
}

const closedDoorsBlock = () => false;   // for nav queries: no standing in a shut doorway
const STAND = 0.4;                      // a little more room than the player's own radius

// The free spot of a room nearest to (x, z), by default its center: { x, z },
// or null in a full room. Closed doors count as walls.
export function freeSpotIn(name, x, z, radius = 0.45) {
  const { world } = game(), r = world.rooms[name];
  if (x == null) x = (r.x0 + r.x1) / 2;
  if (z == null) z = (r.z0 + r.z1) / 2;
  const near = world.nav.nearestFree(x, z, radius, 3, closedDoorsBlock);
  if (near && world.roomAt(near.x, near.z) === name) return near;
  // the nearest one is through a wall: look over this room's floor only
  let best = null, bestD = Infinity;
  for (let px = r.x0 + radius; px <= r.x1 - radius; px += 0.1) {
    for (let pz = r.z0 + radius; pz <= r.z1 - radius; pz += 0.1) {
      const d = Math.hypot(px - x, pz - z);
      if (d < bestD && world.nav.isFree(px, pz, radius, closedDoorsBlock)) { bestD = d; best = { x: px, z: pz }; }
    }
  }
  return best;
}

// Where a player can stand to use an entry of world.interactables, facing it:
// { x, z, yaw }, or null when there is no such spot. The spot is free floor
// within the target's range, in its room (either side of a door), with a clear
// line to it, and can be walked to from the player start with the doors locked
// as they are now. Spots where E would pick this target over its neighbours win.
export function standNear(target) {
  const { world, player, camera } = game();
  const { x: tx, z: tz } = target.pos;
  const room = target.door ? null : world.roomAt(tx, tz);
  // its own door, and the furniture it lies on, do not hide it
  const ignore = (c) => (target.door ? c.door === target.door
    : tx >= c.minX && tx <= c.maxX && tz >= c.minZ && tz <= c.maxZ);
  const reach = target.range - 0.05;
  const spots = [];
  for (let d = 0.5; d <= reach; d += 0.15) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const p = world.nav.nearestFree(tx + Math.sin(a) * d, tz + Math.cos(a) * d, STAND, 0.3, closedDoorsBlock);
      if (!p) continue;
      const dist = Math.hypot(tx - p.x, tz - p.z);
      if (dist < 0.3 || dist > reach) continue;
      if (room && world.roomAt(p.x, p.z) !== room) continue;
      if (!world.los(p.x, p.z, tx, tz, { ignore })) continue;
      spots.push({ x: p.x, z: p.z, yaw: Math.atan2(p.x - tx, p.z - tz), off: Math.abs(dist - 1) });
    }
  }
  spots.sort((a, b) => a.off - b.off);   // about a meter away is best

  const start = world.playerStart.pos;
  const pos = camera.position.clone(), rot = camera.quaternion.clone();
  let pick = null;
  for (const { x, z, yaw } of spots) {
    camera.position.set(x, pos.y, z);
    camera.rotation.set(0, yaw, 0, 'YXZ');
    const used = player._scanInteract() === target;
    if (!used && pick) continue;
    if (world.pathDistance(start.x, start.z, x, z, STAND) === Infinity) continue;
    pick = { x, z, yaw };
    if (used) break;
  }
  camera.position.copy(pos);
  camera.quaternion.copy(rot);
  return pick;
}

// spawn a creature by type name (shambler, screamer, stalker, cumshas, peal,
// sickle, jeyan) and return it
export function spawn(type, x, z) {
  const e = game().enemies.spawnType(type, x, z);
  if (!e) fail(`spawn: no creature type "${type}"`);
  return e;
}

export function clearEnemies() { game().enemies.clearAll(); }

// stop the night manager from spawning or ending nights. A death after this is
// a real game over (no respawn), so pair it with god mode if the player may die.
export function freezeNight() { game().night.active = false; }

// keys go through the real input path (the window keydown and keyup listeners)
export function keyDown(code) { document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); }
export function keyUp(code) { document.body.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); }
export function pressKey(code) { keyDown(code); keyUp(code); }

function show(v) {
  if (typeof v === 'number') return String(+v.toFixed(4));
  try { return String(JSON.stringify(v)); } catch (e) { return String(v); }
}

// expect(value, 'what it is').toBe(3): each check returns true or false and a
// false one is recorded as a failure
export function expect(actual, what = 'value') {
  const check = (ok, wanted) => { if (!ok) fail(`${what}: expected ${wanted}, got ${show(actual)}`); return ok; };
  return {
    toBe: (v) => check(actual === v, show(v)),
    toBeTruthy: () => check(!!actual, 'something truthy'),
    toBeFalsy: () => check(!actual, 'something falsy'),
    toBeGreaterThan: (v) => check(actual > v, 'more than ' + show(v)),
    toBeLessThan: (v) => check(actual < v, 'less than ' + show(v)),
    toBeCloseTo: (v, eps = 1e-3) => check(Math.abs(actual - v) <= eps, `${show(v)} (within ${eps})`),
  };
}

// Does the [E] prompt, as it is drawn now, lie over any part of the raised phone?
// The one rule for it: with the phone up it is still there, and clear of the phone.
export function promptOverPhone() {
  const { phone, camera, THREE } = game(), v = new THREE.Vector3();
  const el = document.getElementById('interactPrompt'), r = el.getBoundingClientRect();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  camera.updateMatrixWorld(true);
  phone.group.traverse((o) => {
    const p = o.isMesh && o.visible && o.geometry.attributes.position;
    for (let i = 0; p && i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
  });
  const px = (x) => (x + 1) / 2 * innerWidth, py = (y) => (1 - y) / 2 * innerHeight;
  const over = r.left < px(x1) && r.right > px(x0) && r.top < py(y0) && r.bottom > py(y1);
  return { shown: el.classList.contains('show'), over, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, prompt: [r.left, r.right, r.top].map(Math.round), phone: [px(x0), px(x1), py(y1), py(y0)].map(Math.round) };
}
