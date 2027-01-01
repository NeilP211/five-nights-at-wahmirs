// dev/scenarios/tracks/screens.js - scenarios for the screens track: the death
// card and RETRY NIGHT, the save and CONTINUE, the settings, input gating, the
// objective, pause, the interact prompt and the flashlight notices.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';
import { image } from '../../../gfx.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visible = (node) => {
  const s = getComputedStyle(node);
  return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.9 && node.getClientRects().length > 0;
};
const cardButton = (label) => [...document.querySelectorAll('#cardButtons button')].find((b) => b.textContent.trim().toLowerCase() === label);
const press = (t, codes) => { for (const c of codes) t.pressKey(c); };
const mouse = (button) => $('game').dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true }));

// CSS transitions run on the wall clock, which a stepped scenario outruns
function noTransitions() {
  const style = document.createElement('style');
  style.textContent = '* { transition: none !important; animation: none !important; }';
  document.head.append(style);
}

// stand where a player could reach a thing in the world and press E
function use(t, match, what) {
  const g = t.game(), target = g.world.interactables.find(match);
  if (!target) { t.fail(`${what} is not in the world`); return null; }
  const at = t.standNear(target);
  if (!at) { t.fail(`nowhere to stand to reach ${what}`); return null; }
  t.place(at.x, at.z, at.yaw);
  t.step(0.35);   // nobody turns from one thing to the next faster
  t.pressKey('KeyE');
  t.step(0.05);
  return target;
}

// Night 1's errand done and the clock at six: dawn comes on the next step
function dawnOfNight1(g) {
  g.night.tonight.phoneRaised = true; g.enemies.wards++; g.state.notesRead.add('dining');
  g.night.clock.skipTo(5.999);
}

// A scenario that needs a real page load: run() is called again after the
// reload, and carried() hands the second run what the first one stored.
const PHASE = 'wahmirs.scenario.phase';
function carried(t) {
  const raw = sessionStorage.getItem(PHASE);
  if (!raw) return null;
  sessionStorage.removeItem(PHASE);
  const { data, failures } = JSON.parse(raw);
  for (const f of failures) t.fail(f);
  return data;
}
function reloadWith(t, data) {
  sessionStorage.setItem(PHASE, JSON.stringify({ data, failures: t.result.failures }));
  window.location.reload();
  return new Promise(() => {});   // the reload ends this run
}

// ------------------------------------------------------------ death and retry

scenario('death-card-retry', (t) => {
  const g = t.start({ seed: 61, god: true }), st = g.state;
  const ended = [];
  const endScreen = g.audio.endScreen.bind(g.audio);
  g.audio.endScreen = () => { ended.push(g.sim.time); endScreen(); };
  t.step(0.5);

  const began = { cells: st.spareBatteries, pills: st.pills, taken: st.pickupsTaken.size };
  const battery = use(t, (i) => i.type === 'pickup' && i.item === 'battery', 'the foyer battery');
  t.expect(st.spareBatteries, 'spare cells after taking one').toBe(began.cells + 1);
  t.expect(g.world.interactables.includes(battery), 'the battery is still in the world after it was taken').toBe(false);
  st.pills += 2;
  st.flashlightOn = false;
  g.hud.toast('A notice from the last try', 60);
  g.hud.message('A line from the last try', 60);

  // caught by a shambler standing in front of the player
  const p = g.camera.position;
  const sh = t.spawn('shambler', p.x, p.z - 1.2);
  g.player.godMode = false; g.player.invuln = 0;
  g.player.takeDamage(1000, sh.pos);
  t.step(3);   // the catch scene (catch.js), then the card
  t.expect(st.dead, 'dead').toBe(true);
  t.expect(g.hud.cardKind(), 'the card after a catch').toBe('death');
  t.expect($('cardTitle').textContent, 'the death card names what caught you').toBe('A shambler caught you');
  t.expect($('cardLines').textContent.length, 'the tip for next time, in characters').toBeGreaterThan(40);
  t.expect($('cardStats').textContent.includes('Deaths1'), 'the death is counted on the card').toBe(true);
  t.expect(g.flow.save.data.stats.deaths, 'deaths in the save').toBe(1);
  t.expect(ended.length, 'audio.endScreen calls').toBe(1);
  t.expect(document.body.dataset.mode, 'the mode on the death card').toBe('dead');
  t.expect(!!cardButton('quit to title'), 'QUIT TO TITLE is offered').toBe(true);

  // nothing acts on the death card
  const light = st.flashlightOn;
  press(t, ['KeyF', 'KeyE', 'KeyQ', 'Tab', 'KeyW']);
  t.step(0.5);
  t.expect(st.flashlightOn, 'the flashlight after F on the death card').toBe(light);
  t.expect(g.phone.up, 'the phone after Tab on the death card').toBe(false);

  const retry = cardButton('retry night');
  t.expect(!!retry, 'RETRY NIGHT is offered').toBe(true);
  if (!retry) return;
  retry.click();
  t.expect(st.dead, 'dead after RETRY NIGHT').toBe(false);
  t.expect(st.flashlightOn, 'the flashlight at the start of the retried night').toBe(true);
  t.expect($('toasts').textContent.includes('last try'), 'a notice left over from the last try').toBe(false);
  t.expect($('subtitle').classList.contains('show') && $('subtitle').textContent.includes('last try'), 'a subtitle left over from the last try').toBe(false);
  t.expect(g.player.damageFlash, 'the red flash of the last blow after a retry').toBe(0);
  t.expect(st.night, 'the night after a retry').toBe(1);
  t.expect(g.hud.cardKind(), 'the card after a retry').toBe('night');
  t.expect(st.spareBatteries, 'spare cells after a retry').toBe(began.cells);
  t.expect(st.pills, 'pills after a retry').toBe(began.pills);
  t.expect(st.pickupsTaken.size, 'pickups taken after a retry').toBe(began.taken);
  t.expect(st.health, 'health after a retry').toBe(st.maxHealth);
  t.expect(g.world.interactables.includes(battery) && battery.object.visible, 'the battery is back where it lay').toBe(true);
  t.expect(g.enemies.enemies.includes(sh), 'the shambler that caught you is still there').toBe(false);

  // the creatures hold still under the night card, then the night goes on
  const peal = g.enemies.enemies.find((e) => e.type === 'peal'), at = peal.pos.clone();
  t.step(2);
  t.expect(peal.pos.distanceTo(at), 'meters Peal moved under the night card').toBeLessThan(0.01);
  t.step(2);
  t.expect(g.hud.cardUp(), 'the night card is still up after 4 s').toBe(false);
  t.expect(st.mode, 'the mode once the card has gone').toBe('playing');
});

