// enemies/body.js - how the creatures look and move. Every one of them is a
// skinned model (rig.js, creature-cast.js); this file reads what an enemy is
// doing off its own fields and picks the clip for it. The Enemy class (base.js)
// owns behavior and delegates here, so looks can change without touching it.
// Every function takes the enemy it works on.
//
// While the models load, or when a file fails, an enemy wears a stand-in of
// simple shapes and changes into its model as soon as there is one.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import { rig } from './rig.js';

const SHAMBLERS = ['shambler', 'shambler_b', 'shambler_c'];
const BODILESS = ['peal', 'sickle'];
const STILL = 0.25;          // m/s below which a creature stands
const TELEPORT = 15;         // m/s above which it did not walk there
const LOOK_RANGE = 10;       // meters within which it watches a player it can see
const LIE_SECS = 4;          // a body lies there this long after its fall,
const DISSOLVE_SECS = 1.5;   // then is gone in this long
const FALL_BACK = 1.8;       // meters of floor behind it that a body of 1.8 m falls onto

// ---- dressing -----------------------------------------------------------
// the cast member an enemy plays; the shamblers take turns between those there are
function castOf(enemy) {
  if (enemy.type !== 'shambler') return enemy.type;
  const there = SHAMBLERS.filter((k) => rig.has(k));
  return there.length ? there[enemy.id % there.length] : SHAMBLERS[0];
}

export function build(enemy) {
  if (rig.has(castOf(enemy))) { dress(enemy); return; }
  if (BODILESS.includes(enemy.type)) enemy.parts = signal();
  else enemy.buildStandIn();
  dressLater(enemy);
}

function dressLater(enemy) {
  const loading = rig.ready;
  loading.then(() => {
    if (enemy.gone || enemy.dying) return;
    if (rig.ready !== loading) dressLater(enemy);
    else if (rig.has(castOf(enemy))) { undress(enemy); dress(enemy); }
  });
}

// take the stand-in off again; its textures are shared and stay
function undress(enemy) {
  for (const o of [...enemy.group.children]) {
    enemy.group.remove(o);
    o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
  }
}

function dress(enemy) {
  const actor = rig.acquire(castOf(enemy), { seed: enemy.id % 11 * 1.7 + 1, at: enemy.id * 0.37 });
  actor.root.scale.setScalar(1 / enemy.scale);   // the models are built to size
  actor.play('idle'); actor.update(1e-4);        // on its feet before anybody sees it
  enemy.group.add(actor.root);
  enemy.actor = actor;
  enemy.group.position.y = 0;
  // what the behavior code writes to: animate() reads it from here
  enemy.parts = BODILESS.includes(enemy.type) ? signal() : puppet();
  enemy.mat = { opacity: enemy.type === 'stalker' ? (enemy.opacity || 0) : 1 };
  enemy.faceMats = []; enemy.hairMat = null;
  enemy.eyeMat = { emissiveIntensity: 1 };
  enemy._at = null; enemy._v = 0; enemy._cd = enemy.attackCd || 0; enemy._flash = 0; enemy._blow = 0;
}

const signal = () => ({ core: { material: { opacity: 0 }, position: new THREE.Vector3() } });
function puppet() {
  const parts = {};
  for (const n of ['torso', 'head', 'headPivot', 'armL', 'armR', 'legL', 'legR']) parts[n] = { position: new THREE.Vector3(), rotation: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1) };
  return parts;
}

// it leaves the house for good
export function dispose(enemy) {
  enemy.gone = true;
  if (enemy.actor) { rig.release(enemy.actor); enemy.actor = null; }
  else undress(enemy);
}

// ---- what it is doing ---------------------------------------------------
// The state whose clip an enemy should show (see creature-cast.js), from the
// fields its behavior keeps. moving: it really covers ground.
export function stateOf(enemy, moving) {
  if (enemy.animState === 'swing') return 'idle';   // under the clip of the blow itself
  if (enemy.animState) return enemy.animState === 'walk' && !moving ? 'idle' : enemy.animState;   // Jeyan says it himself
  if (enemy.startled > 0) return 'windup';
  if (enemy.stagger > 0) return 'stunned';
  const mind = enemy.brain ? enemy.brain.mode : 'patrol';
  if (moving) return mind === 'hunt' || enemy.fleeT > 0 ? 'hunt' : 'walk';
  if (enemy.sleepT > 0 || enemy.mode === 'dormant') return 'idle';
  if (mind === 'hunt') return 'ready';
  return mind === 'patrol' ? 'idle' : 'search';
}

