// tools/assets/hero/build.mjs - turn the raw hero downloads into game assets:
// metal-rough materials, one node per movable part, real-world size, origin at
// the base center, front to +Z, simplified, WebP textures, meshopt compression.
//
//   node build.mjs <cache dir> <output dir> [piece name ...]
//
// Needs, on the Node resolution path: @gltf-transform/core, extensions and
// functions, meshoptimizer, sharp.
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { metalRough, weld, simplify, textureCompress, meshopt, prune, dedup, unpartition, transformPrimitive, joinPrimitives } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { statSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PIECES } from './pieces.mjs';

const [cache, out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const mul = (a, b) => {   // column-major 4x4
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const move = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const turnScale = (deg, s) => {
  const c = Math.cos(deg * Math.PI / 180) * s, n = Math.sin(deg * Math.PI / 180) * s;
  return [c, 0, -n, 0, 0, s, 0, 0, n, 0, c, 0, 0, 0, 0, 1];
};
const triCount = (p) => p.getIndices().getCount() / 3;

function boundsOf(prims) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9], v = [];
  for (const p of prims) {
    const pos = p.getAttribute('POSITION'), idx = p.getIndices();
    for (let i = 0; i < idx.getCount(); i++) {
      pos.getElement(idx.getScalar(i), v);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
    }
  }
  return { min, max };
}

const inBox = (m, box) => box.every(([lo, hi], k) => m[k] >= lo && m[k] <= hi);

// drop every triangle whose center is inside one of the boxes; `scrap` boxes
// only drop the ones that show pale wall paint
async function cut(prim, boxes, scrap = []) {
  const uv = prim.getAttribute('TEXCOORD_0'), tex = scrap.length && await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const wall = (i) => {
    const t = [0, 0], q = [0, 0];
    for (let k = 0; k < 3; k++) { uv.getElement(src[i + k], q); t[0] += q[0] / 3; t[1] += q[1] / 3; }
    const o = (Math.floor(t[1] * tex.info.height) * tex.info.width + Math.floor(t[0] * tex.info.width)) * 3;
    return tex.data[o + 1] > 70 && tex.data[o + 1] > tex.data[o] * 0.9;
  };
  const pos = prim.getAttribute('POSITION'), src = prim.getIndices().getArray(), keep = [], a = [], b = [], c = [];
  for (let i = 0; i < src.length; i += 3) {
    pos.getElement(src[i], a); pos.getElement(src[i + 1], b); pos.getElement(src[i + 2], c);
    const m = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    if (!boxes.some((box) => inBox(m, box)) && !(scrap.some((box) => inBox(m, box)) && wall(i))) keep.push(src[i], src[i + 1], src[i + 2]);
  }
  prim.getIndices().setArray(new Uint32Array(keep));
}

// plain side and top panels that close the open back of a one-sided scan
function casing(doc, mat, [[x0, x1], [y0, y1], [z0, z1]], uv) {
  const quads = [
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]],
  ];
  const make = (type, list) => doc.createAccessor().setType(type).setArray(new Float32Array(list.flat()));
  return doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', make('VEC3', quads.flatMap((q) => q.slice(0, 4))))
    .setAttribute('NORMAL', make('VEC3', quads.flatMap((q) => [q[4], q[4], q[4], q[4]])))
    .setAttribute('TEXCOORD_0', make('VEC2', quads.flatMap(() => [uv, uv, uv, uv])))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)))));
}

// the UV of the flat patch of texture closest to a color
async function findColor(tex, rgb) {
  const N = 128, d = await sharp(tex.getImage()).removeAlpha().resize(N, N, { fit: 'fill' }).raw().toBuffer();
  let best = 1e9, uv = [0.5, 0.5];
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    let e = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (let k = 0; k < 3; k++) e += (d[((y + j) * N + x + i) * 3 + k] - rgb[k]) ** 2;
    if (e < best) { best = e; uv = [(x + 0.5) / N, (y + 0.5) / N]; }
  }
  return uv;
}

