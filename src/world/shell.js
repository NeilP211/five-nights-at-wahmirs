// world/shell.js - the static shell of the floor, built from the plan in
// layout.js and the schemes in finishes.js: every room's wall faces, floor and
// ceiling in its own finish, the trim and casings from the architecture kit,
// the windows and the night outside them, the fireplace and the bookcases.
// Everything is gathered per surface and merged into one mesh each.
//
// A wall is drawn as two things. Each room draws its own inner faces, so the
// two sides of one wall can differ. Between them sits the core: a brick box a
// centimeter shy of each face, which is the outside of the house wherever a
// wall faces the weather and the only part of the shell that casts shadows.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import * as kit from './archkit.js';
import * as patterns from './patterns.js';
import { createExterior, rainGlassMaterial } from './exterior.js';
import {
  H, WT, DOOR_H, ROOMS, DOORS, STAIR, roomFaces, wallPieces, wallColliders, boxFootprint,
  windowSpecs, frontDoorSpec, doorSpecs, doorHang, builtIns,
} from './layout.js';
import { FINISH, SURFACES } from './finishes.js';

const CORE_INSET = 0.01;     // how far the core sits behind each wall face
const SEED = 7;              // the weather outside
const GROUND_Y = -0.14;       // the lawn of exterior.js
const PANE_MARGIN = 0.4;      // slack round a window when asking whether it is in view
const RAIN_REACH = 6.2;      // how far out from a window exterior.js lets rain fall

// ------------------------------------------------------------- materials
// Every shell material is the same kind of thing to the renderer: a standard
// material with a colour map, a normal map, a roughness map and vertex colours,
// single sided. Plain surfaces get one-pixel maps that change nothing. That way
// the whole shell shares ONE shader program, and a change in the lights costs
// one recompile instead of one per kind of surface.
const _materials = new Map();
let _plain = null;

function plainMaps() {
  if (_plain) return _plain;
  const pixel = (r, g, b, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  _plain = { map: pixel(255, 255, 255, true), normalMap: pixel(128, 128, 255), roughnessMap: pixel(255, 255, 255) };
  return _plain;
}

// the material of a surface recipe in finishes.js, made once
export function surfaceMaterial(key) {
  if (_materials.has(key)) return _materials.get(key);
  const rec = SURFACES[key];
  if (!rec) throw new Error(`no surface named "${key}"`);
  let m;
  if (rec.scan) {
    m = MAT.makeScanMaterial(rec.scan[0], rec.scan[1], {
      tile: rec.tile, color: rec.color, normalScale: rec.normalScale, roughness: rec.roughness,
      metalness: rec.metalness, envMapIntensity: rec.env, noMap: rec.noMap,
    });
  } else if (rec.pattern) {
    const maps = patterns[rec.pattern](rec.opts);
    for (const t of Object.values(maps)) { t.repeat.setScalar(1 / rec.tile); t.anisotropy = 8; }
    m = new THREE.MeshStandardMaterial({
      ...maps, color: rec.color != null ? rec.color : 0xffffff, roughness: rec.roughness != null ? rec.roughness : 1,
      metalness: 0, envMapIntensity: rec.env != null ? rec.env : 0.2,
    });
  } else {
    m = new THREE.MeshStandardMaterial({
      ...plainMaps(), color: rec.flat, roughness: rec.roughness != null ? rec.roughness : 0.9,
      metalness: rec.metalness || 0, envMapIntensity: rec.env != null ? rec.env : 0.2,
    });
  }
  if (!m.map) m.map = plainMaps().map;
  m.vertexColors = true;   // white unless a part is tinted: see tint() and whiten()
  m.name = key;
  _materials.set(key, m);
  return m;
}

// ------------------------------------------------------------- geometry
// a kit piece's place in the world: at (x, y, z), its front (+Z) turned to yaw
export function at(x, y, z, yaw = 0) {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}
// the yaw that turns a kit piece's front toward a wall normal [nx, nz]
export function yawOf(n) { return Math.atan2(n[0], n[1]); }

// add one geometry, or a kit piece's slots, to the surface it is made of
export function addPart(world, key, geo) {
  const parts = world._shell.parts;
  (parts[key] || (parts[key] = [])).push(geo);
}
export function addSlots(world, slots, remap) {
  for (const slot in slots) addPart(world, (remap && remap[slot]) || slot, slots[slot]);
}

// one quad, corners counter-clockwise as seen from its front, uvs in meters
export function quad(p0, p1, p2, p3, uvs) {
  const g = new THREE.BufferGeometry();
  const e1 = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  const n = e1.cross(new THREE.Vector3(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2])).normalize();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...p0, ...p1, ...p2, ...p3], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// a box with uvs in meters on every face
