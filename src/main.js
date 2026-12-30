// main.js - composition, the frame loop and the dev hooks. Builds the world,
// player, audio, post fx, hud and story into a playable floor of Ashgrove.
// The renderer and scene come from gfx.js; game flow and input live in flow.js.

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
import { state } from './state.js';

const canvas = document.getElementById('game');
const gfx = createGfx(canvas);
const { renderer, scene, camera } = gfx;

// systems
const world = new World(scene);
const hud = new HUD();
const story = new Story();
const player = new Player(camera, world, canvas, { state, audio, hud, story });
const postfx = createPostFX(renderer, scene, camera);
gfx.onResize = (w, h) => postfx.setSize(w, h);
const enemies = new EnemyManager(world, audio);
const weapons = new Weapons({ camera, state, audio, hud, world, enemies, player });
const phone = new Phone(camera, { state, audio, enemies, world });
phone.onWard = () => enemies.wardPeal();   // ward pulse flings Peal back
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
// hides the panel). Remove dev.js and these two lines to revert.
const query = new URLSearchParams(location.search);
const DEV_MODE = query.get('dev') === '1';
const dev = DEV_MODE ? new DevMode({ scene, camera, state, player, world, enemies, weapons, audio, hud }) : null;

const flow = createFlow({ canvas, state, hud, audio, story, world, player, enemies, weapons, phone, night });

// ----------------------------------------------------------------- loop
const clock = new THREE.Clock();
let frame = 0;
const loadingEl = document.getElementById('loading');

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
  if (audio.ready) audio.update(dt, camera);
  hud.update(dt, state);
}

// the picture: post fx driven by game state, then the render
function draw(dt) {
  const hp = state.healthFrac();
  // de-VHS: no grain, subtle CA only when threatened/hurt, gentler natural grade
  const ca = state.entityNear * 0.4 + player.damageFlash * 0.5;
  const vignette = 0.85 + (1 - hp) * 0.3 + state.entityNear * 0.2;
  const grain = 0;
  const damage = Math.min(1, player.damageFlash + state.entityNear * 0.12);
  postfx.update(dt, { ca, vignette, grain, damage, grade: 0.55 });

  if (dev) dev.update();
  postfx.render(dt);
}

function frameLoop() {
  requestAnimationFrame(frameLoop);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!sim.paused) tick(dt);
  draw(dt);

  frame++;   // counted at the end, so a frame that throws midway does not count
  if (frame === 2 && loadingEl) loadingEl.classList.add('hidden');
}
frameLoop();

// dev hooks for visual verification (no pointer lock required)
window.__ashgrove = {
  scene, camera, renderer, world, player, postfx, state, audio, hud, story, enemies, weapons, phone, cumbert, night, dev, THREE,
  sim,
  get frame() { return frame; },
  startDev() { flow.startGame(false); },
  tp(x, z, yaw, pitch = 0) {
    camera.position.set(x, 1.7, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  },
};

// the scripted five-night smoke run behind npm run smoke (?dev=1&smoke=1)
if (DEV_MODE && query.get('smoke') === '1') {
  import('./smoke.js').then((m) => m.runSmoke(window.__ashgrove));
}

// one scripted scenario behind npm run scenarios (?dev=1&scenario=<name>)
if (DEV_MODE && query.get('scenario')) {
  import('./dev/scenarios/index.js').then((m) => m.run(query.get('scenario')));
}