scenario('death-card-names', (t) => {
  const g = t.start({ seed: 62, god: true });
  t.freezeNight();
  const seen = {};
  for (const type of ['cumshas', 'jeyan', 'peal', 'shambler', 'screamer', 'stalker']) {
    t.clearEnemies();
    const p = g.camera.position;
    const e = t.spawn(type, p.x, p.z - 1.5);
    g.player.lastHurt = { x: e.pos.x, z: e.pos.z };
    g.state.dead = true;
    t.step(3);   // its catch scene first
    seen[type] = $('cardTitle').textContent;
    t.expect(g.hud.cardKind(), `the card after ${type}`).toBe('death');
    t.expect(seen[type] !== 'The house took you' && seen[type].length > 5, `${type} is named on the card`).toBe(true);
    g.flow.retry();          // frozen night: nothing restarts, the card just goes
    g.state.dead = false;
    g.hud.hideCard();
  }
  t.info('titles', seen);
  // nothing near: the generic card
  t.clearEnemies();
  g.player.lastHurt = null; g.state.dead = true; t.step(3);
  t.expect($('cardTitle').textContent, 'the card with nothing near').toBe('The house took you');
  g.state.dead = false; g.hud.hideCard();
});

scenario('win-play-again', (t) => {
  const g = t.start({ seed: 63, god: true }), st = g.state;
  g.night.startNight(5, { reposition: true });
  g.hud.hideNightCard();
  st.items.studyKey = true; st.items.cellarKey = true;
  st.pills = 7;
  g.night.clock.skipTo(5);     // the gate gives at five
  t.step(0.2);
  use(t, (i) => i.type === 'gate', 'the cellar gate');
  const gate = g.world.doors.find((d) => d.isGate);
  t.expect(gate.locked, 'the gate is locked after E with the key on Night 5').toBe(false);
  const { aabb } = g.world.triggers.find((x) => x.kind === 'descend');
  let ended = 0;
  const endScreen = g.audio.endScreen.bind(g.audio);
  g.audio.endScreen = () => { ended++; endScreen(); };
  t.place((aabb.minX + aabb.maxX) / 2, (aabb.minZ + aabb.maxZ) / 2, Math.PI);
  t.step(0.2);
  t.expect(st.won, 'won').toBe(true);
  t.expect(ended, 'audio.endScreen calls on the escape card').toBe(1);
  t.expect(g.hud.cardKind(), 'the card at the bottom of the stairs').toBe('escape');
  const stats = $('cardStats').textContent;
  t.info('stats', stats);
  t.expect(/Nights5/.test(stats) && /Deaths0/.test(stats) && /Time\d+:\d\d/.test(stats), 'the escape card shows nights, deaths and time').toBe(true);
  t.expect(!!cardButton('quit to title'), 'QUIT TO TITLE on the escape card').toBe(true);

  const again = cardButton('play again');
  t.expect(!!again, 'PLAY AGAIN on the escape card').toBe(true);
  if (!again) return;
  again.click();
  t.expect(st.won, 'won after PLAY AGAIN').toBe(false);
  t.expect(st.night, 'the night after PLAY AGAIN').toBe(1);
  t.expect(g.hud.cardKind(), 'the card after PLAY AGAIN').toBe('night');
  t.expect(st.items.cellarKey || st.items.studyKey, 'a key carried into the new run').toBe(false);
  t.expect(st.pills, 'pills in the new run').toBe(1);
  t.expect(gate.locked && gate.closed, 'the gate is shut and locked again').toBe(true);
  t.expect(g.world.interactables.some((i) => i.item === 'cellarKey'), 'the cellar key is back in the study').toBe(true);
  t.expect(g.flow.save.continueNight(), 'a night to continue right after PLAY AGAIN').toBe(null);
  t.step(4);
  t.expect(st.mode, 'the mode once the new night card has gone').toBe('playing');
});

// --------------------------------------------------------- save and settings

