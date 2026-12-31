// materials.js - procedural textures and materials. No flat gray boxes.
// Everything here is generated in-code with canvas noise so the build has zero
// asset dependencies. Surfaces read as damp, rotten, diseased, grimy and
// barely lit under the flashlight cone in heavy fog. Nothing is clean or flat.
//
// Public interface (consumed by world/, weapons.js, enemies/*):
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
//
// CONTRACT NOTES (do not break):
//   buildSurface(opts) returns { map, normalMap, roughnessMap }.
//   Every make*Material returns a THREE.MeshStandardMaterial.
//   makeNoiseTexture / makeStainTexture return a THREE.CanvasTexture.
//   Albedo map uses SRGBColorSpace; normalMap and roughnessMap use NoColorSpace.
//   Identical opts reuse cached GPU textures.

import * as THREE from 'three';
import { loadTexture } from './assets.js';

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
  // added entries (cohesive cold near-black / sickly green / diseased red / amber)
  mildew:       0x0c1109,   // black-green mold creeping from corners
  plasterRaw:   0x36322a,   // exposed plaster under torn wallpaper
  waterStain:   0x231a10,   // brown ceiling bloom
  rustBleed:    0x53301c,   // rust running down metal
  bruise:       0x3a2233,   // necrotic purple in flesh
  vein:         0x2a3a44,   // cold sub-dermal vein blue-grey
  efflor:       0x6b7068,   // salt bloom on concrete (desaturated, never white)
  greenCast:    0x1a241a,   // diseased green-grey ambient tint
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
function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
function lerp(a, b, t) { return a + (b - a) * t; }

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

// Domain-warped fbm: sample two extra low fields to push the lookup coords so
// the noise stops looking like soap bubbles and starts looking organic/rotten.
// Returns a [0,1] normalized Float32Array. One-time cost, cached upstream.
function warpedField(size, { octaves = 5, seed = 1, warp = 0.35, warpFreq = 3 } = {}) {
  const base = fbmField(size, { octaves, seed });
  if (warp <= 0) return base;
  const wx = fbmField(Math.max(32, size >> 1), { octaves: 3, seed: seed * 19 + 7 });
  const wy = fbmField(Math.max(32, size >> 1), { octaves: 3, seed: seed * 23 + 13 });
  const ws = Math.max(32, size >> 1);
  const out = new Float32Array(size * size);
  const amp = warp * size;
  let mn = Infinity, mx = -Infinity;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = ((((x * warpFreq) % size) >> 1) + ws) % ws;
      const sy = ((((y * warpFreq) % size) >> 1) + ws) % ws;
      const ox = (wx[sy * ws + sx] - 0.5) * amp;
      const oy = (wy[sy * ws + sx] - 0.5) * amp;
      const px = (((x + (oy | 0)) % size) + size) % size;
      const py = (((y + (ox | 0)) % size) + size) % size;
      const v = base[py * size + px];
      out[y * size + x] = v;
      if (v < mn) mn = v; if (v > mx) mx = v;
    }
  }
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

// ---------------------------------------------------------------------------
// per-surface detail bakers
// Each takes the working buffers and writes albedo (a*) / roughness (rough*) /
// extra height (hExtra) so the shared loop and the normal map both pick them up.
// They run exactly once per unique opts (results land in cached CanvasTextures).
// All operate on Float32 fields indexed i = y*size + x.
// ---------------------------------------------------------------------------

