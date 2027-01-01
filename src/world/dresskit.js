// world/dresskit.js - everything the dresser can build without a model file:
// the soft kit (rugs, dust sheets, cobwebs, frames, jars), the fittings kit
// (tub, range, sinks, racks), wall and floor stains, the small things the
// player picks up, and the materials all of those are drawn with.
//
// A room table names one with { kit: '<name>', ... }. Each entry of KITS takes
// the table item and returns { slots, use, cast }:
//   slots  { slotName: BufferGeometry } in the piece's own space (meters, Y up,
//          front +Z; see softkit.js and fittings.js for each origin)
//   use    optional { slotName: materialKey } overrides of the slot's material
//   cast   true when the piece is big enough to cast a shadow
//
// The dresser merges all pieces of a room by material, so a room's whole soft
// layer costs a handful of draw calls.

import * as THREE from 'three';
import * as soft from './softkit.js';
import * as fit from './fittings.js';
import * as print from './patterns.js';
import { mergeSlots } from './archkit.js';
import { loadTexture } from '../assets.js';
import { makeStainTexture } from '../materials.js';
import extraA from './kits/extra-a.js';
import extraB from './kits/extra-b.js';
import extraC from './kits/extra-c.js';
import { candle as waxCandle, waxMaterial } from './kits/wax.js';
import { bookPile, newspaper } from './kits/books.js';

const PI = Math.PI;

// ---------------------------------------------------------------- geometry
function tinted(g, color) {
  const c = new THREE.Color(color);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, color) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
// a cylinder lying along X (or standing when axis is 'y')
function rod(r, len, x, y, z, color, axis = 'x', seg = 10) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'x') g.rotateZ(PI / 2); else if (axis === 'z') g.rotateX(PI / 2);
  return tinted(g.translate(x, y, z), color);
}
const part = (slot, ...geos) => mergeSlots(geos.map((g) => ({ [slot]: g })));

// a flat quad facing +Z, centered on the origin
function quad(w, h) { return new THREE.PlaneGeometry(w, h); }

// ---------------------------------------------------------------- pickups
// Small props the player takes. All sit on Y = 0 and are a few centimeters big.
function battery() {
  const cell = (z, yaw) => {
    const g = [rod(0.017, 0.052, 0, 0.017, 0, 0x2a3d33), rod(0.0172, 0.012, 0.03, 0.017, 0, 0xb07a3a), rod(0.006, 0.005, 0.0385, 0.017, 0, 0xb9b4a6)];
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(0, 0, z);
    return g.map((x) => x.applyMatrix4(m));
  };
  return part('prop', ...cell(-0.022, 0.15), ...cell(0.022, -0.4));
}

function cartridges(n, r, len, body, base, spread, seed) {
  const out = [];
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Matrix4().makeRotationY(rnd() * PI * 2).setPosition(spread * (0.6 + rnd() * 0.6) * (i % 2 ? 1 : -1), 0, (rnd() - 0.5) * spread * 1.6);
    out.push(rod(r, len, 0, r, 0, body).applyMatrix4(m), rod(r * 1.06, len * 0.22, -len * 0.4, r, 0, base).applyMatrix4(m));
  }
  return out;
}

function ammoBox() {
  return part('prop',
    box(0.095, 0.034, 0.058, 0, 0.017, 0, 0x8a7a55), box(0.097, 0.012, 0.06, 0, 0.03, 0, 0x6e2c22),
    ...cartridges(5, 0.0048, 0.028, 0xb08a3c, 0x8a6a30, 0.085, 7));
}

function shellBox() {
  return part('prop',
    box(0.11, 0.062, 0.075, 0, 0.031, 0, 0x7a2a1e), box(0.112, 0.018, 0.077, 0, 0.055, 0, 0x4a3a24),
    ...cartridges(4, 0.0102, 0.06, 0x9a2a1e, 0xb08a3c, 0.11, 3));
}