scenario('save-continue', async (t) => {
  const before = carried(t);
  if (!before) {
    // first load, no save: the title offers a new game only
    t.expect($('btnContinue').hidden, 'CONTINUE is hidden without a save').toBe(true);
    const g = t.start({ seed: 64, god: true }), st = g.state;
    t.step(0.5);
    use(t, (i) => i.type === 'pickup' && i.item === 'battery', 'the foyer battery');
    use(t, (i) => i.type === 'note' && i.noteId === 'intro', 'the foyer note');
    t.expect(g.story.isOpen(), 'the note is open').toBe(true);
    t.pressKey('KeyE');
    dawnOfNight1(g);
    t.step(1);
    t.expect(g.night.transitioning, 'dawn at six').toBe(true);
    t.expect(g.hud.cardKind(), 'the card at dawn').toBe('dawn');
    t.expect($('cardSub').textContent, 'the dawn line').toBe('6 AM. You lived.');
    t.expect(g.flow.save.continueNight() && g.flow.save.continueNight().n, 'the saved night, under the dawn card').toBe(2);
    t.step(7);
    t.expect(st.night, 'the night after dawn').toBe(2);
    return reloadWith(t, { cells: st.spareBatteries, pills: st.pills, taken: [...st.pickupsTaken] });
  }

  // a fresh page load: CONTINUE NIGHT 2 is offered, and NEW GAME asks first
  const g = t.game(), st = g.state;
  await g.loaded;
  t.expect($('btnContinue').hidden, 'CONTINUE is hidden with a save').toBe(false);
  t.expect($('btnContinue').textContent, 'the continue button').toBe('Continue Night 2');
  $('btnNew').click();
  t.expect(!$('newConfirm').hidden && $('titleButtons').hidden, 'NEW GAME asks before wiping the save').toBe(true);
  t.expect(st.started, 'started after one click on NEW GAME').toBe(false);
  $('btnNewNo').click();
  t.expect($('newConfirm').hidden && !$('titleButtons').hidden, 'KEEP MY SAVE goes back to the buttons').toBe(true);

  t.seedRandom(64);
  g.sim.paused = true;
  g.startDev('continue');
  t.expect(st.night, 'the night CONTINUE starts').toBe(2);
  t.expect(g.hud.cardKind(), 'the card on continuing').toBe('night');
  t.expect($('cardTitle').textContent, 'the night card').toBe('NIGHT 2');
  t.expect(st.spareBatteries, 'spare cells on continuing').toBe(before.cells);
  t.expect(st.pills, 'pills on continuing').toBe(before.pills);
  t.expect([...st.pickupsTaken].sort().join(), 'pickups taken on continuing').toBe(before.taken.sort().join());
  t.expect(g.world.interactables.some((i) => i.type === 'pickup' && before.taken.includes(i.id)), 'a taken pickup is back in the world').toBe(false);
  t.expect(st.notesRead.has('intro'), 'the note read on Night 1 is remembered').toBe(true);
  t.step(5);
  t.expect(st.mode, 'the mode once the card has gone').toBe('playing');
  t.expect(st.objective, 'the objective on Night 2').toBe('Take the study key from the master bedroom dresser');
});

scenario('settings-persist', async (t) => {
  const set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('input', { bubbles: true })); };
  const g = t.game();
  const now = () => ({
    sensitivity: g.player.controls.pointerSpeed,
    volume: g.audio.masterVolume,
    brightness: +image.brightness.toFixed(3),
    crouchKey: g.flow.save.data.settings.crouchKey,
    fov: g.camera.fov,
    invertY: g.flow.save.data.settings.invertY,
    inverted: document.querySelector('[data-invert="true"]').getAttribute('aria-pressed'),
    sliders: [$('sensRange').value, $('volRange').value, $('brightRange').value, $('fovRange').value].join(),
    shown: [$('sensOut').textContent, $('volOut').textContent, $('brightOut').textContent, $('fovOut').textContent].join(),
    warning: !$('ctrlWarn').hidden,
  });
  const before = carried(t);
  if (!before) {
    t.expect(now().sensitivity, 'sensitivity at first boot').toBe(1);
    t.expect(now().warning, 'the Ctrl warning with C chosen').toBe(false);
    set('sensRange', 2.2); set('volRange', 0.4); set('brightRange', 1.3); set('fovRange', 92);
    document.querySelector('[data-invert="true"]').click();
    document.querySelector('[data-crouch="ctrl"]').click();
    const s = now();
    t.expect(s.sensitivity, 'sensitivity after the slider').toBe(2.2);
    t.expect(s.volume, 'volume after the slider').toBe(0.4);
    t.expect(s.brightness, 'picture brightness after the slider').toBeCloseTo(1.3, 0.002);
    t.expect(s.crouchKey, 'the crouch key').toBe('ctrl');
    t.expect(s.warning, 'the Ctrl warning with Ctrl chosen').toBe(true);
    t.expect(s.fov, 'the field of view after the slider').toBe(92);
    t.expect(s.invertY, 'inverted look').toBe(true);
    t.expect(s.shown, 'the values printed by the sliders').toBe('2.20,40%,130%,92');
    return reloadWith(t, s);
  }
  const s = now();
  t.info('afterReload', s);
  for (const k of Object.keys(before)) t.expect(s[k], `${k} after a reload`).toBe(before[k]);

  // Ctrl crouches only because it was chosen; C always does
  t.start({ seed: 65, god: true });
  t.freezeNight(); t.clearEnemies();
  g.player.locked = true;

  // the mouse pushed away looks down when inverted, and up when not
  const pitchAfterPush = () => {
    const c = g.player.controls, was = c.isLocked, from = g.camera.rotation.x;
    c.isLocked = true;
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: -40, bubbles: true }));
    c.isLocked = was;
    return g.camera.rotation.x - from;
  };
  t.expect(pitchAfterPush(), 'the pitch after a push of the mouse, inverted').toBeLessThan(-0.01);
  document.querySelector('[data-invert="false"]').click();
  t.expect(pitchAfterPush(), 'the pitch after a push of the mouse, not inverted').toBeGreaterThan(0.01);

  // a catch scene has its own lens and gives the chosen one back
  g.flow.catches.begin({ type: 'peal', x: g.camera.position.x, z: g.camera.position.z - 3 }, () => {});
  t.step(1);
  g.flow.retry();
  t.expect(g.camera.fov, 'the field of view after a catch and a retry').toBe(92);
  t.freezeNight(); t.clearEnemies();
  for (let i = 0; i < 600 && g.hud.cardUp(); i++) t.step(1 / 60);

  t.keyDown('ControlLeft'); t.step(0.2);
  t.expect(g.player.crouching, 'crouching on Ctrl, chosen').toBe(true);
  t.keyUp('ControlLeft'); t.step(0.2);
  document.querySelector('[data-crouch="c"]').click();
  t.keyDown('ControlLeft'); t.step(0.2);
  t.expect(g.player.crouching, 'crouching on Ctrl, not chosen').toBe(false);
  t.keyUp('ControlLeft');
  t.keyDown('KeyC'); t.step(0.2);
  t.expect(g.player.crouching, 'crouching on C').toBe(true);
  t.keyUp('KeyC');
});

