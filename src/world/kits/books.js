// world/kits/books.js - books that lie about the house: the piles on floors
// and table tops (the kit `books`) and the rows that stand on them (`bookRow`). A book is two boards that overhang a paler
// block of pages on three sides and a rounded spine with raised bands and a
// label; some are half bound (a leather spine and corners on cloth sides),
// some carry a gilt rule. No two piles are alike: sizes, colours and the turn
// of each book come from the seed. The last book of a pile has slid off and
// lies askew beside it, where the old kit's toppled book lay, and on a floor
// it may have fallen open.
//
//   bookPile(opts, onFloor)   one geometry (position, normal, uv, colour per
//                             vertex) for the slot `books`, the pile's foot on
//                             the origin. opts: { count, seed }.
//   bookRow(opts)             the same books standing in a row (the kit `bookRow`)
//   book(seed)                one closed book: length along X, spine toward +Z,
//                             its back board on y = 0
//   newspaper(opts)           a newspaper lying open, for the slot `paper` in the
//                             print `news` (the kit `newspaper`)
//
// Pure three.js: no DOM.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
// cloth and calf, faded: [sides, spine and corners when half bound]
const BINDINGS = [
  [0x6a2a24, 0x2e1a14], [0x2c4a36, 0x241a12], [0x2a3552, 0x1c1c22], [0x80603a, 0x4a3020],
  [0x54382a, 0x2a1c14], [0x7c3c30, 0x33201a], [0x565430, 0x2c2616], [0x3a3c44, 0x1e1a18],
];
const LABELS = [0x5c1c17, 0x1a1612, 0x25402c];
const GILT = 0xa88a44, DUST = new THREE.Color(0x6e675a);
const PAGES = [0xb9aa86, 0xc4b594, 0xaa9a76];
const INK = 0x4e4638;            // a line of print, as far as the eye makes it out

function random(seed = 1) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function tinted(g, colour, k = 1) {
  const c = new THREE.Color(colour).multiplyScalar(k), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, colour, k) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, k);

// a strip bent over a curve: point(t) gives [y, z] for t in 0..1, x runs from x0 to x1
function bent(x0, x1, point, steps, colour, k) {
  const at = [], uv = [], index = [];
  for (let i = 0; i <= steps; i++) {
    const [y, z] = point(i / steps);
    at.push(x0, y, z, x1, y, z);
    uv.push(0, i / steps, 1, i / steps);
    if (i < steps) { const a = i * 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return tinted(g, colour, k);
}

// a flat patch a hair above the board at height y, facing up: corners [x, z] in order round it
function patch(corners, y, colour, k) {
  const g = new THREE.BufferGeometry(), at = corners.flatMap(([x, z]) => [x, y, z]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(() => [0, 0]), 2));
  const [a, b, c] = corners, up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;   // else it would face the board
  g.setIndex((corners.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]).map((i, n, all) => (up ? i : all[n - n % 3 + 2 - n % 3])));
  g.computeVertexNormals();
  return tinted(g, colour, k);
}

