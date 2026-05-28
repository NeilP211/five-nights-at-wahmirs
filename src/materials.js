// materials.js - procedural textures and materials. No flat gray boxes.
// Everything here is generated in-code with canvas noise so the build has zero
// asset dependencies. Surfaces read as damp, rotten, grimy under the flashlight.
//
// Public interface (consumed by world.js, weapons.js, enemies/*):
//   PALETTE                                  - shared color table
//   rng(seed)                                - deterministic PRNG factory
//   makeNoiseTexture(opts)                   - low level fbm CanvasTexture
//   makeWallMaterial(opts)                   - peeling damp wallpaper / plaster
//   makeFloorMaterial(opts)                  - wet wood / tile, catches light
//   makeCeilingMaterial(opts)                - water-stained ceiling
//   makeWoodMaterial(opts)                   - furniture, doors, trim
//   makeMetalMaterial(opts)                  - pipes, frames, the axe
//   makeFabricMaterial(opts)                 - beds, curtains, rugs
//   makeConcreteMaterial(opts)               - basement / stairwell
//   makeFleshMaterial(opts)                  - enemy bodies
//   makeStainTexture(opts)                   - alpha decal (blood smear / water stain)
//   makeEmissiveMaterial(color, intensity)   - glowing sources (handled by bloom)
//   disposeAll()                             - free cached gpu memory
//
// opts is always an object. Common keys: color, repeat:[x,y], roughness,
// metalness, scale, seed, wet (0..1), rot (0..1).

import * as THREE from 'three';

export const PALETTE = {
  black:        0x05070a,
  slate:        0x12171b,
  slateBlue:    0x1a2730,
  plaster:      0x29281f,
  wallpaper:    0x2b2a22,
  bone:         0xc9c2b0,
  sickGreen:    0x7ea33f,
  sickGreenDim: 0x2f3d1a,
  blood:        0x6e1411,
  bloodGlow:    0x8f1a14,
  amber:        0xc1851f,
  amberGlow:    0xd99327,
  rust:         0x3a2418,
  damp:         0x0d1316,
  flesh:        0x6a5550,
  fleshPale:    0x8a8076,
};

// ---------------------------------------------------------------------------
// deterministic noise
// ---------------------------------------------------------------------------
export function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(t) { return t * t * (3 - 2 * t); }

// fbm height field in [0,1], size x size Float32Array
function fbmField(size, { octaves = 5, seed = 1, gain = 0.5, lacunarity = 2 } = {}) {
  const out = new Float32Array(size * size);
  let amp = 1, freq = 2, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = Math.max(2, Math.floor(freq));
    const r = rng(seed * 131 + o * 977);
    const grid = new Float32Array((cells + 1) * (cells + 1));
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells;
      const y0 = Math.floor(gy), fy = smooth(gy - y0);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells;
        const x0 = Math.floor(gx), fx = smooth(gx - x0);
        const a = grid[y0 * (cells + 1) + x0];
        const b = grid[y0 * (cells + 1) + x0 + 1];
        const c = grid[(y0 + 1) * (cells + 1) + x0];
        const d = grid[(y0 + 1) * (cells + 1) + x0 + 1];
        const top = a + (b - a) * fx;
        const bot = c + (d - c) * fx;
        out[y * size + x] += amp * (top + (bot - top) * fy);
      }
    }
    norm += amp; amp *= gain; freq *= lacunarity;
  }
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < out.length; i++) { out[i] /= norm; if (out[i] < mn) mn = out[i]; if (out[i] > mx) mx = out[i]; }
  const span = (mx - mn) || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / span;
  return out;
}

function newCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function hexToRgb(hex) {
  return { r: (hex >> 16) & 255, g: (hex >> 8) & 255, b: hex & 255 };
}