// smooth normals shared across UV seams (for scans that ship flat or split ones)
function smoothNormals(doc, prim) {
  const pos = prim.getAttribute('POSITION').getArray(), idx = prim.getIndices().getArray(), sum = new Map();
  const key = (i) => pos[i * 3].toFixed(6) + pos[i * 3 + 1].toFixed(6) + pos[i * 3 + 2].toFixed(6), keys = Array.from({ length: pos.length / 3 }, (_, i) => key(i));
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];   // area weighted
    const len = Math.hypot(...n);
    for (const i of [idx[t], idx[t + 1], idx[t + 2]]) {
      const o = sum.get(keys[i]) || sum.set(keys[i], { n: [0, 0, 0], area: 0, big: 0, face: [0, 1, 0] }).get(keys[i]);
      for (let k = 0; k < 3; k++) o.n[k] += n[k];
      o.area += len;
      if (len > o.big) { o.big = len; o.face = n; }
    }
  }
  const out = new Float32Array(pos.length);
  keys.forEach((k, i) => { const o = sum.get(k), n = !o ? [0, 1, 0] : Math.hypot(...o.n) > o.area * 0.05 ? o.n : o.face, l = Math.hypot(...n); out.set([n[0] / l, n[1] / l, n[2] / l], i * 3); });
  prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(out));
}

