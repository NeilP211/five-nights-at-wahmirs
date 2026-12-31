// world/kits/extra-b.js - extra dressing pieces for the dining room, the
// kitchen and the bathroom. Whatever this file exports is merged into KITS
// (world/dresskit.js), so a room table can place it with { kit: '<name>', ... }
// like any other kit piece.
//
// A piece is a function of its table item:
//   (item) => ({ slots, use, cast })
//     slots  { slotName: BufferGeometry } in meters, origin on the floor at the
//            piece's middle, +Z its front. The slot name picks the material
//            (the names and their materials are in dresskit.js).
//     use    optional { slotName: materialKey } to pick another material for a slot
//     cast   optional, true if it should cast a shadow
// Build geometry from three and the kits (softkit.js, fittings.js, archkit.js).
// Do not import ../dresskit.js here: it imports this file.
//
// The pieces (options go in item.opts unless noted):
//   diningSetting   a place at table: plate, cutlery, napkin, goblet. opts:
//                   gummy (colour of the one sweet left on the plate), eaten
//                   (a smear and the cutlery pushed about), seed
//   diningPlatter   a silver platter heaped with gummies, its dome set down beside it
//   diningPierGlass the soft kit's mirror with its silvering gone dark, so a
//                   flashlight does not come back off it as a white sheet.
//                   opts: as softkit mirror (width, height, cracked, seed)
//   kitchenHearth   the brick chimney breast the range stands in: two piers, a
//                   lintel beam with a shelf and a sooted hood up to the ceiling.
//                   Back against the wall. opts: width, depth, opening
//   kitchenSacks    three sacks of flour, one slumped. opts: seed
//   kitchenStrings  onions, garlic and herbs hung to dry from a wall rail
//                   (origin: middle of the rail, on the wall). opts: width, seed
//   kitchenShelf    a wall shelf on iron brackets (origin: top of the board, on
//                   the wall). opts: width
//   bathCable       a cloth-covered wire sagging from item.from through item.via
//                   to item.to (world meters, [x, y, z]). opts: sag, r, strands
//   bathPipe        a straight run of pipe through the same from, via, to, with
//                   collars at the joints. opts: r, slot
//   bathFuseBox     the house's fuse board (origin: middle of its back, on the
//                   wall): knife switch, porcelain fuses, conduit up to the ceiling.
//                   opts: rise (meters of conduit above the board)
//   bathRadiator    a cast-iron column radiator. opts: sections
//   bathCurtain     an oval rail hung from the ceiling round the tub with what is
//                   left of its curtain. opts: a, b (half sizes), height (rail),
//                   ceiling, from, to (the share of the rail the curtain covers)
//   bathCells       a plank of glass wet cells wired in a row. opts: count
//   bathPhone       a wall telephone, its earpiece off the hook and hanging by
//                   its cord (origin: middle of its back, on the wall)
//   floorPool       something spilt on the floor (blood by default), solid and a
//                   little wet. opts: rx, rz (half sizes), color, seed
//   blockBox        nothing to see: a collider for a piece whose own box will not do.
//                   opts: width, depth, height

import * as THREE from 'three';
import { mergeSlots } from '../archkit.js';
import { mirror } from '../softkit.js';

const PI = Math.PI, TAU = PI * 2;

function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function tint(g, color) {
  if (color == null) return g;
  const c = new THREE.Color(color);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// a bench to build a piece on: every add() is one part in one slot
class Bench {
  constructor() { this.parts = []; }
  add(slot, g, color) { this.parts.push({ [slot]: tint(g, color) }); return g; }
  // a box with UVs in meters, so scanned textures sit true to scale
  box(slot, w, h, d, x, y, z, color) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 8);
      uv.setXY(i, uv.getX(i) * (face === 0 ? d : w), uv.getY(i) * (face === 1 ? d : h));
    }
    return this.add(slot, g.translate(x, y, z), color);
  }
  // a standing cylinder (or cone), base at y
  drum(slot, r0, r1, h, x, y, z, color, seg = 12) {
    return this.add(slot, new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), color);
  }
  // a profile [[radius, y], ...] turned about the Y axis at (x, z)
  lathe(slot, profile, x, y, z, color, seg = 16) {
    return this.add(slot, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(r, 0.0001), h)), seg).translate(x, y, z), color);
  }
  // a round bar through the points
  tube(slot, points, r, color, seg = 6, smooth = true) {
    const pts = points.map((p) => new THREE.Vector3(...p));
    if (!smooth || pts.length === 2) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], len = a.distanceTo(b);
        if (len < 1e-5) continue;
        const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
        this.add(slot, g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
      }
      return null;
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    return this.add(slot, new THREE.TubeGeometry(curve, Math.max(8, pts.length * 5), r, seg, false), color);
  }
  ball(slot, rx, ry, rz, x, y, z, color, seg = 8) {
    return this.add(slot, new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2)).scale(rx, ry, rz).translate(x, y, z), color);
  }
  // move everything added by build() together
  group(matrix, build) {
    const from = this.parts.length;
    build();
    for (let i = from; i < this.parts.length; i++) for (const g of Object.values(this.parts[i])) g.applyMatrix4(matrix);
  }
  slots() { return mergeSlots(this.parts); }
}

