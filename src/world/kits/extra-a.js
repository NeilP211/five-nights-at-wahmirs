// world/kits/extra-a.js - extra dressing pieces for one group of rooms.
// Whatever this file exports is merged into KITS (world/dresskit.js), so a room
// table can place it with { kit: '<name>', ... } like any other kit piece.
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
// What is here:
//   sheetedSettee   a settee under a dust sheet: back, arms and seat show through
//                   opts { width, seed, drape }
//   sheetedStack    furniture put away under one sheet (a table with chairs
//                   upended on it): opts { width, depth, seed }
//   vigil           burnt-down candle stubs in an arc on the floor, each in its
//                   pool of wax: opts { count, radius, arc (degrees), seed }
//   wineRack, cellarShelf, barrelStack, coalHeap, hangingChains, brokenCrates
//                   the cellar kit's props (cellarkit.js); opts go to the builder.
//                   hangingChains hangs from its origin, so give it a y.

import * as THREE from 'three';
import * as soft from '../softkit.js';
import * as cellar from '../cellarkit.js';
import { place, mergeSlots } from '../archkit.js';

function randomSource(seed) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function tinted(g, hex) {
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// decades of dust and damp on a sheet: darker than a fresh one, darkest in the folds near the floor
function grimy(slots) {
  for (const g of Object.values(slots)) {
    const p = g.attributes.position, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = 0.5 + 0.22 * Math.min(1, p.getY(i) / 0.6) + 0.04 * Math.sin(p.getX(i) * 9 + p.getZ(i) * 7);
      a[i * 3] = k; a[i * 3 + 1] = k * 0.95; a[i * 3 + 2] = k * 0.84;
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  return slots;
}

// The sheet is held up along the camel back, on the two arms and by the front
// of the seat, and hangs to the floor all round.
function sheetedSettee(item) {
  const o = item.opts || {}, w = (o.width || 1.7) / 2 - 0.05;
  const points = [
    [-w, 0.88, -0.3], [-w * 0.5, 0.95, -0.32], [0, 1.0, -0.33], [w * 0.5, 0.95, -0.32], [w, 0.88, -0.3],
    [-w - 0.04, 0.66, -0.06], [-w - 0.04, 0.62, 0.24], [w + 0.04, 0.66, -0.06], [w + 0.04, 0.62, 0.24],
    [-w * 0.6, 0.46, 0.3], [0, 0.47, 0.32], [w * 0.6, 0.46, 0.3],
  ];
  return { slots: grimy(soft.dustSheetOver(points, { seed: o.seed || 3, drape: o.drape != null ? o.drape : 0.3 })), cast: true };
}

// A table pushed to the wall with two chairs upended on it and a third beside
// it, all under one sheet: legs in the air make the peaks.
function sheetedStack(item) {
  const o = item.opts || {}, w = (o.width || 1.9) / 2, d = (o.depth || 0.8) / 2;
  const rand = randomSource(o.seed || 9), j = () => (rand() - 0.5) * 0.08;
  const points = [
    [-w, 0.78, -d], [-w, 0.78, d], [w * 0.35, 0.78, -d], [w * 0.35, 0.78, d],               // the table top
    [-w * 0.75 + j(), 1.5, -d * 0.5 + j()], [-w * 0.3 + j(), 1.46, -d * 0.55 + j()],        // chair legs, first chair
    [-w * 0.7 + j(), 1.42, d * 0.45 + j()], [-w * 0.28 + j(), 1.5, d * 0.4 + j()],
    [w * 0.1 + j(), 1.34, j()],                                                             // a box on the table
    [w * 0.72, 1.02, -d * 0.6], [w, 0.98, -d * 0.6], [w * 0.72, 0.5, d * 0.7], [w, 0.5, d * 0.7],   // the chair beside it
  ];
  return { slots: grimy(soft.dustSheetOver(points, { seed: o.seed || 9, drape: o.drape != null ? o.drape : 0.35 })), cast: true };
}

// Candle stubs someone kept burning here, night after night.
function vigil(item) {
  const o = item.opts || {}, n = o.count || 7, r = o.radius || 0.6, arc = (o.arc || 150) * Math.PI / 180;
  const rand = randomSource(o.seed || 5), parts = [];
  for (let i = 0; i < n; i++) {
    const a = -arc / 2 + arc * (n > 1 ? i / (n - 1) : 0.5) + (rand() - 0.5) * 0.12;
    const x = Math.sin(a) * r * (0.92 + rand() * 0.16), z = Math.cos(a) * r * (0.92 + rand() * 0.16);
    const h = 0.025 + rand() * 0.1;
    const m = new THREE.Matrix4().makeRotationY(rand() * 6.28).setPosition(x, 0.004, z);
    parts.push(place(soft.candleStub({ height: h, seed: 1 + Math.floor(rand() * 90) }), m));
    // the wax that ran off it
    const pool = new THREE.CylinderGeometry(0.04 + rand() * 0.025, 0.05 + rand() * 0.03, 0.006, 11);
    pool.scale(1, 1, 0.75 + rand() * 0.4).rotateY(rand() * 3).translate(x + (rand() - 0.5) * 0.03, 0.003, z + (rand() - 0.5) * 0.03);
    parts.push({ fabric: tinted(pool, 0xd8bd8a) });
  }
  return { slots: mergeSlots(parts), use: { fabric: 'plaster' } };   // wax, not cloth
}

// the cellar kit names two masonry slots the dresser has no material for
const CELLAR_USE = { mortarMoss: 'iron', wetStone: 'stone' };
const fromCellar = (name, use, cast = true) => (item) => ({ slots: cellar[name](item.opts || {}), use: { ...CELLAR_USE, ...use }, cast });

export default {
  sheetedSettee,
  sheetedStack,
  vigil,
  wineRack: fromCellar('wineRack'),
  cellarShelf: fromCellar('cellarShelf', { glass: 'jar' }),
  barrelStack: fromCellar('barrelStack'),
  coalHeap: fromCellar('coalHeap', {}, false),
  hangingChains: fromCellar('hangingChains', {}, false),
  brokenCrates: fromCellar('brokenCrates'),
};
