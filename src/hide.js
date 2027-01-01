// hide.js - hiding in a wardrobe or under a bed: where the eyes go, what is
// seen from in there, and the short way in and out. Owned by the Player.
//
// A room table only says where a spot is, its kind and where it is entered
// from; the rest comes from the box of the piece of furniture that stands
// there, so a table can move or swap the piece and nothing here changes. The
// models are shells (a wardrobe without an inside, a bed that is solid to the
// floor), so while the player is in one it is not drawn and an inside built to
// its size is: dark boards round the eyes and a gap to look out through.
//
// Local axes of a hiding place: the middle of the piece on the floor is the
// origin, +Z points out into the room, toward the way in, and X runs along it.

import * as THREE from 'three';
import { image } from './gfx.js';
import { faceOf } from './enemies/body.js';
import { mergeSlots } from './world/archkit.js';
import { bothSides, box, surfaceMaterial, tint } from './world/shell.js';

export const HIDE_SECS = 0.4;     // the way in, and the way out
const SWAP = 0.12;                // the piece gives way to its inside this far in front of its face
const LOW = /bed|table|desk|under/;                 // kinds the player lies under; the others are stood in
const SIZE = { low: [1.6, 2.1, 0.6], tall: [1.3, 0.6, 2.2] };   // when no furniture stands at the spot
const TURN = { low: 0.5, tall: 0.4 };               // radians the head turns either way
const TILT = { low: [-0.12, 0.16], tall: [-0.26, 0.2] };
const GAP = 0.13;                 // between the wardrobe's doors
const FRAME_Y = 0.47;             // the underside of a bed
const HEM_Y = 0.2;                // how low its valance hangs
const DOWN = -0.7, UP = 0.3;      // radians: how far the head tips to the face of whatever drags them out
const EYES = { low: 1.5, tall: 2.6 };               // how much brighter the picture gets as the eyes open to the dark,
const EYES_SECS = 2;              // over this long

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (t) => t * t * (3 - 2 * t);
const euler = new THREE.Euler(0, 0, 0, 'YXZ'), v = new THREE.Vector3(), face = new THREE.Vector3();

// ------------------------------------------------------------- where it is
// the furniture a spot belongs to: a record of world/dressing.js, or null
function pieceAt(world, { pos }) {
  let best = null, nearest = Infinity;
  for (const R of Object.values(world.dressing.rooms)) for (const r of R.records) {
    const c = r.collider;
    if (!c || pos.x < c.minX - 0.1 || pos.x > c.maxX + 0.1 || pos.z < c.minZ - 0.1 || pos.z > c.maxZ + 0.1) continue;
    const d = Math.hypot((c.minX + c.maxX) / 2 - pos.x, (c.minZ + c.maxZ) / 2 - pos.z);
    if (d < nearest) { nearest = d; best = r; }
  }
  return best;
}

// The frame of a spot: { low, piece, x, z, floor, out, w, d, h }. out is the
// yaw whose (sin, cos) points into the room: the side of the piece nearest to
// the way in. w runs along that side, d away from it.
export function frameOf(spot, piece) {
  const low = LOW.test(spot.type), to = Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z);
  if (!piece) {
    const [w, d, h] = SIZE[low ? 'low' : 'tall'];
    return { low, piece, x: spot.pos.x, z: spot.pos.z, floor: 0, out: to, w, d, h };
  }
  const { min, max } = piece.box, cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  const c = Math.cos(piece.yaw), s = Math.sin(piece.yaw);
  const side = Math.round(wrap(to - piece.yaw) / (Math.PI / 2)), along = Math.abs(side) % 2 === 1;
  const size = [max[0] - min[0], max[2] - min[2]];
  return {
    low, piece, floor: piece.floor, x: piece.x + cx * c + cz * s, z: piece.z - cx * s + cz * c,
    out: piece.yaw + side * Math.PI / 2, w: size[along ? 1 : 0], d: size[along ? 0 : 1], h: max[1] - min[1],
  };
}