export function box(cx, cy, cz, w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < 24; i++) {
    const axis = i >> 3;   // 0: the +-X faces, 1: +-Y, 2: +-Z
    uv.setXY(i, uv.getX(i) * (axis === 0 ? d : w), uv.getY(i) * (axis === 1 ? d : h));
  }
  return g.translate(cx, cy, cz);
}

// give a geometry one colour per vertex (drapes share a material and differ by this)
export function tint(geo, hex) {
  const c = new THREE.Color(hex), data = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) c.toArray(data, i);
  geo.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return geo;
}

// every shell geometry carries vertex colours, white where nothing tinted it
export function whiten(geo) {
  return geo.attributes.color ? geo : tint(geo, 0xffffff);
}

// the same surface seen from both sides, for cloth: the materials are single sided
export function bothSides(geo) {
  const back = geo.clone(), index = back.index.array, n = back.attributes.normal.array;
  for (let i = 0; i < index.length; i += 3) { const t = index[i]; index[i] = index[i + 2]; index[i + 2] = t; }
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  return kit.mergeSlots([{ g: geo }, { g: back }]).g;
}

// ------------------------------------------------------------- rooms
// the parts of a wall face left standing around its openings, band by band
function wallFace(world, face, bands, u0) {
  const { a, normal: [nx, nz], length, openings } = face;
  const tx = nz, tz = -nx;
  const P = (m, y) => [a[0] + tx * m, y, a[1] + tz * m];
  const xs = [...new Set([0, length, ...openings.flatMap((o) => [o.from, o.to])])].sort((p, q) => p - q);
  for (let i = 1; i < xs.length; i++) {
    const l = xs[i - 1], r = xs[i];
    if (r - l < 1e-6) continue;
    let free = [[0, H]];
    for (const o of openings) {
      if (o.from > l + 1e-6 || o.to < r - 1e-6) continue;
      free = free.flatMap(([p, q]) => [[p, Math.min(q, o.bottom)], [Math.max(p, o.top), q]]).filter(([p, q]) => q > p + 1e-6);
    }
    for (const [p, q] of free) {
      for (const [b0, b1, key] of bands) {
        const y0 = Math.max(p, b0), y1 = Math.min(q, b1);
        if (y1 > y0 + 1e-6) addPart(world, key, quad(P(l, y0), P(r, y0), P(r, y1), P(l, y1), [u0 + l, y0, u0 + r, y0, u0 + r, y1, u0 + l, y1]));
      }
    }
  }
}

function wallTrim(world, face, fin, fixtures) {
  const trim = fin.trim;
  if (!trim) return;
  const openings = [
    ...face.openings.map((o) => ({ from: o.from, to: o.to, top: o.top, bottom: o.bottom })),
    ...fixtures.filter((f) => f.kind === 'bookcase').map((f) => ({ from: f.from, to: f.to, top: f.h, bottom: 0 })),
  ].sort((p, q) => p.from - q.from);
  const run = { a: face.a, b: face.b, normal: face.normal, height: H, openings };
  const { upper, ...opts } = trim;
  addSlots(world, kit.wallTrim(run, opts));
  if (upper) {
    // a second tier of panels standing on the dado rail, capped by a rail of its own
    const y = ((trim.chairRail && trim.chairRail.y) || 0.95) + 0.035, top = upper.top - y;
    const raised = openings.map((o) => ({ ...o, top: o.top - y, bottom: Math.max(0, o.bottom - y) })).filter((o) => o.top > 0);
    const tier = kit.wallTrim({ ...run, openings: raised }, {
      baseboard: false, crown: false, pictureRail: false, slot: trim.slot,
      chairRail: { y: top, height: 0.07 }, wainscot: { top: top - 0.035 },
    });
    for (const slot in tier) addPart(world, slot, tier[slot].translate(0, y, 0));
  }
}