function pills() {
  return part('prop',
    rod(0.021, 0.055, 0, 0.0275, 0, 0x8a5a1e, 'y', 14), rod(0.0215, 0.03, 0, 0.026, 0, 0xcfc8b4, 'y', 14),
    rod(0.019, 0.014, 0, 0.062, 0, 0xd8d4c8, 'y', 14),
    tinted(new THREE.SphereGeometry(0.006, 6, 4).scale(1.5, 0.7, 1).translate(0.05, 0.004, 0.012), 0xd8d4c8),
    tinted(new THREE.SphereGeometry(0.006, 6, 4).scale(1.5, 0.7, 1).translate(0.038, 0.004, -0.02), 0xd8d4c8));
}

function key({ iron = false } = {}) {
  const c = iron ? 0x5a5d60 : 0xb98f3e;
  const bow = tinted(new THREE.TorusGeometry(0.016, 0.0045, 6, 14).rotateX(PI / 2).translate(-0.04, 0.005, 0), c);
  return part('brass', bow, rod(0.004, 0.07, 0.008, 0.005, 0, c),
    box(0.012, 0.004, 0.016, 0.034, 0.005, 0.009, c), box(0.006, 0.004, 0.011, 0.02, 0.005, 0.007, c));
}

// a side-by-side double barrel lying on its side, muzzle toward +X
function shotgun() {
  const steel = 0x3a3d42, wood = 0x6a4326;
  const stock = tinted(new THREE.BoxGeometry(0.36, 0.035, 0.11), wood);
  const p = stock.attributes.position;
  for (let i = 0; i < p.count; i++) {       // taper to the wrist, drop the butt
    const t = (p.getX(i) + 0.18) / 0.36;     // 0 at the butt, 1 at the wrist
    p.setZ(i, p.getZ(i) * (1 - 0.55 * t) + (1 - t) * 0.035);
  }
  stock.translate(-0.33, 0.02, 0);
  stock.computeVertexNormals();
  return part('prop', stock,
    box(0.13, 0.04, 0.06, -0.09, 0.02, 0, steel),
    rod(0.013, 0.72, 0.33, 0.021, -0.013, steel), rod(0.013, 0.72, 0.33, 0.021, 0.013, steel),
    box(0.24, 0.036, 0.034, 0.12, 0.02, 0.03, wood),
    rod(0.004, 0.05, -0.1, 0.02, 0.045, steel, 'z'));
}

// ---------------------------------------------------------------- pieces
function plane(slot, w, h, where) {
  const g = quad(w, h);
  if (where === 'floor') g.rotateX(-PI / 2);
  else if (where === 'ceiling') g.rotateX(PI / 2);
  return { [slot]: g };
}