// Bake a wallpaper damask + peeling tears + water streaks + corner mildew.
// Mutates albedo rgb arrays in place and returns a height-delta field that is
// added to the surface relief so torn edges curl in the normal map.
function bakeWall(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 12;
  const r = rng(seed * 41 + 3);
  const raw = hexToRgb(PALETTE.plasterRaw);
  const mold = hexToRgb(PALETTE.mildew);
  const hExtra = new Float32Array(size * size);

  // Tear mask: a large irregular blob field thresholded so a few big sheets of
  // wallpaper have peeled away revealing plaster. Edges get a curl ridge.
  const tearField = warpedField(size, { octaves: 4, seed: seed * 7 + 1, warp: 0.5 });
  const tearThresh = 0.62;

  // damask: faint vertical stripe repeat modulated by a slow horizontal wave.
  const stripePeriod = size / 6;
  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const xn = x / size;

      // faint vertical damask stripe in albedo
      const stripe = 0.5 + 0.5 * Math.sin((x / stripePeriod) * Math.PI * 2);
      const motif = 0.5 + 0.5 * Math.sin((y / (size / 9)) * Math.PI * 2 + Math.sin(x / (size / 5)) * 2);
      const pattern = (stripe * 0.55 + motif * 0.45);
      const patAmt = 0.16 * pattern * (0.6 + detail[i] * 0.4);
      ar[i] *= 1 - 0.10 + patAmt;
      ag[i] *= 1 - 0.10 + patAmt;
      ab[i] *= 1 - 0.10 + patAmt;

      // diseased green-grey cast over the whole sheet
      ag[i] += 6 + field[i] * 5;
      ar[i] -= 3;

      // peeling tear: where the blob field is high the wallpaper is gone
      const tv = tearField[i];
      if (tv > tearThresh) {
        const into = (tv - tearThresh) / (1 - tearThresh); // 0 at edge -> 1 deep
        const reveal = smooth(clamp01(into * 1.4));
        // darker raw plaster under the paper
        ar[i] = lerp(ar[i], raw.r * (0.4 + detail[i] * 0.4), reveal);
        ag[i] = lerp(ag[i], raw.g * (0.4 + detail[i] * 0.4), reveal);
        ab[i] = lerp(ab[i], raw.b * (0.4 + detail[i] * 0.4), reveal);
        rough[i] = Math.max(rough[i], 0.95); // exposed plaster is dead matte
        // plaster sits below the paper surface
        hExtra[i] -= reveal * 0.22;
      } else if (tv > tearThresh - 0.06) {
        // curl ridge: just before the tear the paper lifts toward us
        const ridge = (tv - (tearThresh - 0.06)) / 0.06;
        hExtra[i] += smooth(ridge) * 0.30;
        // shadow line baked into albedo on the deep side of the curl
        const shade = 1 - smooth(ridge) * 0.35;
        ar[i] *= shade; ag[i] *= shade; ab[i] *= shade;
      }

      // vertical water-stain streaks running downward, anchored to seed columns
      // streak intensity is a 1D noise across x, then a downward soak in y.
      const streakNoise = 0.5 + 0.5 * Math.sin(x * 0.21 + Math.sin(x * 0.037) * 4 + seed);
      const streak = Math.max(0, streakNoise - 0.72) / 0.28;
      if (streak > 0) {
        const soak = clamp01(yn * 1.1) * (0.4 + detail[i] * 0.6);
        const amt = streak * soak * 0.55;
        // brown-grey damp tint, darker and slightly green
        ar[i] = lerp(ar[i], ar[i] * 0.55, amt);
        ag[i] = lerp(ag[i], ag[i] * 0.62, amt);
        ab[i] = lerp(ab[i], ab[i] * 0.58, amt);
        rough[i] = lerp(rough[i], 0.5, amt * 0.6); // damp = a touch glossy
      }

      // black mildew creeping from the bottom edge and the two bottom corners
      const fromBottom = clamp01((yn - 0.55) / 0.45);
      const cornerL = clamp01(1 - Math.hypot(xn, 1 - yn) / 0.5);
      const cornerR = clamp01(1 - Math.hypot(1 - xn, 1 - yn) / 0.5);
      const corners = Math.max(cornerL, cornerR);
      let moldDrive = Math.max(fromBottom * fromBottom, corners * 0.9);
      // break the front edge with noise so it creeps rather than fades flat
      moldDrive *= clamp01(0.35 + tearField[i] * 0.9 + detail[i] * 0.5);
      const moldAmt = clamp01(moldDrive - 0.25) * 1.1;
      if (moldAmt > 0) {
        const m = clamp01(moldAmt);
        ar[i] = lerp(ar[i], mold.r, m * 0.85);
        ag[i] = lerp(ag[i], mold.g, m * 0.85);
        ab[i] = lerp(ab[i], mold.b, m * 0.85);
        rough[i] = Math.max(rough[i], 0.97);
        hExtra[i] += m * 0.05 * detail[i];
      }
    }
  }
  return hExtra;
}

// Warped wide-plank wood with seam grout, cupped boards and wet patches.
function bakeFloor(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 71;
  const hExtra = new Float32Array(size * size);
  const planks = 4;                 // boards per tile width
  const plankW = size / planks;
  const grainField = warpedField(size, { octaves: 5, seed: seed * 3 + 9, warp: 0.12, warpFreq: 1 });
  const wetField = warpedField(size, { octaves: 4, seed: seed * 13 + 4, warp: 0.45 });

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const plankIdx = Math.floor(x / plankW);
      const inPlank = (x - plankIdx * plankW) / plankW; // 0..1 across the board

      // long directional grain runs down the board (y axis)
      const grain = grainField[i];
      const grainLine = 0.5 + 0.5 * Math.sin((grain * 9 + yn * 2) * Math.PI * 2);
      const grainShade = 0.72 + grainLine * 0.28 * (0.6 + detail[i] * 0.4);
      ar[i] *= grainShade; ag[i] *= grainShade; ab[i] *= grainShade;

      // cupped/buckled boards: each board bows up in the middle, dips at seams.
      const cup = Math.sin(inPlank * Math.PI);                  // 0 at seams, 1 mid
      const bow = 0.5 + 0.5 * Math.sin(plankIdx * 1.7 + seed);  // some boards buckle more
      hExtra[i] += (cup - 0.5) * 0.18 * (0.4 + bow * 0.8);

      // dark seam / grout line between boards
      const seamDist = Math.min(inPlank, 1 - inPlank);
      if (seamDist < 0.045) {
        const s = 1 - smooth(seamDist / 0.045);
        const dark = 1 - s * 0.78;
        ar[i] *= dark; ag[i] *= dark; ab[i] *= dark;
        hExtra[i] -= s * 0.28;            // seams recess
        rough[i] = Math.max(rough[i], 0.95);
      }
      // occasional cross-cut board ends (every ~1.3 tiles) as a faint dark line
      const endNoise = (Math.sin((yn + plankIdx * 0.37) * Math.PI * 2 * 1.3) + 1) * 0.5;
      if (endNoise < 0.04) { ar[i] *= 0.7; ag[i] *= 0.7; ab[i] *= 0.7; }

      // scattered grime: soft dark blotches sitting on the surface
      const grime = clamp01(detail[i] * 1.3 - 0.55);
      ar[i] *= 1 - grime * 0.4; ag[i] *= 1 - grime * 0.42; ab[i] *= 1 - grime * 0.4;

      // WET reflective patches: very low roughness, catch and smear the light.
      const wet = wetField[i];
      const wetPatch = clamp01((wet - 0.66) / 0.34);
      if (wetPatch > 0) {
        const w = smooth(wetPatch);
        rough[i] = lerp(rough[i], 0.05, w);   // mirror-ish smear
        // wet wood darkens and saturates
        ar[i] *= 1 - w * 0.45; ag[i] *= 1 - w * 0.42; ab[i] *= 1 - w * 0.38;
        hExtra[i] += (field[i] - 0.5) * 0.04 * w; // faint puddle ripple
      } else {
        rough[i] = Math.max(rough[i], 0.78);
      }
    }
  }
  return hExtra;
}