// --------------------------------------------------------- what is in there
// Boards with a tint per corner, so the wood can fall off into the dark.
//
// The house's lamps cast no shadows, so a sconce beside a wardrobe would light
// the inside of it through its side. With bleed set every face is lit as if it
// looked out into the room, and its tint says how much of that light gets in
// past the doors: a lamp in front of the gap edges the boards beside it, and
// one behind the wardrobe does nothing.
const BLEED = { gap: 1.7, up: 0.7, down: 0.45 };     // faces toward the gap, up and down
function board(parts, slot, shade, x, y, z, w, h, d, { turn = 0, bleed = false } = {}) {
  const g = tint(box(0, 0, 0, w, h, d), 0xffffff);
  const uv = g.attributes.uv, p = g.attributes.position, c = g.attributes.color, n = g.attributes.normal, k = new Float32Array(p.count).fill(1);
  if (bleed) for (let i = 0; i < p.count; i++) {
    k[i] = n.getX(i) * Math.sign(x) < -0.5 ? BLEED.gap : n.getY(i) > 0.5 ? BLEED.up : n.getY(i) < -0.5 ? BLEED.down : 1;
    n.setXYZ(i, 0, 0, 1);
  }
  const tall = h > w;    // the grain runs along the board, and no two boards are alike
  for (let i = 0; i < uv.count; i++) { const a = uv.getX(i), b = uv.getY(i); uv.setXY(i, (tall ? b : a) + x * 3.7 + z, (tall ? a : b) + y + x * 1.3); }
  if (turn) g.rotateY(turn);
  g.translate(x, y, z);
  for (let i = 0; i < c.count; i++) { const f = k[i] * shade(p.getX(i), p.getY(i), p.getZ(i)); c.setXYZ(i, f, f * 0.93, f * 0.86); }
  parts.push({ [slot]: g });
}

