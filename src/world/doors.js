// world/doors.js - every door of the house: the panel doors hung in their
// casings, the iron gate to the cellar stair, the chained front door and the
// boarded nursery doors; opening, closing, unlocking, the swing and the rattle
// of a locked door, and doors that open when a creature is close.
//
// A door is { id, isH, fixed, c, w, closed, locked, lockedBy, sealed, isGate,
// collider, angle, posed } and `closed` is the truth: the leaves swing after it
// (angle runs from 0 shut to 1 open, posed is the angle they were last drawn at)
// and the collider only blocks while it is true. How a door hangs comes from
// layout.doorHang(): each one swings into its own room. A leaf that moves is a
// mesh per material, sharing its geometry with the other leaves of its kind.

import * as THREE from 'three';
import * as kit from './archkit.js';
import * as fit from './fittings.js';
import { DOORS, WT, doorHang, frontDoorSpec } from './layout.js';
import { addSlots, at, surfaceMaterial, whiten, yawOf } from './shell.js';

const OPEN = Math.PI * 0.49;      // a leaf stands just shy of square to its wall
const SWING_RATE = 6;
const RATTLE_SECS = 0.4;
const LEAF = { width: 1.42, height: 2.4 };   // the panel door for a 1.5 m doorway
const JAMB = 0.04;                // hinge line to the edge of the rough opening
const SILL = 0.5;                 // a player this near the middle of the wall stands in the doorway
const HALF_T = 0.18;              // half the thickness of a shut door's collider

const LINES = {
  front: 'Chained shut from the inside. Whoever did it meant to stay.',
  nursery: 'Boarded over and nailed fast. It will not open.',
};

// One leaf of a kit piece that moves on its own: a mesh per slot. The leaves of
// a kind share their geometry and the shell's materials (and so its shader).
function leafMeshes(world, slots) {
  return Object.keys(slots).map((slot) => {
    const mesh = new THREE.Mesh(whiten(slots[slot]), surfaceMaterial(slot));
    mesh.name = 'leaf:' + slot;
    mesh.userData.shell = true;
    mesh.castShadow = slot !== 'metal';
    mesh.receiveShadow = true;
    world.group.add(mesh);
    return mesh;
  });
}

// put every leaf of a door where its angle says; a wobble shakes the chain too
function pose(door, wobble = 0) {
  door.posed = door.angle;
  if (door.chain) for (const mesh of door.chain) mesh.position.y = Math.abs(wobble) * 0.8;
  for (const leaf of door.leaves) {
    for (const mesh of leaf.meshes) {
      mesh.position.set(leaf.x, leaf.y, leaf.z);
      mesh.rotation.y = leaf.yaw + leaf.swing * door.angle + Math.sign(leaf.swing) * wobble;
    }
  }
}

// A leaf hinged at one end of a doorway. The kit's leaf runs along +X from its
// hinge; yaw lays it across the opening and swing (signed) carries it into the
// room on `side` of the wall.
function hung(spec, hinge, side, inset) {
  const lo = hinge === 'lo', along = lo ? spec.c - spec.w / 2 + inset : spec.c + spec.w / 2 - inset;
  return spec.isH
    ? { x: along, z: spec.fixed, yaw: lo ? 0 : Math.PI, swing: (lo ? -1 : 1) * side * OPEN }
    : { x: spec.fixed, z: along, yaw: lo ? -Math.PI / 2 : Math.PI / 2, swing: (lo ? 1 : -1) * side * OPEN };
}