// Brown water-stain blooms with concentric rings, hairline cracks, sag, flecks.
function bakeCeiling(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 44;
  const r = rng(seed * 29 + 1);
  const stain = hexToRgb(PALETTE.waterStain);
  const hExtra = new Float32Array(size * size);

  // a few bloom centers
  const blooms = [];
  const n = 3;
  for (let k = 0; k < n; k++) {
    blooms.push({ cx: r() * size, cy: r() * size, rad: size * (0.18 + r() * 0.22), rings: 3 + (r() * 3 | 0) });
  }

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // sagging discoloration: low broad gradient that pools toward center-low
      const sag = clamp01(0.4 + (field[i] - 0.5) * 1.2);
      ar[i] *= 0.85 + sag * 0.2; ag[i] *= 0.84 + sag * 0.2; ab[i] *= 0.82 + sag * 0.2;

      // water-stain blooms with concentric tide rings
      let stainAmt = 0;
      let ring = 0;
      for (let k = 0; k < blooms.length; k++) {
        const b = blooms[k];
        const d = Math.hypot(x - b.cx, y - b.cy) / b.rad;
        const warped = d + (detail[i] - 0.5) * 0.25; // organic edge
        if (warped < 1) {
          const body = smooth(1 - warped);
          stainAmt = Math.max(stainAmt, body);
          // concentric ring: darker tide marks at integer fractions
          const rr = Math.abs(Math.sin(warped * Math.PI * b.rings));
          ring = Math.max(ring, smooth(rr) * body);
        }
      }
      if (stainAmt > 0) {
        const a = stainAmt * (0.6 + detail[i] * 0.5);
        ar[i] = lerp(ar[i], stain.r, a);
        ag[i] = lerp(ag[i], stain.g, a);
        ab[i] = lerp(ab[i], stain.b, a);
        // ring edges darker and a touch glossy (still-damp tide line)
        const rd = 1 - ring * 0.45;
        ar[i] *= rd; ag[i] *= rd; ab[i] *= rd;
        rough[i] = lerp(rough[i], 0.6, ring * 0.5);
      }

      // hairline cracks: thin dark threads from a thresholded ridged noise
      const crack = Math.abs(field[i] - 0.5);
      if (crack < 0.012 && detail[i] > 0.4) {
        ar[i] *= 0.45; ag[i] *= 0.45; ab[i] *= 0.45;
        hExtra[i] -= 0.18;
      }

      // peeling paint flecks: small bright-ish chips that have curled off
      if (detail[i] > 0.88 && field[i] > 0.5) {
        const chip = (detail[i] - 0.88) / 0.12;
        ar[i] = lerp(ar[i], base.r * 1.25, chip * 0.6);
        ag[i] = lerp(ag[i], base.g * 1.22, chip * 0.6);
        ab[i] = lerp(ab[i], base.b * 1.2, chip * 0.6);
        hExtra[i] += chip * 0.12;
        rough[i] = Math.max(rough[i], 0.96);
      }
    }
  }
  return hExtra;
}

// Real directional grain, sticky dark varnish, scratches and gouges.
function bakeWood(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 90;
  const r = rng(seed * 11 + 2);
  const hExtra = new Float32Array(size * size);
  // grain runs along y; warp x a little so growth rings wander
  const warpX = fbmField(size, { octaves: 3, seed: seed * 5 + 1 });

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const wx = x / size + (warpX[i] - 0.5) * 0.12;
      // tight growth rings: high frequency banding along x, slow drift in y
      const rings = 0.5 + 0.5 * Math.sin(wx * Math.PI * 2 * 11 + (y / size) * 1.5);
      const ringPow = Math.pow(rings, 2.2);            // sharpen into thin lines
      const grainShade = 0.6 + ringPow * 0.4;
      ar[i] *= grainShade; ag[i] *= grainShade; ab[i] *= grainShade;
      hExtra[i] += (ringPow - 0.5) * 0.10;             // grain relief

      // sticky aged varnish: uneven darker glaze that pools in the grain.
      const varnish = clamp01(field[i] * 0.8 + (1 - ringPow) * 0.3);
      ar[i] *= 0.7 + varnish * 0.25; ag[i] *= 0.66 + varnish * 0.25; ab[i] *= 0.62 + varnish * 0.25;
      // sticky = mid-low roughness, blotchy
      rough[i] = lerp(0.72, 0.34, varnish) - detail[i] * 0.06;
      rough[i] = clamp01(rough[i]);
    }
  }

  // scratches and gouges: a handful of straight-ish bright/dark scrapes
  const nScr = 7;
  for (let s = 0; s < nScr; s++) {
    const x0 = r() * size, y0 = r() * size;
    const ang = r() * Math.PI;
    const len = size * (0.2 + r() * 0.5);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const deep = r() > 0.6;
    const steps = len | 0;
    for (let t = 0; t < steps; t++) {
      const px = ((x0 + dx * t) | 0 + size) % size;
      const py = ((y0 + dy * t) | 0 + size) % size;
      const i = (((py % size) + size) % size) * size + (((px % size) + size) % size);
      if (deep) {
        ar[i] *= 0.4; ag[i] *= 0.4; ab[i] *= 0.4;   // gouge shows dark wood
        hExtra[i] -= 0.4;
        rough[i] = Math.max(rough[i], 0.85);
      } else {
        ar[i] = Math.min(255, ar[i] * 1.4 + 10);    // surface scratch on varnish
        ag[i] = Math.min(255, ag[i] * 1.4 + 9);
        ab[i] = Math.min(255, ab[i] * 1.4 + 8);
        hExtra[i] += 0.1;
        rough[i] = Math.max(rough[i], 0.7);
      }
    }
  }
  return hExtra;
}