// called at the top of every Enemy.update, also while it sleeps
export function animate(enemy, dt, ctx) {
  const a = enemy.actor;
  if (!a || enemy.dying || dt <= 0) return;
  if (BODILESS.includes(enemy.type)) { flicker(enemy, dt, ctx); return; }
  const { x, z } = enemy.group.position, was = enemy._at;
  if (was) {
    const v = Math.hypot(x - was.x, z - was.z) / dt;
    if (v < TELEPORT) enemy._v += (v - enemy._v) * Math.min(1, dt * 12);
    was.x = x; was.z = z;
  } else enemy._at = { x, z };

  a.play(stateOf(enemy, enemy._v > STILL), enemy._v);
  // a blow that is shown coming: the clip lands with it
  if (enemy.swingT > 0 && !enemy._swung) a.once('attack', { strike: true, lead: enemy.swingT });
  // any other landed just now: its cooldown jumped up
  else if (enemy.attackCd > enemy._cd + 0.05 && !enemy._swung) {
    const twist = a.clips.has('catch') && enemy._blow++ % 2 ? 'catch' : 'attack';
    a.once(twist, { secs: enemy.attackInterval * 0.95, strike: true });
  }
  enemy._swung = enemy.swingT > 0;
  enemy._cd = enemy.attackCd;
  // hit: a wince, unless it is busy striking or charging
  const flash = enemy.hitFlash > 0 ? 1 : 0;
  if (flash && !enemy._flash && !a.shot && !['windup', 'charge', 'stunned'].includes(a.state)) a.once('hit');
  if (flash !== enemy._flash) a.flash(flash);
  enemy._flash = flash;
  if (enemy.health < enemy.maxHealth) a.bleed(0.5 * (1 - enemy.health / enemy.maxHealth));
  if (enemy.type === 'stalker') a.fade(Math.min(1, enemy.mat.opacity / 0.8));
  a.update(dt, watched(enemy, ctx), enemy.parts.headPivot.rotation.z);
}

// the point its head turns to: the player's face, if it knows where that is
function watched(enemy, ctx) {
  const p = ctx && ctx.playerPos;
  if (!p || ctx.state.hidden || enemy.sleepT > 0 || enemy.mode === 'dormant' || enemy.mode === 'stunned') return null;
  if (enemy.brain) return enemy.brain.sees ? p : null;
  return Math.hypot(p.x - enemy.pos.x, p.z - enemy.pos.z) < LOOK_RANGE && enemy.world.los(enemy.pos.x, enemy.pos.z, p.x, p.z) ? p : null;
}

// Peal drifts, facing whoever it comes for; Sickle is torn into the picture
function flicker(enemy, dt, ctx) {
  const a = enemy.actor, { opacity } = enemy.parts.core.material, t = a._time;
  a.root.visible = opacity > 0;
  if (!opacity) return;
  if (enemy.type === 'peal') {
    a.fade(opacity * 5);
    const p = ctx.playerPos;
    a.root.rotation.y = Math.atan2(p.x - enemy.pos.x, p.z - enemy.pos.z) + 0.12 * Math.sin(t * 0.9);
    a.root.position.y = 0.07 + 0.04 * Math.sin(t * 1.3);
  } else {
    a.fade(opacity * 6);
    const n = Math.floor(t * 14), jump = Math.sin(n * 127.1) * 43758.5453;
    a.root.position.x = (jump - Math.floor(jump) - 0.5) * 0.14;
    a.root.rotation.y = n * 2.4;
  }
  a.play('idle');
  a.update(dt);
}

