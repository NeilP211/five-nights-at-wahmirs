// world/stairwell.js - the stair landing behind the foyer gate: the steps down,
// the red glow from below, and the trigger at the bottom that wins the game.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import { ROOMS } from './layout.js';
import { bakeUV, ceiling, T_FLOOR } from './shell.js';

export function buildStairwell(world) {
  const r = ROOMS.stair;
  // landing floor (concrete) with a descending opening
  const landing = new THREE.PlaneGeometry(r.x1 - r.x0, 2.0);
  landing.rotateX(-Math.PI / 2);
  bakeUV(landing, (r.x1 - r.x0) / T_FLOOR, 2.0 / T_FLOOR);
  landing.translate((r.x0 + r.x1) / 2, 0, r.z0 + 1.0);
  world._accum.concrete.push(landing);
  ceiling(world, r);

  // descending steps going down into the dark (south part of the landing)
  const steps = new THREE.Group();
  const stepMat = world.mats.concrete;
  const nSteps = 9;
  for (let i = 0; i < nSteps; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0 - 0.4, 0.2, 0.5), stepMat);
    s.position.set((r.x0 + r.x1) / 2, -0.1 - i * 0.45, r.z0 + 2.2 + i * 0.5);
    s.receiveShadow = true; s.castShadow = true; steps.add(s);
  }
  world.group.add(steps);
  // a sick red glow rising from below
  const glow = new THREE.PointLight(0x9a1f18, 4, 9, 2); glow.position.set((r.x0 + r.x1) / 2, -2.5, r.z1 - 0.5); glow.visible = false; world.group.add(glow);
  world.glowLights.push({ light: glow, pos: glow.position });
  const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0 - 0.4, 2), MAT.makeEmissiveMaterial(0x8f1a14, 1.8));
  glowMesh.rotation.x = -Math.PI / 2; glowMesh.position.set((r.x0 + r.x1) / 2, -4.2, r.z1 - 0.4); world.group.add(glowMesh);

  // win trigger at the bottom of the stairs
  world.triggers.push({
    aabb: { minX: r.x0 + 0.5, maxX: r.x1 - 0.5, minZ: r.z0 + 4, maxZ: r.z1 }, yMax: -1.0, once: true, fired: false, kind: 'descend',
  });
  world.stairTopZ = r.z0 + 2.0; // where the floor ends and steps begin
}