// Scratched brushed metal: rust streaks bleeding down, fingerprints, pitting.
function bakeMetal(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 53;
  const r = rng(seed * 37 + 6);
  const rust = hexToRgb(PALETTE.rust);
  const bleed = hexToRgb(PALETTE.rustBleed);
  const hExtra = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // brushed anisotropy: fine horizontal striations
      const brush = 0.5 + 0.5 * Math.sin(y * 1.9 + detail[i] * 6);
      const bShade = 0.86 + brush * 0.14;
      ar[i] *= bShade; ag[i] *= bShade; ab[i] *= bShade;
      rough[i] = clamp01(0.3 + brush * 0.18 + field[i] * 0.1);

      // pitting: small dark corrosion craters
      const pit = clamp01(detail[i] * 1.4 - 0.9);
      if (pit > 0) {
        ar[i] *= 1 - pit * 0.6; ag[i] *= 1 - pit * 0.6; ab[i] *= 1 - pit * 0.6;
        hExtra[i] -= pit * 0.3;
        rough[i] = Math.max(rough[i], 0.9);
      }

      // grimy fingerprints: soft elliptical smudges raise roughness
      const fp = 0.5 + 0.5 * Math.sin(x * 0.5 + field[i] * 9) * Math.sin(y * 0.5 + detail[i] * 7);
      if (fp > 0.85) { rough[i] = Math.max(rough[i], 0.55); ar[i] *= 0.94; ag[i] *= 0.94; ab[i] *= 0.94; }
    }
  }

  // rust streaks bleeding downward from a few anchor points
  const nStreak = 5;
  for (let s = 0; s < nStreak; s++) {
    const sx = (r() * size) | 0;
    const top = (r() * size * 0.5) | 0;
    const width = 2 + (r() * 5 | 0);
    const reach = size * (0.35 + r() * 0.5);
    for (let yy = 0; yy < reach; yy++) {
      const y = top + yy;
      if (y >= size) break;
      const fade = 1 - yy / reach;
      const wob = (Math.sin(yy * 0.15 + s) * 2) | 0;
      for (let w = -width; w <= width; w++) {
        const x = ((sx + w + wob) % size + size) % size;
        const i = y * size + x;
        const edge = 1 - Math.abs(w) / (width + 1);
        const amt = clamp01(edge * fade * (0.5 + (detail ? detail[i] : 0.5) * 0.8));
        const col = yy < reach * 0.25 ? rust : bleed; // crusty at source, thin runny tail
        ar[i] = lerp(ar[i], col.r, amt * 0.85);
        ag[i] = lerp(ag[i], col.g, amt * 0.85);
        ab[i] = lerp(ab[i], col.b, amt * 0.85);
        rough[i] = Math.max(rough[i], 0.7 + amt * 0.25);
        hExtra[i] += amt * 0.08;
      }
    }
  }
  return hExtra;
}

// Threadbare weave, dark stains, moth damage, damp patches.
function bakeFabric(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 33;
  const r = rng(seed * 43 + 8);
  const hExtra = new Float32Array(size * size);
  const damp = hexToRgb(PALETTE.damp);
  const weaveFreq = Math.PI * 2 * (size / 6); // visible thread count

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // over/under weave: product of two phase-shifted sines gives a checker
      const wv = Math.sin(x / size * weaveFreq) * Math.sin(y / size * weaveFreq);
      const weave = 0.5 + 0.5 * wv;
      const wShade = 0.78 + weave * 0.22;
      ar[i] *= wShade; ag[i] *= wShade; ab[i] *= wShade;
      hExtra[i] += (weave - 0.5) * 0.12;
      rough[i] = clamp01(0.9 - weave * 0.06);

      // threadbare: worn patches where the weave thins and goes pale/flat
      const wear = clamp01(field[i] * 1.3 - 0.55);
      if (wear > 0) {
        ar[i] = lerp(ar[i], ar[i] * 1.3 + 8, wear * 0.6);
        ag[i] = lerp(ag[i], ag[i] * 1.3 + 7, wear * 0.6);
        ab[i] = lerp(ab[i], ab[i] * 1.3 + 6, wear * 0.6);
        hExtra[i] -= wear * 0.1; // thinned cloth recesses
      }

      // dark stains soaked into the cloth
      const stainAmt = clamp01(detail[i] * 1.5 - 0.85);
      if (stainAmt > 0) {
        ar[i] *= 1 - stainAmt * 0.6; ag[i] *= 1 - stainAmt * 0.55; ab[i] *= 1 - stainAmt * 0.5;
        rough[i] = lerp(rough[i], 0.6, stainAmt * 0.5);
      }

      // damp patches: darker, slightly glossy, bottom-weighted
      const dampDrive = clamp01((y / size - 0.4) / 0.6) * detail[i];
      const dampAmt = clamp01(dampDrive * 1.4 - 0.5);
      if (dampAmt > 0) {
        ar[i] = lerp(ar[i], damp.r, dampAmt * 0.5);
        ag[i] = lerp(ag[i], damp.g, dampAmt * 0.5);
        ab[i] = lerp(ab[i], damp.b, dampAmt * 0.5);
        rough[i] = lerp(rough[i], 0.55, dampAmt * 0.4);
      }
    }
  }

  // moth damage: small holes punched clean through with frayed dark rims
  const nHoles = 9;
  for (let h = 0; h < nHoles; h++) {
    const cx = r() * size, cy = r() * size, rad = 2 + r() * 6;
    for (let yy = -rad - 2; yy <= rad + 2; yy++) {
      for (let xx = -rad - 2; xx <= rad + 2; xx++) {
        const dd = Math.hypot(xx, yy);
        if (dd > rad + 2) continue;
        const x = ((cx + xx) | 0 % size + size) % size;
        const y = ((cy + yy) | 0 % size + size) % size;
        const i = (((y % size) + size) % size) * size + (((x % size) + size) % size);
        if (dd < rad) {
          ar[i] *= 0.18; ag[i] *= 0.18; ab[i] *= 0.18; // hole = dark void behind
          hExtra[i] -= 0.5;
        } else {
          ar[i] *= 0.6; ag[i] *= 0.6; ab[i] *= 0.6;     // frayed rim
          hExtra[i] += 0.05;
        }
      }
    }
  }
  return hExtra;
}

