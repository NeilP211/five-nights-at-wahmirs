// smoke.js - the scripted five-night playthrough behind tools/smoke.mjs. main.js
// loads it only with ?dev=1&smoke=1. With god mode on it does each night's errand
// through the real input path (it looks each target up in the live world,
// teleports next to it and presses E), checks that the night goes on until the
// clock strikes six, and then runs the clock fast to the dawn. On the way it
// checks a night with the errand left undone, a catch on Night 4 with RETRY
// NIGHT, that the gate holds until 5 AM on Night 5, and the escape card. It fails
// on any console error, a frame loop that stops, a night that does not hand over,
// or a missing escape card.
//
// Progress and the verdict go to window.__smoke = { done, ok, step, failure,
// errors, log }, and document.title becomes SMOKE PASS or SMOKE FAIL.

import { standNear } from './dev/scenarios/harness.js';

const NIGHT_SECS = 60;   // real seconds a night may take to hand over to the next
const FAST = 40;         // how much faster the clock runs once there is only waiting left

export async function runSmoke(g) {
  const out = { done: false, ok: false, step: 'boot', failure: null, errors: [], log: [] };
  window.__smoke = out;
  window.addEventListener('error', (e) => out.errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('unhandled rejection: ' + String((e.reason && e.reason.message) || e.reason)));
  const consoleError = console.error.bind(console);
  console.error = (...args) => { out.errors.push(args.map(String).join(' ')); consoleError(...args); };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = (name) => { out.step = name; out.log.push(name); };
  const cardButton = (label) => [...document.querySelectorAll('#cardButtons button')].find((b) => b.textContent.trim().toLowerCase() === label);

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
  // find a target in the world, stand where a player could reach it, give the
  // interact scan a few frames, press E
  async function use(what, match) {
    const target = g.world.interactables.find(match);
    if (!target) throw new Error(`${what} is not in the world`);
    const at = standNear(target);
    if (!at) throw new Error(`nowhere to stand to reach ${what}`);
    g.tp(at.x, at.z, at.yaw);
    await frames(3);
    press('KeyE');
    await frames(2);
  }
  // night n has begun, at 12 AM, and its card has gone (no key acts under a card)
  const nightIs = (n) => until(`night ${n}`, () => g.state.night === n && !g.night.transitioning && !g.hud.cardUp(), NIGHT_SECS);
  const objective = () => document.getElementById('objectiveText').textContent;
  // let the clock run fast until the card at six, then on to the next night
  async function lastUntilSix(kind) {
    g.night.clock.timeScale = FAST;
    await until(`the ${kind} card`, () => g.hud.cardKind() === kind, NIGHT_SECS);
    g.night.clock.timeScale = 1;
  }
  // the errand is done: it must not end the night, only say so
  async function surviveTo(n) {
    await until('the objective to say survive', () => objective() === 'Survive until 6 AM', 5);
    if (g.night.transitioning) throw new Error(`night ${n - 1} ended with its errand, not at six`);
    await lastUntilSix('dawn');
    if (g.flow.save.continueNight()?.n !== n) throw new Error(`night ${n} is not saved under the dawn card`);
    await nightIs(n);
  }

  try {
    step('start');
    g.startDev();
    g.player.godMode = true;
    await nightIs(1);

    step('night 1: left undone, the house keeps you');
    if (g.night.clock.label !== '12 AM') throw new Error(`the night begins at ${g.night.clock.label}`);
    await lastUntilSix('replay');
    await until('the night to begin again', () => g.hud.cardKind() !== 'replay' && g.night.clock.label === '12 AM', 20);
    await nightIs(1);

    step('night 1: phone, ward, note');
    press('Tab');
    await until('the phone', () => g.state.phoneUp, 5);
    const peal = g.enemies.enemies.find((e) => e.type === 'peal'), p = g.camera.position;
    peal.sleepT = 0;
    peal.pos.set(p.x, 0, p.z - 5);
    await until('the ward to arm', () => g.phone.upT > 1.1, 5);
    document.getElementById('game').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));   // the ward, by the mouse
    press('Tab');
    await until('the objective to point at the note', () => /note/.test(objective()), 5);
    await use("Cumbert's note", (i) => i.type === 'note' && i.noteId === 'dining');
    await until('the note to open', () => g.story.isOpen(), 5);
    const at = g.night.clock.elapsed;
    await frames(30);
    if (g.night.clock.elapsed !== at) throw new Error('the clock ran behind the open note');
    press('KeyE');
    await until('the note to close', () => !g.story.isOpen(), 5);
    await surviveTo(2);

    step('night 2: take the study key, reboot the phone');
    await use('the study key', (i) => i.type === 'pickup' && i.item === 'studyKey');
    await until('the study key', () => g.state.items.studyKey, 5);
    if (g.night.errandDone()) throw new Error('night 2 is done with the key alone');
    g.enemies.enemies.find((e) => e.type === 'sickle').interfereT = 0;
    await until('the static', () => g.state.phoneSabotage > 0.5, 10);
    press('Tab');
    await until('the phone', () => g.state.phoneUp, 5);
    press('KeyR');
    await until('the reboot', () => g.state.phoneSabotage === 0, 10);
    press('Tab');
    await surviveTo(3);

    step('night 3: unlock the study, take the cellar key');
    await use('the study door', (i) => i.type === 'door' && i.id === 'study');
    await use('the cellar key', (i) => i.type === 'pickup' && i.item === 'cellarKey');
    await until('the cellar key', () => g.state.items.cellarKey, 5);
    await surviveTo(4);

    step('night 4: a catch shows the death card, and RETRY NIGHT restarts the night');
    const carried = { pills: g.state.pills, cells: g.state.spareBatteries };
    g.state.pills += 2; g.state.spareBatteries += 3;      // found tonight, lost with the night
    g.state.damage(g.state.maxHealth * 10);
    await until('the death card', () => g.hud.cardKind() === 'death', 10);
    if (!cardButton('quit to title')) throw new Error('the death card has no QUIT TO TITLE');
    const retry = cardButton('retry night');
    if (!retry) throw new Error('the death card has no RETRY NIGHT');
    retry.click();
    await until('the night to restart', () => !g.state.dead && g.hud.cardKind() === 'night', 10);
    if (g.state.night !== 4) throw new Error(`the retry started night ${g.state.night}`);
    if (g.state.pills !== carried.pills || g.state.spareBatteries !== carried.cells) throw new Error('the retry kept what was found after the night began');
    if (!g.state.items.cellarKey) throw new Error('the retry lost the cellar key');
    const hunter = g.enemies.enemies.find((e) => e.type === 'cumshas');
    const stood = hunter.pos.clone();
    await frames(20);
    if (g.hud.cardKind() !== 'night') throw new Error('no night card after the retry');
    if (hunter.pos.distanceTo(stood) > 0.01) throw new Error('the hunter moved under the night card');
    await nightIs(4);

    step('night 4: read the letter, try the cellar key in the gate');
    await use("Cumbert's letter", (i) => i.type === 'note' && i.noteId === 'study');
    await until('the letter to open', () => g.story.isOpen(), 5);
    press('KeyE');
    await until('the letter to close', () => !g.story.isOpen(), 5);
    const gate = g.world.doors.find((d) => d.isGate);
    await use('the gate', (i) => i.type === 'gate');
    if (!gate.locked) throw new Error('the gate opened on night 4');
    await surviveTo(5);

    step('night 5: the gate holds until five, then down the stairs');
    await use('the gate', (i) => i.type === 'gate');
    if (!gate.locked) throw new Error('the gate opened before 5 AM');
    g.night.clock.timeScale = FAST;
    await until('five in the morning', () => g.night.clock.hour >= 5, NIGHT_SECS);
    g.night.clock.timeScale = 1;
    await use('the gate', (i) => i.type === 'gate');
    await until('the gate to open', () => !gate.locked, 5);
    const { aabb } = g.world.triggers.find((t) => t.kind === 'descend');
    g.tp((aabb.minX + aabb.maxX) / 2, (aabb.minZ + aabb.maxZ) / 2, Math.PI);
    await until('the escape card', () => g.hud.cardKind() === 'escape', 10);
    if (!cardButton('play again')) throw new Error('the escape card has no PLAY AGAIN');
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