const at = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);

// ---------------------------------------------------------------- dining room
const SWEETS = [0xff142c, 0xff8607, 0xffed12, 0x44f833, 0x07d6ff, 0xff28a6];
const CHINA = 0xcfc8b4, GILT = 0xa8853c, SILVER = 0x9f9c92;
const PLATE = { silver: 'brass' };      // the white metal of the keys, coloured by its vertices

function gummy(b, x, y, z, color, rand) {
  b.group(at(x, y, z, rand() * TAU, (rand() - 0.5) * 0.5, (rand() - 0.5) * 0.5), () => b.ball('gummy', 0.022, 0.015, 0.016, 0, 0, 0, color, 7));
}

function plate(b, x, y, z, r = 0.13) {
  const g = b.lathe('ceramic', [[0, 0.004], [r * 0.56, 0.004], [r * 0.96, 0.02], [r, 0.022], [r * 0.97, 0.026], [r * 0.56, 0.012], [0, 0.012]], x, y, z, CHINA, 20);
  // a gilt line round the rim
  const p = g.attributes.position, c = g.attributes.color, gold = new THREE.Color(GILT);
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) > r * 0.9) gold.toArray(c.array, i * 3);
}

function diningSetting(item) {
  const o = item.opts || {}, rand = rng(o.seed || 1), b = new Bench();
  const jog = (k) => (o.eaten ? (rand() - 0.5) * k : 0);
  plate(b, 0, 0, 0);
  // fork to the left, knife and spoon to the right, each a little out of true
  b.group(at(-0.19 + jog(0.05), 0, jog(0.04), jog(0.9)), () => {
    b.box('silver', 0.012, 0.004, 0.11, 0, 0.003, 0.03, SILVER);
    b.box('silver', 0.024, 0.004, 0.06, 0, 0.003, -0.055, SILVER);
  });
  b.group(at(0.18 + jog(0.04), 0, jog(0.04), jog(0.7)), () => {
    b.box('silver', 0.014, 0.005, 0.09, 0, 0.003, 0.045, 0x6a5a48);
    b.box('silver', 0.02, 0.003, 0.12, 0, 0.003, -0.06, SILVER);
  });
  b.group(at(0.225 + jog(0.04), 0, 0.01 + jog(0.05), jog(1.2)), () => {
    b.box('silver', 0.009, 0.004, 0.1, 0, 0.003, 0.03, SILVER);
    b.ball('silver', 0.018, 0.005, 0.026, 0, 0.004, -0.04, SILVER, 8);
  });
  // the napkin: folded, or dropped in a heap
  if (o.eaten) b.group(at(-0.26, 0, 0.12, rand() * TAU), () => b.ball('fabric', 0.07, 0.025, 0.055, 0, 0.02, 0, 0xd8cfb8, 7));
  else b.box('fabric', 0.1, 0.012, 0.14, -0.3, 0.006, 0.0, 0xd8cfb8);
  // a silver goblet above the knife; on its side where the meal ended badly
  const cup = () => b.lathe('silver', [[0.03, 0], [0.032, 0.004], [0.008, 0.012], [0.007, 0.06], [0.03, 0.075], [0.034, 0.13], [0.03, 0.13], [0.027, 0.08], [0, 0.07]], 0, 0, 0, SILVER, 12);
  if (o.spilt) b.group(at(0.15, 0.033, -0.2, rand() * TAU, 0, PI / 2), cup);
  else b.group(at(0.15, 0, -0.19), cup);
  if (o.eaten) b.ball('prop', 0.05 + rand() * 0.02, 0.004, 0.035, 0.01, 0.014, 0.01, 0x2a0d0a, 8);
  if (o.gummy != null) gummy(b, 0, 0.026, 0, SWEETS[o.gummy % SWEETS.length], rand);
  return { slots: b.slots(), use: PLATE };
}