// ------------------------------------------------------------------- input

scenario('input-gating', (t) => {
  const g = t.start({ seed: 66, god: true }), st = g.state;
  t.freezeNight(); t.clearEnemies();
  g.player.locked = true;
  if (g.dev) g.dev.enabled = true;     // the test keys must obey the modes too
  st.health = 50;                      // so Q would do something
  const note = g.world.interactables.find((i) => i.type === 'note' && i.noteId === 'intro');
  const at = t.standNear(note);
  t.place(at.x, at.z, at.yaw);
  t.step(0.1);

  const snapshot = () => JSON.stringify({
    light: st.flashlightOn, pills: st.pills, health: st.health, phone: g.phone.up, note: g.story.isOpen(),
    weapon: st.currentWeapon, weapons: st.weapons, cells: st.spareBatteries, god: g.player.godMode,
    x: +g.camera.position.x.toFixed(3), z: +g.camera.position.z.toFixed(3), enemies: g.enemies.enemies.length,
  });
  const everything = ['KeyF', 'KeyE', 'KeyQ', 'Tab', 'KeyR', 'Digit1', 'Digit2', 'Digit3', 'KeyK', 'KeyG', 'KeyM', 'KeyB'];
  const hammer = () => {
    press(t, everything);
    mouse(0); mouse(2);
    for (const k of ['KeyW', 'KeyA', 'ShiftLeft', 'KeyC']) t.keyDown(k);
    t.step(0.5);
    for (const k of ['KeyW', 'KeyA', 'ShiftLeft', 'KeyC']) t.keyUp(k);
  };
  const check = (name, enter, leave) => {
    enter();
    t.step(0.05);
    const before = snapshot();
    hammer();
    t.expect(snapshot(), `the game after every key while ${name}`).toBe(before);
    leave();
    t.step(0.05);
  };

  check('paused', () => g.flow.pause(), () => { st.paused = false; g.hud.hidePause(); });
  check('on a card', () => g.hud.showNightCard('NIGHT 1', '', 1e9), () => g.hud.hideNightCard());
  check('caught', () => { st.caught = true; }, () => { st.caught = false; });

  // reading: E opens the note, nothing else acts, E or a click puts it down
  t.pressKey('KeyE');
  t.expect(g.story.isOpen(), 'E opens the note').toBe(true);
  t.step(0.05);
  t.expect(st.mode, 'the mode with a note open').toBe('reading');
  const reading = snapshot();
  press(t, everything.filter((k) => k !== 'KeyE'));
  mouse(2);
  for (const k of ['KeyW', 'KeyA']) t.keyDown(k);
  t.step(0.5);
  for (const k of ['KeyW', 'KeyA']) t.keyUp(k);
  t.expect(snapshot(), 'the game after every key while reading').toBe(reading);
  t.expect($('noteOverlay').textContent.includes('or click to put it down'), 'the note says how to put it down').toBe(true);
  t.pressKey('KeyE');
  t.expect(g.story.isOpen(), 'E puts the note down').toBe(false);
  t.step(0.05);
  t.pressKey('KeyE'); t.step(0.05);
  t.expect(g.story.isOpen(), 'E opens it again').toBe(true);
  mouse(0);
  t.expect(g.story.isOpen(), 'a click puts the note down').toBe(false);
  t.step(0.05);

  // and while playing the same keys do act
  const light = st.flashlightOn, pills = st.pills;
  press(t, ['KeyF', 'KeyQ', 'Tab']);
  t.step(0.3);
  t.expect(st.flashlightOn, 'F while playing').toBe(!light);
  t.expect(st.pills, 'Q while playing and hurt').toBe(pills - 1);
  t.expect(g.phone.up, 'Tab while playing').toBe(true);
  t.pressKey('Tab');
  t.step(0.5);

  // B100: E twice while hidden and paused used to throw and leave the player
  // marked hidden with no hiding spot
  const spot = g.world.hidingSpots[0];
  t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
  t.step(0.05);
  t.pressKey('KeyE');
  t.expect(g.player.hidden, 'E hides').toBe(true);
  g.flow.pause();
  t.pressKey('KeyE'); t.pressKey('KeyE');
  t.step(0.2);
  t.expect(g.player.hidden && g.player.hideSpot === spot, 'still in the hiding spot after E twice while paused').toBe(true);
  st.paused = false; g.hud.hidePause();
  t.pressKey('KeyE');
  t.expect(g.player.hidden || st.hidden, 'hidden after E').toBe(false);
  g.player._exitHide(); g.player._exitHide();      // leaving twice is safe
  g.player.hidden = st.hidden = true; g.player.hideSpot = null;
  t.pressKey('KeyE');                              // marked hidden with no spot: no throw
  t.expect(g.player.hidden || st.hidden, 'hidden after E with no hiding spot').toBe(false);
});

