// main.js - composition, the frame loop, the loading gate and the dev hooks.
// Builds the world, player, audio, post fx, hud and story into the Wahmir
// house. The renderer and scene come from gfx.js; game flow, the save and all
// input live in flow.js.

import * as THREE from 'three';
import { createGfx } from './gfx.js';
import { createFlow } from './flow.js';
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
import { wireSound } from './audio/house.js';
import { rig } from './enemies/rig.js';
import { state } from './state.js';

const canvas = document.getElementById('game');
const gfx = createGfx(canvas);
const { renderer, scene, camera } = gfx;

// systems
const world = new World(scene);
wireSound(audio, world);   // SOUND: rooms, walls and windows as the player hears them
const hud = new HUD();
const story = new Story();
const player = new Player(camera, world, canvas, { state, audio, hud, story });
const postfx = createPostFX(renderer, scene, camera);
gfx.onResize = (w, h) => postfx.setSize(w, h);
const enemies = new EnemyManager(world, audio);
const weapons = new Weapons({ camera, state, audio, hud, world, enemies, player });
const phone = new Phone(camera, { state, audio, enemies, world });
phone.onWard = () => enemies.wardPeal();   // ward pulse flings Peal back
phone.onRebootCut = () => hud.toast('The power died before the reboot was done. Put the phone away to charge it, then press R again.', 7);
const cumbert = new Cumbert(scene, camera, { phone, audio, state, world });
const night = new NightManager({ state, world, enemies, hud, cumbert, phone, player, camera, audio });

// switch the held viewmodel when a new weapon is picked up
// doors and other player noise reach the creatures' ears
player.onNoise = (x, z, r, kind) => enemies.noise(x, z, r, kind);

player.onPickup = (item) => {
  if (item === 'pistol') weapons.select('pistol');
  else if (item === 'shotgun') weapons.select('shotgun');
  else if (item === 'axe') weapons.select('melee');
};

// Developer overlay + test shortcuts, only with ?dev=1 in the URL (backtick
// shows the panel). Remove dev.js and these lines to revert.
const query = new URLSearchParams(location.search);
const DEV_MODE = query.get('dev') === '1';
const dev = DEV_MODE ? new DevMode({ scene, camera, state, player, world, enemies, weapons, audio, hud }) : null;

const flow = createFlow({ canvas, renderer, camera, state, hud, audio, story, world, player, enemies, weapons, phone, night, isDev: DEV_MODE });
if (dev) dev.canAct = () => flow.mode() === 'playing';   // the test keys obey pause, notes and cards too

// ----------------------------------------------------------------- loop
const clock = new THREE.Clock();
let frame = 0;
const titleYaw = camera.rotation.y;

// The tick clock. sim.time is game time in seconds and only tick() advances
// it, so game logic never reads the wall clock. While sim.paused is true the
// frame loop stops ticking (it still draws) and sim.step() drives the game in
// fixed steps instead: scripted scenarios run the same way every time and far
// faster than real time.
const sim = {
  paused: false,
  time: 0,
  step(dt, n = 1) { for (let i = 0; i < n; i++) tick(dt); },
};

// everything that advances the game by dt seconds
function tick(dt) {
  sim.time += dt;
  const t = sim.time;

  flow.update(dt);   // the input mode, before anything acts on it
  const active = state.started && !state.paused && !state.dead && !state.won && !state.caught;
  state.reading = story.isOpen();

  if (active) {
    player.update(dt);
    const enemyPositions = enemies.positions();
    world.update(dt, { time: t, cameraPos: camera.position, enemyPositions, awake: enemies.awake(), bleeding: !hud.cardUp() && !state.reading });
    // one frame context for every system (Cumbert used to get one without
    // playerPos and threw every frame once Cumshas walked: the Night 4 freeze)
    const ctx = { dt, time: t, camera, playerPos: camera.position, player, world, state, audio, hud, phone, enemies, night };
    // creatures wait while any card is up, so a night start or a restart never
    // kills a player who cannot see yet
    if (!hud.cardUp()) enemies.update(dt, ctx);
    cumbert.update(dt, ctx);
    night.update(dt, ctx);
    if (flow.mode() !== 'playing') weapons.letGo();   // as it is now: a card or a death may have come this very frame
    weapons.update(dt);

    // win: on the last night, gate open and player has stepped onto the descent
    const gate = world.doors.find(d => d.isGate);
    if (gate && !gate.locked && canDescend(state.night)) {
      const room = world.roomAt(camera.position.x, camera.position.z);
      if (room === 'stair' && camera.position.z > world.stairTopZ + 1.2) flow.descend();
    }
  } else if (state.started) {
    // keep flicker alive while paused / dead so screens stay moody
    world.update(dt, { time: t, cameraPos: camera.position, enemyPositions: [] });
  }
  // outside the active branch, so a death is never left without its screen
  if (state.started && state.dead) flow.die();

  state.damageFlash = player.damageFlash;   // mirror for the HUD blood vignette
  phone.update(dt);
  if (audio.ready) audio.update(dt, camera, state.paused);
  hud.update(dt, state, camera);
}