function diningPlatter(item) {
  const o = item.opts || {}, rand = rng(o.seed || 3), b = new Bench();
  // the platter, oval
  b.group(new THREE.Matrix4().makeScale(1.35, 1, 1), () => b.lathe('silver', [[0, 0.006], [0.12, 0.006], [0.165, 0.024], [0.172, 0.026], [0.165, 0.031], [0.12, 0.015], [0, 0.015]], 0, 0, 0, SILVER, 28));
  // the heap: three shrinking layers
  let n = 0;
  for (const [count, r, y] of [[15, 0.1, 0.03], [9, 0.06, 0.057], [4, 0.025, 0.082]]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rand() * 0.5, d = r * (0.45 + 0.55 * rand());
      gummy(b, Math.sin(a) * d * 1.3, y + rand() * 0.006, Math.cos(a) * d, SWEETS[(n++ + Math.floor(rand() * 3)) % SWEETS.length], rand);
    }
  }
  for (let i = 0; i < 6; i++) gummy(b, -0.28 + rand() * 0.6, 0.014, 0.2 + rand() * 0.12, SWEETS[Math.floor(rand() * 6)], rand);   // and some that rolled off
  // the dome, set down on its rim beside the platter and tipped against it
  b.group(at(0.36, 0.006, -0.03, 0.4, 0, -0.16), () => {
    b.group(new THREE.Matrix4().makeScale(1.25, 1, 1), () => b.lathe('silver', [[0.15, 0], [0.152, 0.01], [0.14, 0.06], [0.11, 0.115], [0.06, 0.15], [0.012, 0.162], [0.012, 0.172], [0.026, 0.182], [0.02, 0.196], [0, 0.2]], 0, 0, 0, SILVER, 28));
  });
  return { slots: b.slots(), use: PLATE };
}

function diningPierGlass(item) {
  const slots = mirror(item.opts || {});
  tint(slots.mirror, 0x1c2220);
  return { slots, use: { mirror: 'prop' } };
}

// ---------------------------------------------------------------- kitchen
function kitchenHearth(item) {
  const o = item.opts || {}, b = new Bench();
  const W = o.width || 2.6, D = o.depth || 0.95, open = o.opening || 1.76, top = o.ceiling || 3.3;
  const pier = (W - open) / 2, lintel = 1.86, SOOT = 0x5a5550, BRICK = 0x9a8f88;
  for (const s of [-1, 1]) {
    b.box('brick', pier, lintel, D, s * (open / 2 + pier / 2), lintel / 2, 0, BRICK);
    b.box('stone', pier + 0.04, 0.07, D + 0.04, s * (open / 2 + pier / 2), lintel - 0.035, 0, 0x8a8478);   // a cap stone on each pier
  }
  b.box('brick', open, lintel, 0.06, 0, lintel / 2, -D / 2 + 0.03, SOOT);                 // the fireback
  b.box('trimWood', W + 0.1, 0.2, 0.2, 0, lintel + 0.1, D / 2 - 0.1, 0x8a7a6a);          // the lintel beam
  b.box('trimWood', W + 0.24, 0.04, 0.3, 0, lintel + 0.22, D / 2 - 0.06, 0x9a8a78);      // the shelf on it
  // the hood: a breast that leans back to the ceiling, darker where the smoke went
  const y0 = lintel + 0.24, zf = D / 2 - 0.1, zb = -D / 2, lean = 0.34, hw = W / 2, th = hw - 0.28;
  const pos = [], uv = [], col = [], idx = [];
  const soot = new THREE.Color(SOOT), brick = new THREE.Color(BRICK), c = new THREE.Color();
  const quad = (p, q, r, s, du, dv) => {
    const n = pos.length / 3;
    for (const [v, u, w] of [[p, 0, 0], [q, du, 0], [r, du, dv], [s, 0, dv]]) {
      pos.push(...v); uv.push(u, w);
      c.copy(brick).lerp(soot, Math.max(0, 1 - Math.abs(v[0]) / (hw * 0.9)) * (1 - (v[1] - y0) / (top - y0) * 0.5));
      col.push(c.r, c.g, c.b);
    }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  const zt = zf - lean, rise = Math.hypot(top - y0, lean);
  for (let k = 0; k < 4; k++) {                                    // the front in four strips, so the soot fades across it
    const x0 = -hw + (W * k) / 4, x1 = -hw + (W * (k + 1)) / 4, t0 = -th + (2 * th * k) / 4, t1 = -th + (2 * th * (k + 1)) / 4;
    quad([x0, y0, zf], [x1, y0, zf], [t1, top, zt], [t0, top, zt], W / 4, rise);
  }
  quad([-hw, y0, zb], [-hw, y0, zf], [-th, top, zt], [-th, top, zb], zf - zb, rise);    // left cheek
  quad([hw, y0, zf], [hw, y0, zb], [th, top, zb], [th, top, zt], zf - zb, rise);        // right cheek
  quad([-hw, y0, zb], [hw, y0, zb], [hw, y0, zf], [-hw, y0, zf], W, zf - zb);          // the throat, black
  for (let i = col.length - 12; i < col.length; i++) col[i] = 0.05;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.parts.push({ brick: g });
  // iron hooks under the beam, copper pans on the outer ones
  const zh = D / 2 + 0.02;
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.27;
    b.tube('iron', [[x, lintel, zh - 0.08], [x, lintel - 0.07, zh - 0.08], [x, lintel - 0.09, zh - 0.05]], 0.006, null, 5, false);
    if (Math.abs(i) < 2) continue;
    const r = [0.1, 0.13, 0.115, 0.15][(i + 4) % 4], len = 0.17 + ((i + 5) % 3) * 0.03, cy = lintel - 0.1 - len - r;
    b.group(at(x, cy, zh - 0.05, 0, PI / 2, 0), () => {
      b.drum('copper', r, r * 0.92, 0.05, 0, 0, 0, null, 14);
      b.drum('copper', r * 0.9, r * 0.9, 0.004, 0, 0.046, 0, 0x8a7a6a, 14);
    });
    b.box('iron', 0.016, len, 0.006, x, cy + r + len / 2, zh - 0.03);
  }
  return { slots: b.slots(), cast: true };
}