// ---- the catch ----------------------------------------------------------
// A catch scene (catch.js) holds the creature and poses it every tick; its own
// behavior does not run meanwhile. clip: a state in the cast table; strike: play
// it once, now; at: the world point it stares at; tilt: how far it leans over,
// from its feet; roll: the cock of its head; jaw, fade, glow, shine and grip as in rig.js.
export function poseCatch(enemy, dt, { clip = 'idle', strike = false, at = null, tilt = 0, roll = 0, jaw = null, fade = 1, glow = 1, shine, grip = null }) {
  enemy.group.visible = true;
  const a = enemy.actor;
  if (!a) {
    if (enemy.type === 'stalker') for (const m of [enemy.mat, enemy.hairMat, ...enemy.faceMats]) if (m) m.opacity = fade;
    if (enemy.parts.headPivot) enemy.parts.headPivot.rotation.z = roll;
    return;
  }
  a.root.visible = true;
  a.root.position.set(0, 0, 0);
  a.root.rotation.set(tilt, 0, 0);
  a.flash(0); a.fade(fade); a.eyes(glow); a.shine(shine);
  a.gape = jaw; a.crane = 2;
  a.grip = grip || { k: 0, l: null, r: null };
  if (strike) a.once(clip, { strike: true, hold: true }); else if (!a.shot || a.shot.state !== clip) { a.shot = null; a.play(clip); }
  a.update(dt, at, roll);
}

// back on its own feet
export function dropCatch({ actor: a }) {
  if (!a) return;
  a.root.rotation.set(0, 0, 0);
  a.shine(); a.gape = null; a.crane = 1; a.shot = null; a.grip = { k: 0, l: null, r: null };
}

// where its face is in the world, or null when it has none to look at
export function faceOf(enemy, out) {
  if (enemy.actor) return enemy.actor.face(out);
  if (enemy.gone) return null;
  const head = enemy.parts.headPivot;
  if (!head) return null;
  head.updateWorldMatrix(true, false);
  return out.set(0, 0, 0.16).applyMatrix4(head.matrixWorld);
}

// ---- death --------------------------------------------------------------
export function updateDeath(enemy, dt) {
  const a = enemy.actor, g = enemy.group;
  enemy.dyingT += dt;
  if (!a) {
    // the stand-in crumples forward and sinks into the floor
    const k = Math.min(1, enemy.dyingT / 1.2);
    g.rotation.x = k * 1.4;
    g.position.y = -k * 0.9;
    g.scale.setScalar(enemy.scale * (1 - k * 0.2));
    if (enemy.dyingT > 1.6) enemy.removeMe = true;
    return;
  }
  const { clip } = a.clips.get('death');
  if (!enemy._fall) {
    a.flash(0); a.eyes(0); a.fade(1); a.bleed(0.6);
    a.once('death', { hold: true });
    enemy._fall = fallShift(enemy);
  }
  if (enemy.dyingT < 1) { g.position.x += enemy._fall.x * dt; g.position.z += enemy._fall.z * dt; }
  a.update(dt);
  const gone = (enemy.dyingT - clip.duration - LIE_SECS) / DISSOLVE_SECS;
  if (gone > 0) a.fade(1 - Math.min(1, gone));
  if (gone >= 1) enemy.removeMe = true;
}

// It falls on its back. With a wall behind it, it stumbles forward as it goes
// down, so it does not end up lying through the wall. Returns { x, z } meters.
function fallShift({ world, pos, facing, actor }) {
  const back = FALL_BACK * (actor.recipe.scale || 1), sx = Math.sin(facing), sz = Math.cos(facing);
  const room = (d) => world.firstHit(pos.x, pos.z, pos.x + sx * d, pos.z + sz * d) * Math.abs(d);
  const short = Math.min(back - Math.min(back, room(-back)), Math.max(0, room(back) - 0.4));
  return { x: sx * short, z: sz * short };
}

