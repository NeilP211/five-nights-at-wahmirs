// main.js - bootstrap + game loop. This early version renders a single test
// room so the flashlight-in-fog look can be verified before the full floor and
// systems are wired in. It will grow to compose World, Player, enemies, etc.

import * as THREE from 'three';
import { createPostFX } from './postfx.js';
import * as MAT from './materials.js';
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

const scene = new THREE.Scene();
const FOG_COLOR = 0x080b0d;
scene.background = new THREE.Color(FOG_COLOR);
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.11);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 60);
camera.position.set(0, 1.7, 4);

// --- low ambient so the dark is the default --------------------------------
const ambient = new THREE.AmbientLight(0x141a1e, 0.2);
scene.add(ambient);
const hemi = new THREE.HemisphereLight(0x10161a, 0x05070a, 0.1);
scene.add(hemi);

// --- flashlight (spotlight parented to camera) -----------------------------
const FLASH_BASE = 95;
const flashlight = new THREE.SpotLight(0xf4ecd6, FLASH_BASE, 26, Math.PI * 0.20, 0.6, 1.3);
flashlight.position.set(0, 0, 0.1);
flashlight.castShadow = true;
flashlight.shadow.mapSize.set(1024, 1024);
flashlight.shadow.camera.near = 0.2;
flashlight.shadow.camera.far = 22;
flashlight.shadow.bias = -0.0004;
const flashTarget = new THREE.Object3D();
flashTarget.position.set(0, 0, -1);
camera.add(flashlight);
camera.add(flashTarget);
flashlight.target = flashTarget;
scene.add(camera);

// --- test room -------------------------------------------------------------
function buildTestRoom() {
  const W = 10, D = 12, H = 3.3;
  const room = new THREE.Group();

  const floorMat = MAT.makeFloorMaterial({ repeat: [4, 5] });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  room.add(floor);

  const ceilMat = MAT.makeCeilingMaterial({ repeat: [4, 5] });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  ceil.receiveShadow = true;
  room.add(ceil);

  const wallMat = MAT.makeWallMaterial({ repeat: [3, 1.4] });
  const mkWall = (w, h, x, y, z, ry) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), wallMat);
    m.position.set(x, y, z); m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    room.add(m);
  };
  mkWall(W, H, 0, H / 2, -D / 2, 0);       // back
  mkWall(W, H, 0, H / 2, D / 2, 0);        // front
  mkWall(D, H, -W / 2, H / 2, 0, Math.PI / 2);  // left
  // right wall split to leave a doorway into a dark "hallway"
  mkWall(4, H, W / 2, H / 2, -4, Math.PI / 2);
  mkWall(4, H, W / 2, H / 2, 4, Math.PI / 2);

  // a hallway stub beyond the doorway, with a red glow at its end
  const hall = new THREE.Group();
  hall.position.set(W / 2 + 4, 0, 0);
  const hFloor = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), floorMat);
  hFloor.rotation.x = -Math.PI / 2; hFloor.receiveShadow = true; hall.add(hFloor);
  const hCeil = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), ceilMat);
  hCeil.rotation.x = Math.PI / 2; hCeil.position.y = H; hall.add(hCeil);
  const hb = new THREE.Mesh(new THREE.BoxGeometry(8, H, 0.3), wallMat);
  hb.position.set(0, H / 2, -1.5); hb.castShadow = true; hb.receiveShadow = true; hall.add(hb);
  const hf = new THREE.Mesh(new THREE.BoxGeometry(8, H, 0.3), wallMat);
  hf.position.set(0, H / 2, 1.5); hf.castShadow = true; hf.receiveShadow = true; hall.add(hf);
  const hend = new THREE.Mesh(new THREE.BoxGeometry(0.3, H, 3), wallMat);
  hend.position.set(4, H / 2, 0); hend.castShadow = true; hend.receiveShadow = true; hall.add(hend);
  // red exit glow
  const exitGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.4), MAT.makeEmissiveMaterial(MAT.PALETTE.bloodGlow, 3.2));
  exitGlow.position.set(3.8, 1.6, 0); exitGlow.rotation.y = -Math.PI / 2; hall.add(exitGlow);
  const exitLight = new THREE.PointLight(0x9a1f18, 6, 9, 2);
  exitLight.position.set(3.4, 1.6, 0); hall.add(exitLight);
  room.add(hall);

  return room;
}
scene.add(buildTestRoom());

// --- a flickering sick-green fixture ---------------------------------------
const greenFixture = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.3), MAT.makeEmissiveMaterial(MAT.PALETTE.sickGreen, 2.5));
greenFixture.position.set(-3, 3.05, -5.6);
scene.add(greenFixture);
const greenLight = new THREE.PointLight(0x7ea33f, 5, 11, 2);
greenLight.position.set(-3, 2.9, -5);
scene.add(greenLight);

// dust motes near the green light (cheap particle system)
function makeMotes(count, area, color, around) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = around.x + (Math.random() - 0.5) * area;
    pos[i * 3 + 1] = around.y + (Math.random() - 0.5) * area * 0.8;
    pos[i * 3 + 2] = around.z + (Math.random() - 0.5) * area;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color, size: 0.025, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
  const p = new THREE.Points(g, m);
  p.userData.base = pos.slice();
  return p;
}
const motes = makeMotes(140, 5, 0x9fb56a, new THREE.Vector3(-3, 1.8, -5));
scene.add(motes);

// --- postfx ----------------------------------------------------------------
const postfx = createPostFX(renderer, scene, camera);

// --- minimal look-around for verification (full controls come in player.js)
let yaw = 0, pitch = 0;
let dragging = false;
canvas.addEventListener('mousedown', () => { dragging = true; });
window.addEventListener('mouseup', () => { dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * 0.0025;
  pitch -= e.movementY * 0.0025;
  pitch = Math.max(-1.2, Math.min(1.2, pitch));
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  postfx.setSize(window.innerWidth, window.innerHeight);
});

// hide loading once first frame is up
const loading = document.getElementById('loading');

const clock = new THREE.Clock();
let frame = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  frame++;

  // camera look
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  camera.quaternion.copy(q);

  // flashlight flicker (subtle) + battery feel
  flashlight.intensity = FLASH_BASE * (0.93 + Math.sin(t * 30) * 0.02 + (Math.random() - 0.5) * 0.05);

  // green fixture: stuttering failing fluorescent
  const buzz = Math.sin(t * 47) * 0.5 + 0.5;
  let flick = 0.6 + buzz * 0.4;
  if (Math.random() < 0.015) flick = 0.05;            // brief death
  if (Math.sin(t * 2.3) > 0.97) flick *= 0.2;
  greenLight.intensity = 5 * flick;
  greenFixture.material.emissiveIntensity = 2.5 * flick;

  // motes drift
  const arr = motes.geometry.attributes.position.array;
  const base = motes.userData.base;
  for (let i = 0; i < arr.length; i += 3) {
    arr[i + 1] = base[i + 1] + Math.sin(t * 0.6 + i) * 0.15;
    arr[i] = base[i] + Math.sin(t * 0.3 + i * 0.7) * 0.08;
  }
  motes.geometry.attributes.position.needsUpdate = true;

  // postfx params
  const ca = 0.15 + Math.sin(t * 0.5) * 0.05;
  postfx.update(dt, { ca, vignette: 1.0, grain: 0.085, damage: 0 });

  if (audio.ready) audio.update(dt, camera);
  postfx.render(dt);

  if (frame === 2 && loading) loading.classList.add('hidden');
}
animate();

// expose for debugging / screenshots
window.__ashgrove = { scene, camera, renderer, postfx, state, audio, THREE };
