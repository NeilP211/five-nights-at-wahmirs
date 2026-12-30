// world/placement.js - the arithmetic of the room tables: where an item of
// rooms/<room>/dressing.js stands, which way it faces, the box it fills and the
// floor it blocks. Pure numbers (no three.js, no DOM), so node tests can check
// every table against the floor plan, and dressing.js builds from the same sums.
// The table format is described at the top of dressing.js.

import { ROOMS, H, WT, doorSpecs, DOORS } from './layout.js';
import { MODELS, modelBox } from './models.js';

export const DEG = Math.PI / 180;
const FACING = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };      // yaw that turns a front toward that side
const OFF_WALL = { n: 's', s: 'n', e: 'w', w: 'e' };                       // a piece on a wall faces the other way
const WALL_GAP = 0.02;          // furniture stands this far off its wall
const HUNG_GAP = 0.012;         // pictures hang this far off theirs
export const PICKUP_MODELS = {
  pistol: { model: 'service_pistol', tilt: [-90, 0], lift: 0.017 },
  axe: { model: 'wooden_axe', tilt: [0, 0], lift: 0, scale: 1.4 },     // a felling axe, sized up to a fire axe
};
const SMALL = { min: [-0.06, 0, -0.06], max: [0.06, 0.1, 0.06] };           // stand-in box for picked nodes

// ---------------------------------------------------------------- placement
// a point on a wall of a room: `along` meters along it, `out` meters into the room
export function wallPoint(room, wall, along, out) {
  const r = ROOMS[room], t = WT / 2 + out;
  if (wall === 'n') return { x: along, z: r.z0 + t };
  if (wall === 's') return { x: along, z: r.z1 - t };
  if (wall === 'w') return { x: r.x0 + t, z: along };
  return { x: r.x1 - t, z: along };
}

// model boxes are turned so every front is +Z
export function frontedBox(name, scale, stretch) {
  const b = modelBox(name, scale);
  if (stretch) for (let i = 0; i < 3; i++) { b.min[i] *= stretch[i]; b.max[i] *= stretch[i]; }
  if (MODELS[name].front !== '+X') return b;
  return { scale: b.scale, min: [-b.max[2], b.min[1], b.min[0]], max: [-b.min[2], b.max[1], b.max[0]] };
}

// local (dx, dz) of something turned by yaw, in world meters
export function turned(dx, dz, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: dx * c + dz * s, z: -dx * s + dz * c };
}

// Work out where one table item goes: { x, y, z, yaw, box, base, top, floor }.
// kitBox(r, kitName) returns the box of a kit piece (the browser builds the
// piece to measure it; node tests pass nothing and kit pieces get a small box).
export function resolve(R, item, byId, kitBox) {
  const kind = item.model ? 'model' : item.kit ? 'kit' : item.pickup ? 'pickup' : 'note';
  const r = { item, kind, room: R.name, base: null, settle: false, piece: null, own: false };
  let model = item.model;
  if (kind === 'pickup' && PICKUP_MODELS[item.pickup]) model = PICKUP_MODELS[item.pickup].model;
  r.model = model || null;
  const kit = item.kit || (kind === 'pickup' && !model ? item.pickup : kind === 'note' ? 'noteSheet' : null);
  r.kit = kit;

  const on = item.on || 'floor';
  const pm = kind === 'pickup' && PICKUP_MODELS[item.pickup];
  if (model) r.box = item.pick ? SMALL : frontedBox(model, (item.scale || 1) * ((pm && pm.scale) || 1), item.stretch);
  else if (kit && kitBox && (item.collide || item.id || (item.wall && on === 'floor'))) r.box = kitBox(r, kit);
  else r.box = SMALL;
  const box = r.box;
  const stand = model && kind !== 'pickup' ? box.min[1] : 0;     // how far its foot is below its origin

  const rot = (item.rot || 0) * DEG;
  if (item.corner) {                  // a top corner of the room, for cobwebs
    const room = ROOMS[R.name], c = item.corner, t = WT / 2 + 0.03;
    r.x = c[1] === 'w' ? room.x0 + t : room.x1 - t;
    r.z = c[0] === 'n' ? room.z0 + t : room.z1 - t;
    r.yaw = { nw: 0, ne: -90, se: 180, sw: 90 }[c] * DEG + rot;
    r.y = H - (item.drop != null ? item.drop : 0.05);
  } else if (on === 'floor' || on === 'wall' || on === 'ceiling') {
    if (item.wall) {
      const hung = on === 'wall';
      const p = wallPoint(R.name, item.wall, item.at, (hung ? HUNG_GAP : WALL_GAP) + (item.gap || 0) - (model || !hung ? box.min[2] : 0));
      r.yaw = FACING[OFF_WALL[item.wall]] + rot;
      r.x = p.x; r.z = p.z;
      if (hung && model) {           // hang it by the middle of its box
        const mid = turned(-(box.min[0] + box.max[0]) / 2, 0, r.yaw);
        r.x += mid.x; r.z += mid.z;
      }
      r.y = hung ? (item.y != null ? item.y : 1.6) - (model ? (box.min[1] + box.max[1]) / 2 : 0) : (item.y || 0) - stand;
    } else {
      r.x = item.at[0]; r.z = item.at[1];
      r.yaw = FACING[item.face || 's'] + rot;
      r.y = on === 'ceiling' ? H - (item.drop || 0) - (model ? box.max[1] : 0) : (item.y || 0) - stand;
    }
  } else {
    const base = byId.get(on);
    if (!base) throw new Error(`${R.name}: nothing called "${on}" before the item that stands on it`);
    const at = item.at || [0, 0];
    const p = turned(at[0], at[1], base.yaw);
    r.base = base;
    r.x = base.x + p.x; r.z = base.z + p.z;
    r.yaw = base.yaw + (item.face ? FACING[item.face] : 0) + rot;
    r.lift = (item.lift || 0) - stand;
    if (item.y != null) r.y = base.floor + item.y + r.lift;
    else { r.y = base.top + r.lift; r.settle = true; }
  }
  if (kind === 'pickup' && PICKUP_MODELS[item.pickup]) r.y += PICKUP_MODELS[item.pickup].lift;
  r.stand = stand;
  r.floor = r.y + stand;
  r.top = r.y + box.max[1];
  return r;
}