// ---- the stand-in -------------------------------------------------------
// a plain dark figure of simple shapes, shown only until the models are loaded
export function buildStandIn(enemy) {
  const mat = MAT.makeFleshMaterial({ seed: 10 });   // one skin for all of them: it is baked once
  mat.color.setHex(enemy.color);
  enemy.mat = mat;

  // torso as a small group: a tapered body capsule with a broader chest and a
  // pelvis sphere, so it reads as an anatomical trunk, not a single tube
  const torso = new THREE.Group(); torso.position.y = 1.1;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.6, 8, 14), mat); body.castShadow = true;
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), mat); chest.position.y = 0.3; chest.scale.set(1.18, 0.78, 0.82); chest.castShadow = true;
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), mat); pelvis.position.y = -0.34; pelvis.scale.set(1.08, 0.82, 0.92); pelvis.castShadow = true;
  torso.add(body, chest, pelvis);

  // arms: pivot groups hung from the shoulder, smooth capsule + a gaunt hand
  const mkArm = () => {
    const g = new THREE.Group();
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.8, 6, 10), mat); upper.position.y = -0.42; upper.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 7), mat); hand.position.y = -0.86; hand.scale.set(0.8, 1.35, 0.55); hand.castShadow = true;
    g.add(upper, hand); return g;
  };
  const armL = mkArm(); armL.position.set(-0.25, 1.55, 0);
  const armR = mkArm(); armR.position.set(0.25, 1.55, 0);

  // legs: pivot groups from the hip, capsule thigh + a foot
  const mkLeg = () => {
    const g = new THREE.Group();
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.82, 6, 10), mat); thigh.position.y = -0.45; thigh.castShadow = true;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.22), mat); foot.position.set(0, -0.9, 0.04); foot.castShadow = true;
    g.add(thigh, foot); return g;
  };
  const legL = mkLeg(); legL.position.set(-0.11, 0.92, 0);
  const legR = mkLeg(); legR.position.set(0.11, 0.92, 0);

  // head + face ride on a pivot so the whole face jerks/tilts as one piece;
  // an elongated skull with a protruding jaw
  const headPivot = new THREE.Object3D();
  headPivot.position.y = enemy.headY != null ? enemy.headY : 1.64;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), mat);
  head.scale.set(0.92, 1.16, 1.0); head.castShadow = true;
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 9), mat); jaw.position.set(0, -0.1, 0.04); jaw.scale.set(0.85, 0.62, 0.95); jaw.castShadow = true;
  headPivot.add(head, jaw);

  enemy.group.add(torso, armL, armR, legL, legR, headPivot);
  enemy.parts = { torso, head, headPivot, armL, armR, legL, legR, body, chest, pelvis, jaw };

  enemy._buildFace(headPivot);
  if (enemy.type !== 'stalker') enemy._addWounds();   // ghosts do not bleed
  if (enemy.hasHair) enemy._buildHair(headPivot);
}

// wet dark-red gashes across the torso
export function addWounds(enemy) {
  const woundMat = new THREE.MeshStandardMaterial({ color: 0x2a0705, roughness: 0.35, metalness: 0, emissive: 0x1a0402, emissiveIntensity: 0.5 });
  for (let i = 0; i < 4; i++) {
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.05 + Math.random() * 0.05, 6, 5), woundMat);
    w.position.set((Math.random() - 0.5) * 0.34, 0.82 + Math.random() * 0.6, 0.17 + Math.random() * 0.03);
    w.scale.set(1, 1.3, 0.35);
    enemy.group.add(w);
  }
}