// height field -> normal map texture
function heightToNormal(field, size, strength = 2.2) {
  const c = newCanvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const _texCache = new Map();
const _disposables = [];

function cached(key, build) {
  if (_texCache.has(key)) return _texCache.get(key);
  const v = build();
  _texCache.set(key, v);
  return v;
}

// Core surface builder: returns { map, normalMap, roughnessMap }
function buildSurface(opts) {
  const size = opts.size || 256;
  const seed = opts.seed || 1;
  const base = hexToRgb(opts.color != null ? opts.color : 0x2a2a2a);
  const field = fbmField(size, { octaves: opts.octaves || 5, seed });
  const detail = fbmField(size, { octaves: 6, seed: seed * 7 + 3 });
  const wet = opts.wet != null ? opts.wet : 0.3;
  const rot = opts.rot != null ? opts.rot : 0.4;

  // albedo
  const ac = newCanvas(size), actx = ac.getContext('2d');
  const aimg = actx.createImageData(size, size);
  // roughness
  const rc = newCanvas(size), rctx = rc.getContext('2d');
  const rimg = rctx.createImageData(size, size);

  const rnd = rng(seed * 17 + 5);
  // a handful of dark rot blotches baked into a separate low field
  const blot = fbmField(size, { octaves: 3, seed: seed * 31 + 11 });

  for (let i = 0; i < size * size; i++) {
    const h = field[i];
    const d = detail[i];
    // shading: darker in crevices, slight grime
    let shade = 0.45 + h * 0.7;
    shade *= 0.85 + d * 0.3;
    // rot blotch darkening
    const b = blot[i];
    const rotMask = Math.max(0, b - (1 - rot)) / (rot || 1);
    shade *= 1 - rotMask * 0.62;

    let r = base.r * shade;
    let g = base.g * shade;
    let bl = base.b * shade;
    // diseased green tint in the rot
    g += rotMask * 22;
    r -= rotMask * 6;

    const o = i * 4;
    aimg.data[o] = Math.min(255, r);
    aimg.data[o + 1] = Math.min(255, g);
    aimg.data[o + 2] = Math.min(255, bl);
    aimg.data[o + 3] = 255;

    // roughness: high (matte rot) except wet patches which are smooth/reflective
    const wetPatch = Math.max(0, d - (1 - wet)) / (wet || 1);
    let rough = 0.92 - wetPatch * 0.75 - h * 0.08;
    rough = Math.max(0.06, Math.min(1, rough));
    const rv = rough * 255;
    rimg.data[o] = rv; rimg.data[o + 1] = rv; rimg.data[o + 2] = rv; rimg.data[o + 3] = 255;
  }
  actx.putImageData(aimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  const map = new THREE.CanvasTexture(ac);
  const roughnessMap = new THREE.CanvasTexture(rc);
  const normalMap = heightToNormal(field, size, opts.normalStrength || 2.0);
  for (const t of [map, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; }
  map.colorSpace = THREE.SRGBColorSpace;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  normalMap.colorSpace = THREE.NoColorSpace;
  _disposables.push(map, roughnessMap, normalMap);
  return { map, normalMap, roughnessMap };
}

function applyRepeat(maps, repeat) {
  if (!repeat) return;
  for (const k of ['map', 'normalMap', 'roughnessMap']) {
    if (maps[k]) maps[k].repeat.set(repeat[0], repeat[1]);
  }
}

function standard(opts, defaults) {
  const o = Object.assign({}, defaults, opts);
  const key = JSON.stringify(o);
  const maps = cached('surf:' + key, () => buildSurface(o));
  // repeat is per-material so clone lightweight wrappers when repeat differs
  const m = new THREE.MeshStandardMaterial({
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    metalness: o.metalness != null ? o.metalness : 0.05,
    roughness: 1.0,
    color: 0xffffff,
    normalScale: new THREE.Vector2(o.normalScale || 1, o.normalScale || 1),
    envMapIntensity: 0.25,
  });
  if (o.repeat) applyRepeat(maps, o.repeat);
  return m;
}

// ---------------------------------------------------------------------------
// public material factories
// ---------------------------------------------------------------------------
export function makeNoiseTexture(opts = {}) {
  const size = opts.size || 256;
  const field = fbmField(size, { octaves: opts.octaves || 5, seed: opts.seed || 1 });
  const c = newCanvas(size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = field[i] * 255; const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  _disposables.push(t);
  return t;
}

export function makeWallMaterial(opts = {}) {
  return standard(opts, { color: PALETTE.wallpaper, seed: 12, wet: 0.18, rot: 0.5, normalStrength: 2.4, repeat: [2, 1.2], metalness: 0.02, normalScale: 1.1 });
}

export function makeFloorMaterial(opts = {}) {
  return standard(opts, { color: 0x191712, seed: 71, wet: 0.7, rot: 0.35, normalStrength: 1.6, repeat: [4, 4], metalness: 0.12, normalScale: 0.7 });
}

export function makeCeilingMaterial(opts = {}) {
  return standard(opts, { color: 0x1d1c17, seed: 44, wet: 0.4, rot: 0.6, normalStrength: 1.8, repeat: [3, 3], metalness: 0.0 });
}

export function makeWoodMaterial(opts = {}) {
  return standard(opts, { color: 0x241a12, seed: 90, wet: 0.25, rot: 0.3, normalStrength: 1.4, repeat: [1, 2], metalness: 0.04, octaves: 4 });
}

export function makeMetalMaterial(opts = {}) {
  return standard(opts, { color: 0x2c2f31, seed: 53, wet: 0.5, rot: 0.4, normalStrength: 1.2, repeat: [1, 1], metalness: 0.85 });
}

export function makeFabricMaterial(opts = {}) {
  return standard(opts, { color: 0x241d22, seed: 33, wet: 0.05, rot: 0.45, normalStrength: 1.6, repeat: [2, 2], metalness: 0.0 });
}

export function makeConcreteMaterial(opts = {}) {
  return standard(opts, { color: 0x16181a, seed: 61, wet: 0.4, rot: 0.5, normalStrength: 1.8, repeat: [3, 3], metalness: 0.0 });
}

export function makeFleshMaterial(opts = {}) {
  return standard(opts, { color: opts.color != null ? opts.color : PALETTE.flesh, seed: opts.seed || 22, wet: 0.55, rot: 0.5, normalStrength: 1.5, repeat: [1, 1], metalness: 0.0, octaves: 4 });
}

// alpha decal: smear / stain. type: 'blood' | 'water' | 'scratch'
export function makeStainTexture(opts = {}) {
  const size = opts.size || 256;
  const type = opts.type || 'blood';
  const seed = opts.seed || 1;
  const c = newCanvas(size), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const r = rng(seed);
  if (type === 'scratch') {
    ctx.strokeStyle = 'rgba(20,12,10,0.85)';
    for (let s = 0; s < 4; s++) {
      ctx.lineWidth = 1 + r() * 2;
      ctx.beginPath();
      const x0 = size * (0.2 + r() * 0.2), y0 = size * 0.1;
      ctx.moveTo(x0, y0);
      for (let t = 0; t < 8; t++) ctx.lineTo(x0 + (r() - 0.5) * 18 + t * 2, y0 + t * (size / 9));
      ctx.stroke();
    }
  } else {
    const col = type === 'water' ? [40, 50, 45] : [70, 10, 8];
    const field = fbmField(size, { octaves: 4, seed });
    const img = ctx.createImageData(size, size);
    const cx = size * (0.35 + r() * 0.3), cy = size * (0.3 + r() * 0.3);
    const rad = size * (0.28 + r() * 0.18);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dist = Math.hypot(x - cx, y - cy) / rad;
      const edge = 1 - smooth(Math.min(1, dist));
      let a = edge * (0.45 + field[i] * 0.8);
      // drips for blood
      if (type === 'blood' && x > cx - rad * 0.3 && x < cx + rad * 0.3) {
        const drip = Math.max(0, 1 - Math.abs(x - cx) / (rad * 0.3));
        if (y > cy) a += drip * Math.max(0, 1 - (y - cy) / (size * 0.5)) * field[i] * 0.8;
      }
      a = Math.max(0, Math.min(1, a));
      const o = i * 4;
      const shade = 0.5 + field[i] * 0.6;
      img.data[o] = col[0] * shade; img.data[o + 1] = col[1] * shade; img.data[o + 2] = col[2] * shade;
      img.data[o + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _disposables.push(t);
  return t;
}

export function makeEmissiveMaterial(color = PALETTE.amberGlow, intensity = 2.0) {
  return new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.5,
    metalness: 0.0,
  });
}

export function disposeAll() {
  for (const t of _disposables) { try { t.dispose(); } catch (e) {} }
  _disposables.length = 0;
  _texCache.clear();
}
