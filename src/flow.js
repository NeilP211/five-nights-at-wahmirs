// flow.js - the game's flow and every input. Starting and continuing a run, the
// save, the settings, pause, the mouse capture, death and retry, the win, and
// the one place keys and mouse buttons turn into actions (core/input.js decides
// what each one may do in the current mode, so nothing acts while the game is
// paused, a note is open, a card is up or the player is dead).

import { Group, MathUtils } from 'three';
import { actionFor, actionIn } from './core/input.js';
import { SaveStore, browserStorage, defaultSave } from './core/save.js';
import { makeSnapshot, applySnapshot } from './core/nights2.js';
import { indexWorld, restoreWorld } from './worldstate.js';
import { image } from './gfx.js';
import { createCatch } from './catch.js';

const TIME_KEY = 'wahmirs.playtime.v1';   // seconds played this run; the save itself has no room for it
const HELD = new Set(['forward', 'back', 'left', 'right', 'sprint', 'crouch']);
const ESC_ECHO_MS = 300;                  // an Esc this soon after a pause is the same key press, not a resume

// wires the listeners and returns the flow's surface (see the return below)
export function createFlow({ canvas, renderer, camera, state, hud, audio, story, world, player, enemies, weapons, phone, night, isDev = false }) {
  const warn = (what, e) => { if (isDev) console.warn('[wahmirs] ' + what, e || ''); };

  // ------------------------------------------------------- save and settings
  const save = new SaveStore(browserStorage());
  save.load();
  night.save = save;
  indexWorld(world);
  const freshStart = makeSnapshot(state);   // what a new game carries, for PLAY AGAIN
  let playSeconds = 0;

  // What is held hangs on the camera through this: it keeps its size and place
  // on the screen at any field of view.
  const hands = new Group(), drawnAt = camera.fov;
  camera.add(hands);
  hands.add(phone.group, ...Object.values(weapons.models), weapons.burst, weapons.brass);
  const tan = (deg) => Math.tan(MathUtils.degToRad(deg / 2));

  function setFov(deg) {
    camera.fov = deg;
    camera.updateProjectionMatrix();
    hands.scale.x = hands.scale.y = tan(deg) / tan(drawnAt);
  }

  // before the controls (three's own, on the document) read how far the mouse moved
  window.addEventListener('mousemove', (e) => {
    if (save.data.settings.invertY) Object.defineProperty(e, 'movementY', { value: -e.movementY });
  }, true);

  function applySettings(s) {
    player.controls.pointerSpeed = s.sensitivity;
    state.masterVolume = s.volume;
    audio.setMasterVolume(s.volume);
    image.brightness = s.brightness;   // a gamma lift in the final pass (postfx.js)
    setFov(s.fov);
    hud.setSettings(s);
  }
  applySettings(save.data.settings);
  hud.onSetting = (key, value) => applySettings(save.updateSettings({ [key]: value }));

  function loadTime() {
    try { return Math.max(0, Number(browserStorage().getItem(TIME_KEY)) || 0); } catch (e) { warn('play time not read', e); return 0; }
  }
  function persistTime() {
    try { browserStorage().setItem(TIME_KEY, String(Math.round(playSeconds))); } catch (e) { warn('play time not saved', e); }
  }
  window.addEventListener('pagehide', () => { if (state.started) persistTime(); });

  const clockTime = (secs) => {
    const m = Math.floor(secs / 60), s = Math.floor(secs % 60);
    return m + ':' + String(s).padStart(2, '0');
  };

  // ------------------------------------------------------------------- mode
  // which of core/input.js's modes the game is in right now
  function mode() {
    if (!state.started) return 'title';
    if (state.won) return 'won';
    if (state.dead) return 'dead';
    if (state.paused) return 'paused';
    if (state.caught) return 'caught';
    if (story.isOpen()) return 'reading';
    if (hud.cardUp()) return 'card';
    if (phone.up) return 'phone';
    return 'playing';
  }

  // once per tick, before anything else moves
  function update(dt) {
    const m = mode();
    if (m !== state.mode) {
      if (m !== 'playing' && m !== 'phone') player.releaseAll();
      state.mode = m;
    }
    if (m === 'playing' || m === 'phone' || m === 'reading' || m === 'card') playSeconds += dt;
    catches.update(dt);
  }

  // -------------------------------------------------------- the mouse capture
  // The pointer lock is asked for first, inside the click, and the game only
  // goes on once the browser grants it. If it is refused, one more click on the
  // "Click to play" screen asks again: the player is never left in a night
  // they cannot look around in.
  let wantLock = true;      // false when a tool drives the game without a mouse
  let afterLock = null;     // what to do once the lock arrives

  function requestLock(then) {
    if (then) afterLock = then;
    if (!wantLock || document.pointerLockElement === canvas) { lockArrived(); return; }
    let asked;
    try { asked = canvas.requestPointerLock(); } catch (e) { lockRefused(e); return; }
    if (asked && typeof asked.catch === 'function') asked.catch(lockRefused);
  }

  function lockArrived() {
    hud.hideGate();
    const then = afterLock;
    afterLock = null;
    if (then) then();
  }

  function lockRefused(e) {
    if (document.pointerLockElement === canvas) return;
    warn('the browser refused the mouse', e);
    if (state.paused) hud.hidePause();
    hud.showGate(state.started ? 'Click to resume' : 'Click to play');
  }

  player.controls.addEventListener('lock', lockArrived);
  document.addEventListener('pointerlockerror', lockRefused);
  hud.onGate = () => requestLock();

  // losing the lock (Esc, a switch to another window) pauses, wherever it happens
  player.controls.addEventListener('unlock', () => {
    player.releaseAll();
    const m = mode();
    if ((m === 'playing' || m === 'phone' || m === 'reading' || m === 'card' || m === 'caught') && !hud.cardInteractive()) pause();
  });
  window.addEventListener('blur', () => player.releaseAll());

  // --------------------------------------------------------- start a run
  // CONTINUE and NEW GAME: sound and the mouse are taken inside the click
  function begin(kind) {
    if (state.started || hud.startScreen.inert) return;   // inert: still loading
    audio.init();
    audio.resume();
    requestLock(() => startGame(kind));
  }

  function startGame(kind = 'new') {
    if (state.started) return;
    state.started = true;
    hud.hideStart();
    audio.init();
    audio.resume();
    audio.setMasterVolume(save.data.settings.volume);
    audio.startAmbient();
    if (world.axePickup) world.axePickup.locked = false;   // melee available in the v2 loop
    const snap = kind === 'continue' ? save.continueNight() : null;
    if (snap) {
      playSeconds = loadTime();
      restore(snap);
      night.begin(snap.n);
    } else {
      newRun();
      night.begin(1);
    }
  }

  // forget the last run's progress and stats; the settings stay
  function newRun() {
    save.data = { ...defaultSave(), settings: save.data.settings };
    playSeconds = 0;
    persistTime();
  }

  // put a snapshot's inventory and the house back, and the weapon in the hand
  function restore(snap) {
    applySnapshot(state, snap);
    restoreWorld(world, state);
    syncHands();
  }

  function syncHands() {
    weapons.sync();
    phone.lower();
    // nothing of the last try carries over: a night starts with the light on, a clear screen and no old notices
    state.flashlightOn = true;
    player.damageFlash = 0;
    player.lastHurt = null;
    hud.clearNotices();
  }
  night.onRestore = syncHands;

  function refreshTitle() {
    const snap = save.continueNight();
    hud.setTitle({ continueNight: snap ? snap.n : 0, escaped: save.data.escaped });
  }
  hud.onNewGame = () => begin('new');
  hud.onContinue = () => begin('continue');
  refreshTitle();

  // a phone, a tablet or a window too small to play in gets a plain notice
  function checkScreen() {
    if (state.started) return;
    const touchOnly = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
    const small = !isDev && (window.innerWidth < 760 || window.innerHeight < 430);
    hud.setTouchNotice(touchOnly || small, touchOnly
      ? 'This is a first-person game for a desktop or laptop computer. Open this page there to play.'
      : 'This window is too small to play in. Make it larger, or open the page on a desktop or laptop computer.');
  }
  window.addEventListener('resize', checkScreen);
  checkScreen();

  // ------------------------------------------------------------------ pause
  let pausedAt = 0;

  function pause() {
    if (!state.started || state.paused || state.dead || state.won) return;
    state.paused = true;
    pausedAt = Date.now();
    player.releaseAll();
    weapons.letGo();
    phone.lower();
    hud.showPause({ nextNight: night.ending === 'dawn' ? state.night + 1 : 0 });   // tonight is won: nothing to restart
    audio.duckAmbient(0.12, 0.3, Infinity);
    persistTime();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // the game goes on only once the mouse is ours again
  function resume() {
    if (!state.paused) return;
    requestLock(unpause);
  }

  function unpause() {
    state.paused = false;
    audio.resume();   // SOUND: this click may wake a browser that put the sound to sleep
    hud.hidePause();
    audio.duckAmbient(0.5, 0.6);
  }

  // kept for tools and older callers: togglePause(true) pauses, (false) resumes
  function togglePause(forceState) {
    const want = forceState != null ? forceState : !state.paused;
    if (want) pause(); else resume();
  }

  hud.onResume = resume;
  hud.onRestart = () => requestLock(() => { unpause(); retry(); });
  hud.onQuit = () => { persistTime(); window.location.reload(); };   // the title, with CONTINUE waiting
  hud.onFullscreen = () => {
    try {
      const asked = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (asked && typeof asked.catch === 'function') asked.catch((e) => warn('fullscreen refused', e));
    } catch (e) { warn('fullscreen refused', e); }
  };

  // ------------------------------------------------------- death and retry
  let deathShown = false;
  const FOUND = {
    seen: 'It watched you hide. Break its line of sight before you get in.',
    looked: 'You hid in one place too long, and it looked inside. When it stops at the doors, get out.',
  };

  const catches = createCatch({ camera, state, hud, audio, world, player, enemies, weapons, phone });

  // every tick while state.dead: the scene of whatever did it plays once
  // (catch.js), and the death card, which names it, comes at the end of that
  function die() {
    if (deathShown || state.caught) return;
    const lied = state.phoneSabotage > 0.5;   // Sickle hid it from the radar: the card says so
    const killer = catches.killer(), { enemy, type } = killer;
    const how = type === 'jeyan' && enemy && enemy.blow === 'swing' ? 'jeyanSwing' : '';
    const found = type !== 'peal' && player.foundT > 0 ? FOUND[player.foundHow] : '';   // hiding failed, and why
    catches.begin(killer, (creature) => hud.showDeathCard({
      creature, how, also: found || (lied && creature !== 'sickle' ? 'Sickle was in the phone tonight, and the radar was lying. R reboots it.' : ''),
    }));
  }

  // the card is going up, whoever asked for it: stop the world and count the death
  hud.onDeathCard = () => {
    if (!deathShown) {
      deathShown = true;
      state.dead = true;
      state.caught = false;
      player.releaseAll();
      phone.lower();
      if (enemies.entity) enemies.entity.silence();
      audio.endScreen();
      audio.stinger('drone');
      save.recordDeath();
      persistTime();
    }
    return { Night: state.night, Deaths: save.data.stats.deaths };
  };

  // back to the start of this night, with what the player carried then
  function retry() {
    deathShown = false;
    catches.end();
    setFov(save.data.settings.fov);   // the scene had a lens of its own
    hud.hideCard();
    night.retryNight();
    audio.startAmbient();
  }
  hud.onRetry = () => requestLock(retry);

  // -------------------------------------------------------------------- win
  let winShown = false;

  function descend() {
    if (winShown) return;
    winShown = true;
    state.won = true;
    player.releaseAll();
    phone.lower();
    if (enemies.entity) enemies.entity.silence();
    audio.endScreen();
    audio.stinger('reveal');
    save.recordEscape();
    persistTime();
    hud.showEscapeCard({ stats: { Nights: state.night, Deaths: save.data.stats.deaths, Time: clockTime(playSeconds) } });
  }

  // PLAY AGAIN: Night 1 from scratch, without a page load
  hud.onPlayAgain = () => requestLock(() => {
    winShown = false; deathShown = false;
    state.won = false; state.dead = false;
    catches.end();
    setFov(save.data.settings.fov);
    hud.hideCard();
    newRun();
    restore(freshStart);
    night.begin(1);
    audio.startAmbient();
  });

  // ------------------------------------------------------------------ input
  function usePills() {
    if (state.pills <= 0) { hud.toast('No pills left'); return; }
    if (state.health >= state.maxHealth) { hud.toast('You are not hurt'); return; }
    state.pills--; state.heal(40);
    hud.message('You swallow the pills dry. The shaking eases.');
    audio.pickup();
  }

  // a phone at zero does nothing at all: say why, and what to do about it
  function phoneDead() {
    if (state.phoneBattery <= 0) hud.toast('No power. Put the phone away to charge it.');
  }

  function act(action) {
    switch (action) {
      case 'interact': player.tryInteract(); break;
      case 'flashlight': player.toggleFlashlight(); break;
      case 'pills': usePills(); break;
      case 'phone': phone.toggle(); break;
      case 'reload': weapons.reload(); break;
      case 'reboot': phoneDead(); phone.startReboot(); break;
      case 'pistol': case 'melee': case 'shotgun': weapons.select(action); break;
      case 'fire': if (!player.hidden && !player.hiding.phase) weapons.fire(); break;   // no shot while hidden or climbing in or out
      case 'ward': phoneDead(); phone.ward(); break;
      case 'close': story.hide(); break;
      case 'pause': pause(); break;
      case 'resume': if (Date.now() - pausedAt > ESC_ECHO_MS) resume(); break;
      default: break;
    }
  }

  window.addEventListener('keydown', (e) => {
    const m = mode();
    const action = actionIn(m, e.code, save.data.settings);
    if (m !== 'title' && (action || e.code === 'Tab')) e.preventDefault();   // Tab must not move focus, Ctrl+S must not save the page
    if (!action) return;
    if (HELD.has(action)) player.setHeld(action, true);
    else if (!e.repeat) act(action);
  });
  window.addEventListener('keyup', (e) => {
    const action = actionFor(e.code, { crouchKey: 'ctrl' });   // a release always counts, whatever the mode
    if (HELD.has(action)) player.setHeld(action, false);
  });

  // the mouse: left fires or wards, right raises the phone, either puts a note down
  window.addEventListener('contextmenu', (e) => { if (state.started) e.preventDefault(); });
  window.addEventListener('mousedown', (e) => {
    const m = mode();
    const code = e.button === 0 ? 'Mouse0' : e.button === 2 ? 'Mouse2' : '';
    const action = actionIn(m, code, save.data.settings);
    if (m === 'reading') { if (action) act(action); return; }   // a click anywhere puts the note down
    if (e.target !== canvas) return;                            // a button or a slider, not the game
    if (m !== 'playing' && m !== 'phone') return;
    if (wantLock && !player.locked) { requestLock(); return; }  // take the mouse back before acting
    if (action) act(action);
  });

  return {
    save,
    mode,
    update,
    begin,
    startGame,
    // tools start the game without a mouse: nothing waits for the pointer lock
    startDev(kind = 'new') { wantLock = false; startGame(kind); },
    refreshTitle,
    pause, resume, togglePause,
    retry,
    usePills,
    die,
    catches,
    descend,
    playSeconds: () => playSeconds,
  };
}
