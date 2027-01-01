// world/stairwell.js - the way down behind the foyer gate, built from the
// cellar kit (cellarkit.js): a stone arch at the mouth of the stairs, one
// straight flight between brick walls under a sloping brick ceiling with an
// iron rail, and at its foot a vaulted cellar landing whose far door stands
// ajar on red light. The numbers are layout.STAIR; world.floorY(x, z) is the
// height of the floor there, which the player's eyes follow down the treads.
//
// The game is won on the last treads, so nobody ever stands on the landing: it
// is there to be seen from above, opening out as the player comes down. It lies
// under the yard, outside the floor plan, so what is stored in it (casks, racks,
// coal) is built here and not in a room table.

import * as THREE from 'three';
import * as cellar from './cellarkit.js';
import { place, mergeSlots } from './archkit.js';
import { STAIR, floorY, descentZone, stairColliders } from './layout.js';
import { addPart, at, tint, whiten } from './shell.js';
import { makeScanMaterial } from '../materials.js';

const RED = 0xff2a12;
const GLOW = 14;              // candela of the red light at the foot of the stairs
const GLOW_DOOR = 9;          // and of the one before the last door, lit only for someone on the stairs
const LANDING = { width: 4.2, depth: 5, height: 2.3 };
const DOOR_AJAR = -0.405;     // radians the last door stands open
const _m = new THREE.Matrix4();
const STONE_GRAIN = 3.2;      // how many times finer the shell's stone scan runs on the kit's mortar than on the shell
// The dressed stone of the arches, the piers, the treads and the flags: a scan the
// house already holds (the pitted plaster of its ceilings) at the size of a block
// and in a stone's colour. It is weathered where the shell's stone is a smooth slab.
const BLOCK = 'block';
const STONE = { scan: ['wall', 'white_rough_plaster'], tile: 1.15, color: 0x777067, normalScale: 1.25, envMapIntensity: 0.12 };

// the kit's slots as surfaces of the shell (finishes.js), some of them darkened
const SURFACE = {
  brick: ['brick'], stone: [BLOCK], wetStone: [BLOCK, 0x8d8f8a], mortarMoss: ['stone', 0x3d4234],
  iron: ['iron'], metal: ['metal'], trimWood: ['trimWood'],
};

// where the kit's own frame sits in the house: the kit looks down its flight
// along +Z from the top nosing, the house's flight runs east
function frame() {
  const base = at(STAIR.topX, 0, STAIR.mouth.c, Math.PI / 2);
  return (x, y, z, yaw = 0) => base.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z));
}

// a soft red blur that hangs in the air in front of a light: [width, height, strength]
function halo(matrix, w, h, power) {
  const g = new THREE.PlaneGeometry(w, h, 12, 10), rgb = [];
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = power * Math.max(0, 1 - 4 * ((p.getX(i) / w) ** 2 + (p.getY(i) / h) ** 2)) ** 4;
    rgb.push(k, k * 0.03, k * 0.01);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  return g.applyMatrix4(matrix);
}