scenario('pause-menu', async (t) => {
  const g = t.start({ seed: 67, god: true }), st = g.state;
  t.freezeNight(); t.clearEnemies();
  t.step(0.2);
  const shown = () => !$('pauseScreen').classList.contains('hidden');

  g.flow.pause();
  t.step(0.1);
  t.expect(st.paused && shown(), 'paused, with the menu up').toBe(true);
  t.expect(st.mode, 'the mode').toBe('paused');
  t.expect($('pauseObjective').textContent.length, 'the objective on the pause menu, in characters').toBeGreaterThan(5);

  // only the buttons act
  $('pauseScreen').click();
  $('sensLab').click(); $('volLab').click();
  document.querySelector('.pause-panel h2').click();
  t.expect(st.paused && shown(), 'still paused after clicks on the backdrop, a label and the title').toBe(true);

  // an Esc in the same breath as the pause is the same key press
  t.pressKey('Escape');
  t.expect(st.paused, 'paused after an immediate Esc').toBe(true);
  await sleep(350);
  t.pressKey('Escape');
  t.expect(st.paused, 'paused after Esc').toBe(false);
  t.expect(shown(), 'the pause menu after Esc').toBe(false);

  // Esc while playing pauses, RESUME resumes
  t.step(0.1);
  t.pressKey('Escape');
  t.expect(st.paused && shown(), 'Esc while playing pauses').toBe(true);
  $('btnResume').click();
  t.expect(st.paused, 'paused after RESUME').toBe(false);

  // RESTART NIGHT asks for a second click, then restarts from the night's start
  g.night.active = true;
  st.pills = 9;
  g.flow.pause();
  $('btnRestart').click();
  t.expect(st.paused && st.pills === 9, 'one click on RESTART NIGHT does nothing yet').toBe(true);
  t.expect($('btnRestart').textContent, 'the restart button, armed').toBe('Click again to restart');
  $('btnRestart').click();
  t.expect(st.paused, 'paused after RESTART NIGHT').toBe(false);
  t.expect(st.pills, 'pills after RESTART NIGHT').toBe(1);
  t.expect(g.hud.cardKind(), 'the card after RESTART NIGHT').toBe('night');
  t.expect(g.flow.save.data.stats.deaths, 'deaths after a restart').toBe(0);
});

// The raised phone fills the middle of the screen, so the notices stay off it,
// and nothing of the HUD shows through the pause menu or the mouse gate.
scenario('notices-off-the-phone', async (t) => {
  noTransitions();
  const g = t.start({ seed: 68, god: true });
  t.freezeNight(); t.clearEnemies();
  const phoneLeft = () => {
    const v = g.camera.position.clone(), box = [];
    g.camera.updateMatrixWorld(true);
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      v.set(x * 0.134, y * 0.17, 0).applyMatrix4(g.phone.group.matrixWorld).project(g.camera);
      box.push((v.x + 1) / 2 * innerWidth);
    }
    return Math.min(...box);
  };
  for (let i = 0; i < 600 && g.hud.cardUp(); i++) t.step(1 / 60);
  t.pressKey('Tab');
  t.step(1.5);
  g.hud.clearNotices();
  g.hud.toast('Flashlight dead. F loads a spare (2 left)');
  g.hud.message('A line that the phone turns into a notice');
  t.step(0.1);
  const right = Math.max(...[...document.querySelectorAll('.toast')].map((n) => n.getBoundingClientRect().right));
  t.info('edges', { noticesRight: Math.round(right), phoneLeft: Math.round(phoneLeft()), width: innerWidth });
  t.expect(document.querySelectorAll('.toast').length, 'notices up').toBe(2);
  // the runner's own window is too small for both, so there only the side is checked
  if (innerWidth >= 1000) t.expect(right, 'the right edge of the notices, against the phone').toBeLessThan(phoneLeft());
  else t.expect(getComputedStyle($('toasts')).alignItems, 'the notices hang on the left').toBe('flex-start');
  t.pressKey('Tab');
  t.step(1);

  g.hud.message('A line low on the screen', 30);
  t.step(0.1);
  const seen = () => ['subtitle', 'toasts', 'hudTop', 'reticle'].filter((id) => getComputedStyle($(id)).visibility !== 'hidden').join();
  t.expect(seen(), 'on screen while playing').toBe('subtitle,toasts,hudTop,reticle');
  g.flow.pause();
  t.expect(seen(), 'on screen behind the pause menu').toBe('');
  g.flow.resume();
  t.step(0.1);
  g.hud.showGate('Click to resume');
  t.expect(seen(), 'on screen behind the mouse gate').toBe('');
  g.hud.hideGate();
  t.expect(seen(), 'on screen again').toBe('subtitle,toasts,hudTop,reticle');
});

// ------------------------------------------------------------- loading gate

// A second copy of the page in a frame, with every image held back 8 s, so the
// loading screen has something slow to wait for.
scenario('loading-gate', async (t) => {
  const holdImages = () => {
    window.held = { asked: 0, in: 0 };
    const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      get: src.get,
      set(url) {
        window.held.asked++;
        for (const kind of ['load', 'error']) this.addEventListener(kind, () => { window.held.in++; }, { once: true });
        setTimeout(() => src.set.call(this, url), 8000);
      },
    });
    // the count at the very moment the loading screen lets go
    new MutationObserver(() => {
      const l = document.getElementById('loading');
      if (l && l.classList.contains('done') && !window.atOpen) window.atOpen = { ...window.held };
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  };
  const html = await (await fetch('./index.html')).text();
  const frame = document.createElement('iframe');
  frame.width = 960; frame.height = 540;
  frame.srcdoc = html.replace('<head>', `<head><script>(${holdImages})()</script>`);
  document.body.append(frame);
  const deadline = performance.now() + 60000;
  const doc = () => frame.contentDocument, loading = () => doc() && doc().getElementById('loading');
  let atOpen = null, checked = 0, open = 0;
  while (!atOpen && performance.now() < deadline) {
    await sleep(20);
    if (!loading() || !frame.contentWindow.held) continue;
    atOpen = frame.contentWindow.atOpen || null;
    if (atOpen) break;
    const b = doc().getElementById('btnNew').getBoundingClientRect();
    const hit = doc().elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    checked++;
    if (hit && !loading().contains(hit)) open++;
  }
  t.info('imagesWhenTheTitleOpened', atOpen);
  if (!atOpen) { t.fail('the loading screen never finished'); return; }
  t.expect(atOpen.asked, 'images the page asked for').toBeGreaterThan(10);
  t.expect(atOpen.in, 'images in when the title opened').toBe(atOpen.asked);
  t.expect(checked, 'looks at the loading screen while it was up').toBeGreaterThan(2);
  t.expect(open, 'looks in which NEW GAME could be clicked while loading').toBe(0);
  frame.remove();
});

// ------------------------------------------------------------- mouse capture

