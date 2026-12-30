// world/props.js - the procedural dressing of the floor: furniture, wall and
// floor decals, the pooled blood spatter and the kitchen body. Self-contained:
// it only needs world.group, world.mats, world._addCollider and the nursery
// doorway spec, and the World only calls the exports below.

import * as THREE from 'three';
import * as MAT from '../materials.js';

function box(world, w, h, d, mat, x, y, z, collide = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  world.group.add(m);
  if (collide) world._addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
  return m;
}

function table(world, x, z, w, d, mat) {
  const top = box(world, w, 0.1, d, mat, x, 0.95, z, true);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 0.1), mat);
    leg.position.set(x + sx * (w / 2 - 0.12), 0.47, z + sz * (d / 2 - 0.12));
    world.group.add(leg);   // legs: no shadow (table top still casts)
  }
  return top;
}

function chair(world, x, z, rot = 0, mat) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), mat); seat.position.y = 0.5;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.08), mat); back.position.set(0, 0.8, -0.21);
  g.add(seat, back);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.07), mat);
    leg.position.set(sx * 0.2, 0.25, sz * 0.2); g.add(leg);   // small clutter: no shadow
  }
  world.group.add(g);
  world._addCollider(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
  return g;
}

function wardrobe(world, x, z, rot, mat) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.4, 0.7), mat); body.position.y = 1.2; body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  // doors as a slightly inset panel
  const doors = new THREE.Mesh(new THREE.BoxGeometry(1.36, 2.2, 0.04), mat); doors.position.set(0, 1.2, 0.36); g.add(doors);
  world.group.add(g);
  const c = Math.cos(rot), s = Math.sin(rot);
  const hw = Math.abs(c) * 0.7 + Math.abs(s) * 0.35;
  const hd = Math.abs(s) * 0.7 + Math.abs(c) * 0.35;
  world._addCollider(x - hw, x + hw, z - hd, z + hd);
  return g;
}

function bed(world, x, z, rot, mat, fabricMat) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 2.4), mat); frame.position.y = 0.35; frame.castShadow = true; g.add(frame);
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 2.3), fabricMat); mattress.position.y = 0.62; mattress.castShadow = true; g.add(mattress);
  const head = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.3, 0.12), mat); head.position.set(0, 0.9, -1.18); head.castShadow = true; g.add(head);
  // four posts (four-poster, hide under it)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), mat);
    post.position.set(sx * 0.92, 1.1, sz * 1.1); post.castShadow = true; g.add(post);
  }
  world.group.add(g);
  // collider around the frame, but leave an under-bed hiding gap (handled by hidingSpots)
  const c = Math.cos(rot), s = Math.sin(rot);
  const hw = Math.abs(c) * 1.0 + Math.abs(s) * 1.2;
  const hd = Math.abs(s) * 1.0 + Math.abs(c) * 1.2;
  world._addCollider(x - hw, x + hw, z - hd, z + hd);
  return g;
}

function shelf(world, x, z, rot, mat) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 0.4), mat); body.position.y = 1.2; body.castShadow = true; g.add(body);
  for (let i = 1; i <= 4; i++) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.36), mat); sh.position.set(0, i * 0.5, 0.02); g.add(sh);
  }
  world.group.add(g);
  const c = Math.cos(rot), s = Math.sin(rot);
  world._addCollider(x - (Math.abs(c) * 0.8 + Math.abs(s) * 0.2), x + (Math.abs(c) * 0.8 + Math.abs(s) * 0.2), z - (Math.abs(s) * 0.8 + Math.abs(c) * 0.2), z + (Math.abs(s) * 0.8 + Math.abs(c) * 0.2));
  return g;
}

// a flat decal (blood smear / claw marks / water stain) on a wall or floor
function decal(world, type, x, y, z, rotY, size, seed) {
  const tex = MAT.makeStainTexture({ type, seed: seed || 1 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.92 }));
  m.position.set(x, y, z); m.rotation.y = rotY;
  world.group.add(m);
  return m;
}