export function buildStairwell(world) {
  const { mouth, topX, steps, rise, run } = STAIR;
  const drop = steps * rise, length = steps * run;
  const local = frame(), foot = (x, y, z, yaw) => local(x, y - drop, z + length, yaw);

  const shell = [], own = { emissive: [], water: [], glass: [], gummy: [] };
  const add = (slots, matrix, shade) => {
    for (const [slot, g] of Object.entries(place(slots, matrix))) {
      if (own[slot]) own[slot].push(g);
      else if (SURFACE[slot]) shell.push([slot, g, shade]);
      else throw new Error(`stairwell: no surface for the kit slot "${slot}"`);
    }
  };

  // the flight, its walls, ceiling, rail and the arch at its head
  add(cellar.stairwell({ width: mouth.w, rise, run, steps }).slots, local(0, 0, 0));
  // the landing at the foot: a brick vault over wet flags with a drain in them
  const landing = cellar.cellarLanding({ ...LANDING, entryWidth: mouth.w });
  add(landing.slots, foot(0, 0, 0));
  // the last door, a hand's width open
  const door = cellar.lastDoor();
  const doorFrame = foot(0, 0, LANDING.depth + 0.15, Math.PI);
  const pivot = doorFrame.clone().multiply(_m.makeRotationY(DOOR_AJAR).setPosition(...door.hinge));
  add(door.frame, doorFrame);
  add(door.leaf, pivot);
  add(door.windowGlow, pivot);
  // what was kept down here: wine and casks to the north, coal, crates and the
  // preserves shelf to the south, chains from the vault
  add(cellar.wineRack({ seed: 31 }), foot(1.81, 0, 1.19, -Math.PI / 2));
  add(cellar.barrelStack(), foot(1.52, 0, 3.64, -Math.PI / 2 - 0.085));
  add(cellar.hangingChains(), foot(1.13, 2.02, 2.5, 0.12));
  add(cellar.brokenCrates(), foot(-1.65, 0, 1.14, Math.PI / 2));
  add(cellar.coalHeap(), foot(-1.39, 0.002, 2.26, 0.26), 0x35353a);
  add(cellar.cellarShelf({ seed: 44 }), foot(-1.81, 0, 3.69, Math.PI / 2));
  // its threshold, and a wall beyond it so the gap opens on something
  const sill = new THREE.BoxGeometry(2, 0.1, 1).applyMatrix4(foot(0, -0.056, LANDING.depth + 0.5));
  shell.push(['wetStone', sill]);

  const blocks = [];
  for (const [slot, g, dark] of shell) {
    const [surface, shade = dark] = SURFACE[slot];
    if (surface === BLOCK) {            // the kit gave every block its own tone: keep it, under the shade of its slot
      const c = whiten(g).attributes.color, k = new THREE.Color(shade != null ? shade : 0xffffff);
      for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * k.r, c.getY(i) * k.g, c.getZ(i) * k.b);
      blocks.push({ g });
      continue;
    }
    if (g.attributes.color) g.deleteAttribute('color');
    if (surface === 'stone') {          // the grain at the size of a block, not of a floor: else a dressed stone is one flat grey
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * STONE_GRAIN, uv.getY(i) * STONE_GRAIN);
    }
    addPart(world, surface, shade ? tint(g, shade) : g);
  }

  // what glows and what shines: the grille in the door, the drain, the lit wall
  // behind the door, the standing water. Each is one mesh of its own.
  const mark = (mesh) => { mesh.userData.shell = true; world.group.add(mesh); return mesh; };
  // The stone, one mesh: the same kind of material as every surface of the shell
  // (a colour, a normal and a roughness map and a colour per vertex), so it draws
  // with the shell's own shader.
  const stone = makeScanMaterial(...STONE.scan, STONE);
  stone.vertexColors = true;
  stone.name = 'cellarStone';
  const masonry = mark(new THREE.Mesh(mergeSlots(blocks).g, stone));
  masonry.name = 'cellar:stone';
  masonry.receiveShadow = true;
  const merged = (list, keepColour) => mergeSlots(list.map((g) => { if (!keepColour) g.deleteAttribute('color'); return { g }; })).g;
  mark(new THREE.Mesh(merged(own.emissive), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.05, 0.012) }))).name = 'cellar:glow';
  const water = mark(new THREE.Mesh(merged(own.water), new THREE.MeshStandardMaterial({
    color: 0x0b0e0f, roughness: 0.24, metalness: 0.35, envMapIntensity: 1, transparent: true, opacity: 0.82, depthWrite: false,
  })));
  water.name = 'cellar:water';
  water.renderOrder = 1;
  // bottles and jars, and the sweets in the jars
  const glass = mark(new THREE.Mesh(merged(own.glass), new THREE.MeshStandardMaterial({
    color: 0x566049, roughness: 0.24, metalness: 0.17, transparent: true, opacity: 0.55, depthWrite: false,
  })));
  glass.name = 'cellar:glass';
  glass.renderOrder = 2;
  mark(new THREE.Mesh(merged(own.gummy, true), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }))).name = 'cellar:sweets';

  const back = new THREE.PlaneGeometry(3.6, 3.3, 1, 8), heat = [];
  for (let i = 0; i < back.attributes.position.count; i++) {
    const k = 0.012 + 1.5 * Math.exp(-((back.attributes.position.getY(i) + 0.21) ** 2) * 3.6);
    heat.push(k, k * 0.012, k * 0.003);
  }
  back.setAttribute('color', new THREE.Float32BufferAttribute(heat, 3));
  mark(new THREE.Mesh(back.applyMatrix4(foot(0, 1.35, LANDING.depth + 0.89, Math.PI)), new THREE.MeshBasicMaterial({ vertexColors: true }))).name = 'cellar:beyond';

  // red hanging in the damp air: before the door, over the drain, and up the
  // foot of the stairs, which is what shows from the gate
  const drainZ = (LANDING.depth / 9) * 5.5;
  const haze = mergeSlots([
    { g: halo(pivot.clone().multiply(_m.makeTranslation(0.6, 1.42, 0.12)), 1.73, 1.45, 0.085) },
    { g: halo(foot(0, 0.14, drainZ, Math.PI), 1.83, 0.95, 0.11) },
    { g: halo(foot(0, 1.0, 0.35, Math.PI), 3.0, 2.6, 0.15) },
  ]).g;
  const hazeMesh = mark(new THREE.Mesh(haze, new THREE.MeshBasicMaterial({
    vertexColors: true, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  hazeMesh.name = 'cellar:haze';
  hazeMesh.renderOrder = 3;

  // The two real lights down there (the light rig mirrors them through its
  // fixed pool, see lights.js). They burn only while the player is in the foyer
  // or on the stairs, so they never reach up through the floor of another room.
  const light = (x, y, z, range) => {
    const l = new THREE.PointLight(RED, 0, range, 2);
    l.position.setFromMatrixPosition(foot(x, y, z));
    l.visible = false;
    world.group.add(l);
    world.glowLights.push({ light: l, pos: l.position, priority: 6 });   // the red at the foot of the stairs must win a pool light from the foyer, where it is the way out
    return l;
  };
  const glow = light(0, 1.05, 0.9, 10), doorGlow = light(0.1, 1.3, 3.9, 7);
  world.cellarGlow = { x: glow.position.x, y: glow.position.y, z: glow.position.z, color: RED, light: glow, doorLight: doorGlow };

  for (const c of stairColliders()) world.colliders.push({ ...c, door: null });
  world.floorY = floorY;

  // The walk down ends the game. main.js asks whether the player is in the stair
  // room and past world.stairTopZ + 1.2 in z; this flight runs east, not south,
  // so stairTopZ reads as passed exactly while the player stands in the descent
  // zone (the last treads) and as out of reach otherwise.
  const zone = descentZone();
  world.descentZone = zone;
  world.triggers.push({ aabb: zone, yMax: -1.0, once: true, fired: false, kind: 'descend' });
  world._atDescent = false;
  Object.defineProperty(world, 'stairTopZ', { get() { return this._atDescent ? -Infinity : Infinity; } });
}

// the stairwell's part of World.update
export function updateStairwell(world, dt, ctx) {
  const p = ctx.cameraPos, z = world.descentZone;
  world._atDescent = !!p && p.x >= z.minX && p.x <= z.maxX && p.z >= z.minZ && p.z <= z.maxZ;
  // the red breathes, slowly
  const room = p ? world.roomAt(p.x, p.z) : null;
  const breath = 0.86 + 0.14 * Math.sin((ctx.time || 0) * 1.3);
  world.cellarGlow.light.intensity = room === 'foyer' || room === 'stair' ? GLOW * breath : 0;
  world.cellarGlow.doorLight.intensity = room === 'stair' ? GLOW_DOOR * breath : 0;
}
