// world/gore.js - what a fight leaves behind: the spatter under a creature that
// is hit, the pool where one dies and the holes of the shots that missed.
// Everything is pooled: a handful of textures and materials and a capped ring of
// meshes on one shared quad, all made up front, so a long fight allocates
// nothing and the first shot of it compiles nothing.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import { STAIR, floorY } from './layout.js';

const SPATTER_VARIANTS = 4;
const SPATTER_MAX = 60;
const POOL_VARIANTS = 6;
const POOL_MAX = 24;
const MARK_MAX = 48;

const UP = new THREE.Vector3(0, 1, 0);
const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// lit like the floor it lies on, and wet: a flashlight glints off it, the dark hides it
const wetBlood = (seed, spray, opacity) => new THREE.MeshStandardMaterial({
  map: MAT.makeStainTexture({ type: 'blood', seed, spray }),
  color: 0xe0e0e0, roughness: 0.35, metalness: 0, envMapIntensity: 0.12,   // with more of the sky in it, a pool far down the hall shines pale as water
  transparent: true, depthWrite: false, opacity,
});

export function initBlood(world) {
  const spatterMats = [], poolMats = [];
  for (let i = 0; i < SPATTER_VARIANTS; i++) spatterMats.push(wetBlood(300 + i * 7, true, 0.96));
  for (let i = 0; i < POOL_VARIANTS; i++) poolMats.push(wetBlood(i + 1, false, 0.95));
  const markMat = new THREE.MeshStandardMaterial({ map: MAT.makeBulletHoleTexture(), roughness: 0.95, metalness: 0, transparent: true, depthWrite: false });
  const ring = (max, mats) => Array.from({ length: max }, (_, i) => {
    const m = new THREE.Mesh(quad, mats[i % mats.length]);
    m.visible = false;
    m.receiveShadow = true;
    world.group.add(m);
    return m;
  });
  world._gore = {
    spatterMats, poolMats,
    spatters: ring(SPATTER_MAX, spatterMats), pools: ring(POOL_MAX, poolMats), marks: ring(MARK_MAX, [markMat]),
    next: { spatters: 0, pools: 0, marks: 0 },
  };
}

// the next mesh of a ring: an unused one, then the oldest
function take(g, ring) {
  const m = g[ring][g.next[ring]++ % g[ring].length];
  m.visible = true;
  return m;
}

// a new night, a retry and a new game start on clean floors
export function clearBlood(world) {
  const g = world._gore;
  for (const ring in g.next) {
    for (const m of g[ring]) m.visible = false;
    g.next[ring] = 0;
  }
}

// The cellar stair: a stain there lies on one tread, squeezed to its depth and
// between the walls. One on the landing above stays short of the first step.
function onTread(m, x, z, size, lift) {
  const { topX, run, mouth } = STAIR, wide = Math.min(size, mouth.w), play = (mouth.w - wide) / 2;
  m.scale.set(run, 1, wide);
  m.rotation.y = Math.random() < 0.5 ? 0 : Math.PI;
  const mid = topX + (Math.floor((x - topX) / run) + 0.5) * run;
  m.position.set(mid, floorY(mid, mouth.c) + lift, Math.max(mouth.c - play, Math.min(mouth.c + play, z)));
}
function shortOfStairs(x, z, size) {
  const { topX, mouth } = STAIR;
  return x < topX && Math.abs(z - mouth.c) < (mouth.w + size) / 2 ? Math.min(x, topX - size / 2) : x;
}

// Where the middle of a pool is while it is only `wide` across: under the body at
// fromX, or as far back from the first step as it has to be by now. It ends at toX.
export const poolX = (fromX, toX, wide) => Math.max(toX, Math.min(fromX, STAIR.topX - wide / 2));

export function bloodSpatter(world, x, z, size = 0.7) {
  const g = world._gore, m = take(g, 'spatters'), lift = 0.04 + Math.random() * 0.02;
  m.material = g.spatterMats[(Math.random() * g.spatterMats.length) | 0];
  const px = x + (Math.random() - 0.5) * 0.6, pz = z + (Math.random() - 0.5) * 0.6;
  if (floorY(px, pz) < 0) { onTread(m, px, pz, size, lift - 0.02); return; }
  m.scale.set(size, 1, size);
  m.rotation.y = Math.random() * Math.PI * 2;
  m.position.set(shortOfStairs(px, pz, size), lift, pz);
}

// the pool under a body; returns its meshes
export function bloodPool(world, x, z, size, seed = 1) {
  const g = world._gore;
  const next = (k) => { const m = take(g, 'pools'); m.material = g.poolMats[(seed + k) % POOL_VARIANTS]; return m; };
  if (floorY(x, z) < 0) {       // it has run down the treads: widest under the body
    const parts = [];
    for (const k of [-1, 0, 1, 2]) {
      const at = x + k * STAIR.run;
      if (floorY(at, z) === 0) continue;
      const m = next(k + 1);
      onTread(m, at, z, size * [0.5, 0.7, 0.55, 0.35][k + 1], 0.012);
      parts.push(m);
    }
    return parts;
  }
  const m = next(0);
  m.scale.set(size, 1, size);
  m.rotation.y = seed * 1.7;
  m.position.set(shortOfStairs(x, z, size), 0.03, z);
  return [m];
}

// a bullet hole at point p of a wall, the floor or the ceiling that faces along n
export function bulletMark(world, p, n, size) {
  if (world.windows.some((w) => Math.hypot(w.x - p.x, w.z - p.z) < w.width / 2 && p.y > w.sill && p.y < w.sill + w.height)) return;   // glass, not plaster
  const m = take(world._gore, 'marks');
  m.scale.set(size, 1, size);
  m.quaternion.setFromUnitVectors(UP, n);
  m.rotateY(Math.random() * Math.PI * 2);
  m.position.copy(p).addScaledVector(n, n.y > 0 ? 0.03 : 0.006);   // a rug has a thickness
}
