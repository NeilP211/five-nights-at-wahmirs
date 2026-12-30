// flow.js - game flow and input: starting, fullscreen + pointer lock, pause,
// pills, death, the descent, the hud callbacks, and the pointer-lock, mouse and
// key listeners.

// wires the listeners and returns { startGame, requestImmersive, togglePause,
// usePills, die, descend }
export function createFlow({ canvas, state, hud, audio, story, world, player, enemies, weapons, phone, night }) {
  let deathShown = false;
  let settleUntil = 0;   // window after entering fullscreen where lock drops are bounces, not Esc

  function startGame(lock = true) {
    if (state.started) return;
    state.started = true;
    hud.hideStart();
    audio.init();
    audio.resume();
    audio.setMasterVolume(state.masterVolume != null ? state.masterVolume : 0.85);
    audio.startAmbient();
    if (world.axePickup) world.axePickup.locked = false;   // melee available in the v2 loop
    night.begin();
    if (lock) requestImmersive();
  }

  // Enter real browser fullscreen AND pointer lock from the same user gesture.
  // On macOS, Chrome animates into a fullscreen "space" which briefly drops the
  // pointer lock we just took; the unlock handler treats drops inside settleUntil
  // as a transition bounce and silently re-locks instead of opening the pause menu.
  function requestImmersive() {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen();
    } catch (e) {}
    player.lock();
    settleUntil = performance.now() + 1800;
  }

  function togglePause(forceState) {
    if (!state.started || state.dead || state.won) return;
    const want = forceState != null ? forceState : !state.paused;
    state.paused = want;
    if (want) { hud.showPause(); audio.duckAmbient(0.12, 0.3); phone.lower(); }
    else { hud.hidePause(); audio.duckAmbient(0.5, 0.6); requestImmersive(); }
  }

  hud.onStart = () => startGame(true);
  hud.onRetry = () => location.reload();
  hud.onResume = () => togglePause(false);
  hud.onSens = (v) => { player.controls.pointerSpeed = v; };
  hud.onVol = (v) => { state.masterVolume = v; audio.setMasterVolume(v); };

  // pointer lock loss => pause (including while hidden, so losing lock can never soft-lock)
  player.controls.addEventListener('unlock', () => {
    if (!state.started || state.dead || state.won || story.isOpen()) return;
    if (!state.paused && performance.now() < settleUntil) {
      // pointer lock dropped during the fullscreen transition: re-lock once,
      // do not pause (Chrome allows a no-gesture re-lock briefly after exit)
      settleUntil = 0;
      setTimeout(() => { if (!player.locked && !state.paused && !story.isOpen()) { try { player.lock(); } catch (e) {} } }, 90);
      return;
    }
    togglePause(true);
  });

  // mouse: LMB fires / wards, RMB raises the phone. Also recover pointer lock.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (!state.started || state.dead || state.won || state.paused || story.isOpen()) return;
    if (!player.locked) { player.lock(); return; }   // re-acquire lock instead of acting
    if (e.button === 2) { phone.toggle(); return; }   // right mouse raises/lowers the phone
    if (e.button !== 0) return;
    if (player.hidden) return;
    if (phone.up) { phone.ward(); return; }           // LMB wards Peal while the phone is up
    weapons.fire();
  });
  window.addEventListener('keydown', (e) => {
    if (!state.started) return;
    if (e.code === 'Escape' && !story.isOpen()) { /* pointer unlock handles pause */ }
    if (e.code === 'Digit1' && weapons) weapons.select('pistol');
    if (e.code === 'Digit2' && weapons) weapons.select('melee');
    if (e.code === 'Digit3' && weapons) weapons.select('shotgun');
    if (e.code === 'KeyR') { if (phone.up) phone.startReboot(); else weapons.reload(); }
    if (e.code === 'KeyQ') usePills();
    if (e.code === 'Tab') { e.preventDefault(); if (!state.paused && !story.isOpen()) phone.toggle(); }
  });

  function usePills() {
    if (state.pills > 0 && state.health < state.maxHealth) {
      state.pills--; state.heal(40);
      hud.message('You swallow the pills dry. The shaking eases.');
      audio.pickup();
    }
  }

  function die() {
    if (deathShown) return;
    phone.lower();
    if (enemies.entity) enemies.entity.silence();
    // the night may absorb the death (a life lost, restart the night)
    if (night.onDeath()) { deathShown = false; return; }
    deathShown = true;
    state.dead = true;
    audio.duckAmbient(0.0, 0.5);
    audio.stinger('drone');
    const lines = [
      'You are the sixth thing that haunts this place now.',
      'They were a family once. Now there are six of you.',
      'Cumbert could not save you either.',
    ];
    hud.showDeath(lines[Math.floor(Math.random() * lines.length)]);
    player.unlock();
  }

  let winShown = false;
  function descend() {
    if (winShown) return;
    winShown = true;
    state.won = true;
    audio.duckAmbient(0.0, 1.2);
    if (enemies.entity) enemies.entity.silence();
    audio.stinger('reveal');
    player.unlock();
    hud.showEscape();   // the escape card and its copy live in index.html
  }

  return { startGame, requestImmersive, togglePause, usePills, die, descend };
}