// The browser's pointer lock is stood in for here (the headless shell has none),
// so the scenario decides when a request is granted and when it is refused.
scenario('mouse-capture', async (t) => {
  const g = t.game(), st = g.state, canvas = $('game');
  await g.loaded;
  const asked = [], unhandled = [];
  let refuse = true, locked = false;
  const setLock = (on) => { locked = on; document.dispatchEvent(new Event('pointerlockchange')); };
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (locked ? canvas : null) });
  document.exitPointerLock = () => { if (locked) setLock(false); };
  canvas.requestPointerLock = () => {
    asked.push('lock');
    if (refuse) return Promise.reject(new DOMException('refused by the scenario', 'NotAllowedError'));
    setLock(true);
    return Promise.resolve();
  };
  document.documentElement.requestFullscreen = () => { asked.push('fullscreen'); return Promise.resolve(); };
  window.addEventListener('unhandledrejection', (e) => { unhandled.push(String(e.reason)); e.preventDefault(); });
  const gate = () => ($('lockGate').classList.contains('hidden') ? '' : $('lockGateText').textContent);
  g.sim.paused = true;
  t.seedRandom(73);
  g.player.godMode = true;

  // the title: refused, then granted
  $('btnNew').click();
  await sleep(20);
  t.expect(asked.join(), 'what one click on NEW GAME asks the browser for').toBe('lock');
  t.expect(st.started, 'started without the mouse').toBe(false);
  t.expect(gate(), 'the notice when the mouse is refused on the title').toBe('Click to play');
  refuse = false;
  $('lockGate').click();
  await sleep(20);
  t.expect(st.started && locked, 'started, with the mouse, after one click on the notice').toBe(true);
  t.expect(gate(), 'the notice once the mouse is granted').toBe('');
  t.step(4);
  t.expect(st.mode, 'the mode after the night card').toBe('playing');

  // losing the mouse pauses, and a refused resume stays paused behind the notice
  setLock(false);
  t.expect(st.paused, 'paused after losing the mouse').toBe(true);
  refuse = true;
  $('btnResume').click();
  await sleep(20);
  t.expect(st.paused, 'still paused when the mouse is refused').toBe(true);
  t.expect(gate(), 'the notice when a resume is refused').toBe('Click to resume');
  refuse = false;
  $('lockGate').click();
  await sleep(20);
  t.expect(st.paused, 'paused after one click on the notice').toBe(false);
  t.step(0.05);
  setLock(false);
  t.expect(st.paused, 'paused after losing the mouse right after a resume').toBe(true);
  $('btnResume').click();
  t.step(0.05);

  // a death lets the mouse go, and RETRY NIGHT waits for it too
  g.player.godMode = false; g.player.invuln = 0;
  g.player.takeDamage(1000, g.camera.position);
  t.step(3);   // the catch scene, then the card
  t.expect(locked, 'the mouse is held on the death card').toBe(false);
  t.expect(st.paused, 'paused under the death card').toBe(false);
  refuse = true;
  cardButton('retry night').click();
  await sleep(20);
  t.expect(st.dead && gate() === 'Click to resume', 'still dead, behind the notice, when the mouse is refused').toBe(true);
  refuse = false;
  $('lockGate').click();
  await sleep(20);
  t.expect(!st.dead && locked && g.hud.cardKind() === 'night', 'the night starts over once the mouse is granted').toBe(true);
  t.expect(asked.includes('fullscreen'), 'fullscreen was asked for along the way').toBe(false);
  t.expect(unhandled.join('; '), 'unhandled promise rejections').toBe('');
});

// --------------------------------------------------------------------- HUD

scenario('objective-always-visible', (t) => {
  noTransitions();
  const g = t.start({ seed: 68, god: true }), st = g.state;
  g.player.locked = true;
  const obj = $('objective'), DT = 1 / 60;
  let playing = 0, missing = 0, firstMissing = null, targeted = 0, pointed = 0;
  const modes = {};
  const sample = () => {
    t.step(DT, DT);
    modes[st.mode] = (modes[st.mode] || 0) + 1;
    if (st.mode !== 'playing') return;
    playing++;
    const r = obj.getBoundingClientRect();
    const ok = visible(obj) && $('objectiveText').textContent.length > 5 && r.top >= 0 && r.left >= 0 && r.right <= window.innerWidth;
    if (!ok) { missing++; if (firstMissing === null) firstMissing = +g.sim.time.toFixed(2); }
    if (!g.hud._objTarget) return;       // the phone, the ward and "survive" are nowhere on the map
    targeted++;
    if ($('objPointer').classList.contains('show') || $('objMarker').classList.contains('show')) pointed++;
  };
  const run = (secs) => { for (let i = 0; i < secs * 60; i++) sample(); };

  // a scripted minute: walk, look around, raise the phone, pause, read a note,
  // see the dawn, and carry on into Night 2
  t.keyDown('KeyW'); run(6); t.keyUp('KeyW');
  for (let i = 0; i < 120; i++) { g.camera.rotation.y += 0.05; sample(); }
  t.pressKey('Tab'); run(3); t.pressKey('Tab'); run(2);
  g.flow.pause(); run(1); st.paused = false; g.hud.hidePause(); run(2);
  t.keyDown('KeyS'); run(4); t.keyUp('KeyS');
  use(t, (i) => i.type === 'note' && i.noteId === 'intro', 'the foyer note');
  run(3);
  t.pressKey('KeyE');
  dawnOfNight1(g);
  run(12);
  t.expect(st.night, 'the night by the end of the minute').toBe(2);
  t.keyDown('KeyW'); t.keyDown('KeyD'); run(10); t.keyUp('KeyW'); t.keyUp('KeyD');
  for (let i = 0; i < 180; i++) { g.camera.rotation.y -= 0.04; sample(); }
  run(11);

  t.info('seconds', +g.sim.time.toFixed(1)); t.info('framesByMode', modes); t.info('framesWithPointer', pointed);
  if (firstMissing !== null) t.info('firstMissingAt', firstMissing);
  t.expect(playing, 'frames sampled while playing').toBeGreaterThan(1500);
  t.expect(missing, 'playing frames without the objective on screen').toBe(0);
  t.expect(pointed, 'playing frames with an objective in the house pointed at').toBeGreaterThan(targeted * 0.8);
  t.expect(targeted, 'playing frames with such an objective').toBeGreaterThan(600);
  for (const m of ['card', 'reading', 'phone', 'paused']) t.expect(modes[m] || 0, `frames spent ${m}`).toBeGreaterThan(30);
  // leave a cheap frame behind: the runner waits for two more to draw
  t.freezeNight(); t.clearEnemies(); st.flashlightOn = false; t.step(0.1);
});