// one sack: a pillow of sewn cloth, square in plan, bellied in the middle, its
// top stitched flat with an ear at each end
function sack(b, x, z, w, h, color, lean, rand) {
  const d = w * 0.62, nu = 16, nv = 9, pos = [], uv = [], idx = [];
  const belly = [0.8, 0.97, 1.04, 1.06, 1.05, 1.02, 0.97, 0.9, 0.86, 0.9];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const v = j / nv, a = (i / nu) * TAU, cs = Math.cos(a), sn = Math.sin(a), flat = Math.max(0, (v - 0.72) / 0.28) ** 1.5;
    const px = Math.sign(cs) * Math.abs(cs) ** 0.55 * (w / 2) * belly[j] * (1 + 0.1 * flat);
    const pz = Math.sign(sn) * Math.abs(sn) ** 0.55 * (d / 2) * belly[j] * (1 - 0.9 * flat);
    pos.push(px, v * h + (j === nv ? 0.04 * Math.abs(cs) ** 4 * h : 0), pz);
    uv.push((i / nu) * 2, v);
    if (i < nu && j < nv) { const k = j * (nu + 1) + i, m = k + nu + 1; idx.push(k, m, k + 1, m, m + 1, k + 1); }
  }
  for (const [j, y] of [[0, 0], [nv, h]]) {                       // sewn shut at both ends
    const mid = pos.length / 3;
    pos.push(0, y, 0); uv.push(0.5, 0.5);
    for (let i = 0; i <= nu; i++) {
      const k = (j * (nu + 1) + i) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]); uv.push(0.5 + pos[k] / w, 0.5 + pos[k + 2] / w);
      if (i < nu) idx.push(mid, ...(j ? [mid + i + 2, mid + i + 1] : [mid + i + 1, mid + i + 2]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.group(at(x, 0, z, (rand() - 0.5) * 0.5, lean, 0), () => b.add('fabric', g, color));
}

function kitchenSacks(item) {
  const rand = rng((item.opts && item.opts.seed) || 4), b = new Bench();
  sack(b, -0.3, -0.03, 0.52, 0.8, 0xf2dfb2, 0.05, rand);
  sack(b, 0.29, -0.02, 0.5, 0.74, 0xe6d2a4, -0.06, rand);
  // one has gone over on its face and split: flour on the floor
  b.group(at(0.03, 0.17, 0.3, 0.25, PI / 2 - 0.06, 0), () => sack(b, 0, 0, 0.5, 0.76, 0xecd8aa, 0, rand));
  b.parts.push({ fabric: floorPool({ opts: { rx: 0.42, rz: 0.27, color: 0xfff6e0, seed: 6 } }).slots.ceramic.translate(0.12, 0, 1.12) });
  return { slots: b.slots(), cast: true };
}

// what hangs to dry from a rail: strings of onions and garlic, bunches of herbs
// (origin: middle of the rail, on the wall)
function kitchenStrings(item) {
  const rand = rng((item.opts && item.opts.seed) || 6), b = new Bench(), w = (item.opts && item.opts.width) || 1.5;
  b.tube('iron', [[-w / 2, 0, 0.09], [w / 2, 0, 0.09]], 0.008, null, 5, false);
  for (const s of [-1, 1]) b.tube('iron', [[s * (w / 2 - 0.05), 0, 0], [s * (w / 2 - 0.05), 0, 0.09]], 0.008, null, 5, false);
  const n = Math.max(3, Math.round(w / 0.28));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.14 + (i * (w - 0.28)) / (n - 1), kind = i % 3, len = 0.35 + rand() * 0.3;
    b.tube('prop', [[x, 0, 0.09], [x, -0.08, 0.1]], 0.004, 0x3a2e22, 4, false);
    if (kind === 2) {                                             // a bunch of herbs, head down
      b.group(at(x, -0.08 - len, 0.1, rand() * TAU), () => b.lathe('fabric', [[0.012, len], [0.02, len * 0.8], [0.06, len * 0.35], [0.075, 0.06], [0.03, 0]], 0, 0, 0, 0x4a5236, 7));
      continue;
    }
    const count = kind ? 9 : 6, size = kind ? 0.026 : 0.045, tone = kind ? 0xe6dfc8 : [0xb9813a, 0x8a4a2a, 0xa86a34][i % 3];
    b.tube('fabric', [[x, -0.08, 0.1], [x, -0.08 - len, 0.1]], 0.008, 0xcfc0a0, 5, false);
    for (let k = 0; k < count; k++) {
      const a = k * 2.4 + rand(), y = -0.12 - (len - 0.06) * (k / (count - 1));
      b.ball('prop', size, size * (kind ? 0.9 : 0.82), size, x + Math.sin(a) * size * 0.8, y, 0.1 + Math.cos(a) * size * 0.8, tone, 7);
    }
  }
  return { slots: b.slots() };
}