// A body under a sheet, lying on its back with its head toward -X. A height
// field: the sheet tents over head, chest, hips, legs and upturned feet, lies
// wrinkled on the floor around them, and is stained dark over the chest.
const BODY = [   // [x, z, radius along x, radius along z, height]
  [-0.8, 0.0, 0.13, 0.11, 0.25], [-0.45, 0.0, 0.27, 0.23, 0.27], [-0.3, 0.27, 0.3, 0.07, 0.13], [-0.3, -0.27, 0.3, 0.07, 0.13],
  [-0.05, 0.0, 0.3, 0.2, 0.22], [0.3, 0.02, 0.3, 0.16, 0.17], [0.62, 0.03, 0.26, 0.12, 0.13], [0.9, 0.04, 0.08, 0.12, 0.26],
];
function sheetedBody(item) {
  let s = (item.seed || 5) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const p1 = rnd() * 6, p2 = rnd() * 6;
  const W = 2.5, D = 1.3, nx = 48, nz = 26;
  const g = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const colors = new Float32Array(pos.count * 3);
  const cloth = new THREE.Color(0xffffff), stain = new THREE.Color(0x4a1d14), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    const ex = Math.abs(x) / (W / 2), ez = Math.abs(z) / (D / 2), edge = Math.max(ex, ez);
    // a ragged, slightly drawn-in outline
    const pull = 1 - 0.07 * edge * edge * (1 + Math.sin(x * 7 + p1) * Math.cos(z * 9 + p2));
    x *= pull; z *= pull;
    let h = 0;
    for (const [bx, bz, rx, rz, top] of BODY) {
      const d = Math.hypot((x - bx) / rx, (z - bz) / rz);
      h = Math.max(h, d < 1 ? top * Math.sqrt(1 - 0.72 * d * d) : top * 0.53 * Math.max(0, 1 - (d - 1) * 1.5));
    }
    const wrinkle = 0.007 * Math.sin(x * 23 + p1 + z * 5) * Math.cos(z * 19 + p2) + 0.005 * Math.sin((x + z) * 41 + p2);
    pos.setXYZ(i, x, Math.max(0.011, 0.016 + h + wrinkle * (h > 0.02 ? 0.6 : 1.6)), z);   // its hem never under the blood it lies in
    uv.setXY(i, x, z);
    const soak = Math.max(0, 1 - Math.hypot((x + 0.4) / 0.3, (z - 0.05) / 0.24)) + 0.6 * Math.max(0, 1 - Math.hypot((x + 0.1) / 0.2, (z + 0.12) / 0.14));
    c.copy(cloth).lerp(stain, Math.min(1, soak * 1.5));
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return { slots: { fabric: g }, use: { fabric: 'shroud' }, cast: true };
}

const softPiece = (fn, cast = false) => (item) => ({ slots: fn(item.opts || {}), cast });
const fitting = (name, cast = true) => (item) => {
  const p = fit[name](item.opts || {});
  let slots = p.slots;
  // moving parts are frozen in place: clock hands at a set time, bells at rest
  const extra = [];
  const at = (m, a) => {
    if (!m) return;
    const mat = new THREE.Matrix4().makeRotationZ(a).setPosition(m.pivot[0], m.pivot[1], m.pivot[2]);
    const moved = {};
    for (const [k, g] of Object.entries(m.slots)) moved[k] = g.clone().applyMatrix4(mat);
    extra.push(moved);
  };
  at(p.hourHand, -(item.hour != null ? item.hour : 3.12) / 12 * PI * 2);
  at(p.minuteHand, -(item.minute != null ? item.minute : 7) / 60 * PI * 2);
  for (const b of p.bells || []) at(b, 0);
  if (extra.length) slots = mergeSlots([slots, ...extra]);
  return { slots, cast };
};