// pooled blood spatter: pre-make a few textures and reuse them so shooting
// an enemy many times does not generate a texture per hit. Capped count.
export function initBlood(world) {
  world._bloodTex = [];
  for (let i = 0; i < 4; i++) world._bloodTex.push(MAT.makeStainTexture({ type: 'blood', seed: 300 + i * 7 }));
  world._spatters = [];
}

export function bloodSpatter(world, x, z, size = 0.7) {
  if (!world._bloodTex) return;
  const tex = world._bloodTex[(Math.random() * world._bloodTex.length) | 0];
  // wet, light-catching blood: a low-roughness standard material so the
  // flashlight glints off it (reads as fresh, glistening gore) plus a faint
  // red emissive so it stays visible even in near-dark
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, color: 0xe85038, emissive: 0xd20f04, emissiveIntensity: 2.1, roughness: 0.18, metalness: 0.0, transparent: true, depthWrite: false, opacity: 0.96 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * Math.PI * 2;
  m.position.set(x + (Math.random() - 0.5) * 0.6, 0.04 + Math.random() * 0.02, z + (Math.random() - 0.5) * 0.6);
  world.group.add(m);
  world._spatters.push(m);
  if (world._spatters.length > 60) { const old = world._spatters.shift(); world.group.remove(old); old.geometry.dispose(); }
}

export function floorDecal(world, type, x, z, size, seed) {
  const tex = MAT.makeStainTexture({ type, seed: seed || 1 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85 }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.02, z);
  world.group.add(m);
  return m;
}

