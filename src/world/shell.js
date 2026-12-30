// world/shell.js - the static shell of the floor: walls, floors and ceilings,
// accumulated per material and merged into a few draws.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { H, ROOMS, wallBoxes, wallColliders, boxFootprint } from './layout.js';

const T_WALL = 2.7;        // wallpaper tile size (meters)
export const T_FLOOR = 3.2;
const T_CEIL = 3.4;

export function bakeUV(geo, sx, sy) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return geo;
}

// place one wall box from the layout (see layout.wallBoxes)
function wallBox(world, box) {
  const { cx, cz, w, d } = boxFootprint(box);
  const h = box.y1 - box.y0;
  const geo = new THREE.BoxGeometry(w, h, d);
  bakeUV(geo, Math.max(w, d) / T_WALL, h / T_WALL);
  geo.translate(cx, (box.y0 + box.y1) / 2, cz);
  world._accum.wall.push(geo);
}

function floor(world, rect, kind) {
  const w = rect.x1 - rect.x0, d = rect.z1 - rect.z0;
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  bakeUV(geo, w / T_FLOOR, d / T_FLOOR);
  geo.translate((rect.x0 + rect.x1) / 2, 0, (rect.z0 + rect.z1) / 2);
  const bucket = kind === 'tile' ? 'floorTile' : kind === 'concrete' ? 'concrete' : 'floorWood';
  world._accum[bucket].push(geo);
}

export function ceiling(world, rect) {
  const w = rect.x1 - rect.x0, d = rect.z1 - rect.z0;
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(Math.PI / 2);
  bakeUV(geo, w / T_CEIL, d / T_CEIL);
  geo.translate((rect.x0 + rect.x1) / 2, H, (rect.z0 + rect.z1) / 2);
  world._accum.ceil.push(geo);
}

export function buildShell(world) {
  for (const name in ROOMS) {
    const r = ROOMS[name];
    if (name === 'stair') continue; // stairwell handled separately
    floor(world, r, r.floor);
    ceiling(world, r);
  }

  for (const b of wallBoxes()) wallBox(world, b);
  for (const c of wallColliders()) world._addCollider(c.minX, c.maxX, c.minZ, c.maxZ);
}

export function finalizeStatic(world) {
  const mkMesh = (geos, mat, cast, receive) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast; mesh.receiveShadow = receive;
    world.group.add(mesh);
  };
  mkMesh(world._accum.wall, world.mats.wall, true, true);
  mkMesh(world._accum.floorWood, world.mats.floorWood, false, true);
  mkMesh(world._accum.floorTile, world.mats.floorTile, false, true);
  mkMesh(world._accum.concrete, world.mats.concrete, true, true);
  mkMesh(world._accum.ceil, world.mats.ceil, false, true);
  world._accum = null;
}