// the picture: post fx driven by game state, then the render
function draw(dt) {
  const hp = state.healthFrac();
  // de-VHS: no grain, subtle CA only when threatened/hurt, gentler natural grade
  const ca = state.entityNear * 0.4 + player.damageFlash * 0.5;
  const vignette = 0.85 + (1 - hp) * 0.3 + state.entityNear * 0.2;
  const grain = 0;
  const damage = Math.min(1, player.damageFlash + state.entityNear * 0.12);
  postfx.update(dt, { ca, vignette, grain, damage });

  // behind the title the camera drifts a little, so the house is not a still
  if (!state.started) camera.rotation.y = titleYaw + Math.sin(performance.now() * 0.00017) * 0.07;

  if (dev) dev.update();
  postfx.render(dt);
}

function frameLoop() {
  requestAnimationFrame(frameLoop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!sim.paused) tick(dt);
  draw(dt);

  frame++;   // counted at the end, so a frame that throws midway does not count
}
frameLoop();

// ---------------------------------------------------------- loading gate
// The title, and so the start buttons, stay behind the loading screen until
// the assets are in. src/loading.js ({ progress, ready, onChange }) reports
// them when it exists; without it the texture and model loads are watched
// through three's own loading manager. Either way the wait is capped, so a
// file that never arrives cannot keep the player out.
const LOAD_CAP_MS = 45000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function watchLoads() {
  const m = THREE.DefaultLoadingManager;
  let loaded = 0, total = 0, done;
  const ready = new Promise((r) => { done = r; });
  m.onStart = m.onProgress = (url, l, t) => { loaded = l; total = t; hud.setLoading(t ? (l / t) * 0.95 : 0); };
  m.onLoad = () => done();
  m.onError = (url) => { if (DEV_MODE) console.warn('[wahmirs] did not load: ' + url); };
  setTimeout(() => { if (total === 0) done(); }, 1500);   // nothing was ever asked for
  return ready;
}

async function loadGate() {
  let ready;
  try {
    const mod = await import('./loading.js');
    const loading = mod.loading || mod.default || mod;
    const show = () => hud.setLoading((typeof loading.progress === 'function' ? loading.progress() : loading.progress) * 0.95);
    if (loading.onChange) loading.onChange(show);
    show();
    ready = Promise.resolve(loading.ready);
  } catch (e) {
    ready = watchLoads();
  }
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  // the creatures too: one of each is compiled and uploaded behind the loading
  // screen, so the first one met in the house costs no hitch
  const cast = rig.prewarm(postfx.stage, scene, camera).catch((e) => { if (DEV_MODE) console.warn('[wahmirs] creature warm-up failed', e); });
  await Promise.race([Promise.all([ready, fonts, audio.whenLoaded(), cast]), sleep(LOAD_CAP_MS)]);
  if (postfx.warm) postfx.warm();
  // a few frames with everything in, so shaders compile behind the loading screen
  const f = frame;
  while (frame < f + 4) await sleep(30);
  flow.refreshTitle();
  hud.hideLoading();
}
const loaded = loadGate();

// dev hooks for tools and visual checks (no pointer lock required)
window.__wahmirs = {
  scene, camera, renderer, world, player, postfx, state, audio, hud, story, enemies, weapons, phone, cumbert, night, flow, dev, THREE,
  sim,
  loaded,
  get frame() { return frame; },
  startDev(kind) { flow.startDev(kind); },
  tp(x, z, yaw, pitch = 0) {
    camera.position.set(x, 1.7, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  },
};
window.__ashgrove = window.__wahmirs;   // the name the tools still use

// the scripted five-night smoke run behind npm run smoke (?dev=1&smoke=1)
if (DEV_MODE && query.get('smoke') === '1') {
  import('./smoke.js').then((m) => m.runSmoke(window.__wahmirs));
}

// one scripted scenario behind npm run scenarios (?dev=1&scenario=<name>)
if (DEV_MODE && query.get('scenario')) {
  import('./dev/scenarios/index.js').then((m) => m.run(query.get('scenario')));
}