export const KITS = {
  // soft kit
  rug: (item) => ({ slots: soft.rug(item.opts || {}), use: { rug: 'rug:' + JSON.stringify(item.rug || {}) } }),
  dustSheet: softPiece(soft.dustSheet, true),
  dustSheetOver: (item) => ({ slots: soft.dustSheetOver(item.points, item.opts || {}), cast: true }),
  hangingSheet: softPiece(soft.hangingSheet, true),
  tablecloth: softPiece(soft.tablecloth),
  bedCanopy: (item) => ({ slots: soft.bedCanopy(item.opts || {}), use: { fabric: 'velvet' }, cast: true }),
  cobweb: softPiece(soft.cobweb),
  cobwebStrands: (item) => ({ slots: soft.cobwebStrands(item.from, item.to, item.count || 5, item.seed || 1), use: { web: 'strand' } }),
  debris: softPiece(soft.debrisPile),
  fallenPlaster: softPiece(soft.fallenPlaster),
  papers: (item) => ({ slots: soft.paperScatter(item.opts || {}), use: { paper: item.letters ? 'letter' : 'news' } }),
  books: (item) => ({ slots: { books: bookPile(item.opts || {}, !item.on) } }),   // kits/books.js
  newspaper: (item) => ({ slots: { paper: newspaper(item.opts || {}) }, use: { paper: 'news' } }),
  gummyJar: (item) => ({ slots: soft.gummyJar(item.opts || {}), use: { glass: 'jar', metal: 'lid' } }),
  portrait: (item) => {
    const w = item.width || 0.7, h = item.height || w * 1.29;
    const tex = { figure: item.figure || 'man', seed: item.seed || 1, scratchedEyes: !!item.gouged, tilt: item.tilt || 0 };
    return { slots: soft.pictureFrame({ width: w, height: h, style: item.style || 'gilt', askew: item.askew || 0 }), use: { canvas: 'portrait:' + JSON.stringify(tex) } };
  },
  photo: (item) => ({
    slots: soft.photoFrame(item.opts || {}),
    use: { canvas: 'portrait:' + JSON.stringify({ figure: item.figure || 'group5', seed: item.seed || 1, scratchedEyes: !!item.gouged, tilt: 0 }) },
  }),
  mirror: softPiece(soft.mirror, true),
  // a stub that burned down where it was stuck: opts { height, radius, seed, pool } (kits/wax.js)
  candle: (item) => ({ slots: { wax: waxCandle({ height: 0.081, pool: 0.042, ...(item.opts || {}) }) } }),
  matchbox: softPiece(soft.matchbox),
  keyHook: softPiece(soft.keyOnHook),

  // fittings kit
  clawfootTub: fitting('clawfootTub'), pedestalSink: fitting('pedestalSink'), highTankToilet: fitting('highTankToilet'),
  medicineCabinet: fitting('medicineCabinet', false), towelRail: fitting('towelRail', false), bathScreen: fitting('bathScreen'),
  castIronRange: fitting('castIronRange'), belfastSink: fitting('belfastSink'), potRack: fitting('potRack', false),
  plateRack: fitting('plateRack', false), butcherBlock: fitting('butcherBlock'), larderShelves: fitting('larderShelves'),
  meatHooks: fitting('meatHooks', false), coalScuttle: fitting('coalScuttle', false), fireIrons: fitting('fireIrons', false),
  fireScreen: fitting('fireScreen'), wallClock: fitting('wallClock', false), servantBells: fitting('servantBells', false),
  umbrellaStand: fitting('umbrellaStand'), coatHooks: fitting('coatHooks', false),

  // stains: { kit: 'stain', kind, size: [w, h], on: 'wall' | 'floor' | 'ceiling', seed, tint, opacity }
  stain: (item) => {
    const [w, h] = item.size || [1, 1];
    const key = 'stain:' + JSON.stringify({ kind: item.kind || 'water', seed: item.seed || 1, tint: item.tint || 0xffffff, opacity: item.opacity != null ? item.opacity : 0.9 });
    return { slots: plane('stain', w, h, item.on === 'wall' ? 'wall' : item.on === 'ceiling' ? 'ceiling' : 'floor'), use: { stain: key } };
  },
  // blood on the floor, the same as a fight leaves (gore.js): { kit: 'blood', size: [w, h], seed, spray }
  blood: (item) => ({ slots: plane('blood', ...item.size, 'floor'), use: { blood: 'blood:' + JSON.stringify({ seed: item.seed || 1, spray: !!item.spray }) } }),

  // things the player takes and reads
  noteSheet: () => { const slots = plane('paper', 0.21, 0.29, 'floor'); slots.paper.translate(0, 0.004, 0); return { slots, use: { paper: 'letter1' } }; },   // 4 mm up, so a page never flickers against the top it lies on
  battery: () => ({ slots: battery() }),
  ammo: () => ({ slots: ammoBox() }),
  shells: () => ({ slots: shellBox() }),
  pills: () => ({ slots: pills() }),
  studyKey: () => ({ slots: key() }),
  cellarKey: () => ({ slots: key({ iron: true }) }),
  shotgun: () => ({ slots: shotgun(), cast: true }),

  sheetedBody,
};

// pieces the room groups add for themselves, each in its own file
Object.assign(KITS, extraA, extraB, extraC);

// ---------------------------------------------------------------- materials
const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, envMapIntensity: 0.25, vertexColors: true, ...o });