// paint out bright paper tags: the texels under these boxes that are near white
async function paintOut(prims, tex, tags) {
  const { data, info } = await sharp(tex.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, v = [], t = [];
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices().getArray();
    for (let i = 0; i < idx.length; i += 3) {
      const m = [0, 0, 0], q = [];
      for (let k = 0; k < 3; k++) { pos.getElement(idx[i + k], v); m[0] += v[0] / 3; m[1] += v[1] / 3; m[2] += v[2] / 3; uv.getElement(idx[i + k], t); q.push([t[0] * W, t[1] * H]); }
      const tag = tags.find((g) => inBox(m, g.box));
      if (!tag) continue;
      const color = tag.color;
      const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
      for (let y = Math.floor(Math.min(...ys)) - 1; y <= Math.max(...ys) + 1; y++) for (let x = Math.floor(Math.min(...xs)) - 1; x <= Math.max(...xs) + 1; x++) {
        const o = (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 3;
        const hi = Math.max(data[o], data[o + 1], data[o + 2]), lo = Math.min(data[o], data[o + 1], data[o + 2]);
        if (lo > tag.above) { const f = 0.7 + 0.3 * (hi / 255); data[o] = color[0] * f; data[o + 1] = color[1] * f; data[o + 2] = color[2] * f; }
      }
    }
  }
  tex.setImage(new Uint8Array(await sharp(data, { raw: info }).png().toBuffer())).setMimeType('image/png');
}

// pack every material of a piece into one: crops each texture set to the UVs it
// uses, shelf-packs the crops into a square and rewrites the UVs
async function atlas(doc, prims, size) {
  const PAD = 3, srgb = (x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
  const mats = [...new Set(prims.map((p) => p.getMaterial()))];
  const cells = mats.map((m) => {
    const mine = prims.filter((p) => p.getMaterial() === m), src = m.getBaseColorTexture()?.getSize() || [8, 8];
    let [u0, v0, u1, v1] = [1, 1, 0, 0];
    for (const p of mine) {
      const uv = p.getAttribute('TEXCOORD_0');
      if (!uv) { [u0, v0, u1, v1] = [0, 0, 1, 1]; continue; }
      const lo = uv.getMin([]), hi = uv.getMax([]);
      if (lo[0] < -0.01 || lo[1] < -0.01 || hi[0] > 1.01 || hi[1] > 1.01) throw new Error('tiling UVs in ' + m.getName());
      u0 = Math.min(u0, lo[0]); v0 = Math.min(v0, lo[1]); u1 = Math.max(u1, hi[0]); v1 = Math.max(v1, hi[1]);
    }
    u0 = Math.max(0, u0); v0 = Math.max(0, v0); u1 = Math.min(1, u1); v1 = Math.min(1, v1);
    // texels follow the surface area, so a hinge does not get as much as a door
    let area = 0; const a = [], b = [], c = [];
    for (const p of mine) {
      const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
      for (let i = 0; i < idx.length; i += 3) {
        pos.getElement(idx[i], a); pos.getElement(idx[i + 1], b); pos.getElement(idx[i + 2], c);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      }
    }
    return { m, mine, src, u0, v0, u1, v1, area, aspect: ((u1 - u0) * src[0]) / ((v1 - v0) * src[1]) };
  });
  const total = cells.reduce((n, c) => n + Math.sqrt(c.area), 0);
  const layout = (k) => {
    for (const c of cells) {
      const px = Math.max(0.02, Math.sqrt(c.area) / total) * k * size * size;
      const flat = c.src[0] <= 8;
      c.w = flat ? 12 : Math.min(size - 2 * PAD, Math.max(12, Math.round(Math.sqrt(px * c.aspect)))); c.h = flat ? 12 : Math.min(size - 2 * PAD, Math.max(12, Math.round(Math.sqrt(px / c.aspect))));
    }
    let x = 0, y = 0, row = 0;
    for (const c of [...cells].sort((p, q) => q.h - p.h)) {
      if (x + c.w + 2 * PAD > size) { x = 0; y += row; row = 0; }
      c.x = x + PAD; c.y = y + PAD; x += c.w + 2 * PAD; row = Math.max(row, c.h + 2 * PAD);
    }
    return y + row <= size;
  };
  let k = 1.2; while (!layout(k)) k *= 0.98;
  const maps = [['BaseColor', 'base'], ['MetallicRoughness', 'orm'], ['Normal', 'normal']];
  const out = doc.createMaterial('atlas').setMetallicFactor(1).setRoughnessFactor(1).setDoubleSided(true);
  for (const [slot, name] of maps) {
    if (slot === 'Normal' && !mats.some((m) => m.getNormalTexture())) continue;
    const parts = [];
    for (const c of cells) {
      const f = c.m.getBaseColorFactor(), tex = c.m[`get${slot}Texture`]();
      const gain = slot === 'BaseColor' ? f.slice(0, 3).map((x) => srgb(x) / 255) : slot === 'MetallicRoughness' ? [1, c.m.getRoughnessFactor(), c.m.getMetallicFactor()] : [1, 1, 1];
      let img;
      if (tex) {
        const [w, h] = tex.getSize(), left = Math.floor(c.u0 * w), up = Math.floor(c.v0 * h);
        img = sharp(await sharp(tex.getImage()).removeAlpha().toColourspace('srgb').extract({ left, top: up, width: Math.max(1, Math.min(w - left, Math.ceil((c.u1 - c.u0) * w))), height: Math.max(1, Math.min(h - up, Math.ceil((c.v1 - c.v0) * h))) })
          .resize(c.w, c.h, { fit: 'fill' }).png().toBuffer()).linear(gain, [0, 0, 0]);
      } else {
        const g = slot === 'Normal' ? [128, 128, 255] : gain.map((x) => Math.round(x * 255));
        img = sharp({ create: { width: c.w, height: c.h, channels: 3, background: { r: g[0], g: g[1], b: g[2] } } });
      }
      const input = await sharp(await img.png().toBuffer()).extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, extendWith: 'copy' }).png().toBuffer();
      parts.push({ input, left: c.x - PAD, top: c.y - PAD });
    }
    const bg = { BaseColor: '#404040', MetallicRoughness: '#ffff00', Normal: '#8080ff' }[slot];
    const png = await sharp({ create: { width: size, height: size, channels: 3, background: bg } }).composite(parts).png().toBuffer();
    const t = doc.createTexture(name).setImage(new Uint8Array(png)).setMimeType('image/png');
    out[`set${slot}Texture`](t);
    if (slot === 'MetallicRoughness' && mats.some((m) => m.getOcclusionTexture())) out.setOcclusionTexture(t);
  }
  const n = mats.map((m) => m.getNormalTexture() && m.getNormalScale()).filter(Boolean);
  if (n.length) out.setNormalScale(n[0]);
  for (const c of cells) for (const p of c.mine) {
    const count = p.getAttribute('POSITION').getCount(), uv = p.getAttribute('TEXCOORD_0'), a = new Float32Array(count * 2), v = [0.5, 0.5];
    for (let i = 0; i < count; i++) {
      if (uv) uv.getElement(i, v);
      a[i * 2] = (c.x + (v[0] - c.u0) / (c.u1 - c.u0) * c.w) / size;
      a[i * 2 + 1] = (c.y + (v[1] - c.v0) / (c.v1 - c.v0) * c.h) / size;
    }
    p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(a)).setMaterial(out);
  }
  return out;
}