export function buildProps(world) {
  const M = world.mats;
  const woodDark = M.wood;

  // ---- FOYER: console table, coat rack, the chained front doors, intro note
  table(world, -5, 6.6, 1.6, 0.6, woodDark);
  // chained double doors on the south wall (blocked exit)
  const fd = box(world, 2.4, 2.6, 0.16, woodDark, 0, 1.3, 7.85, false);
  const chain = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.04, 6, 16), M.metal); chain.position.set(0, 1.4, 7.7); chain.rotation.x = Math.PI / 2; world.group.add(chain);
  decal(world, 'scratch', 1.0, 1.6, 7.74, Math.PI, 1.2, 5);

  // ---- DINING: long rotted table, chairs, place settings, note, ammo
  table(world, -8, -5, 3.4, 1.2, woodDark);
  for (let i = -1; i <= 1; i++) { chair(world, -8 + i * 1.1, -3.6, 0, woodDark); chair(world, -8 + i * 1.1, -6.4, Math.PI, woodDark); }
  // rotted plates (small dark discs)
  for (let i = -1; i <= 1; i++) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 12), M.fabric); plate.position.set(-8 + i * 1.1, 1.02, -4.2); world.group.add(plate);
  }
  floorDecal(world, 'water', -10, -7, 2.4, 7);

  // ---- KITCHEN: counters, sink, hanging body, claw-marked pantry, fire axe
  box(world, 3.0, 0.95, 0.7, woodDark, -12.4, 0.48, -13, true); // counter west
  box(world, 0.7, 0.95, 3.0, woodDark, -3.0, 0.48, -13.5, true); // counter east
  floorDecal(world, 'water', -8, -13, 3.0, 11);
  floorDecal(world, 'blood', -6, -15, 1.6, 13);
  decal(world, 'scratch', -3.4, 1.4, -16.7, 0, 1.4, 9); // pantry claw marks
  // a slumped body (clue + ammo source). Stored so applyChange() can hide it
  // on the backtrack (it dragged itself away, leaving the smear).
  world._kitchenBody = slumpedBody(world, -6.5, -15.4, 0.6);

  // ---- PARLOR: sheeted sofa/chairs, fireplace, wardrobe (screamer), pills
  box(world, 2.2, 0.8, 0.9, M.fabric, 10, 0.4, -3, true); // sofa
  box(world, 0.9, 0.8, 0.9, M.fabric, 4.5, 0.4, -7.5, true); // armchair
  box(world, 1.6, 1.4, 0.5, woodDark, 13.2, 0.7, -6, false); // fireplace mantel
  world.parlorWardrobe = wardrobe(world, 12.6, -8.4, -Math.PI / 2, woodDark);

  // ---- BATH: tub with dark stain, cracked sink/mirror, battery, note
  box(world, 1.8, 0.6, 0.8, M.fabric, 9.5, 0.3, -14.5, true); // tub
  floorDecal(world, 'blood', 9.5, -14.5, 1.4, 21);
  box(world, 0.6, 0.5, 0.4, woodDark, 3.0, 0.95, -10.5, true); // sink cabinet
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.8), new THREE.MeshStandardMaterial({ color: 0x10161a, metalness: 0.6, roughness: 0.3, emissive: 0x0a1410, emissiveIntensity: 0.2 }));
  mirror.position.set(2.1, 1.6, -10.5); mirror.rotation.y = Math.PI / 2; world.group.add(mirror);

  // ---- MASTER BED: four-poster (hide under), wardrobe (hide), dresser w/ key
  bed(world, -11, -22.5, 0, woodDark, M.fabric);
  world.masterWardrobe = wardrobe(world, -3.4, -24, Math.PI / 2, woodDark);
  box(world, 1.2, 0.9, 0.5, woodDark, -13.3, 0.45, -19, true); // dresser
  floorDecal(world, 'blood', -9, -20, 1.8, 33);

  // ---- STUDY (locked): desk, shelves, shotgun + shells, cellar key, hook note
  table(world, 11, -22, 1.8, 0.9, woodDark);
  shelf(world, 13.4, -24, -Math.PI / 2, woodDark);
  shelf(world, 13.4, -20, -Math.PI / 2, woodDark);

  // ---- NURSERY: crib, small toys, boarded; sealed door gets boards + chair
  box(world, 1.2, 0.8, 0.7, woodDark, 0, 0.4, -34, true); // crib
  box(world, 0.5, 0.5, 0.5, woodDark, -3, 0.25, -31, true); // toy chest
  floorDecal(world, 'scratch', 0, -32, 2.0, 41);
  // boards over the sealed nursery door (visual) + a chair shoved against it
  const ns = world._doorSpecs && world._doorSpecs.nursery;
  if (ns) {
    for (let i = 0; i < 3; i++) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 0.06), woodDark);
      board.position.set(0, 1.0 + i * 0.5, -29.4); board.rotation.z = (i - 1) * 0.05; world.group.add(board);
    }
    chair(world, 0, -28.8, 0, woodDark);
  }

  // hall dressing: side tables, grandfather clock, portraits with scratched faces
  box(world, 0.6, 0.9, 0.4, woodDark, -1.6, 0.45, -2, true);
  box(world, 0.6, 0.9, 0.4, woodDark, 1.6, 0.45, -18, true);
  const clock = box(world, 0.7, 2.4, 0.4, woodDark, -1.65, 1.2, -10, true);
  for (const pz of [-7, -16, -23]) {
    const por = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.0), new THREE.MeshStandardMaterial({ color: 0x1a1712, roughness: 0.9 }));
    por.position.set(-1.85, 1.7, pz); por.rotation.y = Math.PI / 2; world.group.add(por);
    decal(world, 'scratch', -1.83, 1.7, pz, Math.PI / 2, 0.6, 50 + pz);
  }
}

function slumpedBody(world, x, z, rot) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const flesh = MAT.makeFleshMaterial({});
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), flesh); torso.rotation.z = Math.PI / 2; torso.position.set(0, 0.25, 0); g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), flesh); head.position.set(0.5, 0.28, 0); g.add(head);
  world.group.add(g);
  return g;
}

// the dressing half of World.applyChange (the backtrack mutation)
export function applyChange(world) {
  // the kitchen body is gone, replaced by a long drag smear
  if (world._kitchenBody) world._kitchenBody.visible = false;
  floorDecal(world, 'blood', -8.5, -13.5, 3.2, 99);
  // a fresh smear appears on the hall wall
  decal(world, 'blood', -1.83, 1.5, -14, Math.PI / 2, 1.6, 77);
}