// a strip of cloth from a to b (x, z), hanging from top to a torn hem
function cloth(parts, a, b, top, hem, shade, { folds = 9, deep = 0.02, torn = 0.05, colour = [1, 0.95, 0.88], bleed = false } = {}) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(12, Math.round(len / 0.035)), rows = 5;
  const nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len, at = [], uv = [], col = [], index = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, m = t * len;
    const rag = Math.sin(m * 11.3 + a[0]) * 0.5 + Math.sin(m * 29.1 + 1.7) * 0.3 + (Math.sin(m * 5.1 + a[1] * 3) > 0.86 ? 1.3 : 0);
    const low = hem + torn * rag;
    for (let j = 0; j <= rows; j++) {
      const k = j / rows, y = top + (low - top) * k, out = Math.sin(t * folds * Math.PI * 2) * deep * (0.3 + 0.7 * k);
      const x = a[0] + (b[0] - a[0]) * t + nx * out, z = a[1] + (b[1] - a[1]) * t + nz * out;
      at.push(x, y, z); uv.push(m, y);
      const s = shade(x, y, z) * (0.75 + 0.25 * Math.cos(t * folds * Math.PI * 2));
      col.push(s * colour[0], s * colour[1], s * colour[2]);
      if (i < n && j < rows) { const f = i * (rows + 1) + j; index.push(f, f + rows + 1, f + 1, f + 1, f + rows + 1, f + rows + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const both = bothSides(g), normal = both.attributes.normal;
  if (bleed) for (let i = 0; i < normal.count; i++) {      // half its own way: turned square to the cloth, the weave's normal map breaks up into specks
    v.fromBufferAttribute(normal, i); v.z += 1; v.normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
  }
  parts.push({ fabric: both });
}

// a wardrobe from the inside: the backs of two plank doors that do not quite
// meet, the carcass round them, and the clothes left hanging on either side
function wardrobeInside({ w, d, h }) {
  const parts = [], a = w / 2 - 0.035, front = d / 2 - 0.05, back = -(d / 2 - 0.03), top = Math.min(h - 0.2, 2.05), t = 0.022;
  let leaf = parts;         // the boards of each door are kept apart (parts.doors), so that a door can stir: see listenerSigns
  const put = (slot, shade, ...at) => board(slot === 'doorWood' ? leaf : parts, slot, shade, ...at, { bleed: true });
  const wood = (x) => 0.09 + 0.65 * Math.exp(-Math.abs(x) / 0.12), dim = () => 0.08;
  parts.doors = [[], []];
  for (const s of [-1, 1]) {
    leaf = parts.doors[s > 0 ? 1 : 0];
    const n = 5, from = GAP / 2, pw = (a - from) / n;
    for (let i = 0; i < n; i++) {
      const crack = i === 2 ? 0.004 : 0.0008;       // one joint has shrunk open
      const tone = 0.75 + 0.5 * ((i * 0.37 + (s > 0 ? 0.55 : 0)) % 1);
      put('doorWood', (x) => wood(x) * tone, s * (from + pw * (i + 0.5)), top / 2 + 0.05, front + t / 2, pw - crack, top - 0.1, t);
    }
    put('doorWood', wood, s * (from + 0.03), top / 2 + 0.05, front - 0.009, 0.06, top - 0.1, 0.018);     // the stile at the gap
    for (const y of [0.3, 1.02, top - 0.22]) put('doorWood', wood, s * (from + 0.06 + (a - from - 0.06) / 2), y, front - 0.011, a - from - 0.06, 0.1, 0.022);
    put('trimWood', dim, s * (a + 0.012), h / 2, 0, 0.024, h - 0.06, d - 0.04);       // the side
    put('trimWood', dim, s * (a - 0.02), top / 2, front - 0.03, 0.04, top, 0.05);     // the post the door hangs on
  }
  put('trimWood', dim, 0, h / 2, back - 0.01, w - 0.04, h - 0.06, 0.02);
  put('trimWood', dim, 0, 0.04, 0, w - 0.04, 0.04, d - 0.04);
  put('trimWood', dim, 0, (top + h) / 2, front, w - 0.04, h - top, 0.05);
  put('trimWood', dim, 0, top + 0.02, 0, w - 0.04, 0.03, d - 0.04);
  // clothes, side on, just at the edges of what can be seen
  const hung = (x, y, z) => 0.04 + 0.06 * (z - back) / d, z0 = back + 0.06, z1 = front - 0.07;
  cloth(parts, [-(a - 0.13), z0], [-(a - 0.1), z1], top - 0.12, 0.55, hung, { folds: 2.4, deep: 0.03, torn: 0.03, colour: [0.8, 0.85, 1], bleed: true });
  cloth(parts, [a - 0.1, z0], [a - 0.14, z1], top - 0.12, 0.7, hung, { folds: 1.8, deep: 0.035, torn: 0.03, colour: [1, 0.7, 0.62], bleed: true });
  return parts;
}

// a bed from underneath: slats and sagging ticking close overhead, the rails
// and legs, and a torn valance that leaves a strip of the room above the dust
function bedInside({ w, d }) {
  const parts = [], hw = w / 2 - 0.03, hd = d / 2 - 0.03, y = FRAME_Y;
  const edge = (x, z) => Math.max(Math.exp(-(hd - z) / 0.35), 0.7 * Math.exp(-(hw - Math.abs(x)) / 0.2));   // near the gaps
  const wood = (x, py, z) => 0.1 + 0.4 * edge(x, z), dust = (x, py, z) => 0.05 + 0.3 * edge(x, z);
  for (let z = -hd + 0.1; z < hd - 0.04; z += 0.15) board(parts, 'trimWood', wood, 0, y - 0.01, z, w - 0.1, 0.022, 0.085, { turn: 0.012 * Math.sin(z * 40) });
  for (const s of [-1, 1]) board(parts, 'trimWood', wood, s * w * 0.24, y - 0.045, 0, 0.06, 0.05, d - 0.1);   // the bearers under them
  board(parts, 'fabric', (x, py, z) => 0.12 + 0.15 * edge(x, z), 0, y + 0.035, 0, w - 0.06, 0.05, d - 0.06);
  for (const s of [-1, 1]) board(parts, 'trimWood', wood, s * hw, y - 0.01, 0, 0.035, 0.13, d - 0.02);
  board(parts, 'trimWood', wood, 0, y - 0.01, hd, w - 0.04, 0.13, 0.035);
  board(parts, 'trimWood', () => 0.08, 0, y / 2, -hd, w - 0.04, y, 0.03);    // the headboard end
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) board(parts, 'trimWood', wood, sx * (hw - 0.03), y / 2, sz * (hd - 0.03), 0.075, y, 0.075);
  const sheet = (x, py, z) => 0.12 + 0.14 * edge(x, z), hang = { folds: 11, deep: 0.01, torn: 0.032 };
  cloth(parts, [-hw + 0.02, hd - 0.034], [hw - 0.02, hd - 0.034], y - 0.03, HEM_Y, sheet, hang);
  for (const s of [-1, 1]) cloth(parts, [s * (hw - 0.034), -hd], [s * (hw - 0.034), hd - 0.03], y - 0.03, HEM_Y - 0.02, sheet, hang);
  // the floor under here has not been swept in years, and no lamp reaches it
  for (let i = 0; i < 6; i++) board(parts, 'trimWood', dust, 0, 0.025, -hd + (i + 0.5) * (hd * 2) / 6, w - 0.08, 0.012, hd * 2 / 6 - 0.002);
  return parts;
}

// The eyes open to the room, not to the boards right in front of them: what the
// inside gives off, lamplight on the varnish and all, is held down by `shut`
// (1 / image.eyes) as the picture is raised.
const shut = new THREE.Color(1, 1, 1), insides = new Map();
function insideMaterial(slot) {
  if (!insides.has(slot)) {
    const m = surfaceMaterial(slot).clone();
    if (/Wood/.test(slot)) { m.envMapIntensity = 1.6; m.color.multiply(new THREE.Color(1.5, 0.95, 0.65)); }   // the little light in there is the blue of the night sky map: brown boards, not teal ones
    Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.ConstantColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor, blendColor: shut });
    insides.set(slot, m);
  }
  return insides.get(slot);
}
function openEyes(k) { image.eyes = k; shut.setScalar(1 / k); }