function scan(dir, slug, tile = 1) {
  const p = `./textures/${dir}/${slug}/${slug}`;
  const map = loadTexture(`${p}_diff_1k.jpg`, { srgb: true });
  const normalMap = loadTexture(`${p}_nor_gl_1k.jpg`);
  const arm = loadTexture(`${p}_arm_1k.jpg`);
  for (const t of [map, normalMap, arm]) t.repeat.setScalar(1 / tile);
  return { map, normalMap, roughnessMap: arm };
}

function printed(maps, o = {}) {
  return std({ ...maps, ...o });
}

const MAKERS = {
  // over 1 on purpose, see trimWood in finishes.js
  trimWood: () => std({ ...scan('wood', 'dark_wood', 1.4), color: 0xcfc2b4, roughness: 1.45 }),
  doorWood: () => std({ ...scan('wood', 'dark_wood', 1.4), color: 0xe0cdb8, roughness: 1.45 }),
  paintWood: () => std({ normalMap: scan('wood', 'dark_wood', 1.4).normalMap, color: 0x6c6457, roughness: 0.75 }),
  plaster: () => std({ ...scan('wall', 'painted_plaster_wall', 2), color: 0xcfc8b8 }),
  stone: () => std({ ...scan('wall', 'painted_plaster_wall', 2), color: 0x7d7264 }),
  brick: () => std({ ...scan('brick', 'castle_brick_02_red', 1.5) }),
  fabric: () => std({ ...scan('wall', 'white_rough_plaster', 1.2), map: null, color: 0x857f72, roughness: 1, side: THREE.DoubleSide, normalScale: new THREE.Vector2(0.3, 0.3) }),
  shroud: () => std({ ...scan('wall', 'white_rough_plaster', 1.2), map: null, color: 0x7a7266, roughness: 1, side: THREE.DoubleSide, normalScale: new THREE.Vector2(0.3, 0.3) }),
  velvet: () => std({ ...scan('fabric', 'velour_velvet', 0.6), color: 0x8a3a34, roughness: 1, side: THREE.DoubleSide }),
  metal: () => std({ color: 0x9a7436, roughness: 0.42, metalness: 0.75, envMapIntensity: 0.6 }),
  brass: () => std({ color: 0xffffff, roughness: 0.38, metalness: 0.8, envMapIntensity: 0.7 }),
  lid: () => std({ color: 0x77706a, roughness: 0.4, metalness: 0.6 }),
  iron: () => std({ normalMap: scan('metal', 'rusty_metal_02', 0.8).normalMap, color: 0x34373a, roughness: 0.62, metalness: 0.55, normalScale: new THREE.Vector2(0.4, 0.4) }),
  copper: () => std({ color: 0xb5693e, roughness: 0.45, metalness: 0.7, envMapIntensity: 0.6 }),
  rust: () => std({ ...scan('metal', 'rusty_metal_02', 0.8), color: 0x9a5a3a, roughness: 0.95 }),
  ceramic: () => std({ color: 0xcfc9b6, roughness: 0.34 }),
  wax: () => waxMaterial(),
  enamel: () => std({ color: 0xd6d1c0, roughness: 0.3, metalness: 0.04 }),
  water: () => std({ color: 0x14241d, roughness: 0.08, metalness: 0.3, envMapIntensity: 1 }),
  // foul water lying on a floor. All it gives back is what its own dark colour lets through (metalness 1, so
  // nothing of it is lit through): a lamp over it is one soft patch, not its whole face (as glaze) or a spark (as water).
  spill: () => std({ color: 0xffffff, roughness: 0.3, metalness: 1, envMapIntensity: 0.5 }),
  glass: () => std({ color: 0x1a2227, roughness: 0.25, metalness: 0.2, side: THREE.DoubleSide }),
  // old silvered glass in an unlit room: it shows the lamps and the flashlight, and next to nothing of the
  // night sky map, which has no walls in it and would make the pane the brightest thing in the house (at
  // 0.025, and still at 0.008, it was a teal screen in the dark). A little of it is dust, which takes the light as dust does.
  mirror: () => std({ color: 0x8c8c8a, roughness: 0.16, metalness: 0.88, envMapIntensity: 0.003 }),
  books: () => std({ roughness: 0.85 }),
  paper: () => std({ color: 0x9a927c, roughness: 0.95, side: THREE.DoubleSide }),
  prop: () => std({ roughness: 0.55, metalness: 0.25 }),
  gummy: () => new THREE.MeshPhongMaterial({ shininess: 30, specular: 0x755f56, vertexColors: true }),
  jar: () => {
    const jar = new THREE.MeshPhongMaterial({ color: 0x98b0a8, transparent: true, opacity: 0.1, shininess: 60, specular: 0x4a4a4a, depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
    jar.onBeforeCompile = (shader) => {          // grazing light on the lip and shoulders of old glass
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
        diffuseColor.a += 0.3 * edge;
        outgoingLight += edge * vec3(0.02, 0.025, 0.027);
        #include <opaque_fragment>`);
    };
    return jar;
  },
  web: () => {
    const t = print.cobwebTexture({ size: 512 });
    return std({ map: t.map, alphaMap: t.alphaMap, color: 0xd9d4c8, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  },
  strand: () => std({ color: 0xd9d4c8, roughness: 1, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
  news: () => paperPage(print.newspaperPage({ seed: 9, size: 256 })),
  letter: () => paperPage(print.handwrittenNote({ seed: 3, size: 256 })),
  letter1: () => {                               // one sheet, one copy of the page across it
    const m = printed(print.handwrittenNote({ seed: 11, size: 256 }), { side: THREE.DoubleSide, roughness: 0.95, color: 0xb0a890 });
    return m;
  },
};

function paperPage(maps) {
  for (const t of Object.values(maps)) t.repeat.set(1 / 0.22, 1 / 0.29);
  return printed(maps, { side: THREE.DoubleSide, roughness: 0.95, color: 0xb0a890 });
}

// keyed makers: 'rug:{...}', 'portrait:{...}', 'stain:{...}'
const KEYED = {
  rug: (o) => {
    const maps = (o.runner ? print.runnerRug : print.persianRug)({ palette: o.palette || 'red', seed: o.seed || 18, decay: o.decay != null ? o.decay : 0.7, size: 512 });
    if (o.repeat) for (const t of Object.values(maps)) t.repeat.set(1, o.repeat);   // a long runner repeats its pattern
    return printed(maps, { side: THREE.DoubleSide, alphaTest: 0.4, roughness: 1 });
  },
  portrait: (o) => {
    const maps = print.portrait({ ...o, size: 256 });
    return std({ map: maps.map, normalMap: maps.normalMap, roughness: 0.9, metalness: 0.03 });
  },
  stain: (o) => {
    const t = print.stainDecal({ kind: o.kind, seed: o.seed, size: 256 });
    return std({ map: t.map, alphaMap: t.alphaMap, color: o.tint, roughness: 0.8, transparent: true, opacity: o.opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  },
  blood: (o) => std({
    map: makeStainTexture({ type: 'blood', seed: o.seed, spray: o.spray }), color: 0xb4b0b0, roughness: 0.5, envMapIntensity: 0.12, transparent: true, opacity: 0.95, depthWrite: false,
  }),
};

export class KitMaterials {
  constructor() { this.cache = new Map(); }
  get(key) {
    let m = this.cache.get(key);
    if (!m) {
      const colon = key.indexOf(':');
      m = colon < 0 ? (MAKERS[key] || MAKERS.prop)() : KEYED[key.slice(0, colon)](JSON.parse(key.slice(colon + 1)));
      m.name = key.length > 40 ? key.slice(0, 40) : key;
      this.cache.set(key, m);
    }
    return m;
  }
}

// transparent materials are drawn after the opaque ones and never cast shadows
export function isSheer(material) { return material.transparent === true; }