// ambient occlusion by ray casting, stored as an aged-bone vertex color
function boneColor(doc, prim) {
  const pos = prim.getAttribute('POSITION').getArray(), nor = prim.getAttribute('NORMAL').getArray(), idx = prim.getIndices().getArray();
  const n = pos.length / 3, RAYS = 48, REACH = 0.07, col = new Uint8Array(n * 4), T = idx.length / 3;
  const dirs = Array.from({ length: RAYS }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const e = new Float64Array(T * 9);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
    const A = pos[idx[t * 3] * 3 + k];
    e[t * 9 + k] = A; e[t * 9 + 3 + k] = pos[idx[t * 3 + 1] * 3 + k] - A; e[t * 9 + 6 + k] = pos[idx[t * 3 + 2] * 3 + k] - A;
  }
  const hit = (ox, oy, oz, dx, dy, dz) => {
    for (let t = 0; t < e.length; t += 9) {
      const e1x = e[t + 3], e1y = e[t + 4], e1z = e[t + 5], e2x = e[t + 6], e2y = e[t + 7], e2z = e[t + 8];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-14) continue;
      const sx = ox - e[t], sy = oy - e[t + 1], sz = oz - e[t + 2], u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (d > 1e-5 && d < REACH) return true;
    }
    return false;
  };
  const light = [0.56, 0.45, 0.29], dark = [0.045, 0.026, 0.013];   // linear
  for (let i = 0; i < n; i++) {
    const [nx, ny, nz] = [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    let open = 0, all = 0;
    for (const d of dirs) {
      const w = d[0] * nx + d[1] * ny + d[2] * nz;
      if (w <= 0.05) continue;
      all += w;
      if (!hit(x + nx * 4e-4, y + ny * 4e-4, z + nz * 4e-4, d[0], d[1], d[2])) open += w;
    }
    const stain = 0.86 + 0.14 * Math.sin(x * 71 + Math.sin(z * 53) * 2) * Math.sin(y * 64 + z * 38);
    const k = Math.pow(open / all, 1.5) * stain;
    for (let c = 0; c < 3; c++) col[i * 4 + c] = Math.round(255 * (dark[c] + (light[c] - dark[c]) * k));
    col[i * 4 + 3] = 255;
  }
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(col).setNormalized(true));
}