scenario('objective-pointer', (t) => {
  noTransitions();
  const g = t.start({ seed: 69, god: true });
  t.freezeNight(); t.clearEnemies();
  const ptr = $('objPointer'), mark = $('objMarker');
  g.hud.setObjective({ text: 'Go to the test point', target: { x: 0, z: -14 }, room: 'Hall' });

  t.place(0, 4, 0); t.step(0.05);                // facing it down the hall
  t.expect(mark.classList.contains('show') && !ptr.classList.contains('show'), 'a mark over a target in view').toBe(true);
  t.expect($('objMarkerText').textContent, 'the distance on the mark').toBe('18 m');

  t.place(0, 4, Math.PI); t.step(0.05);          // behind the player
  t.expect(ptr.classList.contains('show') && !mark.classList.contains('show'), 'an edge arrow for a target out of view').toBe(true);
  t.expect($('objPointerText').textContent, 'the arrow names the room and the distance').toBe('Hall, 18 m');
  const r = ptr.getBoundingClientRect();
  t.expect(r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight, 'the arrow is on screen').toBe(true);

  t.place(0, 4, -Math.PI / 2); t.step(0.05);     // looking east: the target is on the left
  t.expect(ptr.getBoundingClientRect().right < window.innerWidth / 2, 'the arrow sits on the left edge').toBe(true);
  t.place(0, 4, Math.PI / 2); t.step(0.05);      // looking west: on the right
  t.expect(ptr.getBoundingClientRect().left > window.innerWidth / 2, 'the arrow sits on the right edge').toBe(true);

  t.place(0, -13, 0); t.step(0.05);              // standing at it
  t.expect(ptr.classList.contains('show') || mark.classList.contains('show'), 'a pointer while standing at the target').toBe(false);
  g.hud.setObjective({ text: 'No target', target: null });
  t.place(0, 4, 0); t.step(0.05);
  t.expect(ptr.classList.contains('show') || mark.classList.contains('show'), 'a pointer with no target').toBe(false);

  // the other calls the night clock and Cumbert will make
  g.hud.setClock('2 AM');
  t.expect($('clockText').textContent, 'the clock').toBe('2 AM');
  g.hud.toast('A short notice');
  t.expect($('toasts').textContent, 'the toast').toBe('A short notice');
  t.step(6);
  t.expect($('toasts').children.length, 'toasts after 6 s').toBe(0);
  g.hud.phonePip(true);
  t.expect(visible($('phonePip')), 'the phone pip').toBe(true);
  g.hud.phonePip(false);
  g.hud.showCard({ kind: 'replay' });
  t.expect($('cardTitle').textContent, 'the replay card').toBe('The house keeps you');
  t.step(6);
  t.expect(g.hud.cardUp(), 'the replay card after 6 s').toBe(false);
});

scenario('interact-prefers-facing', (t) => {
  const g = t.start({ seed: 70, god: true }), w = g.world;
  t.freezeNight(); t.clearEnemies();
  // B95: at the master bedroom's back door the wardrobe behind the player took the prompt
  const door = w.interactables.find((i) => i.type === 'door' && i.id === 'masterB');
  const wardrobe = w.hidingSpots.find((h) => h.type === 'wardrobe');
  if (!door || !wardrobe) { t.fail('no masterB door or no wardrobe'); return; }
  let spots = 0, stolen = 0;
  for (let dx = -1.4; dx <= 1.4; dx += 0.2) {
    for (let dz = 0.5; dz <= 1.8; dz += 0.2) {
      const x = door.pos.x + dx, z = door.pos.z + dz;       // inside the master bedroom
      if (w.roomAt(x, z) !== 'master' || !w.nav.isFree(x, z, 0.34)) continue;
      if (Math.hypot(dx, dz) > door.range - 0.05) continue;
      t.place(x, z, Math.atan2(x - door.pos.x, z - door.pos.z));
      t.step(1 / 60, 1 / 60);
      spots++;
      if (g.player.nearInteract !== door) stolen++;
    }
  }
  t.info('spotsFacingTheDoor', spots);
  t.expect(spots, 'standing spots tried').toBeGreaterThan(10);
  t.expect(stolen, 'spots where something else took the door\'s prompt').toBe(0);
  t.expect($('promptText').textContent, 'the prompt at the door').toBe('Open door');

  // facing the wardrobe from its way in offers the wardrobe
  t.place(wardrobe.enter.x, wardrobe.enter.z, Math.atan2(wardrobe.enter.x - wardrobe.pos.x, wardrobe.enter.z - wardrobe.pos.z));
  t.step(1 / 60, 1 / 60);
  t.expect(g.player.nearInteract && g.player.nearInteract.type, 'facing the wardrobe').toBe('hide');
  t.expect($('promptText').textContent, 'the prompt at the wardrobe').toBe('Hide in wardrobe');

  // prompts name the thing
  const names = {};
  const at = (match) => { const it = w.interactables.find(match), p = t.standNear(it); t.place(p.x, p.z, p.yaw); t.step(1 / 60, 1 / 60); return $('promptText').textContent; };
  names.note = at((i) => i.type === 'note' && i.noteId === 'intro');
  names.battery = at((i) => i.type === 'pickup' && i.item === 'battery');
  names.gate = at((i) => i.type === 'gate');
  names.study = at((i) => i.type === 'door' && i.id === 'study');
  t.info('prompts', names);
  t.expect(names.note, 'the note prompt').toBe('Read the note');
  t.expect(names.battery, 'the battery prompt').toBe('Take the battery');
  t.expect(names.gate, 'the gate prompt').toBe('Try the cellar gate');
  t.expect(names.study, 'the locked study door prompt').toBe('Try the door');
});