// One closed book lying flat: its length along X, its spine toward +Z, its
// back board on y = 0. Returns { parts, L, W, T }.
function closed(rand) {
  const L = 0.17 + rand() * 0.085, W = L * (0.62 + rand() * 0.12), T = 0.022 + rand() * rand() * 0.045;
  const [cloth, calf] = BINDINGS[Math.floor(rand() * BINDINGS.length)];
  const half = rand() < 0.45, fade = 0.8 + rand() * 0.35;
  const spine = half ? calf : cloth, sk = half ? 1 : fade * 0.82;      // a spine has seen less light than the boards
  const b = 0.003, o = 0.004, parts = [];
  const top = new THREE.Color(cloth).multiplyScalar(fade).lerp(DUST, 0.2 + rand() * 0.15);   // dust lies on the upper board
  parts.push(box(L, b, W, 0, b / 2, 0, cloth, fade * 0.8), box(L, b, W, 0, T - b / 2, 0, top));
  // the pages: set back from the boards at the head, the tail and the fore-edge
  const paper = PAGES[Math.floor(rand() * PAGES.length)];
  parts.push(box(L - 2 * o, T - 2 * b, W - o - 0.002, 0, T / 2, o / 2 - 0.001, paper, 0.9 + rand() * 0.15));
  // the spine, rounded, with its bands and a label
  const bulge = Math.min(0.006, T * 0.2), arc = (lift) => (t) => [T / 2 - T / 2 * Math.cos(t * PI), W / 2 - 0.0005 + (bulge + lift) * Math.sin(t * PI)];
  parts.push(bent(-L / 2, L / 2, arc(0), 6, spine, sk));
  const bands = 3 + Math.floor(rand() * 3), gilt = rand() < 0.6;
  for (let i = 0; i < bands; i++) {
    const x = -L / 2 + L * (i + 0.7) / (bands + 0.4);
    parts.push(bent(x - 0.002, x + 0.002, arc(0.0012), 6, gilt ? GILT : spine, gilt ? 0.8 : sk * 1.5));
  }
  if (rand() < 0.75) {
    const x0 = -L / 2 + L * 0.85 / (bands + 0.4), x1 = -L / 2 + L * 1.55 / (bands + 0.4);
    parts.push(bent(x0, x1, arc(0.0006), 6, LABELS[Math.floor(rand() * LABELS.length)], 1));
  }
  // what is on the upper board
  const y = T + 0.0004, hw = W / 2, hl = L / 2;
  if (half) {
    const s = W * 0.2, c = W * 0.24;                                    // the leather comes round onto the board, and covers its corners
    parts.push(patch([[-hl, hw - s], [hl, hw - s], [hl, hw], [-hl, hw]], y, calf, 1.1));
    for (const e of [-1, 1]) parts.push(patch(e > 0 ? [[hl - c, -hw], [hl, -hw], [hl, -hw + c]] : [[-hl, -hw], [-hl + c, -hw], [-hl, -hw + c]], y, calf, 1.1));
  } else if (rand() < 0.7) {
    const m = 0.012 + rand() * 0.008, r = 0.0022;                       // a gilt rule round the board
    const x0 = -hl + m, x1 = hl - m, z0 = -hw + m, z1 = hw - m;
    for (const [a, c] of [[[x0, z0], [x1, z0 + r]], [[x0, z1 - r], [x1, z1]], [[x0, z0], [x0 + r, z1]], [[x1 - r, z0], [x1, z1]]]) {
      parts.push(patch([[a[0], c[1]], [c[0], c[1]], [c[0], a[1]], [a[0], a[1]]], y, GILT, 0.7));
    }
  }
  return { parts, L, W, T };
}

// One book lying open on its back, the gutter along X at z = 0: both boards on
// y = 0 and the leaves rising from the gutter to fall away at the fore-edges.
function open(rand) {
  const L = 0.17 + rand() * 0.045, W = L * 0.68, T = 0.014 + rand() * 0.012, b = 0.003, o = 0.004;
  const [cloth] = BINDINGS[Math.floor(rand() * BINDINGS.length)], paper = PAGES[Math.floor(rand() * PAGES.length)];
  const parts = [box(L, b, 2 * W + 0.012, 0, b / 2, 0, cloth, 0.8)];
  const share = 0.3 + rand() * 0.4;                                     // how far through it lies open
  for (const s of [-1, 1]) {
    const thick = 2 * T * (s > 0 ? share : 1 - share), reach = W - o;
    const leaf = (lift) => (t) => [b + lift + thick * (1 - (1 - t) ** 2.4) * (1 - 0.18 * t), s * (0.0015 + reach * t)];
    const edge = leaf(0)(1);
    parts.push(bent(-L / 2 + o, L / 2 - o, s > 0 ? (t) => leaf(0)(1 - t) : leaf(0), 7, paper, 1));   // run toward -Z, so it faces up
    // the fore-edge and the two ends of this half of the block
    parts.push(box(L - 2 * o, edge[0] - b, 0.0012, 0, (edge[0] + b) / 2, edge[1], paper, 0.8));
    for (const e of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 7; i++) { const [y, z] = leaf(0)(i / 7); pts.push([e * (L / 2 - o), y, z], [e * (L / 2 - o), b, z]); }
      const g = new THREE.BufferGeometry(), index = [];
      for (let i = 0; i < 7; i++) { const a = i * 2; if (e * s < 0) index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); else index.push(a, a + 2, a + 1, a + 2, a + 3, a + 1); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pts.flatMap(() => [0, 0]), 2));
      g.setIndex(index);
      g.computeVertexNormals();
      parts.push(tinted(g, paper, 0.78));
    }
    // print: lines across the page, a little short of the margins, some ending early
    const f = leaf(0.0005), from = 0.13, to = 0.9;
    for (let x = -0.42 * L; x < 0.42 * L - 0.003; x += 0.0066) {
      if (rand() < 0.07) continue;                                       // a break between paragraphs
      const end = rand() < 0.22 ? from + (to - from) * (0.3 + rand() * 0.55) : to;
      parts.push(bent(x, x + 0.003, s > 0 ? (t) => f(end - (end - from) * t) : (t) => f(from + (end - from) * t), 3, INK, 1));
    }
  }
  return { parts, L, W: 2 * W + 0.012, T: b + 2 * T };
}

