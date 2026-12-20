// smoke.js - the scripted five-night playthrough behind tools/smoke.mjs. main.js
// loads it only with ?dev=1&smoke=1. With god mode on it teleports next to each
// errand target and presses E through the real input path, checks that a catch
// on Night 4 costs a life without finishing the night (and that the hunter waits
// under the night card), and ends on the escape screen. It fails on any console
// error, a frame loop that stops, a night that does not hand over, or a missing
// escape screen.
//
// Progress and the verdict go to window.__smoke = { done, ok, step, failure,
// errors, log }, and document.title becomes SMOKE PASS or SMOKE FAIL.

const NIGHT_SECS = 60;   // real seconds a night may take to hand over to the next

export async function runSmoke(g) {
  const out = { done: false, ok: false, step: 'boot', failure: null, errors: [], log: [] };
  window.__smoke = out;
  window.addEventListener('error', (e) => out.errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('unhandled rejection: ' + String((e.reason && e.reason.message) || e.reason)));
  const consoleError = console.error.bind(console);
  console.error = (...args) => { out.errors.push(args.map(String).join(' ')); consoleError(...args); };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = (name) => { out.step = name; out.log.push(name); };
  const shown = (id) => !document.getElementById(id).classList.contains('hidden');

  // wait for fn() to hold, failing on a timeout, a stalled frame loop or an error
  async function until(what, fn, secs) {
    const t0 = performance.now();
    let lastFrame = g.frame, lastMove = t0;
    while (!fn()) {
      const now = performance.now();
      if (out.errors.length) throw new Error(`console error while waiting for ${what}`);
      if (now - t0 > secs * 1000) throw new Error(`timed out waiting for ${what}`);
      if (g.frame !== lastFrame) { lastFrame = g.frame; lastMove = now; }
      else if (now - lastMove > 5000) throw new Error(`the frame loop stopped while waiting for ${what}`);
      await sleep(100);
    }
  }
  const frames = (n) => { const f = g.frame + n; return until(`${n} frames`, () => g.frame >= f, 30); };
  const press = (code) => {
    for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  };
  // stand at (x, z) facing yaw, give the interact scan a few frames, press E
  async function useAt(x, z, yaw) { g.tp(x, z, yaw); await frames(3); press('KeyE'); await frames(2); }
  const nightIs = (n) => until(`night ${n}`, () => g.state.night === n && !g.night.transitioning, NIGHT_SECS);

  try {
    step('start');
    g.startDev();
    g.player.godMode = true;
    await nightIs(1);

    step('night 1: read the foyer note');
    await useAt(4.6, 5.4, Math.PI);
    await until('the note to open', () => g.story.isOpen(), 5);
    await frames(30);
    if (g.night.transitioning) throw new Error('dawn started behind the open note');
    press('KeyE');
    await until('the note to close', () => !g.story.isOpen(), 5);
    await nightIs(2);

    step('night 2: take the study key');
    await useAt(-13.3, -18.0, 0);
    await until('the study key', () => g.state.items.studyKey, 5);
    await nightIs(3);

    step('night 3: unlock the study, take the cellar key');
    await useAt(4.5, -27.2, Math.PI);
    await useAt(10.3, -20.6, 0);
    await until('the cellar key', () => g.state.items.cellarKey, 5);
    await nightIs(4);

    step('night 4: a catch costs a life and keeps the night');
    const lives = g.state.lives;
    g.state.damage(g.state.maxHealth * 10);
    await until('the respawn', () => g.state.lives === lives - 1 && !g.state.dead, 10);
    const hunter = g.enemies.enemies.find((e) => e.type === 'cumshas');
    const at = hunter.pos.clone();
    await frames(20);
    if (!shown('nightCard')) throw new Error('no night card after the respawn');
    if (hunter.pos.distanceTo(at) > 0.01) throw new Error('the hunter moved under the night card');
    await frames(10);
    if (g.state.night !== 4 || g.night.transitioning) throw new Error('dying completed night 4');

    step('night 4: carry the cellar key to the foyer');
    g.tp(0, 4, Math.PI);
    await nightIs(5);

    step('night 5: open the gate and go down');
    await useAt(5.8, 3.5, -Math.PI / 2);
    await until('the gate to open', () => !g.world.doors.find((d) => d.isGate).locked, 5);
    g.tp(10, 4.8, Math.PI);
    await until('the escape screen', () => shown('escapeScreen'), 10);
    if (shown('deathScreen')) throw new Error('the death screen is up at the end');
    await frames(10);
    if (out.errors.length) throw new Error(`${out.errors.length} console error(s)`);

    step('escaped');
    out.ok = true;
  } catch (e) {
    out.failure = `${out.step}: ${(e && e.message) || e}`;
  }
  out.done = true;
  document.title = out.ok ? 'SMOKE PASS' : 'SMOKE FAIL';
}
