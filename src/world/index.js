// world/index.js - the one floor of the Wahmir house. Composes the floor plan
// (layout.js) with the shell, doors, lights, dressing, stairwell and
// collision modules into the World the rest of the game talks to.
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
//   .randomPoint(roomName)         -> THREE.Vector3 on a free spot of a room's floor
//   .spawnPoint(room, radius, opts) -> {x, z} free for that radius, or null in a
//                                     full room; opts.minDistFrom {x, z, d}
//   .pathDistance(ax, az, bx, bz, radius) -> meters to walk, or Infinity
//   .nav, .rebuildNav()            -> the NavGrid, and a rebake for new furniture
//   .nextWaypoint(fromV3, toV3)    -> THREE.Vector3 to steer toward (nav graph)
//   .los(ax, az, bx, bz, opts)     -> true if a can see b (walls, closed doors block)
//   .firstHit(ax, az, bx, bz)      -> t of the first wall or closed door, or Infinity
//   .lineBlocked(aV3, bV3)         -> the opposite of los, for two vectors
//   .unlock(id)                    -> open + unlock a door by id
//   .toggleDoor(door)              -> E on a door: open or shut it (a locked one rattles)
//   .windows                       -> every window opening, for moonlight (see shell.js)
//   .floorY(x, z)                  -> height of the floor: 0, or lower on the cellar stair
//   .exterior                      -> the night outside (exterior.js): .flash() for lightning
//   .applyChange()                 -> mutate the floor for the backtrack
//   .update(dt, ctx)               -> flicker, door anims, light culling

import * as THREE from 'three';
import * as MAT from '../materials.js';
import { ROOMS, PLAYER_START, doorSpecs } from './layout.js';
import * as shell from './shell.js';
import * as doors from './doors.js';
import * as lights from './lights.js';
import * as dressing from './dressing.js';   // DRESS
import * as gore from './gore.js';           // DRESS
import * as stairwell from './stairwell.js';
import * as nav from './collide.js';

const POOL_TIME = 4.5, POOL_FROM = 0.15;   // seconds a pool of blood takes to spread, and the part of it there is at first

export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.colliders = [];       // {minX,maxX,minZ,maxZ, door?, h?}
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
      floorTile: MAT.makeTileMaterial({ repeat: [1, 1] }),
      concrete: MAT.makeConcreteMaterial({ repeat: [1, 1] }),
      ceil: MAT.makeCeilingMaterial({ repeat: [1, 1] }),
      wood: MAT.makeWoodMaterial({ repeat: [1, 1] }),
      metal: MAT.makeMetalMaterial({ repeat: [1, 1] }),
      fabric: MAT.makeFabricMaterial({ repeat: [1, 1] }),
    };

    this._doorSpecs = doorSpecs();

    const s = PLAYER_START;
    this.playerStart = { pos: new THREE.Vector3(s.pos.x, s.pos.y, s.pos.z), yaw: s.yaw };

    gore.initBlood(this);                 // DRESS
    this._spreading = new Map();          // the pools still growing
    shell.buildShell(this);
    doors.buildDoors(this);
    stairwell.buildStairwell(this);       // before the lights and the furniture, which read its walls and its red glow
    lights.buildLights(this);
    dressing.buildDressing(this);         // DRESS: furniture colliders, pickups, notes, hiding spots
    shell.finalizeStatic(this);
    nav.buildNav(this);
    this.rebuildNav();
  }

  _addCollider(minX, maxX, minZ, maxZ, door) {
    this.colliders.push({ minX, maxX, minZ, maxZ, door: door || null });
  }

  // ---------------------------------------------------------------- doors
  toggleDoor(door) { return doors.toggleDoor(door); }
  openDoor(door) { doors.openDoor(door); }
  closeDoor(door) { doors.closeDoor(door); }
  unlock(id) { doors.unlock(this, id); }

  // ---------------------------------------------------------------- gore
  bloodSpatter(x, z, size) { gore.bloodSpatter(this, x, z, size); }
  _floorDecal(type, x, z, size, seed) {
    for (const m of gore.bloodPool(this, x, z, size, seed)) {
      this._spreading.set(m, { t: 0, x: m.scale.x, z: m.scale.z, fromX: x, toX: m.position.x });
      this._spread(m, 0);
    }
  }
  // a pool runs out of a body: from a hand's breadth to all of it, as the body falls and lies
  _spread(m, dt) {
    const s = this._spreading.get(m), k = Math.min(1, (s.t += dt) / POOL_TIME), w = POOL_FROM + (1 - POOL_FROM) * (1 - (1 - k) ** 2);
    m.scale.set(s.x * w, 1, s.z * w);
    m.position.x = gore.poolX(s.fromX, s.toX, s.x * w);
    if (k === 1 || !m.visible) this._spreading.delete(m);
  }
  bulletMark(point, normal, size) { gore.bulletMark(this, point, normal, size); }

  // What a night leaves lying about is gone when the next one starts: the blood,
  // the bullet holes and the doors of the wardrobe something burst out of.
  tidy() {
    gore.clearBlood(this);
    const w = this.parlorWardrobe;
    for (const d of (w && w.userData.doors) || []) d.node.rotation.y = d.shut;
  }

  // ---------------------------------------------------------------- collision / nav
  collide(x, z, r, opts) { return nav.collide(this, x, z, r, opts); }
  los(ax, az, bx, bz, opts) { return nav.los(this, ax, az, bx, bz, opts); }
  firstHit(ax, az, bx, bz) { return nav.firstHit(this, ax, az, bx, bz); }
  lineBlocked(a, b) { return nav.lineBlocked(this, a, b); }
  roomAt(x, z) { return nav.roomAt(x, z); }
  randomPoint(name) { return nav.randomPoint(this, name); }
  spawnPoint(room, radius, opts) { return nav.spawnPoint(this, room, radius, opts); }
  pathDistance(ax, az, bx, bz, radius) { return nav.pathDistance(this, ax, az, bx, bz, radius); }
  rebuildNav() { nav.rebuildNav(this); }
  roomCenter(name) { return nav.roomCenter(name); }
  nextWaypoint(from, to) { return nav.nextWaypoint(this, from, to); }

  // ---------------------------------------------------------------- changed space
  applyChange() {
    if (this.changed) return;
    this.changed = true;
    // a door that was open is now closed, one closed now creaks open
    const dining = this.doors.find(d => this.interactables.find(i => i.door === d && i.id === 'dining'));
    if (dining) { dining.closed = false; dining.target = -Math.PI * 0.62; }
    // the kitchen body drags itself away and leaves its smears
    dressing.applyChange(this);           // DRESS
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
    doors.updateDoors(this, dt, ctx);     // SHELL: door swings, doors opening on their own
    shell.updateShell(this, dt, ctx);     // SHELL: the weather outside the windows
    stairwell.updateStairwell(this, dt, ctx);   // SHELL: is the player at the bottom of the stairs
    lights.updateLights(this, dt, ctx);   // flicker, distance culling
    dressing.updateDressing(this, dt, ctx); // DRESS: room culling, pickup glints
    if (ctx.bleeding) for (const m of this._spreading.keys()) this._spread(m, dt);   // blood waits when the falling bodies do
  }
}
