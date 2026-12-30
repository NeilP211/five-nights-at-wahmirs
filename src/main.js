// main.js - bootstrap + game loop. Composes the world, player, audio, post fx,
// hud and story into a playable floor of Ashgrove.

import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { createPostFX } from './postfx.js';
import { World } from './world/index.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Story } from './story.js';
import { EnemyManager } from './enemies/index.js';
import { Weapons } from './weapons.js';
import { Phone } from './phone.js';
import { Cumbert } from './cumbert.js';
import { NightManager } from './night.js';
import { canDescend } from './core/nights.js';
import { DevMode } from './dev.js';
import { audio } from './audio.js';
import { state } from './state.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = true;

const scene = new THREE.Scene();
const FOG_COLOR = 0x070a0c;
scene.background = new THREE.Color(FOG_COLOR);
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.085);

const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 60);
scene.add(camera);

// image-based lighting from a pitch-dark night HDRI: drives PBR reflections and
// a touch of realistic ambient bounce, without showing as the background (the
// dark fog stays the backdrop). Materials keep a low envMapIntensity.
const _pmrem = new THREE.PMREMGenerator(renderer);
new RGBELoader().load('./textures/env/moonless_golf_1k.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = _pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose(); _pmrem.dispose();
});

// near-zero ambient so the dark is the default
const ambient = new THREE.AmbientLight(0x10161a, 0.16);
scene.add(ambient);
const hemi = new THREE.HemisphereLight(0x0e151a, 0x05070a, 0.08);
scene.add(hemi);

// systems
const world = new World(scene);
const hud = new HUD();
const story = new Story();
const player = new Player(camera, world, canvas, { state, audio, hud, story });
const postfx = createPostFX(renderer, scene, camera);
const enemies = new EnemyManager(world, audio);
const weapons = new Weapons({ camera, state, audio, hud, world, enemies, player });
const phone = new Phone(camera, { state, audio, enemies, world });
phone.onWard = () => enemies.wardPeal();   // ward pulse flings Peal back
const cumbert = new Cumbert(scene, camera, { phone, audio, state, world });
const night = new NightManager({ state, world, enemies, hud, cumbert, phone, player, camera, audio });

// switch the held viewmodel when a new weapon is picked up
player.onPickup = (item) => {
  if (item === 'pistol') weapons.select('pistol');
  else if (item === 'shotgun') weapons.select('shotgun');
  else if (item === 'axe') weapons.select('melee');
};

// Developer overlay + test shortcuts, only with ?dev=1 in the URL (backtick
// hides the panel). Remove dev.js and these two lines to revert.
const DEV_MODE = new URLSearchParams(location.search).get('dev') === '1';
const dev = DEV_MODE ? new DevMode({ scene, camera, state, player, world, enemies, weapons, audio, hud }) : null;

// ----------------------------------------------------------------- flow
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

// ----------------------------------------------------------------- loop
const clock = new THREE.Clock();
let frame = 0;
const loadingEl = document.getElementById('loading');

function frameLoop() {
  requestAnimationFrame(frameLoop);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  const active = state.started && !state.paused && !state.dead && !state.won;
  state.reading = story.isOpen();

  if (active) {
    player.update(dt);
    const enemyPositions = enemies.positions();
    world.update(dt, { time: t, cameraPos: camera.position, enemyPositions });
    // one frame context for every system (Cumbert used to get one without
    // playerPos and threw every frame once Cumshas walked: the Night 4 freeze)
    const ctx = { dt, time: t, camera, playerPos: camera.position, player, world, state, audio, hud, phone, enemies, night };
    // creatures wait while the black night card is up, so a night start or a
    // restart never kills a player who cannot see yet
    if (!hud.nightCardUp()) enemies.update(dt, ctx);
    cumbert.update(dt, ctx);
    night.update(dt, ctx);
    weapons.update(dt);

    // win: on the last night, gate open and player has stepped onto the descent
    const gate = world.doors.find(d => d.isGate);
    if (gate && !gate.locked && canDescend(state.night)) {
      const room = world.roomAt(camera.position.x, camera.position.z);
      if (room === 'stair' && camera.position.z > world.stairTopZ + 1.2) descend();
    }
  } else if (state.started) {
    // keep flicker alive while paused / dead so screens stay moody
    world.update(dt, { time: t, cameraPos: camera.position, enemyPositions: [] });
  }
  // outside the active branch, so a death is never left without its screen
  if (state.started && state.dead) die();

  // post fx driven by game state
  const hp = state.healthFrac();
  // de-VHS: no grain, subtle CA only when threatened/hurt, gentler natural grade
  const ca = state.entityNear * 0.4 + player.damageFlash * 0.5;
  const vignette = 0.85 + (1 - hp) * 0.3 + state.entityNear * 0.2;
  const grain = 0;
  const damage = Math.min(1, player.damageFlash + state.entityNear * 0.12);
  postfx.update(dt, { ca, vignette, grain, damage, grade: 0.55 });

  state.damageFlash = player.damageFlash;   // mirror for the HUD blood vignette
  phone.update(dt);
  if (audio.ready) audio.update(dt, camera);
  hud.update(dt, state);
  if (dev) dev.update();
  postfx.render(dt);

  frame++;   // counted at the end, so a frame that throws midway does not count
  if (frame === 2 && loadingEl) loadingEl.classList.add('hidden');
}
frameLoop();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  postfx.setSize(window.innerWidth, window.innerHeight);
});

// dev hooks for visual verification (no pointer lock required)
window.__ashgrove = {
  scene, camera, renderer, world, player, postfx, state, audio, hud, story, enemies, weapons, phone, cumbert, night, dev, THREE,
  get frame() { return frame; },
  startDev() { startGame(false); },
  tp(x, z, yaw, pitch = 0) {
    camera.position.set(x, 1.7, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  },
};

// the scripted five-night smoke run behind npm run smoke (?dev=1&smoke=1)
if (DEV_MODE && new URLSearchParams(location.search).get('smoke') === '1') {
  import('./smoke.js').then((m) => m.runSmoke(window.__ashgrove));
}