export function buildDoors(world) {
  const { open, locked, sealed } = DOORS;
  const ids = Object.keys(world._doorSpecs).filter((id) => !open.includes(id));
  const panel = kit.panelDoor({ ...LEAF, panels: 6, hinge: 'left' });
  const bars = fit.ironGate({ width: world._doorSpecs[DOORS.gate].w / 2 - 0.03, height: 2.4 }).slots;

  for (const id of ids) {
    const spec = world._doorSpecs[id], hang = doorHang(id);
    const isGate = id === DOORS.gate, isSealed = sealed.includes(id);
    const half = spec.w / 2;
    const door = {
      id, isH: spec.isH, fixed: spec.fixed, c: spec.c, w: spec.w,
      closed: true, locked: !!locked[id] || isSealed, lockedBy: locked[id] || null, sealed: isSealed, isGate,
      lockedLine: LINES[id] || null,
      angle: 0, target: 0, rattle: 0, leaves: [], chain: null,
      pivot: new THREE.Object3D(),   // stands for the door in world.interactables
    };
    door.collider = spec.isH
      ? { minX: spec.c - half, maxX: spec.c + half, minZ: spec.fixed - HALF_T, maxZ: spec.fixed + HALF_T, door }
      : { minX: spec.fixed - HALF_T, maxX: spec.fixed + HALF_T, minZ: spec.c - half, maxZ: spec.c + half, door };
    world.colliders.push(door.collider);

    if (isGate) {
      // two barred leaves that meet in the middle and swing away from the foyer
      for (const hinge of ['lo', 'hi']) door.leaves.push({ ...hung(spec, hinge, hang.side, 0.03), y: 0.012, meshes: leafMeshes(world, bars) });
      door.chain = gateChain(world, spec, hang.side);
    } else if (isSealed) {
      nailedShut(world, spec, hang.side);
    } else {
      door.leaves.push({ ...hung(spec, hang.hinge, hang.side, JAMB), y: 0.016, meshes: leafMeshes(world, panel) });
    }
    pose(door);
    world.doors.push(door);

    const x = spec.isH ? spec.c : spec.fixed, z = spec.isH ? spec.fixed : spec.c;
    door.pivot.position.set(x, 0, z);
    world.interactables.push({
      object: door.pivot,
      type: isGate ? 'gate' : 'door',
      pos: new THREE.Vector3(x, 1.2, z),
      range: isGate ? 2.6 : 1.9,
      door,
      id,
    });
  }
  frontDoor(world);
}

// the chain and padlock wound round the gate's meeting bars, on the foyer side;
// it comes off when the gate is unlocked
function gateChain(world, spec, side) {
  const slots = kit.place(
    fit.chainAndPadlock({ from: [-0.34, 0.1, 0], to: [0.34, 0.1, 0], sag: 0.3 }).slots,
    at(spec.fixed - side * 0.07, 1.68, spec.c, yawOf([-side, 0])),
  );
  return Object.keys(slots).map((slot) => {
    const mesh = new THREE.Mesh(whiten(slots[slot]), surfaceMaterial(slot));
    mesh.name = 'gateChain:' + slot;
    mesh.userData.shell = true;
    world.group.add(mesh);
    return mesh;
  });
}

// the nursery: two leaves that never move, boarded over from the back hall
function nailedShut(world, spec, side) {
  const leaf = kit.panelDoor({ width: spec.w / 2 - JAMB - 0.005, height: LEAF.height, panels: 6 });
  for (const hinge of ['lo', 'hi']) {
    const h = hung(spec, hinge, side, JAMB);
    addSlots(world, kit.place(leaf, at(h.x, 0.016, h.z, h.yaw)));
  }
  // side is the room the doors would open into: the boards go on the other face
  const out = spec.isH ? [0, -side] : [-side, 0];
  const x = spec.isH ? spec.c : spec.fixed, z = spec.isH ? spec.fixed : spec.c;
  const boards = fit.boardedDoor({ width: spec.w, height: LEAF.height, seed: 22 }).slots;
  const grey = boards.doorWood.attributes.color;   // the kit's planks are pale: these have hung in the damp for years
  for (let i = 0; i < grey.array.length; i++) grey.array[i] *= [0.46, 0.35, 0.27][i % 3];
  addSlots(world, kit.place(boards, at(x + out[0] * (WT / 2 + 0.1), 0, z + out[1] * (WT / 2 + 0.1), yawOf(out))));
}

// The front door: the kit's double door with a transom, set in the foyer's
// south wall and chained across from the inside. It never opens; E on it says so.
function frontDoor(world) {
  const fd = frontDoorSpec(), [nx, nz] = fd.normal;
  const set = kit.doubleDoor({ width: fd.w, height: fd.h, transom: true, wallThickness: WT });
  const frame = at(fd.x, 0, fd.z, yawOf(fd.normal));
  const reach = fd.w / 2 - 0.032;
  addSlots(world, kit.place(set.frame, frame));
  addSlots(world, kit.place(set.left, frame.clone().multiply(new THREE.Matrix4().makeTranslation(-reach, 0.018, 0))));
  addSlots(world, kit.place(set.right, frame.clone().multiply(new THREE.Matrix4().makeTranslation(reach, 0.018, 0)).scale(new THREE.Vector3(-1, 1, 1))));
  // one heavy chain from jamb to jamb through both pulls, padlocked in the middle
  addSlots(world, kit.place(fit.chainAndPadlock({ from: [-1.02, 1.5, 0.12], to: [1.02, 1.5, 0.12], sag: 0.24 }).slots, frame));

  const door = { id: fd.id, closed: true, locked: true, lockedBy: null, sealed: true, lockedLine: LINES.front, leaves: [], rattle: 0, angle: 0 };
  const pivot = new THREE.Object3D();
  pivot.position.set(fd.x, 0, fd.z);
  world.frontDoor = door;
  world.interactables.push({
    object: pivot, type: 'door', id: fd.id, door, range: 2.0,
    pos: new THREE.Vector3(fd.x + nx * (WT / 2 + 0.1), 1.2, fd.z + nz * (WT / 2 + 0.1)),
  });
}