scenario('flashlight-notices', (t) => {
  const g = t.start({ seed: 71, god: true }), st = g.state;
  t.freezeNight(); t.clearEnemies();
  const toasts = () => [...$('toasts').children].map((n) => n.textContent);
  st.flashlightOn = true; st.battery = 16; st.spareBatteries = 1;
  t.step(1.5);
  t.expect(toasts().includes('Flashlight low'), 'a notice when the cell runs low').toBe(true);
  st.battery = 0.4;
  t.step(1);
  t.expect(st.flashlightOn, 'the light with a dead cell').toBe(false);
  t.expect(toasts().includes('Flashlight dead. F loads a spare (1 left)'), 'the notice when the light dies with a spare').toBe(true);
  t.pressKey('KeyF');
  t.expect(st.flashlightOn && st.battery === 100 && st.spareBatteries === 0, 'F loads the spare').toBe(true);
  t.step(0.1);
  t.expect(toasts().includes('Spare cell loaded (0 left)'), 'the notice when a spare is loaded').toBe(true);
  st.battery = 0.4;
  t.step(1);
  t.expect(toasts().includes('Flashlight dead. No spare cells'), 'the notice when the light dies with no spare').toBe(true);
  t.info('toasts', toasts());

  // the readouts use words, and show spares and pills
  const labels = [...document.querySelectorAll('.readout .lab')].filter((n) => !n.classList.contains('row-off')).map((n) => n.textContent);
  t.info('labels', labels);
  for (const word of ['LIGHT', 'STAMINA', 'HEALTH', 'PILLS']) t.expect(labels.includes(word), `the ${word} readout`).toBe(true);
  t.expect($('spareText').textContent, 'the spare cell count').toBe('no spare');
  st.spareBatteries = 2; st.pills = 3; t.step(0.05);
  t.expect($('spareText').textContent, 'the spare cell count with two').toBe('2 spares');
  t.expect($('pillsText').textContent.replace(/\s+/g, ' ').trim(), 'the pills readout').toBe('3 Q');
  // pickup lines teach their keys
  const said = [];
  const message = g.hud.message.bind(g.hud);
  g.hud.message = (text, dur) => { said.push(text); message(text, dur); };
  use(t, (i) => i.type === 'pickup' && i.item === 'battery', 'the foyer battery');
  t.expect((said[0] || '').includes('[F]'), 'the battery line names F').toBe(true);
});

scenario('title-screen', async (t) => {
  const g = t.game();
  await g.loaded;
  t.expect($('loading').classList.contains('done'), 'the loading screen is done once the assets are in').toBe(true);
  t.expect($('loadPct').textContent, 'the loading percentage at the end').toBe('100%');
  const title = $('startScreen');
  t.expect(title.classList.contains('hidden'), 'the title is hidden before a start').toBe(false);
  t.expect(document.body.dataset.mode, 'the mode on the title').toBe('title');
  t.expect(/five of them lived here/i.test(title.textContent) && /Cumbert/.test(title.textContent), 'the premise is on the title').toBe(true);
  for (const word of ['Move', 'See', 'Phone', 'Act', 'crouch', 'pills', 'reboot', 'ward', 'hide', 'pause'])
    t.expect(title.textContent.includes(word), `the controls name "${word}"`).toBe(true);
  t.expect(document.querySelectorAll('.tagline').length, 'taglines in the page').toBe(1);
  t.expect(title.contains(document.querySelector('.tagline')), 'the tagline is on the title only').toBe(true);
  t.expect(getComputedStyle($('devPanel')).display, 'the dev panel before backtick').toBe('none');
  t.pressKey('Backquote');
  t.expect(getComputedStyle($('devPanel')).display, 'the dev panel after backtick').toBe('block');
  g.dev.update();
  t.expect($('devPanel').textContent.startsWith('WAHMIRS DEV'), 'the dev panel title').toBe(true);
  t.pressKey('Backquote');
  t.expect(window.__wahmirs === window.__ashgrove && !!window.__wahmirs.flow, 'window.__wahmirs, with __ashgrove as its alias').toBe(true);

  // no key starts the game from the title, and nothing acts
  press(t, ['KeyE', 'KeyF', 'Tab', 'Enter', 'Space', 'KeyW']);
  t.expect(g.state.started, 'started after keys on the title').toBe(false);

  // a phone or a tablet gets a plain notice instead
  const real = window.matchMedia;
  window.matchMedia = (q) => ({ matches: q === '(pointer: coarse)' });
  window.dispatchEvent(new Event('resize'));
  t.expect($('touchScreen').classList.contains('hidden'), 'the notice is hidden on a touch screen').toBe(false);
  t.expect(/keyboard and mouse needed/i.test($('touchScreen').textContent), 'the notice says what is needed').toBe(true);
  window.matchMedia = real;
  window.dispatchEvent(new Event('resize'));
  t.expect($('touchScreen').classList.contains('hidden'), 'the notice is hidden with a mouse').toBe(true);

  // the spawn faces the hall, not the front door
  t.start({ seed: 72, god: true });
  const fwd = new g.THREE.Vector3();
  g.camera.getWorldDirection(fwd);
  t.expect(fwd.z, 'the spawn looks down the hall (north is -z)').toBeLessThan(-0.99);
  const p = g.camera.position;
  t.expect(g.world.firstHit(p.x, p.z, p.x, p.z - 20) * 20, 'meters of clear view ahead at the spawn').toBeGreaterThan(8);
});
