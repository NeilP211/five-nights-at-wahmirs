// world/kits/extra-c.js - extra dressing pieces for one group of rooms.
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
// The pieces (master bedroom, parlor, study, nursery):
//   bedPosts   the four posts and top rails of a tester bed; opts { width, length, height }
//   throwOver  a blanket lying over something; points: [[x, y, z]] it rests on,
//              size: [w, d], center: [x, z], low, tint, cloth: 'velvet' | 'fabric' | 'shroud'
//   globe      a library globe on a turned stand; opts { seed }
//   toyBlocks  a child's wooden blocks, tumbled; opts { count, radius, seed }
//   mobile     a nursery mobile, origin at the ceiling hook; opts { drop, seed }
//   candleHuddle  candles burned down side by side in one pool of wax; opts { count, seed }
//   decanter   a decanter and two glasses on a tray (lies on a table)
//   bookRow    books standing in a row between two ends; opts { count, seed }
//   shotgun    the pickup on the study desk: the full side-by-side from pickupkit.js,
//              lying flat, in place of the plain one in dresskit.js

import * as THREE from 'three';
import * as soft from '../softkit.js';
import { mergeSlots } from '../archkit.js';
import { shotgunOnRack } from '../pickupkit.js';

const PI = Math.PI;

function random(seed = 1) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function tinted(g, color) {
  const c = new THREE.Color(color);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const box = (w, h, d, x, y, z, color, yaw = 0) => tinted(new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z), color);
const lathe = (profile, x, z, color, seg = 10) => tinted(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg).translate(x, 0, z), color);
const rod = (r, a, b, color, seg = 6) => {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), len = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  return tinted(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color);
};
const slot = (name, ...geos) => mergeSlots(geos.map((g) => ({ [name]: g })));

// ---------------------------------------------------------------- bedPosts
function bedPosts(item) {
  const { width = 1.9, length = 2.4, height = 2.3 } = item.opts || {};
  const wood = 0x5e4e44, h = height;
  const profile = [[0.055, 0], [0.055, 0.22], [0.04, 0.27], [0.034, 0.62], [0.05, 0.68], [0.05, 0.76], [0.032, 0.83],
    [0.028, h - 0.3], [0.046, h - 0.22], [0.046, h - 0.02], [0.03, h], [0.036, h + 0.04], [0, h + 0.1]];
  const parts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(lathe(profile, sx * width / 2, sz * length / 2, wood));
  for (const s of [-1, 1]) {
    parts.push(box(width, 0.05, 0.036, 0, h - 0.07, s * length / 2, wood));
    parts.push(box(0.036, 0.05, length, s * width / 2, h - 0.07, 0, wood));
  }
  return { slots: slot('trimWood', ...parts), cast: true };
}

// ---------------------------------------------------------------- throwOver
// A blanket lying over whatever holds it up. points are [x, y, z] it rests on
// (the top of a chair back, the edge of a seat); between them it sags, past
// them it falls away, and it never hangs lower than `low`. size is the cloth's
// [width, depth] and center where its middle lies; unlike a dust sheet it has
// no skirt to the floor, so it can lie on a settee that stands against a wall.
function throwOver(item) {
  const pts = item.points, low = item.low != null ? item.low : 0.02;
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]);
  const [cx, cz] = item.center || [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const [w, d] = item.size || [Math.max(...xs) - Math.min(...xs) + 0.3, Math.max(...zs) - Math.min(...zs) + 0.3];
  const rand = random((item.opts && item.opts.seed) || 1), p1 = rand() * 6, p2 = rand() * 6;
  const fall = 1.0;                               // how steeply it drops away from a support
  const height = (x, z) => {
    let h = low;
    for (const [a, b, c] of pts) h = Math.max(h, b - fall * Math.hypot(x - a, z - c));
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const [a, b, c] = pts[i], [u, v, q] = pts[j];
      const dx = u - a, dz = q - c, span = Math.hypot(dx, dz);
      if (span < 0.001) continue;
      const t = Math.max(0, Math.min(1, ((x - a) * dx + (z - c) * dz) / (span * span)));
      h = Math.max(h, b + (v - b) * t - 0.05 * span * Math.sin(PI * t) - fall * Math.hypot(x - a - t * dx, z - c - t * dz));
    }
    return h;
  };
  const n = 18, m = 16;
  const g = new THREE.PlaneGeometry(w, d, n, m).rotateX(-PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const ex = pos.getX(i) / (w / 2), ez = pos.getZ(i) / (d / 2);
    // a ragged, slightly drawn-in edge
    const pull = 1 - 0.05 * Math.max(Math.abs(ex), Math.abs(ez)) ** 2 * (1 + Math.sin(ex * 5 + p1) * Math.cos(ez * 6 + p2));
    const x = cx + pos.getX(i) * pull, z = cz + pos.getZ(i) * pull;
    const wrinkle = 0.014 * Math.sin(x * 13 + p1 + z * 5) * Math.cos(z * 11 + p2) + 0.007 * Math.sin((x - z) * 29 + p2);
    pos.setXYZ(i, x, height(x, z) + 0.012 + wrinkle, z);
    uv.setXY(i, x, z);
  }
  g.computeVertexNormals();
  tinted(g, item.tint != null ? item.tint : 0x8a7470);      // old cloth: the dye has gone dull
  return { slots: { fabric: g }, use: { fabric: item.cloth || 'velvet' }, cast: true };
}

