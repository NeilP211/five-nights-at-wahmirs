// world/pickups.js - the things the player takes, reads and hides in: item
// pickups, notes on their stands, hiding spots, and the slow pickup spin.

import * as THREE from 'three';
import * as MAT from '../materials.js';

function addPickup(world, item, x, z, y, opts = {}) {
  const colorMap = { battery: 0xb8a23a, ammo: 0xb0a080, shells: 0xb05030, pills: 0xc0c0b0, studyKey: 0xc8a030, cellarKey: 0x9aa0a8, shotgun: 0x4a3a2a, pistol: 0x7a8090 };
  const g = new THREE.Group(); g.position.set(x, y != null ? y : 0.95, z);
  let mesh;
  if (item === 'shotgun') {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.12), world.mats.wood);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 8), world.mats.metal);
    barrel.rotation.z = Math.PI / 2; barrel.position.x = 0.2; g.add(barrel);
  } else if (item === 'pistol') {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.1), world.mats.metal);       // slide
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.17, 0.1), world.mats.metal);
    grip.position.set(-0.11, -0.13, 0); grip.rotation.z = 0.2; g.add(grip);
  } else if (item.endsWith('Key')) {
    mesh = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12), world.mats.metal);
    const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.02), world.mats.metal); teeth.position.x = 0.13; g.add(teeth);
  } else {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), MAT.makeEmissiveMaterial(colorMap[item] || 0x808080, 0.5));
  }
  mesh.castShadow = true; g.add(mesh);
  // faint glow so pickups are findable in the dark without a HUD marker
  const glow = new THREE.PointLight(colorMap[item] || 0x9a8a4a, 0.5, 1.8, 2);
  glow.position.y = 0.1; glow.visible = false; g.add(glow);
  world.glowLights.push({ light: glow, pos: g.position });
  world.group.add(g);
  const it = {
    object: g, type: 'pickup', item, amount: opts.amount || 1,
    pos: g.position.clone(), range: 1.7, spin: true, glow,
  };
  world.interactables.push(it);
  return it;
}

function addNote(world, noteId, x, z, y, rotY = 0) {
  const ny = y != null ? y : 0.95;
  const g = new THREE.Group(); g.position.set(x, ny, z); g.rotation.y = rotY;
  // a small weathered stand so the page rests on a surface instead of floating
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.44, ny, 0.44), world.mats.wood);
  stand.position.y = -ny / 2; stand.receiveShadow = true; g.add(stand);
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), new THREE.MeshStandardMaterial({ color: 0x9a9176, roughness: 0.9, side: THREE.DoubleSide, emissive: 0x231d10, emissiveIntensity: 0.45 }));
  paper.rotation.x = -Math.PI / 2; paper.position.y = 0.012; paper.castShadow = false; g.add(paper);
  const glow = new THREE.PointLight(0xb6ad8a, 0.4, 1.5, 2); glow.position.y = 0.25; glow.visible = false; g.add(glow);
  world.glowLights.push({ light: glow, pos: g.position });
  world.group.add(g);
  world._addCollider(x - 0.24, x + 0.24, z - 0.24, z + 0.24);
  world.interactables.push({ object: g, type: 'note', noteId, pos: g.position.clone(), range: 1.8, glow });
}

function addHidingSpot(world, type, x, z, enterX, enterZ, viewYaw) {
  world.hidingSpots.push({
    type, pos: new THREE.Vector3(x, type === 'bed' ? 0.35 : 1.0, z),
    enter: new THREE.Vector3(enterX, type === 'bed' ? 0.35 : 1.5, enterZ),
    yaw: viewYaw,
  });
}

// every pickup, note and hiding spot on the floor, room by room
export function buildPickups(world) {
  // ---- FOYER
  addPickup(world, 'battery', -5, 6.6, 1.0, { amount: 1 });
  addNote(world, 'intro', 4.6, 6.6, 0.95, -0.3);

  // ---- DINING
  addNote(world, 'dining', -12.5, -8.5, 0.95, 0.4);
  addPickup(world, 'ammo', -12.6, -2.2, 0.95, { amount: 6 });
  addPickup(world, 'pistol', -8, -4.4, 1.06);   // the first weapon: found on the dining table

  // ---- KITCHEN
  addNote(world, 'kitchen', -12.4, -11, 0.97, 0.2);
  addPickup(world, 'ammo', -6.5, -15.0, 0.35, { amount: 6 });
  // fire axe embedded in the wall (melee unlock; pickup enabled after kitchen cleared)
  world.axePickup = addPickup(world, 'axe', -13.6, -14, 1.4, { amount: 1 });
  world.axePickup.locked = true; // becomes available after clearing kitchen shamblers
  world.axePickup.range = 1.9;

  // ---- PARLOR
  addNote(world, 'parlor', 4.4, -2.2, 0.95, 0.5);
  addPickup(world, 'pills', 4.5, -7.5, 0.85, { amount: 1 });

  // ---- BATH
  addNote(world, 'bath', 6, -15.4, 0.5, 0);
  addPickup(world, 'battery', 3.2, -15.5, 0.95, { amount: 1 });

  // ---- MASTER BED
  addHidingSpot(world, 'bed', -11, -22.5, -11, -21.0, 0);
  addHidingSpot(world, 'wardrobe', -3.7, -24, -4.4, -24, Math.PI / 2);
  addPickup(world, 'studyKey', -13.3, -19, 1.0, { amount: 1 });
  addNote(world, 'master', -11, -25.3, 0.95, 0.2);
  addPickup(world, 'pills', -7, -19, 0.95, { amount: 1 });

  // ---- STUDY
  world.shotgunPickup = addPickup(world, 'shotgun', 11, -22, 1.05, { amount: 1 });
  addPickup(world, 'shells', 11.7, -22.2, 1.05, { amount: 6 });
  addPickup(world, 'cellarKey', 10.3, -21.8, 1.05, { amount: 1 });
  addNote(world, 'study', 11, -23.4, 1.0, 0);

  // ---- BACK HALL
  addNote(world, 'backhall', 5.4, -27.6, 0.95, 0.4);
  addPickup(world, 'ammo', -6, -27.5, 0.95, { amount: 6 });

  // ---- NURSERY
  // the nursery is sealed and unenterable, so the note sits on the back-hall
  // side beside the boarded door (matching its title) where it is reachable
  addNote(world, 'nursery', 2.4, -28.4, 0.95, -0.4);
}

// the pickup part of World.update
export function updatePickups(world, dt) {
  // spin pickups for visibility
  for (const it of world.interactables) {
    if (it.spin && it.object.visible) it.object.rotation.y += dt * 1.4;
  }
}