// ------------------------------------------------- somebody at the doors
// Whatever comes to look inside a hiding place stands at it and listens first
// (director.js, which counts the seconds on the spot as spot.listened). From
// inside that shows. In a wardrobe the doors stir: one is leant on and its edge
// moves into the gap, then the other, and at the last both are drawn a little
// apart. Under a bed a shadow comes across the strip of light, stands, and
// spreads as whatever throws it stoops. Nothing here is lit or shaded anew: the
// doors are the boards they were, hung so they can move, and the shadow is a
// patch on the floor that darkens what is drawn under it.
const LEAN = 0.022, PART = 0.016, PUSH_IN = 0.03, DRAW_OUT = 0.05;   // meters a door's edge shifts, radians it swings
const SHADE = 0.9;                // how much of the light the shadow takes at its darkest
const SHADOW = [1.7, 3.6, 0.3];   // the patch it is drawn on (meters across and out from the bed) and half the shadow's width
const pulse = (t, on, rise, off, fall) => smooth(clamp((t - on) / rise, 0, 1)) * (1 - smooth(clamp((t - off) / fall, 0, 1)));

// returns (dt, settle) to call every frame in there; settle: nobody is there, whatever the count says
function listenerSigns(place, parts) {
  const { low, w, d, group, spot } = place, signs = place.signs = {};
  let move;
  if (low) {
    const [across, out, half] = SHADOW;
    const g = new THREE.PlaneGeometry(across, out, 14, 6).rotateX(-Math.PI / 2), p = g.attributes.position, dark = [];
    for (let i = 0; i < p.count; i++) {
      const k = Math.exp(-((p.getX(i) / half) ** 2)) * Math.max(0, 1 - (2 * p.getZ(i) / out) ** 4);
      dark.push(k, k, k);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(dark, 3));
    // what is under it keeps (1 - its colour) of its light; the same kind of material as the red haze of the cellar
    const shadow = signs.shadow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, fog: false, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    shadow.userData.shell = true; shadow.renderOrder = 4; shadow.visible = false;
    shadow.position.set(0, 0.035, d / 2 + out / 2 - 0.05);   // on the floor beside the bed, clear of a rug
    group.add(shadow);
    move = (t, k) => {
      const stoop = smooth(clamp((t - 3.4) / 1.6, 0, 1));
      shadow.position.x = w * 0.45 * (1 - smooth(clamp(t / 1.6, 0, 1))) + 0.22 - 0.6 * stoop + 0.04 * Math.sin(t * 3.1);
      shadow.scale.x = 1 + 0.9 * stoop;
      shadow.material.color.setScalar(SHADE * k * (0.8 + 0.2 * stoop));
      shadow.visible = k > 0.01;
    };
  } else {
    const a = w / 2 - 0.035, front = d / 2 - 0.05;
    const leaves = signs.leaves = parts.doors.map((boards, i) => {
      const side = i ? 1 : -1, mesh = new THREE.Mesh(mergeSlots(boards).doorWood.translate(-side * a, 0, -front), insideMaterial('doorWood'));
      mesh.userData.shell = true; mesh.castShadow = mesh.receiveShadow = true;
      mesh.position.set(side * a, 0, front);                // it turns on its hinge, at its outer edge
      group.add(mesh);
      return mesh;
    });
    move = (t, k) => {
      const lean = [pulse(t, 2.2, 0.3, 3.6, 0.4), pulse(t, 0.05, 0.3, 1.8, 0.4)], part = pulse(t, 4.1, 0.7, 99, 1);
      leaves.forEach((mesh, i) => {
        const side = i ? 1 : -1, shiver = 0.0007 * Math.sin(t * 44 + i) * (lean[i] + part);
        mesh.position.x = side * (a - k * (LEAN * lean[i] - PART * part + shiver));
        mesh.rotation.y = side * k * (DRAW_OUT * part - PUSH_IN * lean[i]);
      });
    };
  }
  let seen = spot.listened || 0, t = 0, k = 0;   // the count as last read, the seconds shown, and how much of it shows
  return (dt, settle = false) => {
    const now = spot.listened || 0, there = !settle && now > 0 && now !== seen;   // the count moved on: it stands there now
    seen = now;
    if (there) t = now;
    k = settle ? 0 : k + ((there ? 1 : 0) - k) * Math.min(1, dt * (there ? 14 : 3));
    move(t, k);
  };
}