function kitchenShelf(item) {
  const o = item.opts || {}, b = new Bench(), w = o.width || 1.6, d = 0.32;
  b.box('trimWood', w, 0.035, d, 0, -0.0175, d / 2, 0x9a8a78);
  b.box('trimWood', w, 0.07, 0.02, 0, -0.07, 0.01, 0x8a7a6a);
  const n = Math.max(2, Math.round(w / 0.7));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 0.12 + (i * (w - 0.24)) / (n - 1);
    b.tube('iron', [[x, -0.035, d - 0.03], [x, -0.035, 0.01], [x, -0.23, 0.01]], 0.008, null, 5, false);
    b.tube('iron', [[x, -0.05, d - 0.05], [x, -0.21, 0.02]], 0.006, null, 5, false);
  }
  return { slots: b.slots() };
}

// ---------------------------------------------------------------- bathroom
const CLOTH_WIRE = 0x1c1814;

// the points a line runs through: from, via..., to
function run(item) {
  return [item.from, ...(item.via || []), item.to].map((p) => new THREE.Vector3(...p));
}

function bathCable(item) {
  const o = item.opts || {}, b = new Bench(), pts = run(item), r = o.r || 0.011;
  const strands = o.strands || 1, rand = rng(o.seed || 1);
  for (let s = 0; s < strands; s++) {
    const path = [], jx = s ? (rand() - 0.5) * 0.06 : 0, jz = s ? (rand() - 0.5) * 0.06 : 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], q = pts[i], span = a.distanceTo(q);
      const sag = (Array.isArray(o.sag) ? o.sag[i - 1] : o.sag != null ? o.sag : 0.12 * span) * (s ? 0.75 + rand() * 0.6 : 1);
      for (let k = i === 1 ? 0 : 1; k <= 8; k++) {
        const t = k / 8, w = Math.sin(PI * t);
        path.push([a.x + (q.x - a.x) * t + jx * w, a.y + (q.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (q.z - a.z) * t + jz * w]);
      }
    }
    b.tube('prop', path, r, o.color != null ? o.color : CLOTH_WIRE, 5);
  }
  return { slots: b.slots() };
}

function bathPipe(item) {
  const o = item.opts || {}, b = new Bench(), pts = run(item).map((p) => p.toArray()), r = o.r || 0.022;
  const slot = o.slot || 'rust';
  b.tube(slot, pts, r, o.color, 8, false);
  for (const p of pts) b.ball(slot, r * 1.5, r * 1.5, r * 1.5, p[0], p[1], p[2], o.color, 8);
  return { slots: b.slots() };
}

