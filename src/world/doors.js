// world/doors.js - the door panels and the gate: building them from the layout's
// doorway specs, opening, unlocking, the swing animation and doors that open on
// their own when a creature is close.

import * as THREE from 'three';
import { DOOR_H, DOORS } from './layout.js';

export function buildDoors(world) {
  const S = world._doorSpecs || {};
  const { open, locked, sealed } = DOORS;

  for (const id in S) {
    const spec = S[id];
    if (open.includes(id)) continue;
    const isGate = id === DOORS.gate;
    const isSealed = sealed.includes(id);
    const mat = isGate ? world.mats.metal : world.mats.wood;
    const door = makeDoor(world, spec, mat, isGate);
    door.locked = !!locked[id] || isSealed;
    door.lockedBy = locked[id] || null;
    door.sealed = isSealed;
    door.isGate = isGate;
    door.closed = true;
    world.doors.push(door);

    // interactable
    const range = isGate ? 2.6 : 1.9;
    world.interactables.push({
      object: door.pivot,
      type: isGate ? 'gate' : 'door',
      pos: new THREE.Vector3(spec.isH ? spec.c : spec.fixed, 1.2, spec.isH ? spec.fixed : spec.c),
      range,
      door,
      id,
    });
  }
}

function makeDoor(world, spec, mat, isGate) {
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
  world.group.add(pivot);

  // collider across the opening (removed when open)
  const obj = { pivot, panel, isH, fixed, c, w, angle: 0, target: 0, baseRot };
  const half = w / 2;
  let col;
  if (isH) col = { minX: c - half, maxX: c + half, minZ: fixed - 0.18, maxZ: fixed + 0.18 };
  else col = { minX: fixed - 0.18, maxX: fixed + 0.18, minZ: c - half, maxZ: c + half };
  col.door = obj;
  obj.collider = col;
  world.colliders.push(col);
  return obj;
}

export function toggleDoor(door) {
  if (door.locked || door.sealed) return false;
  door.closed = !door.closed;
  door.target = door.closed ? 0 : -Math.PI * 0.62;
  return true;
}

export function openDoor(door) {
  if (door.locked || door.sealed || !door.closed) return;
  door.closed = false; door.target = -Math.PI * 0.62;
}

export function unlock(world, id) {
  const it = world.interactables.find(i => i.id === id);
  if (!it) return;
  const door = it.door;
  door.locked = false; door.sealed = false;
  door.closed = false; door.target = id === DOORS.gate ? -Math.PI * 0.7 : -Math.PI * 0.62;
}

// the door part of World.update
export function updateDoors(world, dt, ctx) {
  // door animations
  for (const d of world.doors) {
    if (Math.abs(d.angle - d.target) > 0.001) {
      d.angle += (d.target - d.angle) * Math.min(1, dt * 6);
      d.pivot.rotation.y = d.baseRot + d.angle;
    }
  }
  // auto-open unlocked doors when an enemy is close (doors opening on their own)
  if (ctx.enemyPositions) {
    for (const d of world.doors) {
      if (d.locked || d.sealed || !d.closed) continue;
      const dx = (d.isH ? d.c : d.fixed), dz = (d.isH ? d.fixed : d.c);
      for (const ep of ctx.enemyPositions) {
        if ((ep.x - dx) ** 2 + (ep.z - dz) ** 2 < 2.2 * 2.2) { openDoor(d); break; }
      }
    }
  }
}