// Cracks, salt efflorescence blooms, damp dark patches, pour lines.
function bakeConcrete(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 61;
  const efflor = hexToRgb(PALETTE.efflor);
  const damp = hexToRgb(PALETTE.damp);
  const hExtra = new Float32Array(size * size);
  const crackField = warpedField(size, { octaves: 5, seed: seed * 7 + 5, warp: 0.4 });

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // aggregate speckle base
      const spec = 0.9 + (detail[i] - 0.5) * 0.3;
      ar[i] *= spec; ag[i] *= spec; ab[i] *= spec;

      // horizontal pour lines (form joints) every third of the tile
      const pour = Math.abs(((yn * 3) % 1) - 0.5);
      if (pour > 0.47) { const s = (pour - 0.47) / 0.03; ar[i] *= 1 - s * 0.3; ag[i] *= 1 - s * 0.3; ab[i] *= 1 - s * 0.3; hExtra[i] -= s * 0.08; }

      // cracks: branching dark threads from a ridged warped field
      const ridge = Math.abs(crackField[i] - 0.5);
      if (ridge < 0.018) {
        const c = 1 - ridge / 0.018;
        ar[i] *= 1 - c * 0.7; ag[i] *= 1 - c * 0.7; ab[i] *= 1 - c * 0.7;
        hExtra[i] -= c * 0.3;
        rough[i] = Math.max(rough[i], 0.95);
      }

      // white-ish salt efflorescence blooms (kept desaturated, never pure white)
      const salt = clamp01(field[i] * 1.4 - 0.7) * clamp01(1.1 - detail[i]);
      if (salt > 0) {
        ar[i] = lerp(ar[i], efflor.r, salt * 0.7);
        ag[i] = lerp(ag[i], efflor.g, salt * 0.7);
        ab[i] = lerp(ab[i], efflor.b, salt * 0.7);
        hExtra[i] += salt * 0.06;      // crusty deposit
        rough[i] = Math.max(rough[i], 0.98);
      }

      // damp dark patches creeping up from the floor
      const dampDrive = clamp01((1 - yn - 0.2) / 0.6) * (0.4 + detail[i] * 0.8);
      const dampAmt = clamp01(dampDrive * 1.3 - 0.45);
      if (dampAmt > 0) {
        ar[i] = lerp(ar[i], damp.r, dampAmt * 0.6);
        ag[i] = lerp(ag[i], damp.g, dampAmt * 0.6);
        ab[i] = lerp(ab[i], damp.b, dampAmt * 0.6);
        rough[i] = lerp(rough[i], 0.5, dampAmt * 0.4);
      }
    }
  }
  return hExtra;
}

// Mottled pallid skin: bruise purples, vein networks, wet sheen, necrosis.
function bakeFlesh(size, ar, ag, ab, rough, base, fields, opts) {
  const { field, detail } = fields;
  const seed = opts.seed || 22;
  const bruise = hexToRgb(PALETTE.bruise);
  const vein = hexToRgb(PALETTE.vein);
  const pale = hexToRgb(PALETTE.fleshPale);
  const hExtra = new Float32Array(size * size);
  const veinField = warpedField(size, { octaves: 5, seed: seed * 9 + 3, warp: 0.55 });
  const necField = warpedField(size, { octaves: 3, seed: seed * 17 + 7, warp: 0.4 });

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // mottle: blend toward pallid where the base field is high
      const mott = field[i];
      ar[i] = lerp(ar[i], pale.r, mott * 0.4);
      ag[i] = lerp(ag[i], pale.g, mott * 0.4);
      ab[i] = lerp(ab[i], pale.b, mott * 0.4);

      // bruise purples pooling in low areas
      const br = clamp01((1 - mott) * 1.3 - 0.45);
      if (br > 0) {
        ar[i] = lerp(ar[i], bruise.r, br * 0.55);
        ag[i] = lerp(ag[i], bruise.g, br * 0.55);
        ab[i] = lerp(ab[i], bruise.b, br * 0.55);
      }

      // visible vein network: thin cold ridges from the warped field
      const vr = Math.abs(veinField[i] - 0.5);
      if (vr < 0.02) {
        const v = 1 - vr / 0.02;
        ar[i] = lerp(ar[i], vein.r, v * 0.5);
        ag[i] = lerp(ag[i], vein.g, v * 0.5);
        ab[i] = lerp(ab[i], vein.b, v * 0.5);
        hExtra[i] += v * 0.08; // veins stand slightly proud
      }

      // blotchy necrosis: dark green-black dead patches
      const nec = clamp01(necField[i] * 1.4 - 0.75);
      if (nec > 0) {
        ar[i] *= 1 - nec * 0.7;
        ag[i] = lerp(ag[i] * (1 - nec * 0.4), 30, nec * 0.3);
        ab[i] *= 1 - nec * 0.65;
        hExtra[i] -= nec * 0.15;
        rough[i] = Math.max(rough[i], 0.85);
      }

      // wet sheen: skin is damp almost everywhere, low roughness, broken by nec
      const sheen = clamp01(0.6 + (detail[i] - 0.5) * 0.5) * (1 - nec);
      rough[i] = lerp(rough[i], 0.18, sheen * 0.7);
    }
  }
  return hExtra;
}