function bathFuseBox(item) {
  const o = item.opts || {}, b = new Bench(), rise = o.rise != null ? o.rise : 1.3;
  b.box('trimWood', 0.78, 0.92, 0.035, 0, 0, 0.0175, 0x7a6a5a);                      // the board
  // the iron fuse cupboard, its door hanging open
  const cx = -0.17;
  b.box('iron', 0.36, 0.52, 0.02, cx, 0.1, 0.045);
  for (const s of [-1, 1]) {
    b.box('iron', 0.02, 0.52, 0.12, cx + s * 0.17, 0.1, 0.095);
    b.box('iron', 0.36, 0.02, 0.12, cx, 0.1 + s * 0.25, 0.095);
  }
  b.group(at(cx - 0.18, 0.1, 0.155, -1.9), () => b.box('iron', 0.36, 0.52, 0.012, 0.18, 0, 0));
  for (let i = 0; i < 6; i++) {                                                       // porcelain fuses, two burnt black
    const x = cx - 0.09 + (i % 3) * 0.09, y = 0.2 - Math.floor(i / 3) * 0.2, dead = i === 1 || i === 5;
    b.group(at(x, y, 0.055, 0, PI / 2), () => {
      b.drum('ceramic', 0.03, 0.026, 0.05, 0, 0, 0, dead ? 0x2a2622 : 0xd8d2c0, 10);
      b.drum('metal', 0.012, 0.012, 0.012, 0, 0.05, 0, null, 8);
    });
  }
  // the main switch: a slate bed, brass jaws, the knife thrown wide open
  const sx = 0.2;
  b.box('stone', 0.24, 0.4, 0.03, sx, 0.1, 0.05, 0x4a4a4c);
  for (const s of [-1, 1]) {
    b.box('metal', 0.03, 0.05, 0.05, sx + s * 0.06, 0.24, 0.09);
    b.box('metal', 0.03, 0.05, 0.05, sx + s * 0.06, -0.04, 0.09);
    b.group(at(sx + s * 0.06, -0.04, 0.1, 0, 1.15), () => b.box('metal', 0.008, 0.3, 0.03, 0, 0.15, 0));
  }
  b.group(at(sx, -0.04, 0.1, 0, 1.15), () => {
    b.box('trimWood', 0.16, 0.03, 0.03, 0, 0.3, 0, 0x3a2a22);
    b.tube('trimWood', [[0, 0.3, 0], [0, 0.4, 0]], 0.016, 0x3a2a22, 8, false);
  });
  // conduit to the ceiling, and porcelain knobs where the old wires leave the board
  for (const x of [-0.26, -0.17, 0.2]) b.tube('iron', [[x, 0.36, 0.04], [x, 0.46 + rise, 0.04]], 0.014, null, 6, false);
  for (const [x, y] of [[-0.33, -0.36], [-0.05, -0.36], [0.31, -0.36], [0.33, 0.36]]) {
    b.group(at(x, y, 0.035, 0, PI / 2), () => b.lathe('ceramic', [[0.02, 0], [0.02, 0.012], [0.011, 0.02], [0.011, 0.034], [0.019, 0.04], [0.019, 0.05], [0, 0.052]], 0, 0, 0, 0xd8d2c0, 10));
  }
  return { slots: b.slots() };
}

function bathRadiator(item) {
  const o = item.opts || {}, b = new Bench(), n = o.sections || 14, pitch = 0.07, PAINT = 0x8f8b7c;
  const w = n * pitch, h = o.height || 0.86, foot = 0.1;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + pitch * (i + 0.5);
    for (const z of [-0.055, 0.055]) b.drum('enamel', 0.027, 0.027, h - foot - 0.08, x, foot + 0.04, z, PAINT, 8);
    for (const y of [foot + 0.045, h - 0.045]) b.group(at(x, y, 0, 0, PI / 2), () => b.drum('enamel', 0.04, 0.04, 0.19, 0, -0.095, 0, PAINT, 8));
    b.box('enamel', 0.014, h - foot - 0.16, 0.07, x, (h + foot) / 2, 0, PAINT);
  }
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - pitch / 2);
    for (const z of [-0.055, 0.055]) b.drum('enamel', 0.034, 0.024, foot + 0.02, x, 0, z, PAINT, 8);
  }
  // the valve and its pipe down into the floor, the return pipe at the other end
  b.tube('rust', [[w / 2, foot + 0.045, 0], [w / 2 + 0.1, foot + 0.045, 0], [w / 2 + 0.1, 0, 0]], 0.018, null, 7, false);
  b.drum('metal', 0.026, 0.022, 0.05, w / 2 + 0.1, foot + 0.045, 0, null, 8);
  b.drum('trimWood', 0.032, 0.032, 0.02, w / 2 + 0.1, foot + 0.095, 0, 0x2a2420, 8);
  b.tube('rust', [[-w / 2, h - 0.045, 0], [-w / 2 - 0.08, h - 0.045, 0], [-w / 2 - 0.08, 0, 0]], 0.018, null, 7, false);
  return { slots: b.slots(), cast: true };
}

// a point on an oval rail (a superellipse, squarer than an ellipse) and the way out from it
function railPoint(a, b, t) {
  const ang = t * TAU, cs = Math.cos(ang), sn = Math.sin(ang), e = 0.62;
  const x = a * Math.sign(cs) * Math.abs(cs) ** e, z = b * Math.sign(sn) * Math.abs(sn) ** e;
  const nx = Math.sign(cs) * Math.abs(cs) ** (2 - e) / a, nz = Math.sign(sn) * Math.abs(sn) ** (2 - e) / b, len = Math.hypot(nx, nz) || 1;
  return { x, z, nx: nx / len, nz: nz / len };
}