// put a separate occlusion map into the red channel of the metal-rough map
async function packOcclusion(mat, size) {
  const ao = mat.getOcclusionTexture(), mr = mat.getMetallicRoughnessTexture();
  if (!ao || ao === mr) return;
  if (!mr) { mat.setOcclusionTexture(null); return; }
  const opt = { fit: 'fill' };
  const m = await sharp(mr.getImage()).resize(size, size, opt).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const o = await sharp(ao.getImage()).resize(size, size, opt).removeAlpha().toColourspace('srgb').raw().toBuffer();
  for (let i = 0; i < m.length; i += 3) m[i] = o[i];
  const png = await sharp(m, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
  const tex = mr.clone().setImage(new Uint8Array(png)).setMimeType('image/png');
  mat.setMetallicRoughnessTexture(tex).setOcclusionTexture(tex);
}

// turn saturated blue paint into bare grey pipe
async function grayBlue(tex) {
  const { data, info } = await sharp(tex.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (b > r + 12 && b > g + 6) { const l = 0.3 * r + 0.5 * g + 0.2 * b; data[i] = l * 1.05; data[i + 1] = l * 0.98; data[i + 2] = l * 0.88; }
  }
  tex.setImage(new Uint8Array(await sharp(data, { raw: info }).png().toBuffer())).setMimeType('image/png');
}

for (const P of PIECES) {
  if (only.length && !only.includes(P.name)) continue;
  const doc = await io.read(join(cache, P.raw || `hero_${P.uid}/${P.uid}.glb`));
  doc.setLogger({ debug() {}, info() {}, warn() {}, error: console.error });
  const root = doc.getRoot();
  await doc.transform(metalRough(), unpartition());
  const buffer = root.listBuffers()[0];

  // bake every kept mesh to world space, grouped by part and material
  const groups = new Map();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    for (const src of mesh.listPrimitives()) {
      const mat = src.getMaterial(), id = node.getName() + '|' + mat.getName();
      if ((P.keep && !P.keep.test(id)) || (P.drop && P.drop.test(id))) continue;
      const part = Object.keys(P.parts || {}).find((k) => P.parts[k].match.test(id)) || 'body';
      const prim = doc.createPrimitive().setMaterial(mat);
      const uvs = new Set(['BaseColor', 'MetallicRoughness', 'Normal', 'Occlusion'].filter((k) => mat[`get${k}Texture`]()).map((k) => mat[`get${k}TextureInfo`]().getTexCoord()));
      for (const s of ['POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3']) {
        const a = src.getAttribute(s);
        if (a && !(P.smooth && s === 'NORMAL') && !(s === 'TANGENT' && !P.tangents) && !(s.startsWith('TEX') && !uvs.has(+s.slice(-1)))) prim.setAttribute(s, a.clone().setArray(Float32Array.from({ length: a.getCount() * a.getElementSize() }, (_, i) => a.getElement(i / a.getElementSize() | 0, [])[i % a.getElementSize()])).setNormalized(false));
      }
      const count = src.getAttribute('POSITION').getCount();
      prim.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer)
        .setArray(src.getIndices() ? Uint32Array.from(src.getIndices().getArray()) : Uint32Array.from({ length: count }, (_, i) => i)));
      transformPrimitive(prim, world);
      const pose = (P.pose || []).find((q) => q.match.test(id));   // close a door or drawer that was modeled open
      if (pose) {
        const [x, y, z] = pose.pivot || [0, 0, 0];
        transformPrimitive(prim, mul(move(...(pose.move || [0, 0, 0])), mul(move(x, y, z), mul(turnScale(pose.turn || 0, 1), move(-x, -y, -z)))));
      }
      const key = part + '\n' + mat.getName();
      if (!groups.has(key)) groups.set(key, { part, prims: [] });
      groups.get(key).prims.push(prim);
    }
  }
  const joined = [...groups.values()].map((g) => ({ part: g.part, prim: g.prims.length > 1 ? joinPrimitives(g.prims) : g.prims[0] }));
  const prims = joined.map((j) => j.prim);

  // turn, scale, clip, then sit the base center on the origin
  const axis = { x: 0, y: 1, z: 2 }[P.size[0]];
  for (const p of prims) transformPrimitive(p, turnScale(P.rot || 0, 1));
  for (const p of prims) {   // level a scan that came in crooked
    const [cx, sx, cz, sz] = [P.pitch, P.roll].flatMap((d) => [Math.cos((d || 0) * Math.PI / 180), Math.sin((d || 0) * Math.PI / 180)]);
    if (P.roll) transformPrimitive(p, [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    if (P.pitch) transformPrimitive(p, [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  }
  let b = boundsOf(prims);
  const s = P.size[1] / (b.max[axis] - b.min[axis]);
  for (const p of prims) transformPrimitive(p, turnScale(0, s));
  b = boundsOf(prims);
  const center = () => move(-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2);
  for (const p of prims) transformPrimitive(p, center());

  for (const m of new Set(prims.map((p) => p.getMaterial()))) {
    m.setEmissiveTexture(null).setEmissiveFactor([0, 0, 0]);
    if (m.getAlphaMode() === 'BLEND' && m.getBaseColorTexture()) m.setAlphaMode('OPAQUE');
    if (P.bone) m.setOcclusionTexture(null);
    if (P.plain?.test(m.getName())) m.setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(P.plainRough);
    if (P.metal !== undefined) m.setMetallicFactor(m.getMetallicFactor() * P.metal);
    if (P.rough) m.setRoughnessFactor(P.rough);
    if (P.bump) m.setNormalScale(P.bump);
    await packOcclusion(m, P.tex);
    if (P.grayBlue && m.getBaseColorTexture()) await grayBlue(m.getBaseColorTexture());
    if (P.tags) await paintOut(prims, m.getBaseColorTexture(), P.tags);
  }
  if (P.cut) {
    for (const p of prims) await cut(p, P.cut, P.scrap);
    b = boundsOf(prims);
    for (const p of prims) transformPrimitive(p, center());
  }
  if (P.atlas) {
    await atlas(doc, prims, P.tex);
    for (const part of new Set(joined.map((j) => j.part))) {
      const mine = joined.filter((j) => j.part === part);
      if (mine.length < 2) continue;
      const one = joinPrimitives(mine.map((j) => j.prim));
      joined.splice(0, joined.length, ...joined.filter((j) => j.part !== part), { part, prim: one });
    }
  }
  if (P.tint) for (const m of new Set(joined.map((j) => j.prim.getMaterial()))) { const c = m.getBaseColorFactor(); m.setBaseColorFactor([c[0] * P.tint[0], c[1] * P.tint[1], c[2] * P.tint[2], c[3]]); }

  // a fresh scene: one node per part, movable parts pivot on their hinge
  for (const x of [...root.listAnimations(), ...root.listSkins(), ...root.listCameras(), ...root.listNodes(), ...root.listScenes()]) x.dispose();
  for (const e of root.listExtensionsUsed()) if (!/EXT_texture_webp/.test(e.extensionName)) e.dispose();
  const top = doc.createNode('hero_' + P.name);
  root.setDefaultScene(doc.createScene(P.name).addChild(top));
  for (const part of new Set(joined.map((j) => j.part))) {
    const mine = joined.filter((j) => j.part === part).map((j) => j.prim), mesh = doc.createMesh(part);
    const pivot = doc.createNode(part);
    top.addChild(pivot);
    if (P.parts?.[part]) {
      const h = P.parts[part].hinge(boundsOf(mine));
      for (const p of mine) transformPrimitive(p, move(-h[0], -h[1], -h[2]));
      pivot.setTranslation(h);
    }
    for (const p of mine) mesh.addPrimitive(p);
    pivot.addChild(doc.createNode(part + '_mesh').setMesh(mesh));
  }
  const asset = root.getAsset(), from = asset.extras;   // Sketchfab keeps the credit in extras; glTF has a field for it
  if (from) asset.copyright = `${from.title} by ${from.author}, ${P.license || from.license}, ${from.source}`;
  delete asset.extras;
  for (const x of [root, ...root.listNodes(), ...root.listMeshes(), ...root.listMaterials(), ...root.listTextures(), ...root.listScenes(), ...joined.map((j) => j.prim)]) x.setExtras({});

  await doc.transform(prune(), dedup(), weld());
  const before = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + triCount(p), 0);
  if (before > P.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: P.tris / before, error: P.error || 0.01 }));
  for (const p of root.listMeshes().flatMap((m) => m.listPrimitives())) {
    if (P.smooth) smoothNormals(doc, p);
    if (P.bone) boneColor(doc, p);
  }
  if (P.casing) {
    const mesh = root.listMeshes()[0], [body] = mesh.listPrimitives(), box = P.casing.box.map((v, k) => (k === 1 ? v : v.map((x) => x - (b.min[k] + b.max[k]) / 2)));
    const all = joinPrimitives([body, casing(doc, body.getMaterial(), box, await findColor(body.getMaterial().getBaseColorTexture(), P.casing.color))]);
    mesh.removePrimitive(body).addPrimitive(all);
  }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [P.tex, P.tex], quality: 80, slots: /^baseColorTexture$/ }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [P.tex, P.tex], quality: 62, slots: /^(metallicRoughness|occlusion)Texture$/ }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [P.tex, P.tex], quality: 82, slots: /^normalTexture$/ }),
    prune(), dedup(),
  );
  const size = getBounds(root.getDefaultScene());
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = join(out, `hero_${P.name}.glb`);
  await io.write(file, doc);
  const tris = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + triCount(p), 0);
  console.log(P.name.padEnd(18), String(Math.round(statSync(file).size / 1000)).padStart(5) + ' KB', String(tris).padStart(6) + ' tris (from ' + before + ')', size.max.map((v, i) => (v - size.min[i]).toFixed(2)).join(' x '), 'mats ' + root.listMaterials().length, 'tex ' + root.listTextures().length);
}
