// enemies/body.js - how the creatures look and move their limbs: the stylized
// low-poly humanoid silhouette (the dark and fog hide detail), wounds, the face,
// hair, and the lurching walk and idle twitch. The Enemy class (base.js) owns
// behavior and delegates here, so looks can change without touching behavior.
// Every function takes the enemy it works on.

import * as THREE from 'three';
import * as MAT from '../materials.js';

// ---- silhouette ---------------------------------------------------------
export function buildMesh(enemy) {
  const mat = MAT.makeFleshMaterial({ color: enemy.color, seed: 10 + enemy.id });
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

// ---- animation ----------------------------------------------------------
export function walkAnim(enemy, dt, intensity = 1, lurch = 0.2) {
  enemy.walkPhase += dt * (4 + enemy.speed) * intensity;
  const s = Math.sin(enemy.walkPhase), c = Math.cos(enemy.walkPhase * 0.5);
  const { armL, armR, legL, legR, torso, headPivot } = enemy.parts;
  if (legL) { legL.rotation.x = s * 0.6 * intensity; legR.rotation.x = -s * 0.6 * intensity; }
  if (armL) { armL.rotation.x = -s * 0.4 * intensity + lurch; armR.rotation.x = s * 0.4 * intensity + lurch; }
  if (torso) torso.rotation.x = lurch * 0.5 + Math.abs(c) * 0.05;
  if (headPivot) headPivot.rotation.z = lurch * 0.3 + Math.sin(enemy.walkPhase * 0.5) * 0.05;
  if (headPivot && Math.random() < 0.03) headPivot.rotation.z = (Math.random() - 0.5) * 0.7; // sudden sickening head jerk
  if (intensity > 0.01) enemy.group.position.y = Math.abs(s) * 0.04;
}

export function idleTwitch(enemy, dt) {
  enemy.walkPhase += dt * 2;
  const { headPivot, armR } = enemy.parts;
  if (Math.random() < 0.04 && headPivot) headPivot.rotation.z = (Math.random() - 0.5) * 0.9;
  if (Math.random() < 0.02 && armR) armR.rotation.x = (Math.random() - 0.5) * 0.7;
}