// E on a door: shut ones open, open ones shut. A locked or sealed door only
// rattles in its frame; returns whether the door moved.
export function toggleDoor(door) {
  if (door.locked || door.sealed) { door.rattle = RATTLE_SECS; return false; }
  door.closed = !door.closed;
  return true;
}

// a creature opens it: world.onDoorOpened hears of it on the next update
export function openDoor(door) {
  if (door.locked || door.sealed || !door.closed) return;
  door.closed = false;
  door.opened = true;
}

export function closeDoor(door) {
  if (door.locked || door.sealed) return;
  door.closed = true;
}

export function unlock(world, id) {
  const it = world.interactables.find((i) => i.id === id && i.door);
  if (!it) return;
  const door = it.door;
  door.locked = false; door.sealed = false;
  door.closed = false;
}

// Is (x, z) in the opening of a door, on or just off its sill?
export function inDoorway(door, x, z) {
  const across = door.isH ? z - door.fixed : x - door.fixed, along = door.isH ? x - door.c : z - door.c;
  return Math.abs(across) < SILL && Math.abs(along) < door.w / 2;
}

// How far along the way the player looks (eye and dir are 3D) the leaf of an
// open door is, or Infinity when they are not looking at it within reach.
export function leafFaced(door, eye, dir, reach) {
  let first = Infinity;
  const flat = Math.hypot(dir.x, dir.z) || 1, dx = dir.x / flat, dz = dir.z / flat;
  for (const leaf of door.leaves) {
    const a = leaf.yaw + leaf.swing * door.angle, lx = Math.cos(a), lz = -Math.sin(a);   // from the hinge to the free edge
    const det = lx * dz - lz * dx;
    if (Math.abs(det) < 1e-3) continue;
    const ox = leaf.x - eye.x, oz = leaf.z - eye.z;
    const d = (lx * oz - lz * ox) / det, along = (dx * oz - dz * ox) / det;
    const y = eye.y + dir.y / flat * d;
    if (d > 0 && d <= reach && along > 0 && along < LEAF.width + 0.05 && y > 0 && y < LEAF.height) first = Math.min(first, d);
  }
  return first;
}

// the door part of World.update
export function updateDoors(world, dt, ctx) {
  for (const d of world.doors) {
    if (d.chain) for (const mesh of d.chain) mesh.visible = d.locked;
    if (d.opened) {
      d.opened = false;
      if (!d.closed && world.onDoorOpened) world.onDoorOpened(d, d.isH ? d.c : d.fixed, d.isH ? d.fixed : d.c);
    }
    const want = d.closed ? 0 : 1;
    d.target = want;
    if (d.angle === want && d.posed === want && d.rattle <= 0) continue;   // a retry sets the angle and leaves the leaves to this
    d.angle += (want - d.angle) * Math.min(1, dt * SWING_RATE);
    if (Math.abs(want - d.angle) < 0.002) d.angle = want;
    d.rattle = Math.max(0, d.rattle - dt);
    pose(d, d.rattle > 0 ? Math.sin(d.rattle * 55) * 0.012 * (d.rattle / RATTLE_SECS) : 0);
  }
  // unlocked doors open on their own when a creature that is up and about is close
  const near = ctx.awake || ctx.enemyPositions;
  if (near) {
    for (const d of world.doors) {
      if (d.locked || d.sealed || !d.closed) continue;
      const dx = (d.isH ? d.c : d.fixed), dz = (d.isH ? d.fixed : d.c);
      for (const ep of near) {
        if ((ep.x - dx) ** 2 + (ep.z - dz) ** 2 < 2.2 * 2.2) { openDoor(d); break; }
      }
    }
  }
}
