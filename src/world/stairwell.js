// world/stairwell.js - the way down behind the foyer gate: a brick landing, one
// straight wooden flight between two walls under a sloping ceiling, and the
// cellar landing at the bottom with red light leaking round a shut door. The
// numbers are layout.STAIR; world.floorY(x, z) is the height of the floor
// there, which the player's eyes follow down the treads.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import * as kit from './archkit.js';
import { STAIR, floorY, descentZone, stairColliders } from './layout.js';
import { addPart, addSlots, at, box, quad } from './shell.js';

const RED = 0xb3221a;

// a soft round pool of red for the surfaces the cellar door's light falls on
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.42)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildStairwell(world) {
  const { mouth, topX, steps, rise, run, landing } = STAIR;
  const zc = mouth.c, z0 = zc - mouth.w / 2, z1 = zc + mouth.w / 2, head = mouth.h;
  const drop = steps * rise, x1 = topX + steps * run, x2 = x1 + landing;
  const under = 0.7;   // how far the side walls run on below the treads

  // the flight: the kit looks down +Z from its top nosing, the house's runs east
  // (the kit paints its risers; these are bare cellar stairs, wood all through)
  addSlots(world, kit.place(kit.stairFlight({ width: mouth.w - 0.1, rise, run, steps, handrail: 'right' }), at(topX, 0, zc, Math.PI / 2)), { paintWood: 'trimWood' });

  // side walls, cut to the slope: north faces south, south faces north
  const wall = (z, flip) => {
    const pts = [[topX, -under], [x1, -drop - under], [x2, -drop - under], [x2, -drop + head], [x1, -drop + head], [topX, head]];
    const P = (i) => [pts[i][0], pts[i][1], z], uv = (...ids) => ids.flatMap((i) => pts[i]);
    for (const ids of [[0, 1, 4, 5], [1, 2, 3, 4]]) {
      const order = flip ? [ids[1], ids[0], ids[3], ids[2]] : ids;
      addPart(world, 'brick', quad(...order.map(P), uv(...order)));
    }
  };
  wall(z0, false);
  wall(z1, true);
  // the ceiling follows the stairs down, then runs flat over the cellar landing
  addPart(world, 'cellar', quad([topX, head, z0], [x1, head - drop, z0], [x1, head - drop, z1], [topX, head, z1],
    [0, z0, Math.hypot(x1 - topX, drop), z0, Math.hypot(x1 - topX, drop), z1, 0, z1]));
  addPart(world, 'cellar', quad([x1, head - drop, z0], [x2, head - drop, z0], [x2, head - drop, z1], [x1, head - drop, z1], [x1, z0, x2, z0, x2, z1, x1, z1]));
  // closed in under the treads, so the slits beside the strings show nothing
  addPart(world, 'cellar', quad([topX, -under, z1], [x1, -drop - under, z1], [x1, -drop - under, z0], [topX, -under, z0],
    [0, z1, Math.hypot(x1 - topX, drop), z1, Math.hypot(x1 - topX, drop), z0, 0, z0]));
  // the cellar landing and the wall that ends it
  addPart(world, 'concrete', quad([x1, -drop, z1], [x2, -drop, z1], [x2, -drop, z0], [x1, -drop, z0], [x1, z1, x2, z1, x2, z0, x1, z0]));
  addPart(world, 'brick', quad([x2, -drop, z0], [x2, -drop, z1], [x2, -drop + head, z1], [x2, -drop + head, z0], [z0, -drop, z1, -drop, z1, -drop + head, z0, -drop + head]));
  // a timber frame round the mouth of the stairs
  const post = 0.14;
  addPart(world, 'trimWood', box(topX - 0.04, head + post / 2, zc, 0.1, post, mouth.w + 2 * post));
  for (const s of [-1, 1]) addPart(world, 'trimWood', box(topX - 0.04, head / 2, zc + s * (mouth.w / 2 + post / 2), 0.1, head, post));

  // the cellar door, shut, and the red light that gets past it
  const dw = 1.0, dh = 2.05, dx = x2 - 0.035;
  addSlots(world, kit.place(kit.panelDoor({ width: dw, height: dh, panels: 6 }), at(dx, -drop + 0.03, zc - dw / 2, -Math.PI / 2)));
  const slit = new THREE.Mesh(new THREE.PlaneGeometry(dw + 0.05, dh + 0.055), MAT.makeEmissiveMaterial(RED, 4.5));
  slit.rotation.y = -Math.PI / 2;
  slit.position.set(x2 - 0.005, -drop + dh / 2 + 0.03, zc);
  const pools = new THREE.Group();
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: RED, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const pool = (w, h, x, y, z, rx, ry, opacity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), poolMat.clone());
    m.material.opacity = opacity;
    m.rotation.set(rx, ry, 0);
    m.position.set(x, y, z);
    pools.add(m);
  };
  pool(3.2, 2.2, x2 - 0.9, -drop + 0.012, zc, -Math.PI / 2, 0, 0.5);          // across the landing floor
  pool(3.0, 2.8, x2 - 0.8, -drop + 0.9, z0 + 0.012, 0, 0, 0.3);               // up the north wall
  pool(3.0, 2.8, x2 - 0.8, -drop + 0.9, z1 - 0.012, 0, Math.PI, 0.3);         // and the south
  for (const o of [slit, pools]) { o.traverse((m) => { m.userData.shell = true; }); world.group.add(o); }
  // a real light for the treads when the player is close (lights.js fades it in by distance)
  const glow = new THREE.PointLight(0x9a1f18, 4, 9, 2);
  glow.position.set(x2 - 0.5, -drop + 0.5, zc);
  glow.visible = false;
  world.group.add(glow);
  world.glowLights.push({ light: glow, pos: glow.position });
  world.cellarGlow = { x: glow.position.x, y: glow.position.y, z: zc, color: 0x9a1f18 };   // for the light rig

  for (const c of stairColliders()) world.colliders.push({ ...c, door: null });
  world.floorY = floorY;

  // The walk down ends the game. main.js asks whether the player is in the stair
  // room and past world.stairTopZ + 1.2 in z; this flight runs east, not south,
  // so stairTopZ reads as passed exactly while the player stands in the descent
  // zone (the last treads and the cellar landing) and as out of reach otherwise.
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
}