function buildRoom(world, name) {
  const fin = FINISH[name], stair = name === 'stair';
  const rect = stair ? { ...STAIR.vestibule, x1: STAIR.topX } : ROOMS[name];
  const { x0, x1, z0, z1 } = rect;
  addPart(world, fin.floor, quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [x0, z1, x1, z1, x1, z0, x0, z0]));
  const cx1 = stair ? STAIR.vestibule.x1 : x1;
  addPart(world, fin.ceiling, quad([x0, H, z0], [cx1, H, z0], [cx1, H, z1], [x0, H, z1], [x0, z0, cx1, z0, cx1, z1, x0, z1]));

  const bands = fin.dado ? [[0, fin.dado.top, fin.dado.surface], [fin.dado.top, H, fin.wall]] : [[0, H, fin.wall]];
  const faces = roomFaces(name), fixtures = builtIns().filter((f) => f.room === name);
  let u0 = 0;   // the paper runs on around the room: N, E, S, W share their corners
  for (const side of ['N', 'E', 'S', 'W']) {
    const face = faces.find((f) => f.side === side);
    wallFace(world, face, bands, u0);
    wallTrim(world, face, fin, fixtures.filter((f) => f.side === side));
    u0 += face.length;
  }

  const inner = { x0: x0 + WT / 2, x1: x1 - WT / 2, z0: z0 + WT / 2, z1: z1 - WT / 2, y: H };
  if (fin.rose) {
    addSlots(world, kit.place(kit.ceilingRose({ radius: 0.5 }), at(fin.rose[0], H, fin.rose[1])));
    world.roses.push({ room: name, x: fin.rose[0], z: fin.rose[1] });
  }
  if (fin.beams) addSlots(world, kit.ceilingBeams(inner, fin.beams));
}

// ------------------------------------------------------------- walls
function buildCore(world) {
  for (const piece of wallPieces()) {
    const { cx, cz } = boxFootprint(piece), t = WT - 2 * CORE_INSET;
    const w = piece.isH ? piece.len : t, d = piece.isH ? t : piece.len;
    addPart(world, 'core', box(cx, (piece.y0 + piece.y1) / 2, cz, w, piece.y1 - piece.y0, d));
  }
}

// the casing of every doorway, the two open archways and the gate's frame
function buildCasings(world) {
  const specs = doorSpecs();
  for (const id in specs) {
    const s = specs[id], hang = doorHang(id);
    const x = s.isH ? s.c : s.fixed, z = s.isH ? s.fixed : s.c;
    const side = hang ? hang.side : 1;
    const m = at(x, 0, z, yawOf(s.isH ? [0, side] : [side, 0]));   // the kit's front is the side the door opens to
    const opts = { width: s.w, height: DOOR_H, wallThickness: WT };
    addSlots(world, kit.place(DOORS.open.includes(id) ? kit.archway(opts) : kit.doorCasing(opts), m));
  }
}

// ------------------------------------------------------------- windows
function buildWindows(world) {
  let seed = 100;
  for (const w of windowSpecs()) {
    const sash = kit.sashWindow({
      width: w.w, height: w.h, sill: w.sill, wallThickness: WT,
      boarded: !!w.boarded, curtains: w.drapes || null, seed: seed += 13,
    });
    const slots = kit.place(sash.slots, at(w.x, 0, w.z, yawOf(w.normal)));
    if (slots.fabric) slots.fabric = tint(bothSides(slots.fabric), FINISH[w.room].drapes || 0x55504a);
    addSlots(world, slots);
    world.windows.push({
      id: w.id, room: w.room, x: w.x, z: w.z, facing: w.facing, normal: w.normal,
      width: w.w, height: w.h, sill: w.sill, glass: sash.glassRect, boarded: !!w.boarded, drapes: w.drapes || null,
    });
  }
}

// ------------------------------------------------------------- built-ins
function buildBuiltIns(world) {
  world.builtIns = builtIns();
  for (const f of world.builtIns) {
    const [nx, nz] = f.normal, yaw = yawOf(f.normal);
    if (f.kind === 'fireplace') {
      // the chimney breast is papered like the rest of the room
      addSlots(world, kit.place(kit.fireplace({ width: f.w, height: f.h, depth: f.depth, chimneyBreast: true, ceiling: H }), at(f.x, 0, f.z, yaw)), { plaster: FINISH[f.room].wall });
      // where the fire would burn, for the light and the fire irons
      world.fireplace = { ...f, firebox: { x: f.x + nx * f.depth * 0.45, y: 0.3, z: f.z + nz * f.depth * 0.45 } };
    } else {
      const tx = nz, tz = -nx;   // along the wall, left to right
      for (let i = 0; i < f.n; i++) {
        const m = (i - (f.n - 1) / 2) * f.each;
        const piece = kit.bookcase({ width: f.each, height: f.h, depth: f.depth, shelves: 6, fill: 0.78, seed: f.seed + i * 7 });
        addSlots(world, kit.place(piece, at(f.x + tx * m, 0, f.z + tz * m, yaw)));
      }
    }
    world.colliders.push({ ...f.collider, door: null });
  }
}