// the floor box a placed item covers: its own box, or the smaller one asked for
export function footprint(r) {
  const b = r.box, want = r.item.collide;
  let x0 = b.min[0], x1 = b.max[0], z0 = b.min[2], z1 = b.max[2];
  if (Array.isArray(want)) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    x0 = cx - want[0] / 2; x1 = cx + want[0] / 2; z0 = cz - want[1] / 2; z1 = cz + want[1] / 2;
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [dx, dz] of [[x0, z0], [x0, z1], [x1, z0], [x1, z1]]) {
    const p = turned(dx, dz, r.yaw);
    minX = Math.min(minX, r.x + p.x); maxX = Math.max(maxX, r.x + p.x);
    minZ = Math.min(minZ, r.z + p.z); maxZ = Math.max(maxZ, r.z + p.z);
  }
  return { minX, maxX, minZ, maxZ };
}

export function collides(r) {
  const want = r.item.collide;
  if (want != null) return !!want;
  if (r.kind !== 'model' || r.base || r.item.pick) return false;
  const on = r.item.on || 'floor';
  if (on !== 'floor') return false;
  const m = MODELS[r.model], b = r.box;
  if (m.mount !== 'floor' || m.cat === 'tabletop clutter') return false;
  return Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) >= 0.35;
}

// The floor kept free in front of each doorway: its width, and DOOR_CLEAR
// meters out from each wall face. Sealed doorways never open, so they have none.
export const DOOR_CLEAR = 0.7;
export function doorClearances() {
  const out = [];
  for (const s of Object.values(doorSpecs())) {
    if (DOORS.sealed.includes(s.id)) continue;
    const reach = WT / 2 + DOOR_CLEAR, a0 = s.c - s.w / 2, a1 = s.c + s.w / 2;
    out.push(s.isH ? { id: s.id, minX: a0, maxX: a1, minZ: s.fixed - reach, maxZ: s.fixed + reach }
      : { id: s.id, minX: s.fixed - reach, maxX: s.fixed + reach, minZ: a0, maxZ: a1 });
  }
  return out;
}

// how deep two boxes overlap (the smaller of the two overlaps), or 0
export function overlap(a, b) {
  const x = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const z = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return x > 0 && z > 0 ? Math.min(x, z) : 0;
}

// Every furniture collider the tables ask for, without building anything:
// [{ minX, maxX, minZ, maxZ, h, dress: room, what }]. Kit pieces need their
// geometry to be measured, so they only appear when kitBox is given.
export function tableColliders(tables, kitBox) {
  const out = [];
  for (const table of tables) {
    const R = { name: table.room }, byId = new Map();
    for (const item of table.items) {
      if (item.hide && !item.model) continue;
      const r = resolve(R, item, byId, kitBox);
      if (item.id) byId.set(item.id, r);
      if (!collides(r) || (r.kit && !kitBox)) continue;
      out.push({ ...footprint(r), h: r.top, dress: R.name, what: item.id || item.model || item.kit });
    }
  }
  return out;
}