// ---------------------------------------------------------------- globe
function globe(item) {
  const { seed = 3 } = item.opts || {};
  const rand = random(seed), p1 = rand() * 6, p2 = rand() * 6, p3 = rand() * 6;
  const wood = 0x6a584c, brass = 0xa8843e, R = 0.19, cy = 0.86;
  const stand = [
    lathe([[0.17, 0], [0.17, 0.03], [0.06, 0.06], [0.035, 0.12], [0.05, 0.2], [0.028, 0.28], [0.026, 0.46], [0.045, 0.5], [0.03, 0.56], [0, 0.58]], 0, 0, wood, 12),
  ];
  for (let i = 0; i < 3; i++) {
    const a = i * PI * 2 / 3;
    stand.push(box(0.26, 0.035, 0.05, Math.cos(a) * 0.13, 0.02, -Math.sin(a) * 0.13, wood, a));
  }
  // the ball: sea and land from a few crossed waves, coloured per vertex
  const ball = new THREE.SphereGeometry(R, 28, 18);
  const pos = ball.attributes.position, col = new Float32Array(pos.count * 3);
  const sea = new THREE.Color(0x4f5b50), land = new THREE.Color(0xa08c5c), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / R, y = pos.getY(i) / R, z = pos.getZ(i) / R;
    const n = Math.sin(x * 4.1 + p1) * Math.cos(y * 3.3 + p2) + 0.6 * Math.sin(z * 5.2 + p3 + x * 2) + 0.35 * Math.cos(y * 7 + z * 3);
    c.copy(sea).lerp(land, THREE.MathUtils.smoothstep(n, 0.1, 0.35));
    c.toArray(col, i * 3);
  }
  ball.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const tilt = new THREE.Matrix4().makeRotationZ(0.41).setPosition(0, cy, 0);
  ball.applyMatrix4(tilt);
  // the meridian ring and the half fork that carries it
  const ring = tinted(new THREE.TorusGeometry(R + 0.018, 0.007, 6, 28).applyMatrix4(tilt), brass);
  const fork = tinted(new THREE.TorusGeometry(R + 0.04, 0.011, 6, 14, PI).rotateZ(PI).translate(0, cy, 0), brass);
  const pins = [rod(0.006, [0, -R - 0.045, 0], [0, R + 0.045, 0], brass).applyMatrix4(tilt), rod(0.012, [0, 0.56, 0], [0, cy - R - 0.04, 0], brass)];
  return { slots: mergeSlots([slot('trimWood', ...stand), { ceramic: ball }, slot('brass', ring, fork, ...pins)]), cast: true };
}

// ---------------------------------------------------------------- toyBlocks
function toyBlocks(item) {
  const { count = 9, radius = 0.4, seed = 5 } = item.opts || {};
  const rand = random(seed), size = 0.075;
  const paint = [0xff8a76, 0x8fb4d8, 0xe6c66a, 0x9cc79a, 0xe9e2cf, 0xd99a5c];
  const parts = [], laid = [];
  for (let i = 0; i < count; i++) {
    let x, z;
    for (let tries = 0; tries < 40; tries++) {      // no two in the same place
      const a = rand() * PI * 2, d = Math.sqrt(rand()) * radius;
      x = Math.cos(a) * d; z = Math.sin(a) * d;
      if (laid.every((p) => Math.hypot(p[0] - x, p[1] - z) > size * 1.5)) break;
    }
    laid.push([x, z]);
    const yaw = rand() * PI;
    const g = new THREE.BoxGeometry(size, size, size);
    parts.push(tinted(g.rotateY(yaw).translate(x, size / 2, z), paint[i % paint.length]));
    if (i % 4 === 0) parts.push(tinted(new THREE.BoxGeometry(size, size, size).rotateY(yaw + 0.5).translate(x + 0.006, size * 1.5, z - 0.004), paint[(i + 3) % paint.length]));
  }
  return { slots: slot('paintWood', ...parts) };
}