const _bakers = {
  wall: bakeWall,
  floor: bakeFloor,
  ceiling: bakeCeiling,
  wood: bakeWood,
  metal: bakeMetal,
  fabric: bakeFabric,
  concrete: bakeConcrete,
  flesh: bakeFlesh,
};

// Core surface builder: returns { map, normalMap, roughnessMap }
function buildSurface(opts) {
  const size = opts.size || 256;
  const seed = opts.seed || 1;
  const base = hexToRgb(opts.color != null ? opts.color : 0x2a2a2a);
  const field = warpedField(size, { octaves: opts.octaves || 5, seed, warp: opts.warp != null ? opts.warp : 0.25 });
  const detail = fbmField(size, { octaves: 6, seed: seed * 7 + 3 });
  const wet = opts.wet != null ? opts.wet : 0.3;
  const rot = opts.rot != null ? opts.rot : 0.4;
  const greenCast = hexToRgb(PALETTE.greenCast);

  // working float buffers so the specialized bakers can read/write freely and
  // so the height delta they return feeds the same normal map (one bake pass).
  const N = size * size;
  const ar = new Float32Array(N), ag = new Float32Array(N), ab = new Float32Array(N);
  const rough = new Float32Array(N);

  // a handful of dark rot blotches baked into a separate low field
  const blot = fbmField(size, { octaves: 3, seed: seed * 31 + 11 });

  for (let i = 0; i < N; i++) {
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

    // cold diseased green-grey cast lifted into shadows everywhere
    const castAmt = (1 - shade) * 0.18;
    r = lerp(r, greenCast.r, castAmt * 0.5);
    g = lerp(g, greenCast.g, castAmt);
    bl = lerp(bl, greenCast.b, castAmt * 0.7);

    ar[i] = r; ag[i] = g; ab[i] = bl;

    // roughness: high (matte rot) except wet patches which are smooth/reflective
    const wetPatch = Math.max(0, d - (1 - wet)) / (wet || 1);
    let rg = 0.92 - wetPatch * 0.75 - h * 0.08;
    rough[i] = clamp01(Math.max(0.06, rg));
  }

  // run the specialized baker for this surface kind (mutates ar/ag/ab/rough,
  // returns a height delta to fold into the relief for the normal map).
  let hExtra = null;
  const baker = _bakers[opts.kind];
  if (baker) hExtra = baker(size, ar, ag, ab, rough, base, { field, detail, blot }, opts);

  // compose the relief field used for the normal map (base + baked features)
  let relief = field;
  if (hExtra) {
    relief = new Float32Array(N);
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < N; i++) { const v = field[i] + hExtra[i]; relief[i] = v; if (v < mn) mn = v; if (v > mx) mx = v; }
    const span = (mx - mn) || 1;
    for (let i = 0; i < N; i++) relief[i] = (relief[i] - mn) / span;
  }

  // write canvases
  const ac = newCanvas(size), actx = ac.getContext('2d');
  const aimg = actx.createImageData(size, size);
  const rc = newCanvas(size), rctx = rc.getContext('2d');
  const rimg = rctx.createImageData(size, size);
  for (let i = 0; i < N; i++) {
    const o = i * 4;
    aimg.data[o] = clamp01(ar[i] / 255) * 255;
    aimg.data[o + 1] = clamp01(ag[i] / 255) * 255;
    aimg.data[o + 2] = clamp01(ab[i] / 255) * 255;
    aimg.data[o + 3] = 255;
    const rv = clamp01(rough[i]) * 255;
    rimg.data[o] = rv; rimg.data[o + 1] = rv; rimg.data[o + 2] = rv; rimg.data[o + 3] = 255;
  }
  actx.putImageData(aimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  const map = new THREE.CanvasTexture(ac);
  const roughnessMap = new THREE.CanvasTexture(rc);
  const normalMap = heightToNormal(relief, size, opts.normalStrength || 2.0);
  for (const t of [map, roughnessMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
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
// PBR texture loading (real photo-scanned CC0 sets from Poly Haven). These give
// the photoreal look; the procedural noise above is kept for flesh / stains.
// ARM packs ambient-occlusion (R), roughness (G) and metalness (B); three.js
// reads roughnessMap.g and metalnessMap.b, so the same map drives both.
// ---------------------------------------------------------------------------
// loadTexture (assets.js) keeps one image and one GPU upload per file, however
// many materials ask for it (the wall and the ceiling share one plaster scan).
function pbr(dir, slug, opts = {}) {
  const rep = opts.repeat || [1, 1];
  const p = `./textures/${dir}/${slug}/${slug}`;
  const diff = loadTexture(`${p}_diff_1k.jpg`, { srgb: true });
  const nor = loadTexture(`${p}_nor_gl_1k.jpg`);
  const arm = loadTexture(`${p}_arm_1k.jpg`);
  for (const t of [diff, nor, arm]) {
    t.repeat.set(rep[0], rep[1]);
    _disposables.push(t);
  }
  return new THREE.MeshStandardMaterial({
    map: diff,
    normalMap: nor,
    roughnessMap: arm,
    metalnessMap: arm,
    roughness: opts.roughness != null ? opts.roughness : 1.0,
    metalness: opts.metalness != null ? opts.metalness : 1.0,
    color: opts.color != null ? opts.color : 0xffffff,
    normalScale: new THREE.Vector2(opts.normalScale || 1, opts.normalScale || 1),
    envMapIntensity: opts.envMapIntensity != null ? opts.envMapIntensity : 0.35,
  });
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
  // damp, peeling painted plaster (real PBR scan)
  return pbr('wall', 'painted_plaster_wall', Object.assign({ repeat: [1, 1], normalScale: 1.1, envMapIntensity: 0.25, color: 0xc8c4ba }, opts));
}

export function makeFloorMaterial(opts = {}) {
  // worn, scuffed wood floorboards
  return pbr('floor', 'wood_floor_worn', Object.assign({ repeat: [1, 1], normalScale: 1.0, envMapIntensity: 0.3 }, opts));
}

export function makeCeilingMaterial(opts = {}) {
  // grimy stained plaster (same scan as walls, tinted darker)
  return pbr('wall', 'painted_plaster_wall', Object.assign({ repeat: [1, 1], normalScale: 0.8, color: 0x8c887e, envMapIntensity: 0.15 }, opts));
}

export function makeWoodMaterial(opts = {}) {
  // dark aged hardwood for furniture, doors, trim
  return pbr('wood', 'dark_wood', Object.assign({ repeat: [1, 1], normalScale: 1.0, envMapIntensity: 0.3 }, opts));
}

export function makeMetalMaterial(opts = {}) {
  // rusted iron for the gate, pipes, the axe head
  return pbr('metal', 'rusty_metal_02', Object.assign({ repeat: [1, 1], normalScale: 1.0, metalness: 1.0, envMapIntensity: 0.5 }, opts));
}

export function makeTileMaterial(opts = {}) {
  // grimy, cracked bathroom tile (wet, catches the light)
  return pbr('tile', 'dirty_tiles', Object.assign({ repeat: [1, 1], normalScale: 1.0, envMapIntensity: 0.6 }, opts));
}

export function makeFabricMaterial(opts = {}) {
  // beds, sofas, curtains: dark damp cloth (no scan, just a tuned matte material)
  return new THREE.MeshStandardMaterial({ color: opts.color != null ? opts.color : 0x1a1714, roughness: 0.96, metalness: 0.0, envMapIntensity: 0.12 });
}

export function makeConcreteMaterial(opts = {}) {
  // worn concrete for the stairwell / cellar approach
  return pbr('concrete', 'concrete_floor_worn_001', Object.assign({ repeat: [1, 1], normalScale: 1.1, envMapIntensity: 0.2 }, opts));
}

export function makeFleshMaterial(opts = {}) {
  return standard(opts, { kind: 'flesh', color: opts.color != null ? opts.color : PALETTE.flesh, seed: opts.seed || 22, wet: 0.55, rot: 0.5, warp: 0.4, normalStrength: 1.6, repeat: [1, 1], metalness: 0.0, octaves: 4 });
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
    // sets of 3-4 parallel claw gouges with torn ragged ends
    const sets = 1 + (r() * 2 | 0);
    for (let st = 0; st < sets; st++) {
      const claws = 3 + (r() * 2 | 0);
      const ang = -0.4 + r() * 0.8;               // overall rake direction
      const baseX = size * (0.2 + r() * 0.5);
      const baseY = size * (0.05 + r() * 0.2);
      const spread = 5 + r() * 7;
      const length = size * (0.5 + r() * 0.4);
      const dx = Math.sin(ang), dy = Math.cos(ang);
      const px = -dy, py = dx;                     // perpendicular for claw offset
      for (let cIdx = 0; cIdx < claws; cIdx++) {
        const off = (cIdx - (claws - 1) / 2) * spread;
        const sx = baseX + px * off;
        const sy = baseY + py * off;
        const segs = 14;
        // taper: torn at the start, deepest mid, ragged hooking end
        for (let t = 0; t < segs; t++) {
          const f = t / segs;
          const taper = Math.sin(f * Math.PI);     // thin at both ends
          const torn = f > 0.82 ? r() * 2 : 0;     // ragged end wobble
          const jitter = (r() - 0.5) * 2.2;
          const x0 = sx + dx * length * f + px * (jitter + torn);
          const y0 = sy + dy * length * f + py * (jitter + torn);
          const f2 = (t + 1) / segs;
          const x1 = sx + dx * length * f2 + px * ((r() - 0.5) * 2.2);
          const y1 = sy + dy * length * f2;
          ctx.strokeStyle = 'rgba(14,8,7,' + (0.5 + taper * 0.45).toFixed(3) + ')';
          ctx.lineWidth = 0.6 + taper * (1.6 + r() * 1.2);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }
    }
  } else {
    const isWater = type === 'water';
    const col = isWater ? [40, 50, 45] : [70, 10, 8];
    const field = fbmField(size, { octaves: 4, seed });
    const detail = fbmField(size, { octaves: 5, seed: seed * 5 + 2 });
    const img = ctx.createImageData(size, size);
    const cx = size * (0.35 + r() * 0.3), cy = size * (0.3 + r() * 0.3);
    const rad = size * (0.28 + r() * 0.18);

    // blood gets a directional drag and an optional partial handprint.
    const dragAng = r() * Math.PI * 2;
    const dragX = Math.cos(dragAng), dragY = Math.sin(dragAng);
    const wantHand = !isWater && opts.handprint !== false && r() > 0.45;
    const handCx = cx + dragX * rad * 0.6, handCy = cy + dragY * rad * 0.6;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const dist = Math.hypot(x - cx, y - cy) / rad;
        let a = 0;

        if (isWater) {
          // concentric tide rings + soft soak gradient out from the center
          const edge = 1 - smooth(Math.min(1, dist));
          const warped = dist + (field[i] - 0.5) * 0.3;
          const rings = Math.abs(Math.sin(warped * Math.PI * 5));
          a = edge * (0.35 + field[i] * 0.6) + smooth(rings) * edge * 0.45;
        } else {
          // blood: smear elongated along the drag direction
          const rel = ((x - cx) * dragX + (y - cy) * dragY) / rad; // along drag
          const perp = (-(x - cx) * dragY + (y - cy) * dragX) / rad; // across
          // stretched ellipse: longer along drag, thin across
          const sm = Math.hypot(rel / 1.7, perp / 0.7);
          const edge = 1 - smooth(Math.min(1, sm));
          a = edge * (0.55 + field[i] * 0.6);
          // leading pool is denser, trailing tail thins and breaks up
          if (rel > 0) a *= clamp01(1 - rel * 0.35) ; else a *= 0.85;
          a *= 0.6 + detail[i] * 0.6;             // streaky breakup

          // downward drips below the smear
          if (x > cx - rad * 0.5 && x < cx + rad * 0.5 && y > cy) {
            const drip = Math.max(0, 1 - Math.abs(x - cx) / (rad * 0.5));
            const run = Math.max(0, 1 - (y - cy) / (size * 0.55));
            a += drip * run * field[i] * 0.9 * (detail[i] > 0.5 ? 1 : 0.3);
          }

          // partial handprint: a palm disc + four short finger lobes
          if (wantHand) {
            const palm = Math.hypot((x - handCx) / (rad * 0.32), (y - handCy) / (rad * 0.4));
            let hand = 1 - smooth(Math.min(1, palm));
            for (let fng = 0; fng < 4; fng++) {
              const fa = dragAng - 0.5 + fng * 0.33;
              const fxp = handCx + Math.cos(fa) * rad * 0.42;
              const fyp = handCy + Math.sin(fa) * rad * 0.42;
              const fd = Math.hypot((x - fxp) / (rad * 0.09), (y - fyp) / (rad * 0.22));
              hand = Math.max(hand, (1 - smooth(Math.min(1, fd))) * 0.9);
            }
            a = Math.max(a, hand * (0.5 + field[i] * 0.5));
          }
        }

        a = clamp01(a);
        const o = i * 4;
        const shade = 0.5 + field[i] * 0.6;
        img.data[o] = col[0] * shade;
        img.data[o + 1] = col[1] * shade;
        img.data[o + 2] = col[2] * shade;
        img.data[o + 3] = a * 255;
      }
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
  for (const t of _disposables) t.dispose();
  _disposables.length = 0;
  _texCache.clear();
}

// ---------------------------------------------------------------------------
// Scanned sets for the house shell (world/finishes.js names them). Each file is
// loaded once however many finishes use it: a finish gets clones that share the
// image and carry their own repeat, so a tile size in meters costs no memory.
// ---------------------------------------------------------------------------
function scanTexture(dir, slug, kind, repeat) {
  // loadTexture (assets.js) keeps one image and one GPU upload per file
  const t = loadTexture(`./textures/${dir}/${slug}/${slug}_${kind}_1k.jpg`, { srgb: kind === 'diff' });
  t.repeat.set(repeat[0], repeat[1]);
  _disposables.push(t);
  return t;
}

// Scans of a floor fresh from the polisher, laid in a house nobody has polished in
// a century: the least roughness the scan may have here. As scanned (0.1) a lamp
// overhead shows in the floor as a hard glowing ball, which reads as a lit thing
// lying on it. The scan's own variation is kept above that level. (This one
// material has its own shader for it.)
const WORN = { herringbone_parquet: 0.42 };

// A scanned PBR material whose UVs are in meters. opts: tile (meters per repeat,
// a number or [u, v]), color, normalScale, roughness, metalness, envMapIntensity,
// noMap (relief and roughness only, for surfaces coloured some other way).
// Metalness is a plain number, never a map, so that every shell material has
// the same set of maps and the renderer compiles one shader for all of them.
export function makeScanMaterial(dir, slug, opts = {}) {
  const tile = Array.isArray(opts.tile) ? opts.tile : [opts.tile || 1, opts.tile || 1];
  const repeat = [1 / tile[0], 1 / tile[1]];
  const arm = scanTexture(dir, slug, 'arm', repeat);
  const n = opts.normalScale != null ? opts.normalScale : 1;
  const m = new THREE.MeshStandardMaterial({
    map: opts.noMap ? null : scanTexture(dir, slug, 'diff', repeat),
    normalMap: scanTexture(dir, slug, 'nor_gl', repeat),
    roughnessMap: arm,
    roughness: opts.roughness != null ? opts.roughness : 1.0,
    metalness: opts.metalness != null ? opts.metalness : 0.0,
    color: opts.color != null ? opts.color : 0xffffff,
    normalScale: new THREE.Vector2(n, n),
    envMapIntensity: opts.envMapIntensity != null ? opts.envMapIntensity : 0.25,
  });
  const worn = WORN[slug];
  if (worn) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\n\troughnessFactor = mix( ${worn.toFixed(2)}, 1.0, roughnessFactor );`);
    };
    m.customProgramCacheKey = () => 'worn' + worn;
  }
  return m;
}