// One hiding place: its frame, its inside, and the eyes in it.
class HidingPlace {
  constructor(world, spot) {
    Object.assign(this, frameOf(spot, pieceAt(world, spot)));
    this.spot = spot;
    const { low, d, h } = this;
    this.yaw = wrap(this.out + Math.PI);    // a camera at yaw 0 looks toward -Z
    this.turn = TURN[low ? 'low' : 'tall']; this.tilt = TILT[low ? 'low' : 'tall'];
    this.eyeY = low ? 0.15 : Math.min(1.55, h * 0.7);
    // far enough back for the phone to fit between the eyes and the doors
    this.eyeZ = low ? d / 2 - 0.5 : Math.max(-(d / 2 - 0.1), d / 2 - 0.05 - 0.4);
    this.reach = d / 2 - 0.05 - this.eyeZ;  // from the eyes to the gap

    this.group = new THREE.Group();
    this.group.name = 'hide:inside';
    this.group.position.set(this.x, this.floor, this.z);
    this.group.rotation.y = this.out;
    const parts = low ? bedInside(this) : wardrobeInside(this), slots = mergeSlots(parts);
    this.stir = listenerSigns(this, parts);
    for (const slot in slots) {
      const mesh = new THREE.Mesh(slots[slot], insideMaterial(slot));
      mesh.userData.shell = true;
      mesh.castShadow = true;               // it stands in for the shadow of the piece
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.visible = false;
    world.group.add(this.group);
    this.group.updateMatrixWorld(true);
  }

  // The eyes with the head turned by dyaw. To see round the edge of the gap you
  // lean away from it, so the gap stays in the middle of the view.
  eye(target, dyaw, lift = 0) {
    const lean = -Math.tan(dyaw) * (this.low ? 0.25 : this.reach * 0.92);
    const x = clamp(lean, -(this.w / 2 - 0.3), this.w / 2 - 0.3), c = Math.cos(this.out), s = Math.sin(this.out);
    return target.set(this.x + x * c + this.eyeZ * s, this.floor + this.eyeY + lift, this.z - x * s + this.eyeZ * c);
  }

  // how far (x, z) is outside the box of the piece, 0 inside it
  outside(x, z) {
    const dx = x - this.x, dz = z - this.z, c = Math.cos(this.out), s = Math.sin(this.out);
    return Math.max(Math.abs(dx * c - dz * s) - this.w / 2, Math.abs(dx * s + dz * c) - this.d / 2, 0);
  }

  // draw the inside, or the piece as it stands in the room
  show(inside) {
    this.group.visible = inside;
    if (this.piece && this.piece.object) this.piece.object.visible = !inside;
  }
}

// --------------------------------------------------------- the way in and out
// phase: '' (not hiding), 'in' (climbing in), 'held' (in there), 'out'. The
// player's own marks (hidden, hideSpot) are the Player's; this moves the camera
// and swaps what is drawn.
export class Hiding {
  constructor(camera, world) {
    this.camera = camera; this.world = world;
    this.phase = ''; this.place = null;
    this.t = 0;                  // 0 to 1 along the way in or out; seconds in there
    this.from = null;            // where the player stood: { p }
    // all of them now, so what they are made of is warmed behind the loading screen
    this._places = new Map(world.hidingSpots.map((spot) => [spot, new HidingPlace(world, spot)]));
    this._a = { p: new THREE.Vector3(), yaw: 0, pitch: 0 };   // where this leg of the way began
    this._breath = 0; this._lift = 0;
  }

  // where the player was standing, while still on the way in and in plain view
  get goingIn() { return this.phase === 'in' ? this.from.p : null; }

  _begin(phase) {
    this.phase = phase; this.t = 0;
    euler.setFromQuaternion(this.camera.quaternion);
    this._a.p.copy(this.camera.position); this._a.yaw = euler.y; this._a.pitch = euler.x;
  }