// ---------------------------------------------------------------- mobile
function mobile(item) {
  const { drop = 1.25, seed = 2 } = item.opts || {};
  const rand = random(seed), wire = 0x6a6258, arm = 0.36;
  const iron = [rod(0.004, [0, 0, 0], [0, -drop, 0], wire, 5)];
  const shapes = [];
  const pale = [0xe9e2cf, 0xb9c9d8, 0xe6d6a0, 0xd8b0a6];
  let k = 0;
  for (const yaw of [0.3, 0.3 + PI / 2]) {
    const dx = Math.cos(yaw) * arm, dz = Math.sin(yaw) * arm, sag = 0.03;
    iron.push(rod(0.006, [-dx, -drop - sag, -dz], [dx, -drop + sag, dz], wire, 5));
    for (const s of [-1, 1]) {
      const x = s * dx, z = s * dz, top = -drop + s * sag, len = 0.16 + rand() * 0.16;
      iron.push(rod(0.002, [x, top, z], [x, top - len, z], wire, 4));
      const turn = rand() * PI;
      let g;
      if (k % 2) g = new THREE.TorusGeometry(0.07, 0.018, 5, 12, PI * 1.15).rotateZ(1.2);          // a moon
      else g = new THREE.OctahedronGeometry(0.08).scale(1, 1, 0.3);                                 // a star
      shapes.push(tinted(g.rotateY(turn).translate(x, top - len - 0.07, z), pale[k % pale.length]));
      k++;
    }
  }
  return { slots: mergeSlots([slot('iron', ...iron), slot('paintWood', ...shapes)]) };
}

// ---------------------------------------------------------------- candleHuddle
function candleHuddle(item) {
  const { count = 4, seed = 1 } = item.opts || {};
  const rand = random(seed), wax = [0xb9a67c, 0xa8946c, 0xc4b48e], parts = [];
  const spin = rand() * PI * 2;
  for (let i = 0; i < count; i++) {
    const a = spin + i * PI * 2 / count + rand() * 0.5, d = count > 1 ? 0.055 + rand() * 0.035 : 0;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const r = 0.026 + rand() * 0.012, h = 0.05 + rand() * rand() * 0.2;
    const c = wax[i % wax.length];
    // the wax it stood in, the stub with its hollow top, a run down one side, the wick
    parts.push(lathe([[r * 2.1, 0.002], [r * 1.9, 0.014], [r * 1.25, 0.022], [r, 0.04], [r * 0.96, h], [r * 0.78, h + 0.005], [r * 0.5, h - 0.012], [0, h - 0.016]], x, z, c, 12));
    const b = rand() * PI * 2, dx = Math.cos(b) * r, dz = Math.sin(b) * r;
    parts.push(rod(0.007, [x + dx * 1.3, 0.012, z + dz * 1.3], [x + dx * 0.95, h * (0.75 + rand() * 0.2), z + dz * 0.95], c, 5));
    parts.push(rod(0.0022, [x, h - 0.016, z], [x + 0.004, h + 0.012, z + 0.002], 0x15110d, 4));
  }
  return { slots: slot('ceramic', ...parts) };
}

// ---------------------------------------------------------------- decanter
function decanter() {
  const glass = 0x57422a, silver = 0x9a958c;
  const tray = lathe([[0, 0.004], [0.15, 0.004], [0.16, 0.014], [0.155, 0.016], [0.146, 0.008], [0, 0.008]], 0, 0, silver, 20).scale(1, 1, 0.72);
  const bottle = lathe([[0, 0.012], [0.05, 0.012], [0.056, 0.03], [0.052, 0.11], [0.02, 0.15], [0.016, 0.2], [0.022, 0.21], [0, 0.21]], -0.05, 0, glass, 12);
  const stopper = lathe([[0, 0.21], [0.012, 0.212], [0.02, 0.235], [0.012, 0.255], [0, 0.26]], -0.05, 0, glass, 8);
  const tumbler = (x, z) => lathe([[0, 0.012], [0.026, 0.012], [0.031, 0.085], [0.028, 0.085], [0.024, 0.02], [0, 0.02]], x, z, glass, 10);
  return { slots: mergeSlots([{ lid: tray }, slot('ceramic', bottle, stopper, tumbler(0.07, 0.03), tumbler(0.06, -0.05))]) };
}

// ---------------------------------------------------------------- bookRow
function bookRow(item) {
  const { count = 8, seed = 4 } = item.opts || {};
  const rand = random(seed);
  const cloth = [0x4a2420, 0x283229, 0x30291f, 0x212934, 0x574a32, 0x352428];
  const parts = [];
  let x = 0;
  const widths = Array.from({ length: count }, () => 0.028 + rand() * 0.03);
  const total = widths.reduce((a, b) => a + b, 0);
  x = -total / 2;
  widths.forEach((w, i) => {
    const h = 0.19 + rand() * 0.08, d = 0.13 + rand() * 0.04;
    const lean = i === count - 1 ? 0.22 : 0;
    const g = new THREE.BoxGeometry(w - 0.003, h, d).translate(0, h / 2, 0).rotateZ(-lean).translate(x + w / 2 + lean * 0.1, 0, 0);
    parts.push(tinted(g, cloth[Math.floor(rand() * cloth.length)]));
    x += w;
  });
  return { slots: slot('books', ...parts) };
}

const shotgun = () => ({ slots: shotgunOnRack({ wall: false }).slots, use: { metal: 'lid' }, cast: true });      // lid: plain steel

export default { shotgun, bedPosts, throwOver, globe, toyBlocks, mobile, candleHuddle, decanter, bookRow };
