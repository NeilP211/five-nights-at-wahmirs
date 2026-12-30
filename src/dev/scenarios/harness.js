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
