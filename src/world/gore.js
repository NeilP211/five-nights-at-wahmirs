// world/gore.js - blood on the floor while the game runs: the spatter under a
// creature that is hit and the pool where one dies. Everything is pooled: a
// handful of textures and materials made once, one shared quad, and a capped
// ring of meshes that is reused, so a long fight allocates nothing.

import * as THREE from 'three';
import * as MAT from '../materials.js';

const SPATTER_VARIANTS = 4;
const SPATTER_MAX = 60;
const POOL_VARIANTS = 6;
const POOL_MAX = 24;

const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export function initBlood(world) {
  // wet, light-catching blood: low roughness so the flashlight glints off it,
  // and a faint red emissive so it still reads in near-dark
  const spatterMats = [];
  for (let i = 0; i < SPATTER_VARIANTS; i++) {
    spatterMats.push(new THREE.MeshStandardMaterial({
      map: MAT.makeStainTexture({ type: 'blood', seed: 300 + i * 7 }),
      color: 0xe85038, emissive: 0xd20f04, emissiveIntensity: 2.1, roughness: 0.18, metalness: 0,
      transparent: true, depthWrite: false, opacity: 0.96,
    }));
  }
  world._gore = { spatterMats, spatters: [], nextSpatter: 0, poolMats: new Map(), pools: [], nextPool: 0 };
}

function ringMesh(world, list, max, cursor) {
  const g = world._gore;
  let m;
  if (list.length < max) {
    m = new THREE.Mesh(quad);
    world.group.add(m);
    list.push(m);
  } else {
    m = list[g[cursor] % max];
    g[cursor]++;
  }
  return m;
}

export function bloodSpatter(world, x, z, size = 0.7) {
  const g = world._gore;
  if (!g) return;
  const m = ringMesh(world, g.spatters, SPATTER_MAX, 'nextSpatter');
  m.material = g.spatterMats[(Math.random() * g.spatterMats.length) | 0];
  m.scale.set(size, 1, size);
  m.rotation.y = Math.random() * Math.PI * 2;
  m.position.set(x + (Math.random() - 0.5) * 0.6, 0.04 + Math.random() * 0.02, z + (Math.random() - 0.5) * 0.6);
}

// a flat stain on the floor ('blood', 'water' or 'scratch'); returns its mesh
export function floorDecal(world, type, x, z, size, seed = 1) {
  const g = world._gore;
  if (!g) return null;
  const key = type + ':' + (seed % POOL_VARIANTS);
  let mat = g.poolMats.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({ map: MAT.makeStainTexture({ type, seed: (seed % POOL_VARIANTS) + 1 }), transparent: true, depthWrite: false, opacity: 0.85 });
    g.poolMats.set(key, mat);
  }
  const m = ringMesh(world, g.pools, POOL_MAX, 'nextPool');
  m.material = mat;
  m.scale.set(size, 1, size);
  m.rotation.y = seed * 1.7;
  m.position.set(x, 0.02, z);
  return m;
}