function bathCurtain(item) {
  const o = item.opts || {}, b = new Bench(), rand = rng(o.seed || 7);
  const a = o.a || 1.12, bz = o.b || 0.62, y = o.height || 2.02, top = o.ceiling || 3.3;
  // the rail and the rods it hangs by
  const rail = [];
  for (let i = 0; i <= 56; i++) { const p = railPoint(a, bz, i / 56); rail.push([p.x, y, p.z]); }
  b.tube('metal', rail, 0.013, null, 6, false);
  for (const t of [0.125, 0.375, 0.625, 0.875]) {
    const p = railPoint(a, bz, t);
    b.tube('metal', [[p.x, y, p.z], [p.x, top, p.z]], 0.008, null, 5, false);
    b.drum('metal', 0.035, 0.03, 0.02, p.x, top - 0.02, p.z, null, 8);
  }
  // the curtain: gathered pleats along part of the rail, a ragged hem, mould creeping up from it
  const t0 = o.from != null ? o.from : 0.1, t1 = o.to != null ? o.to : 0.62;
  const nu = 110, nv = 12, pos = [], uv = [], col = [], idx = [];
  const clean = new THREE.Color(0xc9c2ae), mould = new THREE.Color(0x3a3a2a), stain = new THREE.Color(0x4a1d14), c = new THREE.Color();
  const hem = Array.from({ length: nu + 1 }, () => 0.06 + rand() ** 3 * 0.55);
  const tears = [0.22 + rand() * 0.1, 0.63 + rand() * 0.1];
  const phase = rand() * TAU;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = railPoint(a, bz, t0 + (t1 - t0) * u);
    let low = hem[i];
    for (const tear of tears) low = Math.max(low, 1.25 - Math.abs(u - tear) * 22);        // two long rips up from the hem
    low = Math.min(low, y - 0.3);
    const h = y - 0.035 - v * (y - 0.035 - low);
    const fold = (0.045 + 0.03 * v) * Math.sin(u * TAU * 17 + phase + 0.6 * Math.sin(v * 4)) + 0.02 * Math.sin(u * 37 + v * 3);
    pos.push(p.x + p.nx * fold, h, p.z + p.nz * fold);
    uv.push(u * 3, v * 2);
    const damp = Math.max(0, 1 - h / 1.1) ** 1.5 * (0.7 + 0.3 * Math.sin(u * 23 + phase));
    const blot = Math.max(0, 1 - Math.hypot((u - 0.42) * 5, (h - 1.05) * 1.6)) + 0.7 * Math.max(0, 1 - Math.hypot((u - 0.47) * 9, (h - 0.6) * 2.2));
    c.copy(clean).lerp(mould, Math.min(1, damp)).lerp(stain, Math.min(1, blot * 1.4));
    col.push(c.r, c.g, c.b);
    if (i < nu && j < nv) { const k = j * (nu + 1) + i, m = k + nu + 1; idx.push(k, m, k + 1, m, m + 1, k + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.parts.push({ fabric: g });
  for (let i = 0; i <= 17; i++) {                                    // the rings
    const p = railPoint(a, bz, t0 + ((t1 - t0) * i) / 17);
    b.add('metal', new THREE.TorusGeometry(0.022, 0.004, 4, 8).rotateY(Math.atan2(p.nx, p.nz) + PI / 2).translate(p.x, y - 0.012, p.z));
  }
  return { slots: b.slots(), cast: true };
}

function bathCells(item) {
  const o = item.opts || {}, b = new Bench(), n = o.count || 5, pitch = 0.17, w = n * pitch + 0.08;
  b.box('trimWood', w, 0.03, 0.24, 0, 0.015, 0, 0x6a5a4a);
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * pitch) / 2 + i * pitch;
    b.lathe('glass', [[0.066, 0.03], [0.068, 0.2], [0.06, 0.215], [0.06, 0.225]], x, 0, 0, null, 12);
    b.drum('water', 0.062, 0.062, 0.11, x, 0.032, 0, 0x8a7a40, 12);                        // the acid, gone the colour of tea
    b.drum('ceramic', 0.058, 0.058, 0.014, x, 0.222, 0, 0x2a2622, 12);                      // a pitch lid
    b.drum('ceramic', 0.013, 0.013, 0.16, x - 0.02, 0.1, 0, 0x5a5d60, 6);                   // the zinc rod
    b.drum('metal', 0.008, 0.008, 0.03, x - 0.02, 0.236, 0, null, 6);
    b.drum('metal', 0.008, 0.008, 0.03, x + 0.03, 0.236, 0, null, 6);
    if (i) b.tube('prop', [[x - pitch + 0.03, 0.262, 0], [x - pitch / 2, 0.3, 0.02], [x - 0.02, 0.262, 0]], 0.005, CLOTH_WIRE, 4);
  }
  return { slots: b.slots(), use: { glass: 'jar' } };
}