// ------------------------------------------------------------- the night outside
function buildExterior(world) {
  const rooms = Object.values(ROOMS);
  const bounds = {
    minX: Math.min(...rooms.map((r) => r.x0)), maxX: Math.max(...rooms.map((r) => r.x1)),
    minZ: Math.min(...rooms.map((r) => r.z0)), maxZ: Math.max(...rooms.map((r) => r.z1)),
  };
  // rain falls up to 6 m out from a window and spreads sideways as it goes: where
  // a wing of the house stands beside the window it has to stop short of it
  const rainHalf = (w) => {
    const [nx, nz] = w.facing;
    let half = Infinity;
    for (const r of rooms) {
      const [d0, d1] = nx ? [(r.x0 - w.x) * nx, (r.x1 - w.x) * nx] : [(r.z0 - w.z) * nz, (r.z1 - w.z) * nz];
      if (Math.max(d0, d1) <= 0 || Math.min(d0, d1) >= RAIN_REACH) continue;   // not out in front
      const [s0, s1] = nx ? [r.z0 - w.z, r.z1 - w.z] : [r.x0 - w.x, r.x1 - w.x];
      half = Math.min(half, s0 > 0 ? s0 : s1 < 0 ? -s1 : 0);
    }
    return half;
  };
  const ext = createExterior({
    bounds, wallHeight: H, seed: SEED,
    windows: world.windows.map((w) => ({ x: w.x, z: w.z, facing: w.facing, width: w.width, height: w.height, sill: w.sill, rainHalf: rainHalf(w) })),
  });
  // exterior.js lays its lawn round the bounding box of the house; the plan is
  // not a box, so the ground between the wings is laid here in the same material
  const xs = [...new Set(rooms.flatMap((r) => [r.x0, r.x1]))].sort((p, q) => p - q);
  const zs = [...new Set(rooms.flatMap((r) => [r.z0, r.z1]))].sort((p, q) => p - q);
  const indoors = (x, z) => rooms.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  const yard = [];
  for (let i = 1; i < xs.length; i++) {
    for (let j = 1; j < zs.length; j++) {
      const x0 = xs[i - 1], x1 = xs[i], z0 = zs[j - 1], z1 = zs[j];
      if (!indoors((x0 + x1) / 2, (z0 + z1) / 2)) yard.push({ ground: quad([x0, GROUND_Y, z1], [x1, GROUND_Y, z1], [x1, GROUND_Y, z0], [x0, GROUND_Y, z0], [x0, z1, x1, z1, x1, z0, x0, z0]) });
    }
  }
  const lawn = new THREE.Mesh(kit.mergeSlots(yard).ground, ext.materials.ground);
  lawn.name = 'yard';
  ext.group.add(lawn);
  // the sky is only seen through the glass: draw it after the house, at the far
  // plane, so it is shaded where a window shows it and nowhere else
  const sky = ext.group.getObjectByName('sky');
  sky.material.depthTest = true;
  sky.renderOrder = 100;
  ext.group.traverse((o) => { o.userData.shell = true; });
  world.group.add(ext.group);
  world.exterior = ext;                         // LIGHT calls world.exterior.flash() on a lightning strike
  world._shell.glass = rainGlassMaterial({ exterior: ext });
  // every pane the outside can be seen through, with some room round it: see updateShell
  const pane = (o, y0, y1) => {
    const hw = o.isH ? o.w / 2 + PANE_MARGIN : WT, hd = o.isH ? WT : o.w / 2 + PANE_MARGIN;
    return new THREE.Box3(new THREE.Vector3(o.x - hw, y0 - PANE_MARGIN, o.z - hd), new THREE.Vector3(o.x + hw, y1 + PANE_MARGIN, o.z + hd));
  };
  const fd = frontDoorSpec();
  world._shell.panes = [...windowSpecs().map((w) => pane(w, w.sill, w.sill + w.h)), pane(fd, fd.h - 0.4, fd.h)];
  ext.group.visible = false;   // until updateShell finds a pane in view (the player starts with his back to them all)
}

