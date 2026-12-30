// tools/assets/creatures/textures.mjs - texture helpers for the creature
// builds: resize to raw pixels, WebP out, a cavity map from a normal map.

import { require } from './lib.mjs';
const sharp = require('sharp');

// file -> raw 8 bit pixels at size x size with the given channel count
export async function resizeRaw(file, size, channels) {
  let img = sharp(file).resize(size, size, { kernel: 'lanczos3' });
  if (channels === 3) img = img.removeAlpha();
  else if (channels === 4) img = img.ensureAlpha();
  const { data, info } = await img.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== channels || info.width !== size) throw new Error(`unexpected raw shape for ${file}: ${info.width}x${info.height}x${info.channels}`);
  return data;
}

export function webp(raw, size, channels, opts = {}) {
  return sharp(raw, { raw: { width: size, height: size, channels } }).webp({ effort: 6, ...opts }).toBuffer();
}

// renormalize after the resize, then encode with sharp chroma so x and z survive
export function normalMapWebp(raw, size, quality = 93) {
  const out = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    let x = raw[i * 3] / 127.5 - 1, y = raw[i * 3 + 1] / 127.5 - 1, z = raw[i * 3 + 2] / 127.5 - 1;
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    out[i * 3] = Math.round((x + 1) * 127.5); out[i * 3 + 1] = Math.round((y + 1) * 127.5); out[i * 3 + 2] = Math.round((z + 1) * 127.5);
  }
  return webp(out, size, 3, { quality, smartSubsample: true });
}

function boxBlur(src, size, radius) {
  const tmp = new Float32Array(size * size), dst = new Float32Array(size * size);
  const pass = (a, b, dx, dy) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = (x + k * dx + size) % size, yy = (y + k * dy + size) % size;
        s += a[yy * size + xx];
      }
      b[y * size + x] = s / (2 * radius + 1);
    }
  };
  pass(src, tmp, 1, 0); pass(tmp, dst, 0, 1);
  return dst;
}

// Occlusion-like map from a tangent space normal map (+Y up): creases, where the
// normals lean toward each other, go dark. Returns one byte per pixel, 255 = open.
export function cavityFromNormals(raw, size, strength = 1) {
  const div = new Float32Array(size * size);
  const nx = (x, y) => raw[(((y + size) % size) * size + ((x + size) % size)) * 3] / 127.5 - 1;
  const ny = (x, y) => raw[(((y + size) % size) * size + ((x + size) % size)) * 3 + 1] / 127.5 - 1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // image y runs down while the map's green runs up
    div[y * size + x] = (nx(x + 1, y) - nx(x - 1, y)) - (ny(x, y + 1) - ny(x, y - 1)) * -1;
  }
  const fine = boxBlur(div, size, 1), mid = boxBlur(div, size, 4), broad = boxBlur(boxBlur(div, size, 10), size, 10);
  const out = Buffer.alloc(size * size);
  for (let i = 0; i < size * size; i++) {
    const concave = -(fine[i] * 1.2 + mid[i] * 3.5 + broad[i] * 9);
    const ao = 1 - Math.max(0, Math.min(1, concave * 1.6 * strength)) * 0.85;
    const lift = Math.max(0, Math.min(1, -concave * 0.6)) * 0.0;
    out[i] = Math.round(255 * Math.max(0.08, Math.min(1, ao + lift)));
  }
  return out;
}

// Pixels that are light and nearly colorless (the painted underwear on the UBC
// skin), kept only where they form a large patch, then grown by `grow` pixels.
export function clothMask(rgb, size, { maxSat = 0.14, minValue = 90, minArea = 1500, grow = 12 } = {}) {
  const n = size * size, hit = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx >= minValue && (mx - mn) / mx < maxSat) hit[i] = 1;
  }
  // drop small specks (nails, highlights): flood fill connected patches
  const label = new Int32Array(n).fill(-1), stack = [];
  for (let s = 0; s < n; s++) {
    if (!hit[s] || label[s] >= 0) continue;
    const members = [];
    stack.push(s); label[s] = s;
    while (stack.length) {
      const i = stack.pop(); members.push(i);
      const x = i % size, y = (i / size) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const j = yy * size + xx;
        if (hit[j] && label[j] < 0) { label[j] = s; stack.push(j); }
      }
    }
    if (members.length < minArea) for (const i of members) hit[i] = 0;
  }
  let mask = hit;
  for (let k = 0; k < grow; k++) {
    const next = new Uint8Array(mask);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (mask[y * size + x]) continue;
      if ((x > 0 && mask[y * size + x - 1]) || (x < size - 1 && mask[y * size + x + 1]) || (y > 0 && mask[(y - 1) * size + x]) || (y < size - 1 && mask[(y + 1) * size + x])) next[y * size + x] = 1;
    }
    mask = next;
  }
  return mask;
}

// Fill the masked pixels from their surroundings: peel inward from the edge,
// then relax so the fill is smooth. Works on any channel count.
export function inpaint(raw, size, channels, mask, smooth = 80) {
  const n = size * size, out = Buffer.from(raw), known = new Uint8Array(n);
  for (let i = 0; i < n; i++) known[i] = mask[i] ? 0 : 1;
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  let frontier = [];
  for (let i = 0; i < n; i++) if (!known[i]) frontier.push(i);
  while (frontier.length) {
    const done = [], rest = [];
    for (const i of frontier) {
      const x = i % size, y = (i / size) | 0;
      const acc = new Array(channels).fill(0); let cnt = 0;
      for (const [dx, dy] of nb) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const j = yy * size + xx;
        if (!known[j]) continue;
        for (let c = 0; c < channels; c++) acc[c] += out[j * channels + c];
        cnt++;
      }
      if (cnt) { for (let c = 0; c < channels; c++) out[i * channels + c] = Math.round(acc[c] / cnt); done.push(i); }
      else rest.push(i);
    }
    if (!done.length) break;
    for (const i of done) known[i] = 1;
    frontier = rest;
  }
  const idx = [];
  for (let i = 0; i < n; i++) if (mask[i]) idx.push(i);
  const cur = new Float32Array(idx.length * channels);
  for (let it = 0; it < smooth; it++) {
    idx.forEach((i, k) => {
      const x = i % size, y = (i / size) | 0;
      for (let c = 0; c < channels; c++) {
        let s = 0, cnt = 0;
        for (const [dx, dy] of nb) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          s += out[(yy * size + xx) * channels + c]; cnt++;
        }
        cur[k * channels + c] = s / cnt;
      }
    });
    idx.forEach((i, k) => { for (let c = 0; c < channels; c++) out[i * channels + c] = Math.round(cur[k * channels + c]); });
  }
  return out;
}