  enter(spot) {
    if (this.phase || !spot) return false;
    this.place = this._places.get(spot);
    this.place.stir(0, true);
    document.body.classList.add('hiding');   // the prompt goes to the foot of the screen, off the gap they look out through (styles.css)
    this._begin('in');
    this.from = { p: this.camera.position.clone() };
    this._lift = 0;
    return true;
  }

  // From wherever the way in had got to, and out facing the room: the way they
  // looked in there, or at the face of `foe`, a creature, followed as it moves.
  leave(foe = null) {
    if (this.phase !== 'in' && this.phase !== 'held') return;
    const looking = this.phase === 'held';
    this._begin('out');
    this._foe = foe; this._out = looking ? this._a.yaw : this.place.yaw;
  }

  // the way they face once out, { yaw, pitch }; some creatures are hunched, and right in front of them
  _outLook() {
    const { p } = this.from, foe = this._foe, f = foe && foe.pos;
    if (!f || Math.hypot(f.x - p.x, f.z - p.z) < 0.2) return { yaw: this._out, pitch: 0 };
    const at = faceOf(foe, face);
    return {
      yaw: Math.atan2(p.x - f.x, p.z - f.z),
      pitch: at ? clamp(Math.atan2(at.y - p.y, Math.hypot(at.x - p.x, at.z - p.z)), DOWN, UP) : 0,
    };
  }

  // back on the feet at once, exactly where they stood
  finish() {
    if (this.phase !== 'out') return;
    const { yaw, pitch } = this._outLook();
    this.camera.position.copy(this.from.p); this._look(yaw, pitch);
    this.drop();
  }

  // give up the hiding place and leave the camera to whoever has it now
  drop() {
    if (this.place) this.place.show(false);
    this.phase = ''; this.place = null; this.from = this._foe = null;
    openEyes(1);
    document.body.classList.remove('hiding');
  }

  _look(yaw, pitch) { this.camera.quaternion.setFromEuler(euler.set(pitch, yaw, 0)); }

  // one frame; phoneUp: the phone is in front of the face. Returns true on the
  // frame the player is out again.
  update(dt, phoneUp) {
    const { camera, place, _a: a } = this;
    if (!this.phase) return false;
    if (this.phase === 'held') { this._hold(dt, phoneUp); return false; }
    this.t = Math.min(1, this.t + dt / HIDE_SECS);
    if (this.phase === 'out' && this.t >= 1) { this.finish(); return true; }

    const k = smooth(this.t), going = this.phase === 'in';
    const { yaw, pitch } = going ? { yaw: place.yaw, pitch: 0 } : this._outLook();
    v.copy(going ? place.eye(v, 0) : this.from.p);
    // down before under the bed, and out from under it before up, or the eyes go through the mattress
    const first = smooth(Math.min(1, this.t / 0.6)), then = smooth(Math.max(0, (this.t - 0.4) / 0.6));
    const across = !place.low ? k : going ? then : first, down = !place.low ? k : going ? first : then;
    camera.position.set(a.p.x + (v.x - a.p.x) * across, a.p.y + (v.y - a.p.y) * down, a.p.z + (v.z - a.p.z) * across);
    this._look(a.yaw + wrap(yaw - a.yaw) * k, a.pitch + (pitch - a.pitch) * k);
    place.show(place.outside(camera.position.x, camera.position.z) < SWAP);
    openEyes(Math.max(1, image.eyes - dt * 2 * EYES.tall / HIDE_SECS));
    if (this.t >= 1) { this.phase = 'held'; this.t = 0; }
  }

  // in there: the head turns a little, and the breath moves it
  _hold(dt, phoneUp) {
    const { camera, place } = this;
    euler.setFromQuaternion(camera.quaternion);
    const dyaw = clamp(wrap(euler.y - place.yaw), -place.turn, place.turn), pitch = clamp(euler.x, place.tilt[0], place.tilt[1]);
    this.t += dt;                // seconds in there
    this._breath += dt * 1.5;
    this._lift += ((place.low && phoneUp ? 0.12 : 0) - this._lift) * Math.min(1, dt * 8);   // up on the elbows, or the phone is in the floor
    place.eye(camera.position, dyaw, this._lift + 0.004 * Math.sin(this._breath));
    this._look(place.yaw + dyaw, pitch);
    place.show(true);
    place.stir(dt);
    openEyes(1 + (EYES[place.low ? 'low' : 'tall'] - 1) * smooth(Math.min(1, this.t / EYES_SECS)));
  }
}