export function buildShell(world) {
  world._shell = { parts: {}, glass: null, panes: [], camera: null };
  world.windows = [];        // every window opening, for moonlight: see buildWindows
  world.roses = [];          // where a plaster rose waits for a chandelier: { room, x, z }
  for (const name in ROOMS) buildRoom(world, name);
  buildCore(world);
  buildCasings(world);
  buildWindows(world);
  for (const c of wallColliders()) world._addCollider(c.minX, c.maxX, c.minZ, c.maxZ);
  buildBuiltIns(world);
  buildExterior(world);
}

// Anything hung flat on a wall (a decal, a picture, a mirror: a bare plane
// standing upright in world.group) is seated on the face of that wall: a hair
// proud of it if it was buried in it or flush with it, close against it if it
// was left floating in front. Planes over a doorway or a window are left alone.
const SEAT_MIN = 0.004, SEAT_MAX = 0.03, SEAT_REACH = 0.25;
function seatWallHangings(world) {
  const faces = {};
  for (const o of world.group.children) {
    if (!o.isMesh || o.userData.shell || !o.geometry || o.geometry.type !== 'PlaneGeometry') continue;
    if (Math.abs(o.rotation.x) > 1e-3 || Math.abs(o.rotation.z) > 1e-3) continue;
    const nx = Math.round(Math.sin(o.rotation.y)), nz = Math.round(Math.cos(o.rotation.y));
    if (Math.abs(nx) + Math.abs(nz) !== 1) continue;   // not square to a wall
    const { x, y, z } = o.position;
    const room = world.roomAt(x + nx * 0.3, z + nz * 0.3);
    if (!room) continue;
    const face = (faces[room] || (faces[room] = roomFaces(room))).find((f) => f.normal[0] === nx && f.normal[1] === nz);
    const off = (x - face.a[0]) * nx + (z - face.a[1]) * nz;
    if (off < -SEAT_REACH || off > SEAT_REACH || (off >= SEAT_MIN && off <= SEAT_MAX)) continue;
    const m = (x - face.a[0]) * nz - (z - face.a[1]) * nx;
    if (face.openings.some((g) => m > g.from && m < g.to && y > g.bottom && y < g.top)) continue;
    const to = off < SEAT_MIN ? 0.006 : 0.012;
    o.position.x += nx * (to - off);
    o.position.z += nz * (to - off);
  }
}

// merge everything gathered so far into one mesh per surface
export function finalizeStatic(world) {
  seatWallHangings(world);
  const { parts, glass } = world._shell;
  for (const key in parts) {
    const merged = kit.mergeSlots(parts[key].map((g) => ({ [key]: g })))[key];
    if (key !== 'glass') whiten(merged);
    const mesh = new THREE.Mesh(merged, key === 'glass' ? glass : surfaceMaterial(key));
    mesh.name = 'shell:' + key;
    mesh.userData.shell = true;
    mesh.castShadow = key === 'core';
    mesh.receiveShadow = key !== 'glass';
    world.group.add(mesh);
    if (key === 'core') {
      // Every finish is one mesh for the whole house, so nothing sorts near
      // rooms before far ones. The core drawn first into depth alone lets the
      // GPU skip whatever stands behind a wall before it is shaded.
      const depth = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ colorWrite: false }));
      depth.name = 'shell:depth';
      depth.userData.shell = true;
      depth.renderOrder = -100;
      world.group.add(depth);
    }
  }
  world._shell.parts = null;
}

const _frustum = new THREE.Frustum();
const _viewProj = new THREE.Matrix4();

// The shell's part of World.update: the weather moves, and the whole exterior
// is only drawn while a window (or the fanlight over the front door) is in view.
export function updateShell(world, dt, ctx) {
  const ext = world.exterior, shell = world._shell;
  if (!ext) return;
  ext.update(dt, ctx.time);
  const camera = shell.camera || (shell.camera = world.scene.children.find((o) => o.isCamera));
  if (!camera) return;
  camera.updateMatrixWorld();
  _frustum.setFromProjectionMatrix(_viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  ext.group.visible = shell.panes.some((b) => _frustum.intersectsBox(b));
}