// sunken glowing eyes + a wide lipless grin full of teeth (local coords are
// relative to the head center at the pivot origin)
export function buildFace(enemy, headPivot) {
  enemy.eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(enemy.eyeColor), emissiveIntensity: enemy.eyeGlow != null ? enemy.eyeGlow : 4.2, roughness: 1, metalness: 0 });
  enemy.faceMats.push(enemy.eyeMat);
  const eyeGeo = new THREE.SphereGeometry(0.072, 9, 7);
  const eyeL = new THREE.Mesh(eyeGeo, enemy.eyeMat); eyeL.position.set(-0.088, 0.035, 0.155);
  const eyeR = new THREE.Mesh(eyeGeo, enemy.eyeMat); eyeR.position.set(0.088, 0.035, 0.155);
  // dark recessed band so the eyes read as set into the skull
  const socketMat = new THREE.MeshBasicMaterial({ color: 0x050505 }); enemy.faceMats.push(socketMat);
  const socket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.02), socketMat); socket.position.set(0, 0.045, 0.12);
  // wide toothy grin, nearly ear to ear
  const grin = new THREE.Group(); grin.position.set(0, -0.13, 0.145);
  const mouthMat = new THREE.MeshBasicMaterial({ color: 0x080302 }); enemy.faceMats.push(mouthMat);
  grin.add(new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.12, 0.03), mouthMat));
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xb2a892, emissive: 0x4c463a, emissiveIntensity: 1.2, roughness: 0.5 });
  enemy.faceMats.push(toothMat); enemy.toothMat = toothMat;
  const nT = 9, span = 0.28;
  for (let i = 0; i < nT; i++) {
    const x = -span / 2 + (i / (nT - 1)) * span;
    const tTop = new THREE.Mesh(new THREE.ConeGeometry(0.021, 0.075, 4), toothMat); tTop.position.set(x, 0.036, 0.008); tTop.rotation.x = Math.PI; grin.add(tTop);
    const tBot = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.062, 4), toothMat); tBot.position.set(x, -0.036, 0.008); grin.add(tBot);
  }
  headPivot.add(eyeL, eyeR, socket, grin);
  enemy.parts.eyeL = eyeL; enemy.parts.eyeR = eyeR; enemy.parts.grin = grin; enemy.parts.socket = socket;
}

// long stringy hair draping from the head, biased over the face
export function buildHair(enemy, headPivot) {
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1, metalness: 0 });
  enemy.hairMat = hairMat;
  const len = enemy.hairLen != null ? enemy.hairLen : 0.8;
  const grp = new THREE.Group();
  const n = 20;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2;
    const front = Math.cos(ang) > 0.1;            // +z is the face side
    const r = 0.12 + Math.random() * 0.04;
    const L = len * (front ? 0.85 + Math.random() * 0.55 : 0.45 + Math.random() * 0.4);
    const strand = new THREE.Mesh(new THREE.BoxGeometry(0.02, L, 0.016), hairMat);
    strand.position.set(Math.sin(ang) * r, 0.16 - L / 2, Math.cos(ang) * r);
    strand.rotation.z = (Math.random() - 0.5) * 0.25;
    strand.rotation.x = (Math.random() - 0.5) * 0.15;
    grp.add(strand);
  }
  headPivot.add(grp);
  enemy.parts.hair = grp;
}

// ---- gestures -----------------------------------------------------------
// Behavior code calls these every frame. They swing the limbs of a stand-in;
// a model only takes the tilt of the head from them, the clips do the rest.
export function walkAnim(enemy, dt, intensity = 1, lurch = 0.2) {
  enemy.walkPhase += dt * (4 + enemy.speed) * intensity;
  const s = Math.sin(enemy.walkPhase), c = Math.cos(enemy.walkPhase * 0.5);
  const { armL, armR, legL, legR, torso, headPivot } = enemy.parts;
  if (!torso) return;
  legL.rotation.x = s * 0.6 * intensity; legR.rotation.x = -s * 0.6 * intensity;
  armL.rotation.x = -s * 0.4 * intensity + lurch; armR.rotation.x = s * 0.4 * intensity + lurch;
  torso.rotation.x = lurch * 0.5 + Math.abs(c) * 0.05;
  headPivot.rotation.z = lurch * 0.3 + Math.sin(enemy.walkPhase * 0.5) * 0.05;
  if (!enemy.actor && intensity > 0.01) enemy.group.position.y = Math.abs(s) * 0.04;
}

// standing still, with a jerk of the head about twice a second
export function idleTwitch(enemy, dt) {
  enemy.walkPhase += dt * 2;
  const { headPivot, armR } = enemy.parts;
  if (Math.random() < 2.4 * dt) headPivot.rotation.z = (Math.random() - 0.5) * 0.9;
  if (Math.random() < 1.2 * dt) armR.rotation.x = (Math.random() - 0.5) * 0.7;
}