// one closed book by itself, as it lies in its own frame (for checks)
export function book(seed = 1) {
  const { parts } = closed(random(seed * 911 + 3)), g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return g;
}

function placed(parts, x, y, z, yaw) {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  return parts.map((g) => g.applyMatrix4(m));
}

const ASIDE = [0.27, 0.12, 0.86];      // where the one that slid off lies, in the pile's own frame: x, z and its turn

export function bookPile({ count = 5, seed = 1 } = {}, onFloor = true) {
  const rand = random(seed * 2671 + 5), out = [];
  const aside = count > 1 && (onFloor || count > 3);                    // the last one lies beside the pile
  const stacked = aside ? count - 1 : count, lean = (rand() - 0.5) * 0.4;
  let y = 0;
  for (let i = 0; i < stacked; i++) {
    const book = closed(rand);
    const yaw = lean + (rand() - 0.5) * (i ? 0.7 : 0.2) + (rand() < 0.2 ? PI : 0);
    out.push(...placed(book.parts, (rand() - 0.5) * 0.024, y, (rand() - 0.5) * 0.024, yaw));
    y += book.T;
  }
  if (aside) {
    const book = onFloor && rand() < 0.6 ? open(rand) : closed(rand);   // on the floor it may have fallen open
    out.push(...placed(book.parts, ASIDE[0], 0, ASIDE[1], ASIDE[2] + (rand() - 0.5) * 0.5));
  }
  const g = mergeGeometries(out, false);
  for (const p of out) p.dispose();
  return g;
}

// Books standing in a row, spines to the front (+Z), the row's middle on the
// origin; the last one has slid and leans on the rest. opts: { count, seed }.
const ROW_SCALE = 0.85, LEAN = 0.22, SPINES_AT = 0.07;
export function bookRow({ count = 8, seed = 4 } = {}) {
  const rand = random(seed * 1543 + 11), out = [];
  const books = Array.from({ length: count }, () => closed(rand));
  const gap = 0.0012, width = books.reduce((sum, b) => sum + b.T * ROW_SCALE + gap, 0);
  let x = -width / 2;
  books.forEach((book, i) => {
    const T = book.T * ROW_SCALE, L = book.L * ROW_SCALE, W = book.W * ROW_SCALE, lean = i === count - 1 && count > 1 ? LEAN : 0;
    // On its tail with its back board to the left: its length is now its height. One that leans
    // stands on its lower left edge, slid out until its upper left edge rests on its neighbour.
    const m = new THREE.Matrix4().makeTranslation(x + L * Math.sin(lean), 0, SPINES_AT - W / 2)
      .multiply(new THREE.Matrix4().makeRotationZ(lean))
      .multiply(new THREE.Matrix4().makeTranslation(T, L / 2, 0))
      .multiply(new THREE.Matrix4().makeRotationZ(PI / 2))
      .multiply(new THREE.Matrix4().makeScale(ROW_SCALE, ROW_SCALE, ROW_SCALE));
    out.push(...book.parts.map((g) => g.applyMatrix4(m)));
    x += T + gap;
  });
  const g = mergeGeometries(out, false);
  for (const p of out) p.dispose();
  return g;
}

// A newspaper left lying open, two pages across (the kit `newspaper`, drawn
// with the print of the loose sheets): the fold stands up a little down its
// middle and one corner has lifted. Its UVs are in meters, a page to 0.22 by
// 0.29, as the print expects. opts: { seed }.
export function newspaper({ seed = 1 } = {}) {
  const rand = random(seed * 733 + 9), W = 0.42, D = 0.28, nx = 12, nz = 4;
  const corner = [rand() < 0.5 ? -1 : 1, rand() < 0.5 ? -1 : 1], lift = 0.006 + rand() * 0.008;
  const g = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-PI / 2), p = g.attributes.position, uv = g.attributes.uv, shade = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), fold = Math.exp(-((x / 0.014) ** 2));
    const curl = Math.max(0, corner[0] * x / (W / 2)) ** 5 * Math.max(0, corner[1] * z / (D / 2)) ** 3;
    p.setY(i, 0.004 + 0.0035 * fold + lift * curl + 0.0007 * Math.sin(x * 60 + z * 35));
    uv.setXY(i, (x + W / 2) * 0.44 / W, (z + D / 2) * 0.29 / D);
    const k = 1 - 0.22 * fold;                                           // the gutter has gone grey with handling
    shade.push(k, k * 0.98, k * 0.94);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  g.computeVertexNormals();
  return g;
}

