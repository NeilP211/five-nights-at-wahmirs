// world.js - the one floor of Ashgrove manor. Builds rooms, hallways, doors,
// props, flickering lights, collision, a navigation graph for enemies, hiding
// spots, pickups, notes, and the changed-space mutation on backtrack.
//
// Coordinate convention: +X east, +Z south, so NORTH is -Z. Player starts in
// the foyer (south) facing north into the long hall.
//
// Public surface (consumed by main.js / player.js / enemies):
//   new World(scene)
//   .group .colliders .doors .interactables .lights .hidingSpots .triggers
//   .rooms  .playerStart {pos, yaw}
//   .collide(x, z, r, opts)        -> {x, z} pushed out of geometry
//   .roomAt(x, z)                  -> room name or null
//   .randomPoint(roomName)         -> THREE.Vector3 on the floor of a room
//   .nextWaypoint(fromV3, toV3)    -> THREE.Vector3 to steer toward (nav graph)
//   .lineBlocked(aV3, bV3)         -> true if a wall blocks the segment
//   .unlock(id)                    -> open + unlock a door by id
//   .applyChange()                 -> mutate the floor for the backtrack
//   .update(dt, ctx)               -> flicker, door anims, light culling

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as MAT from './materials.js';

const H = 3.3;             // wall height
const WT = 0.3;            // wall thickness
const DOOR_H = 2.45;       // doorway opening height
const T_WALL = 2.7;        // wallpaper tile size (meters)
const T_FLOOR = 3.2;
const T_CEIL = 3.4;
const MAX_ACTIVE_LIGHTS = 7;
const GLOW_RANGE2 = 36;   // glow lights only render within ~6m of the camera

function byDist(a, b) { return a._d - b._d; }

const ROOMS = {
  foyer:    { x0: -7,  x1: 7,   z0: 0.5,  z1: 8,    floor: 'wood' },
  hall:     { x0: -2,  x1: 2,   z0: -26,  z1: 0.5,  floor: 'wood' },
  dining:   { x0: -14, x1: -2,  z0: -9.7, z1: -1,   floor: 'wood' },
  kitchen:  { x0: -14, x1: -2,  z0: -17,  z1: -9.7, floor: 'tile' },
  master:   { x0: -14, x1: -2,  z0: -26,  z1: -17,  floor: 'wood' },
  parlor:   { x0: 2,   x1: 14,  z0: -9.7, z1: -1,   floor: 'wood' },
  bath:     { x0: 2,   x1: 11,  z0: -16,  z1: -9.7, floor: 'tile' },
  study:    { x0: 2,   x1: 14,  z0: -26,  z1: -18,  floor: 'wood' },
  backhall: { x0: -7,  x1: 7,   z0: -29.5,z1: -26,  floor: 'wood' },
  nursery:  { x0: -5,  x1: 5,   z0: -37,  z1: -29.5,floor: 'wood' },
  stair:    { x0: 7,   x1: 13,  z0: 1,    z1: 6,    floor: 'concrete' },
};

// nav links: [roomA, roomB, [x,z] doorway point, blockedForEnemies?]
const LINKS = [
  ['foyer', 'hall', [0, 0.5]],
  ['foyer', 'stair', [7, 3.5], true],
  ['hall', 'dining', [-2, -5.25]],
  ['hall', 'parlor', [2, -5.25]],
  ['dining', 'kitchen', [-8, -9.7]],
  ['parlor', 'bath', [6, -9.7]],
  ['kitchen', 'master', [-8, -17]],
  ['hall', 'backhall', [0, -26]],
  ['master', 'backhall', [-4.5, -26]],
  ['study', 'backhall', [4.5, -26], true],
  ['backhall', 'nursery', [0, -29.5], true],
];