function bathPhone() {
  const b = new Bench(), WOOD = 0x8a6a4a, BLACK = 0x15120f;
  b.box('trimWood', 0.26, 0.62, 0.03, 0, 0, 0.015, 0x6a5240);                         // backboard
  b.box('trimWood', 0.22, 0.3, 0.13, 0, 0.1, 0.095, WOOD);                             // the magneto box
  b.group(at(0, -0.14, 0.08, 0, 0.5), () => b.box('trimWood', 0.22, 0.02, 0.16, 0, 0, 0.06, WOOD));   // the writing slope
  for (const s of [-1, 1]) b.ball('metal', 0.038, 0.03, 0.038, s * 0.055, 0.285, 0.1, null, 10);       // the two bells
  b.drum('metal', 0.006, 0.006, 0.03, 0, 0.26, 0.1, null, 6);
  // the mouthpiece on its arm
  b.tube('metal', [[0, 0.1, 0.16], [0, 0.1, 0.24]], 0.012, null, 6, false);
  b.group(at(0, 0.1, 0.24, 0, PI / 2), () => b.lathe('prop', [[0.014, 0], [0.018, 0.02], [0.04, 0.05], [0.042, 0.054], [0.03, 0.03], [0, 0.02]], 0, 0, 0, BLACK, 12));
  // the crank on the right, the empty hook on the left
  b.tube('metal', [[0.11, 0.12, 0.1], [0.15, 0.12, 0.1], [0.15, 0.07, 0.1], [0.18, 0.07, 0.1]], 0.006, null, 5, false);
  b.tube('metal', [[-0.11, 0.14, 0.09], [-0.17, 0.15, 0.09], [-0.18, 0.17, 0.09]], 0.006, null, 5, false);
  // the earpiece, off the hook, at the end of its cord
  b.tube('prop', [[-0.06, -0.05, 0.12], [-0.1, -0.3, 0.1], [-0.13, -0.62, 0.07], [-0.12, -0.92, 0.06]], 0.005, BLACK, 5);
  b.group(at(-0.12, -1.07, 0.06, 0, 0, 0.12), () => b.lathe('prop', [[0, 0], [0.034, 0], [0.036, 0.012], [0.022, 0.03], [0.016, 0.12], [0.02, 0.15], [0, 0.152]], 0, 0, 0, BLACK, 10));
  return { slots: b.slots() };
}

// Something spilt and lying on the floor: a thin ragged-edged sheet of it, wet
// enough to catch a lamp. Stain decals are dark on dark here; this is solid.
// opts: rx, rz (half sizes), color, seed
function floorPool(item) {
  const o = item.opts || {}, rand = rng(o.seed || 2), rx = o.rx || 0.8, rz = o.rz || 0.6, n = 72;
  const inner = new THREE.Color(o.color != null ? o.color : 0x3a0606), edge = inner.clone().multiplyScalar(0.55);
  const pos = [0, 0.005, 0], uv = [0.5, 0.5], col = [inner.r, inner.g, inner.b], idx = [];
  const p1 = rand() * TAU, p2 = rand() * TAU, p3 = rand() * TAU;
  for (let ring = 1; ring <= 2; ring++) for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, wob = 1 + 0.14 * Math.sin(a * 3 + p1) + 0.09 * Math.sin(a * 5 + p2) + 0.04 * Math.sin(a * 9 + p3), k = ring === 1 ? 0.86 : 1;
    pos.push(Math.cos(a) * rx * wob * k, ring === 1 ? 0.005 : 0.0015, Math.sin(a) * rz * wob * k);
    uv.push(0.5 + Math.cos(a) * 0.5 * k, 0.5 + Math.sin(a) * 0.5 * k);
    const c = ring === 1 ? inner : edge;
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + n + j, 1 + i, 1 + n + j, 1 + n + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { slots: { [o.slot || 'ceramic']: g } };
}

// Draws nothing: a box that only counts as a collider, for a piece whose own box
// is not what it blocks (the hanging curtain, the sacks behind their spilt flour).
// opts: width, depth, height
function blockBox(item) {
  const o = item.opts, g = new THREE.BoxGeometry(o.width, o.height, o.depth).translate(0, o.height / 2, 0);
  g.setIndex([0, 0, 0]);
  return { slots: { prop: g } };
}

export default {
  diningSetting, diningPlatter, diningPierGlass,
  kitchenHearth, kitchenSacks, kitchenShelf, kitchenStrings,
  bathCable, bathPipe, bathFuseBox, bathRadiator, bathCurtain, bathCells, bathPhone,
  floorPool, blockBox,
};