export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.colliders = [];       // {minX,maxX,minZ,maxZ, door?}
    this.doors = [];
    this.interactables = [];
    this.lights = [];
    this.glowLights = [];      // pickup/note/stair glows, culled by simple proximity
    this.hidingSpots = [];
    this.triggers = [];
    this.rooms = ROOMS;
    this.changed = false;

    // shared materials (kept few so static geometry merges into few draws)
    this.mats = {
      wall: MAT.makeWallMaterial({ repeat: [1, 1] }),
      floorWood: MAT.makeFloorMaterial({ repeat: [1, 1] }),
      floorTile: MAT.makeFloorMaterial({ repeat: [1, 1], color: 0x1c2226, wet: 0.8, seed: 207 }),
      concrete: MAT.makeConcreteMaterial({ repeat: [1, 1] }),
      ceil: MAT.makeCeilingMaterial({ repeat: [1, 1] }),
      wood: MAT.makeWoodMaterial({ repeat: [1, 1] }),
      metal: MAT.makeMetalMaterial({ repeat: [1, 1] }),
      fabric: MAT.makeFabricMaterial({ repeat: [1, 1] }),
    };

    this._accum = { wall: [], floorWood: [], floorTile: [], concrete: [], ceil: [] };

    this.playerStart = { pos: new THREE.Vector3(0, 1.7, 6), yaw: Math.PI };

    this._initBlood();
    this._buildShell();
    this._buildDoors();
    this._buildLights();
    this._buildProps();
    this._buildStairwell();
    this._finalizeStatic();
    this._buildNav();
  }

  // ---------------------------------------------------------------- geometry
  _bakeUV(geo, sx, sy) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
    return geo;
  }

  _addCollider(minX, maxX, minZ, maxZ, door) {
    this.colliders.push({ minX, maxX, minZ, maxZ, door: door || null });
  }

  // build a wall line between (ax,az) and (bx,bz), axis-aligned, with gaps.
  // gaps: [{ c, w, door }]  (c = world coord of gap center along the line)
  _wall(ax, az, bx, bz, gaps = []) {
    const isH = az === bz;
    const lo = isH ? Math.min(ax, bx) : Math.min(az, bz);
    const hi = isH ? Math.max(ax, bx) : Math.max(az, bz);
    const fixed = isH ? az : ax;
    const sorted = gaps.slice().sort((g1, g2) => g1.c - g2.c);

    let cursor = lo;
    const segs = [];
    for (const g of sorted) {
      const gs = g.c - g.w / 2, ge = g.c + g.w / 2;
      if (gs > cursor) segs.push([cursor, gs]);
      cursor = Math.max(cursor, ge);
      // header (lintel) above the opening so there is no void above doors
      this._wallBox(isH, fixed, g.c, g.w, DOOR_H, H, false);
      if (g.door) this._registerDoorSpec(g.door, isH, fixed, g.c, g.w);
    }
    if (cursor < hi) segs.push([cursor, hi]);

    for (const [s0, s1] of segs) {
      const c = (s0 + s1) / 2, len = s1 - s0;
      this._wallBox(isH, fixed, c, len, 0, H, true);
    }
  }

  // place one wall box. isH: along X. fixed: the constant coord. c: center along
  // line. len: length. y0..y1 vertical span. solid: add collider.
  _wallBox(isH, fixed, c, len, y0, y1, solid) {
    const h = y1 - y0;
    const w = isH ? len : WT;
    const d = isH ? WT : len;
    const geo = new THREE.BoxGeometry(w, h, d);
    this._bakeUV(geo, Math.max(w, d) / T_WALL, h / T_WALL);
    const cx = isH ? c : fixed;
    const cz = isH ? fixed : c;
    geo.translate(cx, (y0 + y1) / 2, cz);
    this._accum.wall.push(geo);
    if (solid) {
      const hw = w / 2, hd = d / 2;
      this._addCollider(cx - hw, cx + hw, cz - hd, cz + hd);
    }
  }

  _floor(rect, kind) {
    const w = rect.x1 - rect.x0, d = rect.z1 - rect.z0;
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    this._bakeUV(geo, w / T_FLOOR, d / T_FLOOR);
    geo.translate((rect.x0 + rect.x1) / 2, 0, (rect.z0 + rect.z1) / 2);
    const bucket = kind === 'tile' ? 'floorTile' : kind === 'concrete' ? 'concrete' : 'floorWood';
    this._accum[bucket].push(geo);
  }

  _ceiling(rect) {
    const w = rect.x1 - rect.x0, d = rect.z1 - rect.z0;
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(Math.PI / 2);
    this._bakeUV(geo, w / T_CEIL, d / T_CEIL);
    geo.translate((rect.x0 + rect.x1) / 2, H, (rect.z0 + rect.z1) / 2);
    this._accum.ceil.push(geo);
  }

  _buildShell() {
    for (const name in ROOMS) {
      const r = ROOMS[name];
      if (name === 'stair') continue; // stairwell handled separately
      this._floor(r, r.floor);
      this._ceiling(r);
    }

    // vertical walls (constant X)
    this._wall(-14, -26, -14, -1);                                   // west outer
    this._wall(-2, -26, -2, 0.5, [{ c: -5.25, w: 1.5, door: 'dining' }]);
    this._wall(2, -26, 2, 0.5, [{ c: -5.25, w: 1.5, door: 'parlor' }]);
    this._wall(-7, 0.5, -7, 8);                                      // foyer west
    this._wall(7, 0.5, 7, 8, [{ c: 3.5, w: 3.0, door: 'gate' }]);    // foyer east -> stair gate
    this._wall(14, -26, 14, -1);                                     // east outer
    this._wall(11, -16, 11, -9.7);                                   // bath east
    this._wall(-5, -37, -5, -29.5);                                  // nursery west
    this._wall(5, -37, 5, -29.5);                                    // nursery east
    this._wall(-7, -29.5, -7, -26);                                  // backhall west
    this._wall(7, -29.5, 7, -26);                                    // backhall east

    // horizontal walls (constant Z)
    this._wall(-7, 8, 7, 8);                                         // foyer south (front door, sealed)
    this._wall(-14, -1, -2, -1);                                     // dining south
    this._wall(2, -1, 14, -1);                                       // parlor south
    this._wall(-14, -9.7, -2, -9.7, [{ c: -8, w: 1.5, door: 'kitchen' }]);
    this._wall(2, -9.7, 11, -9.7, [{ c: 6, w: 1.5, door: 'bath' }]);
    this._wall(11, -9.7, 14, -9.7);                                  // parlor north, east of bath
    this._wall(2, -16, 11, -16);                                     // bath north
    this._wall(-14, -17, -2, -17, [{ c: -8, w: 1.5, door: 'masterK' }]);
    this._wall(2, -18, 14, -18);                                     // study south
    this._wall(-14, -26, 14, -26, [
      { c: -4.5, w: 1.5, door: 'masterB' },
      { c: 0, w: 1.8, door: 'archHB' },
      { c: 4.5, w: 1.5, door: 'study' },
    ]);                                                              // back hall south span
    this._wall(-7, -29.5, 7, -29.5, [{ c: 0, w: 2.0, door: 'nursery' }]);
    this._wall(-5, -37, 5, -37);                                     // nursery north
    this._wall(-7, 0.5, 7, 0.5, [{ c: 0, w: 1.8, door: 'archFH' }]); // foyer/hall divide
    // stair landing shell
    this._wall(7, 6, 13, 6);                                         // stair south
    this._wall(7, 1, 13, 1);                                         // stair north
    this._wall(13, 1, 13, 6);                                        // stair east
  }

  _finalizeStatic() {
    const mkMesh = (geos, mat, cast, receive) => {
      if (!geos.length) return;
      const merged = mergeGeometries(geos, false);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      this.group.add(mesh);
    };
    mkMesh(this._accum.wall, this.mats.wall, true, true);
    mkMesh(this._accum.floorWood, this.mats.floorWood, false, true);
    mkMesh(this._accum.floorTile, this.mats.floorTile, false, true);
    mkMesh(this._accum.concrete, this.mats.concrete, true, true);
    mkMesh(this._accum.ceil, this.mats.ceil, false, true);
    this._accum = null;
  }

  // ---------------------------------------------------------------- doors
  _registerDoorSpec(id, isH, fixed, c, w) {
    this._doorSpecs = this._doorSpecs || {};
    this._doorSpecs[id] = { id, isH, fixed, c, w };
  }

  _buildDoors() {
    const S = this._doorSpecs || {};
    const open = ['archHB', 'archFH'];               // open archways, no panel
    const locked = { study: 'studyKey', gate: 'cellarKey' };
    const sealed = ['nursery'];

    for (const id in S) {
      const spec = S[id];
      if (open.includes(id)) continue;
      const isGate = id === 'gate';
      const isSealed = sealed.includes(id);
      const mat = isGate ? this.mats.metal : this.mats.wood;
      const door = this._makeDoor(spec, mat, isGate);
      door.locked = !!locked[id] || isSealed;
      door.lockedBy = locked[id] || null;
      door.sealed = isSealed;
      door.isGate = isGate;
      door.closed = true;
      this.doors.push(door);

      // interactable
      const range = isGate ? 2.6 : 1.9;
      this.interactables.push({
        object: door.pivot,
        type: isGate ? 'gate' : 'door',
        pos: new THREE.Vector3(spec.isH ? spec.c : spec.fixed, 1.2, spec.isH ? spec.fixed : spec.c),
        range,
        door,
        id,
      });
    }
  }

  _makeDoor(spec, mat, isGate) {
    const { isH, fixed, c, w } = spec;
    const hw = w / 2;
    const pivot = new THREE.Object3D();
    // base orientation so the panel's local +X runs along the opening axis.
    // horizontal wall: opening along X -> baseRot 0. vertical wall: opening
    // along Z -> baseRot -90deg so local +X maps to world +Z.
    const baseRot = isH ? 0 : -Math.PI / 2;
    // hinge at one edge of the opening
    if (isH) pivot.position.set(c - hw, DOOR_H / 2, fixed);
    else pivot.position.set(fixed, DOOR_H / 2, c - hw);
    pivot.rotation.y = baseRot;

    let panel;
    if (isGate) {
      panel = new THREE.Group();
      const barMat = mat;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w, DOOR_H, 0.05), barMat); panel.add(frame);
      for (let i = 0; i <= 6; i++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, DOOR_H, 6), barMat);
        bar.position.set(-hw + (i / 6) * w, 0, 0); bar.castShadow = true; panel.add(bar);
      }
      for (let j = 0; j < 3; j++) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.05), barMat);
        cross.position.set(0, -DOOR_H / 2 + 0.2 + j * (DOOR_H - 0.4) / 2, 0); panel.add(cross);
      }
    } else {
      panel = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, DOOR_H, 0.07), mat);
      panel.castShadow = true; panel.receiveShadow = true;
    }
    // offset the panel by half its width along the opening so, when closed
    // (angle 0), it is centered over the gap and fully covers it
    panel.position.set(hw, 0, 0);
    pivot.add(panel);
    this.group.add(pivot);

    // collider across the opening (removed when open)
    const obj = { pivot, panel, isH, fixed, c, w, angle: 0, target: 0, baseRot };
    const half = w / 2;
    let col;
    if (isH) col = { minX: c - half, maxX: c + half, minZ: fixed - 0.18, maxZ: fixed + 0.18 };
    else col = { minX: fixed - 0.18, maxX: fixed + 0.18, minZ: c - half, maxZ: c + half };
    col.door = obj;
    obj.collider = col;
    this.colliders.push(col);
    return obj;
  }

  toggleDoor(door) {
    if (door.locked || door.sealed) return false;
    door.closed = !door.closed;
    door.target = door.closed ? 0 : -Math.PI * 0.62;
    return true;
  }

  openDoor(door) {
    if (door.locked || door.sealed || !door.closed) return;
    door.closed = false; door.target = -Math.PI * 0.62;
  }

  unlock(id) {
    const it = this.interactables.find(i => i.id === id);
    if (!it) return;
    const door = it.door;
    door.locked = false; door.sealed = false;
    door.closed = false; door.target = id === 'gate' ? -Math.PI * 0.7 : -Math.PI * 0.62;
  }

  // ---------------------------------------------------------------- lights
  _light(room, x, z, y, color, intensity, range, cfg) {
    const L = new THREE.PointLight(color, intensity, range, 2);
    L.position.set(x, y, z);
    this.group.add(L);
    const entry = { light: L, base: intensity, color, cfg: cfg || { type: 'steady' }, room, pos: new THREE.Vector3(x, y, z), on: true };
    this.lights.push(entry);
    return entry;
  }

  _fixtureMesh(x, z, y, color, intensity, size = 0.5) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, 0.1, size * 0.5), MAT.makeEmissiveMaterial(color, intensity));
    m.position.set(x, y, z);
    this.group.add(m);
    return m;
  }

  _buildLights() {
    const P = MAT.PALETTE;
    // foyer: dying amber chandelier
    this._fixtureMesh(0, 4, H - 0.25, P.amberGlow, 1.6, 0.7);
    this.foyerLight = this._light('foyer', 0, 4, H - 0.4, 0xc1851f, 5, 9, { type: 'dying', period: 5.5 });
    // hall: failing sconces down the long corridor
    this._light('hall', 1.6, -4, 2.4, 0xb98a3a, 3.2, 6, { type: 'fluorescent' });
    this._light('hall', -1.6, -13, 2.4, 0x9a7a3a, 3.0, 6, { type: 'dying', period: 4 });
    this._light('hall', 1.6, -22, 2.4, 0x88963a, 2.6, 6, { type: 'fluorescent' });
    // dining: candle chandelier
    this._fixtureMesh(-8, -5, H - 0.3, P.amber, 1.2, 0.5);
    this._light('dining', -8, -5, H - 0.5, 0xc78a30, 3.4, 7, { type: 'candle' });
    // kitchen: bare swinging bulb
    this._light('kitchen', -8, -13, 2.6, 0xb0a070, 3.0, 6.5, { type: 'dying', period: 3.2 });
    // bath: the signature failing fluorescent green
    this.bathFixture = this._fixtureMesh(6, -13, H - 0.18, P.sickGreen, 2.4, 0.9);
    this.bathLight = this._light('bath', 6, -12.5, H - 0.35, 0x7ea33f, 5.5, 8, { type: 'fluorescent', sick: true });
    // parlor: dim lamp
    this._light('parlor', 9, -4, 1.1, 0xb87a30, 2.6, 6, { type: 'flicker', amt: 0.12 });
    // master: bedside lamp
    this._light('master', -11, -23, 0.9, 0xb07a3a, 2.4, 6, { type: 'dying', period: 6 });
    // backhall: weak bulb
    this._light('backhall', 0, -27.5, 2.6, 0x8f8a5a, 2.4, 6, { type: 'fluorescent' });
    // study lamp (lit once entered; bright amber, reward room)
    this.studyLight = this._light('study', 11, -22, 1.0, 0xc88a32, 0, 7, { type: 'steady' });
    this._fixtureMesh(11, -22, 1.05, P.amberGlow, 0.0, 0.3);
    // nursery nightlight (very faint, sick)
    this.nurseryLight = this._light('nursery', 0, -33, 0.5, 0x6a8a6a, 0, 5, { type: 'steady' });
  }

  // ---------------------------------------------------------------- props
  _box(w, h, d, mat, x, y, z, collide = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    this.group.add(m);
    if (collide) this._addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
    return m;
  }

  _table(x, z, w, d, mat) {
    const top = this._box(w, 0.1, d, mat, x, 0.95, z, true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 0.1), mat);
      leg.position.set(x + sx * (w / 2 - 0.12), 0.47, z + sz * (d / 2 - 0.12));
      this.group.add(leg);   // legs: no shadow (table top still casts)
    }
    return top;
  }

  _chair(x, z, rot = 0, mat) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), mat); seat.position.y = 0.5;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.08), mat); back.position.set(0, 0.8, -0.21);
    g.add(seat, back);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.07), mat);
      leg.position.set(sx * 0.2, 0.25, sz * 0.2); g.add(leg);   // small clutter: no shadow
    }
    this.group.add(g);
    this._addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
    return g;
  }

  _wardrobe(x, z, rot, mat) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.7), mat); body.position.y = 1.2; body.castShadow = true; body.receiveShadow = true;
    g.add(body);
    // doors as a slightly inset panel
    const doors = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.2, 0.04), mat); doors.position.set(0, 1.2, 0.36); g.add(doors);
    this.group.add(g);
    const c = Math.cos(rot), s = Math.sin(rot);
    const hw = Math.abs(c) * 0.7 + Math.abs(s) * 0.35;
    const hd = Math.abs(s) * 0.7 + Math.abs(c) * 0.35;
    this._addCollider(x - hw, x + hw, z - hd, z + hd);
    return g;
  }

  _bed(x, z, rot, mat, fabricMat) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 2.4), mat); frame.position.y = 0.35; frame.castShadow = true; g.add(frame);
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 2.3), fabricMat); mattress.position.y = 0.62; mattress.castShadow = true; g.add(mattress);
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 0.12), mat); head.position.set(0, 0.9, -1.18); head.castShadow = true; g.add(head);
    // four posts (four-poster, hide under it)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), mat);
      post.position.set(sx * 0.92, 1.1, sz * 1.1); post.castShadow = true; g.add(post);
    }
    this.group.add(g);
    // collider around the frame, but leave an under-bed hiding gap (handled by hidingSpots)
    const c = Math.cos(rot), s = Math.sin(rot);
    const hw = Math.abs(c) * 1.0 + Math.abs(s) * 1.2;
    const hd = Math.abs(s) * 1.0 + Math.abs(c) * 1.2;
    this._addCollider(x - hw, x + hw, z - hd, z + hd);
    return g;
  }

  _shelf(x, z, rot, mat) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.4), mat); body.position.y = 1.2; body.castShadow = true; g.add(body);
    for (let i = 1; i <= 4; i++) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.36), mat); sh.position.set(0, i * 0.5, 0.02); g.add(sh);
    }
    this.group.add(g);
    const c = Math.cos(rot), s = Math.sin(rot);
    this._addCollider(x - (Math.abs(c) * 0.8 + Math.abs(s) * 0.2), x + (Math.abs(c) * 0.8 + Math.abs(s) * 0.2), z - (Math.abs(s) * 0.8 + Math.abs(c) * 0.2), z + (Math.abs(s) * 0.8 + Math.abs(c) * 0.2));
    return g;
  }

  // a flat decal (blood smear / claw marks / water stain) on a wall or floor
  _decal(type, x, y, z, rotY, size, seed) {
    const tex = MAT.makeStainTexture({ type, seed: seed || 1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.92 }));
    m.position.set(x, y, z); m.rotation.y = rotY;
    this.group.add(m);
    return m;
  }
  // pooled blood spatter: pre-make a few textures and reuse them so shooting
  // an enemy many times does not generate a texture per hit. Capped count.
  _initBlood() {
    this._bloodTex = [];
    for (let i = 0; i < 4; i++) this._bloodTex.push(MAT.makeStainTexture({ type: 'blood', seed: 300 + i * 7 }));
    this._spatters = [];
  }

  bloodSpatter(x, z, size = 0.7) {
    if (!this._bloodTex) return;
    const tex = this._bloodTex[(Math.random() * this._bloodTex.length) | 0];
    // wet, light-catching blood: a low-roughness standard material so the
    // flashlight glints off it (reads as fresh, glistening gore) plus a faint
    // red emissive so it stays visible even in near-dark
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, color: 0xe85038, emissive: 0xd20f04, emissiveIntensity: 2.1, roughness: 0.18, metalness: 0.0, transparent: true, depthWrite: false, opacity: 0.96 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * Math.PI * 2;
    m.position.set(x + (Math.random() - 0.5) * 0.6, 0.04 + Math.random() * 0.02, z + (Math.random() - 0.5) * 0.6);
    this.group.add(m);
    this._spatters.push(m);
    if (this._spatters.length > 60) { const old = this._spatters.shift(); this.group.remove(old); old.geometry.dispose(); }
  }

  _floorDecal(type, x, z, size, seed) {
    const tex = MAT.makeStainTexture({ type, seed: seed || 1 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85 }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z);
    this.group.add(m);
    return m;
  }

  _pickup(item, x, z, y, opts = {}) {
    const colorMap = { battery: 0xb8a23a, ammo: 0xb0a080, shells: 0xb05030, pills: 0xc0c0b0, studyKey: 0xc8a030, cellarKey: 0x9aa0a8, shotgun: 0x4a3a2a, pistol: 0x7a8090 };
    const g = new THREE.Group(); g.position.set(x, y != null ? y : 0.95, z);
    let mesh;
    if (item === 'shotgun') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.12), this.mats.wood);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8), this.mats.metal);
      barrel.rotation.z = Math.PI / 2; barrel.position.x = 0.2; g.add(barrel);
    } else if (item === 'pistol') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.1), this.mats.metal);       // slide
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.17, 0.1), this.mats.metal);
      grip.position.set(-0.11, -0.13, 0); grip.rotation.z = 0.2; g.add(grip);
    } else if (item.endsWith('Key')) {
      mesh = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12), this.mats.metal);
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.02), this.mats.metal); teeth.position.x = 0.13; g.add(teeth);
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), MAT.makeEmissiveMaterial(colorMap[item] || 0x808080, 0.5));
    }
    mesh.castShadow = true; g.add(mesh);
    // faint glow so pickups are findable in the dark without a HUD marker
    const glow = new THREE.PointLight(colorMap[item] || 0x9a8a4a, 0.5, 1.8, 2);
    glow.position.y = 0.1; glow.visible = false; g.add(glow);
    this.glowLights.push({ light: glow, pos: g.position });
    this.group.add(g);
    const it = {
      object: g, type: 'pickup', item, amount: opts.amount || 1,
      pos: g.position.clone(), range: 1.7, spin: true, glow,
    };
    this.interactables.push(it);
    return it;
  }

  _note(noteId, x, z, y, rotY = 0) {
    const ny = y != null ? y : 0.95;
    const g = new THREE.Group(); g.position.set(x, ny, z); g.rotation.y = rotY;
    // a small weathered stand so the page rests on a surface instead of floating
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.44, ny, 0.44), this.mats.wood);
    stand.position.y = -ny / 2; stand.receiveShadow = true; g.add(stand);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), new THREE.MeshStandardMaterial({ color: 0x9a9176, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x231d10, emissiveIntensity: 0.45 }));
    paper.rotation.x = -Math.PI / 2; paper.position.y = 0.012; paper.castShadow = false; g.add(paper);
    const glow = new THREE.PointLight(0xb6ad8a, 0.4, 1.5, 2); glow.position.y = 0.25; glow.visible = false; g.add(glow);
    this.glowLights.push({ light: glow, pos: g.position });
    this.group.add(g);
    this._addCollider(x - 0.24, x + 0.24, z - 0.24, z + 0.24);
    this.interactables.push({ object: g, type: 'note', noteId, pos: g.position.clone(), range: 1.8, glow });
  }

  _hidingSpot(type, x, z, enterX, enterZ, viewYaw) {
    this.hidingSpots.push({
      type, pos: new THREE.Vector3(x, type === 'bed' ? 0.35 : 1.0, z),
      enter: new THREE.Vector3(enterX, type === 'bed' ? 0.35 : 1.5, enterZ),
      yaw: viewYaw,
    });
  }

  _buildProps() {
    const M = this.mats;
    const woodDark = M.wood;

    // ---- FOYER: console table, coat rack, the chained front doors, intro note
    this._table(-5, 6.6, 1.6, 0.6, woodDark);
    this._pickup('battery', -5, 6.6, 1.0, { amount: 1 });
    this._note('intro', 4.6, 6.6, 0.95, -0.3);
    // chained double doors on the south wall (blocked exit)
    const fd = this._box(2.4, 2.6, 0.16, woodDark, 0, 1.3, 7.85, false);
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.04, 6, 16), M.metal); chain.position.set(0, 1.4, 7.7); chain.rotation.x = Math.PI / 2; this.group.add(chain);
    this._decal('scratch', 1.0, 1.6, 7.74, Math.PI, 1.2, 5);

    // ---- DINING: long rotted table, chairs, place settings, note, ammo
    this._table(-8, -5, 3.4, 1.2, woodDark);
    for (let i = -1; i <= 1; i++) { this._chair(-8 + i * 1.1, -3.6, 0, woodDark); this._chair(-8 + i * 1.1, -6.4, Math.PI, woodDark); }
    // rotted plates (small dark discs)
    for (let i = -1; i <= 1; i++) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12), M.fabric); plate.position.set(-8 + i * 1.1, 1.02, -4.2); this.group.add(plate);
    }
    this._note('dining', -12.5, -8.5, 0.95, 0.4);
    this._pickup('ammo', -12.6, -2.2, 0.95, { amount: 6 });
    this._pickup('pistol', -8, -4.4, 1.06);   // the first weapon: found on the dining table
    this._floorDecal('water', -10, -7, 2.4, 7);

    // ---- KITCHEN: counters, sink, hanging body, claw-marked pantry, fire axe
    this._box(3.0, 0.95, 0.7, woodDark, -12.4, 0.48, -13, true); // counter west
    this._box(0.7, 0.95, 3.0, woodDark, -3.0, 0.48, -13.5, true); // counter east
    this._floorDecal('water', -8, -13, 3.0, 11);
    this._floorDecal('blood', -6, -15, 1.6, 13);
    this._decal('scratch', -3.4, 1.4, -16.7, 0, 1.4, 9); // pantry claw marks
    this._note('kitchen', -12.4, -11, 0.97, 0.2);
    // a slumped body (clue + ammo source). Stored so applyChange() can hide it
    // on the backtrack (it dragged itself away, leaving the smear).
    this._kitchenBody = this._slumpedBody(-6.5, -15.4, 0.6);
    this._pickup('ammo', -6.5, -15.0, 0.35, { amount: 6 });
    // fire axe embedded in the wall (melee unlock; pickup enabled after kitchen cleared)
    this.axePickup = this._pickup('axe', -13.6, -14, 1.4, { amount: 1 });
    this.axePickup.locked = true; // becomes available after clearing kitchen shamblers
    this.axePickup.range = 1.9;

    // ---- PARLOR: sheeted sofa/chairs, fireplace, wardrobe (screamer), pills
    this._box(2.2, 0.8, 0.9, M.fabric, 10, 0.4, -3, true); // sofa
    this._box(0.9, 0.8, 0.9, M.fabric, 4.5, 0.4, -7.5, true); // armchair
    this._box(1.6, 1.4, 0.5, woodDark, 13.2, 0.7, -6, false); // fireplace mantel
    this.parlorWardrobe = this._wardrobe(12.6, -8.4, -Math.PI / 2, woodDark);
    this._note('parlor', 4.4, -2.2, 0.95, 0.5);
    this._pickup('pills', 4.5, -7.5, 0.85, { amount: 1 });

    // ---- BATH: tub with dark stain, cracked sink/mirror, battery, note
    this._box(1.8, 0.6, 0.8, M.fabric, 9.5, 0.3, -14.5, true); // tub
    this._floorDecal('blood', 9.5, -14.5, 1.4, 21);
    this._box(0.6, 0.5, 0.4, woodDark, 3.0, 0.95, -10.5, true); // sink cabinet
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.8), new THREE.MeshStandardMaterial({ color: 0x10161a, metalness: 0.6, roughness: 0.3, emissive: 0x0a1410, emissiveIntensity: 0.2 }));
    mirror.position.set(2.1, 1.6, -10.5); mirror.rotation.y = Math.PI / 2; this.group.add(mirror);
    this._note('bath', 6, -15.4, 0.5, 0);
    this._pickup('battery', 3.2, -15.5, 0.95, { amount: 1 });

    // ---- MASTER BED: four-poster (hide under), wardrobe (hide), dresser w/ key
    this._bed(-11, -22.5, 0, woodDark, M.fabric);
    this._hidingSpot('bed', -11, -22.5, -11, -21.0, 0);
    this.masterWardrobe = this._wardrobe(-3.4, -24, Math.PI / 2, woodDark);
    this._hidingSpot('wardrobe', -3.7, -24, -4.4, -24, Math.PI / 2);
    this._box(1.2, 0.9, 0.5, woodDark, -13.3, 0.45, -19, true); // dresser
    this._pickup('studyKey', -13.3, -19, 1.0, { amount: 1 });
    this._note('master', -11, -25.3, 0.95, 0.2);
    this._pickup('pills', -7, -19, 0.95, { amount: 1 });
    this._floorDecal('blood', -9, -20, 1.8, 33);

    // ---- STUDY (locked): desk, shelves, shotgun + shells, cellar key, hook note
    this._table(11, -22, 1.8, 0.9, woodDark);
    this._shelf(13.4, -24, -Math.PI / 2, woodDark);
    this._shelf(13.4, -20, -Math.PI / 2, woodDark);
    this.shotgunPickup = this._pickup('shotgun', 11, -22, 1.05, { amount: 1 });
    this._pickup('shells', 11.7, -22.2, 1.05, { amount: 6 });
    this._pickup('cellarKey', 10.3, -21.8, 1.05, { amount: 1 });
    this._note('study', 11, -23.4, 1.0, 0);

    // ---- BACK HALL: portrait, ammo
    this._note('backhall', 5.4, -27.6, 0.95, 0.4);
    this._pickup('ammo', -6, -27.5, 0.95, { amount: 6 });

    // ---- NURSERY: crib, small toys, boarded; sealed door gets boards + chair
    this._box(1.2, 0.8, 0.7, woodDark, 0, 0.4, -34, true); // crib
    this._box(0.5, 0.5, 0.5, woodDark, -3, 0.25, -31, true); // toy chest
    // the nursery is sealed and unenterable, so the note sits on the back-hall
    // side beside the boarded door (matching its title) where it is reachable
    this._note('nursery', 2.4, -28.4, 0.95, -0.4);
    this._floorDecal('scratch', 0, -32, 2.0, 41);
    // boards over the sealed nursery door (visual) + a chair shoved against it
    const ns = this._doorSpecs && this._doorSpecs.nursery;
    if (ns) {
      for (let i = 0; i < 3; i++) {
        const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 0.06), woodDark);
        board.position.set(0, 1.0 + i * 0.5, -29.4); board.rotation.z = (i - 1) * 0.05; this.group.add(board);
      }
      this._chair(0, -28.8, 0, woodDark);
    }

    // hall dressing: side tables, grandfather clock, portraits with scratched faces
    this._box(0.6, 0.9, 0.4, woodDark, -1.6, 0.45, -2, true);
    this._box(0.6, 0.9, 0.4, woodDark, 1.6, 0.45, -18, true);
    const clock = this._box(0.7, 2.4, 0.4, woodDark, -1.65, 1.2, -10, true);
    for (const pz of [-7, -16, -23]) {
      const por = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.0), new THREE.MeshStandardMaterial({ color: 0x1a1712, roughness: 0.9 }));
      por.position.set(-1.85, 1.7, pz); por.rotation.y = Math.PI / 2; this.group.add(por);
      this._decal('scratch', -1.83, 1.7, pz, Math.PI / 2, 0.6, 50 + pz);
    }
  }

  _slumpedBody(x, z, rot) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
    const flesh = MAT.makeFleshMaterial({});
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), flesh); torso.rotation.z = Math.PI / 2; torso.position.set(0, 0.25, 0); g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), flesh); head.position.set(0.5, 0.28, 0); g.add(head);
    this.group.add(g);
    return g;
  }

  // ---------------------------------------------------------------- stairwell
  _buildStairwell() {
    const r = ROOMS.stair;
    // landing floor (concrete) with a descending opening
    const landing = new THREE.PlaneGeometry(r.x1 - r.x0, 2.0);
    landing.rotateX(-Math.PI / 2);
    this._bakeUV(landing, (r.x1 - r.x0) / T_FLOOR, 2.0 / T_FLOOR);
    landing.translate((r.x0 + r.x1) / 2, 0, r.z0 + 1.0);
    this._accum.concrete.push(landing);
    this._ceiling(r);

    // descending steps going down into the dark (south part of the landing)
    const steps = new THREE.Group();
    const stepMat = this.mats.concrete;
    const nSteps = 9;
    for (let i = 0; i < nSteps; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0 - 0.4, 0.2, 0.5), stepMat);
      s.position.set((r.x0 + r.x1) / 2, -0.1 - i * 0.45, r.z0 + 2.2 + i * 0.5);
      s.receiveShadow = true; s.castShadow = true; steps.add(s);
    }
    this.group.add(steps);
    // a sick red glow rising from below
    const glow = new THREE.PointLight(0x9a1f18, 4, 9, 2); glow.position.set((r.x0 + r.x1) / 2, -2.5, r.z1 - 0.5); glow.visible = false; this.group.add(glow);
    this.glowLights.push({ light: glow, pos: glow.position });
    const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0 - 0.4, 2), MAT.makeEmissiveMaterial(0x8f1a14, 1.8));
    glowMesh.rotation.x = -Math.PI / 2; glowMesh.position.set((r.x0 + r.x1) / 2, -4.2, r.z1 - 0.4); this.group.add(glowMesh);

    // win trigger at the bottom of the stairs
    this.triggers.push({
      aabb: { minX: r.x0 + 0.5, maxX: r.x1 - 0.5, minZ: r.z0 + 4, maxZ: r.z1 }, yMax: -1.0, once: true, fired: false, kind: 'descend',
    });
    this.stairTopZ = r.z0 + 2.0; // where the floor ends and steps begin
  }

  // ---------------------------------------------------------------- collision
  collide(x, z, r, opts = {}) {
    const forEnemy = !!opts.forEnemy;
    let px = x, pz = z;
    for (let iter = 0; iter < 3; iter++) {
      for (const c of this.colliders) {
        const door = c.door;
        if (door) {
          if (!door.closed) continue;                  // open door does not block
          if (forEnemy && !door.locked && !door.sealed) continue; // enemies pass unlocked doors
        }
        const cx = Math.max(c.minX, Math.min(px, c.maxX));
        const cz = Math.max(c.minZ, Math.min(pz, c.maxZ));
        const dx = px - cx, dz = pz - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            px = cx + (dx / d) * r; pz = cz + (dz / d) * r;
          } else {
            // center inside the box: push out along least penetration axis
            const toL = px - c.minX, toR = c.maxX - px, toD = pz - c.minZ, toU = c.maxZ - pz;
            const m = Math.min(toL, toR, toD, toU);
            if (m === toL) px = c.minX - r; else if (m === toR) px = c.maxX + r;
            else if (m === toD) pz = c.minZ - r; else pz = c.maxZ + r;
          }
        }
      }
    }
    return { x: px, z: pz };
  }

  lineBlocked(a, b) {
    // sample the segment against wall colliders (ignore doors/furniture for LOS)
    const steps = Math.max(2, Math.ceil(a.distanceTo(b) / 0.6));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      for (const c of this.colliders) {
        if (c.door) continue;
        if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05) return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- rooms / nav
  roomAt(x, z) {
    for (const name in ROOMS) {
      const r = ROOMS[name];
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return name;
    }
    return null;
  }

  randomPoint(name) {
    const r = ROOMS[name] || ROOMS.hall;
    return new THREE.Vector3(
      r.x0 + 1 + Math.random() * (r.x1 - r.x0 - 2),
      0,
      r.z0 + 1 + Math.random() * (r.z1 - r.z0 - 2),
    );
  }

  roomCenter(name) {
    const r = ROOMS[name];
    return new THREE.Vector3((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
  }

  _buildNav() {
    this.graph = {};
    this.linkPoint = {};
    for (const name in ROOMS) this.graph[name] = [];
    for (const [a, b, p, blocked] of LINKS) {
      if (blocked) continue;
      this.graph[a].push(b); this.graph[b].push(a);
      this.linkPoint[a + '|' + b] = new THREE.Vector3(p[0], 0, p[1]);
      this.linkPoint[b + '|' + a] = new THREE.Vector3(p[0], 0, p[1]);
    }
  }

  // BFS for the next room on the path; return the doorway point to steer to.
  nextWaypoint(from, to) {
    const fr = this.roomAt(from.x, from.z) || this._nearestRoom(from);
    const tr = this.roomAt(to.x, to.z) || this._nearestRoom(to);
    if (fr === tr) return to.clone();
    // BFS (head pointer instead of Array.shift to stay linear)
    const prev = { [fr]: null }; const q = [fr]; let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      if (cur === tr) break;
      for (const nb of this.graph[cur]) if (!(nb in prev)) { prev[nb] = cur; q.push(nb); }
    }
    if (!(tr in prev)) return to.clone();
    // walk back from tr to find the first step out of fr
    let step = tr, parent = prev[tr];
    while (parent && parent !== fr) { step = parent; parent = prev[parent]; }
    const pt = this.linkPoint[fr + '|' + step];
    return pt ? pt.clone() : to.clone();
  }

  _nearestRoom(v) {
    let best = 'hall', bd = Infinity;
    for (const name in ROOMS) {
      const c = this.roomCenter(name);
      const d = c.distanceToSquared(v);
      if (d < bd) { bd = d; best = name; }
    }
    return best;
  }

  // ---------------------------------------------------------------- changed space
  applyChange() {
    if (this.changed) return;
    this.changed = true;
    // a door that was open is now closed, one closed now creaks open
    const dining = this.doors.find(d => this.interactables.find(i => i.door === d && i.id === 'dining'));
    if (dining) { dining.closed = false; dining.target = -Math.PI * 0.62; }
    // the kitchen body is gone, replaced by a long drag smear
    if (this._kitchenBody) this._kitchenBody.visible = false;
    this._floorDecal('blood', -8.5, -13.5, 3.2, 99);
    // a fresh smear appears on the hall wall
    this._decal('blood', -1.83, 1.5, -14, Math.PI / 2, 1.6, 77);
    // kill several lights for the run back
    for (const e of this.lights) {
      if (['hall', 'dining', 'kitchen', 'foyer'].includes(e.room) && Math.random() < 0.6) { e.on = false; e.light.intensity = 0; }
    }
    // nursery nightlight wakes faintly
    if (this.nurseryLight) { this.nurseryLight.base = 1.2; this.nurseryLight.cfg = { type: 'flicker', amt: 0.4 }; }
  }

  enterStudy() {
    if (this.studyLight) this.studyLight.base = 4.5;
  }

  // ---------------------------------------------------------------- update
  update(dt, ctx = {}) {
    const t = ctx.time || 0;
    const cam = ctx.cameraPos;

    // door animations
    for (const d of this.doors) {
      if (Math.abs(d.angle - d.target) > 0.001) {
        d.angle += (d.target - d.angle) * Math.min(1, dt * 6);
        d.pivot.rotation.y = d.baseRot + d.angle;
      }
    }
    // auto-open unlocked doors when an enemy is close (doors opening on their own)
    if (ctx.enemyPositions) {
      for (const d of this.doors) {
        if (d.locked || d.sealed || !d.closed) continue;
        const dx = (d.isH ? d.c : d.fixed), dz = (d.isH ? d.fixed : d.c);
        for (const ep of ctx.enemyPositions) {
          if ((ep.x - dx) ** 2 + (ep.z - dz) ** 2 < 2.2 * 2.2) { this.openDoor(d); break; }
        }
      }
    }

    // light flicker
    for (const e of this.lights) {
      if (!e.on) { e.light.intensity = 0; continue; }
      const cfg = e.cfg; let f = 1;
      if (cfg.type === 'fluorescent') {
        const buzz = Math.sin(t * 44 + e.pos.x) * 0.5 + 0.5;
        f = 0.55 + buzz * 0.45;
        if (Math.sin(t * 2.1 + e.pos.z) > 0.96) f *= 0.12;
        if (Math.random() < 0.01) f = 0.05;
      } else if (cfg.type === 'dying') {
        const p = cfg.period || 5;
        const ph = (t % p) / p;
        f = ph > 0.85 ? 0.1 + Math.random() * 0.3 : 0.8 + Math.sin(t * 7) * 0.1;
        if (Math.random() < 0.006) f = 0.0;
      } else if (cfg.type === 'candle') {
        f = 0.75 + Math.sin(t * 9 + e.pos.x) * 0.12 + (Math.random() - 0.5) * 0.12;
      } else if (cfg.type === 'flicker') {
        f = 1 - Math.random() * (cfg.amt || 0.1);
      }
      e.light.intensity = e.base * f;
      if (e === this.bathLight && this.bathFixture) this.bathFixture.material.emissiveIntensity = 2.4 * f;
    }

    // distance cull point lights to keep the draw cheap. Throttled (every few
    // frames) and allocation-free: forward rendering loops every visible light
    // per fragment, so capping the active set is the main integrated-GPU win.
    this._cullTick = (this._cullTick || 0) + 1;
    if (cam && this._cullTick % 4 === 0) {
      for (const e of this.lights) e._d = e.on ? e.pos.distanceToSquared(cam) : Infinity;
      this.lights.sort(byDist);
      for (let i = 0; i < this.lights.length; i++) this.lights[i].light.visible = this.lights[i].on && i < MAX_ACTIVE_LIGHTS;
      for (const g of this.glowLights) g.light.visible = g.pos.distanceToSquared(cam) < GLOW_RANGE2;
    }

    // spin pickups for visibility
    for (const it of this.interactables) {
      if (it.spin && it.object.visible) it.object.rotation.y += dt * 1.4;
    }
  }
}
