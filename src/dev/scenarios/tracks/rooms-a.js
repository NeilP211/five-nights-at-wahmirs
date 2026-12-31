// dev/scenarios/tracks/rooms-a.js - scenarios for the foyer, hall, back hall and stair landing.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// What they hold, for those four rooms:
//   rooms-a-clear-of-doors-and-drapes   nothing stands in a door's swing, in a window's drapes or in front of its glass
//   rooms-a-lamps-on-bare-wall          every light fitting is on bare wall, on a table top, or over open floor
//   rooms-a-nothing-floats              every model rests on the floor or on its base, inside its room
//   rooms-a-colliders-fit               what blocks the way is what is drawn: its height, its place, and clear of the walls
//   rooms-a-pickups-keep-their-ids      a saved game still knows which pickups were taken
//   rooms-a-first-frame                 the first thing the player sees: the arch, the clock, the table and the note
//   rooms-a-hall-rhythm                 pools of light down the hall with dark between, and room to run and to step aside
//   rooms-a-pieces-read                 the sheeted settee has a back and arms, no mirror glares beside a lamp (B113)
//   rooms-a-cellar-mouth                the flight, the cellar landing and its red glow seen from the gate (B114)

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { ROOMS, STAIR, WT, H, DOOR_HANG, PLAYER_START, doorHang, windowSpecs, roomFaces, floorY, wallColliders } from '../../../world/layout.js';
import { footprint, overlap } from '../../../world/placement.js';
import { KITS } from '../../../world/dresskit.js';
import foyerLights from '../../../world/rooms/foyer/lights.js';
import hallLights from '../../../world/rooms/hall/lights.js';
import backhallLights from '../../../world/rooms/backhall/lights.js';
import stairLights from '../../../world/rooms/stair/lights.js';

const MINE = ['foyer', 'hall', 'backhall', 'stair'];
const LIGHTS = { foyer: foyerLights, hall: hallLights, backhall: backhallLights, stair: stairLights };
const FLAT = new Set(['rug', 'stain', 'papers', 'cobweb', 'cobwebStrands']);   // lie on a surface, fill no space
// loose stuff the player steps over or brushes past
const OPEN_FLOOR = new Set(['debris', 'rubble', 'fallenPlaster', 'vigil', 'wooden_bucket_01', 'wooden_lantern_01', 'wooden_broom']);
const DT = 1 / 60;
const DEG = Math.PI / 180;

async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  g.cumbert.update = () => {};
  await loading.ready;
  await g.world.dressing.ready;
  g.world.dressing.show();
  g.world.group.updateMatrixWorld(true);
  return g;
}

const label = (r) => `${r.room} ${r.item.id || r.item.model || r.item.kit || r.item.pickup || r.item.note}`;
const onFloor = (r) => !r.base && !r.item.corner && (r.item.on || 'floor') === 'floor';

// The space one placed thing really fills: { minX, maxX, minY, maxY, minZ, maxZ }
// from the mesh it is drawn as (a model) or the geometry it was built from (a
// kit piece), or its catalog box when it is drawn as an instance.
function spaceOf(g, r) {
  const T = g.THREE, box = new T.Box3();
  if (r.object) {
    r.group.updateWorldMatrix(true, true);
    box.setFromObject(r.object);
  } else if (r.kit) {
    if (!r.piece) r.piece = KITS[r.kit](r.item);      // only measured pieces are kept by the dresser
    const tilt = r.item.tilt || [0, 0];
    const m = new T.Matrix4().compose(new T.Vector3(r.x, r.y, r.z),
      new T.Quaternion().setFromEuler(new T.Euler(tilt[0] * DEG, r.yaw, tilt[1] * DEG, 'YXZ')), new T.Vector3(1, 1, 1));
    for (const geo of Object.values(r.piece.slots)) {
      geo.computeBoundingBox();
      box.union(geo.boundingBox.clone().applyMatrix4(m));
    }
  } else {
    const f = footprint({ ...r, item: { ...r.item, collide: true } });
    return { ...f, minY: r.floor, maxY: r.top };
  }
  return { minX: box.min.x, maxX: box.max.x, minY: box.min.y, maxY: box.max.y, minZ: box.min.z, maxZ: box.max.z };
}

// every model and kit piece of my rooms that takes up room, with its space
function solids(g) {
  const out = [];
  for (const name of MINE) {
    for (const r of g.world.dressing.rooms[name].records) {
      if (r.kind !== 'model' && r.kind !== 'kit') continue;
      if (r.kit && FLAT.has(r.kit)) continue;
      out.push({ r, s: spaceOf(g, r) });
    }
  }
  return out;
}

// how deep a space reaches into a floor rectangle (0 when it stays out)
function into(s, q) {
  const x = Math.min(s.maxX, q.maxX) - Math.max(s.minX, q.minX), z = Math.min(s.maxZ, q.maxZ) - Math.max(s.minZ, q.minZ);
  return x > 0 && z > 0 ? Math.min(x, z) : 0;
}

// The floor each leaf of a door sweeps: a quarter circle from its hinge into
// the room it opens into. The gate has two leaves, one from each end.
function swings() {
  const out = [];
  for (const id in DOOR_HANG) {
    const h = doorHang(id);
    if (!h || !MINE.includes(h.into) || id === 'nursery') continue;   // the nursery door is nailed shut
    const leaves = id === 'gate' ? [['lo', h.w / 2], ['hi', h.w / 2]] : [[h.hinge, h.w - 0.08]];
    for (const [end, radius] of leaves) {
      const along = end === 'lo' ? h.c - h.w / 2 : h.c + h.w / 2, dir = end === 'lo' ? 1 : -1;
      out.push({ id, isH: h.isH, hinge: h.isH ? [along, h.fixed] : [h.fixed, along], side: h.side, dir, radius });
    }
  }
  return out;
}

// how far a space reaches into a swing (0 when it stays out)
function intoSwing(s, w) {
  const [hx, hz] = w.hinge, R = w.radius;
  // the quarter's own square, then the nearest point of the space inside it
  const a0 = Math.min(0, w.dir * R), a1 = Math.max(0, w.dir * R), o0 = Math.min(0, w.side * R), o1 = Math.max(0, w.side * R);
  const q = w.isH ? { minX: hx + a0, maxX: hx + a1, minZ: hz + o0, maxZ: hz + o1 } : { minX: hx + o0, maxX: hx + o1, minZ: hz + a0, maxZ: hz + a1 };
  const x0 = Math.max(s.minX, q.minX), x1 = Math.min(s.maxX, q.maxX), z0 = Math.max(s.minZ, q.minZ), z1 = Math.min(s.maxZ, q.maxZ);
  if (x0 >= x1 || z0 >= z1) return 0;
  const nx = Math.max(x0, Math.min(hx, x1)), nz = Math.max(z0, Math.min(hz, z1));
  return Math.max(0, R - Math.hypot(nx - hx, nz - hz));
}

// ---------------------------------------------------------------------------
// Nothing stands where a door leaf swings, inside the drapes of a window (0.35 m
// off the wall, 0.95 m either side of its middle) or, taller than the sill,
// within half a meter of its glass.
scenario('rooms-a-clear-of-doors-and-drapes', async (t) => {
  const g = await dressedHouse(t, 41);
  const things = solids(g).filter(({ r, s }) => r.item.on !== 'wall' && r.item.on !== 'ceiling' && !r.item.corner && s.minY > -0.5);
  const doors = swings();
  t.expect(doors.length, 'door leaves that swing into these rooms').toBeGreaterThan(1);
  const windows = windowSpecs().filter((w) => MINE.includes(w.room));
  t.expect(windows.length, 'windows in these rooms').toBe(4);
  let worst = 0;
  for (const { r, s } of things) {
    for (const w of doors) {
      const d = intoSwing(s, w);
      worst = Math.max(worst, d);
      if (d > 0.02) t.fail(`${label(r)} is ${d.toFixed(2)} m into the swing of the ${w.id}`);
    }
    for (const w of windows) {
      const [nx, nz] = w.normal, face = w.fixed + (w.isH ? nz : nx) * WT / 2;
      const zone = (half, depth) => {
        const far = face + (w.isH ? nz : nx) * depth, lo = Math.min(face, far), hi = Math.max(face, far);
        return w.isH ? { minX: w.c - half, maxX: w.c + half, minZ: lo, maxZ: hi } : { minX: lo, maxX: hi, minZ: w.c - half, maxZ: w.c + half };
      };
      if (w.drapes && !w.boarded) {
        const d = into(s, zone(0.95, 0.35));
        if (d > 0.02) t.fail(`${label(r)} is ${d.toFixed(2)} m into the drapes of ${w.id}`);
      }
      if (s.maxY > w.sill + 0.02) {
        const d = into(s, zone(w.w / 2, 0.5));
        if (d > 0.02) t.fail(`${label(r)} stands ${d.toFixed(2)} m into the half meter in front of ${w.id}`);
      }
    }
  }
  t.info('things checked', things.length);
  t.info('deepest into a swing (m)', +worst.toFixed(3));
});

// ---------------------------------------------------------------------------
// A sconce hangs on bare wall: not on a picture or a mirror, not on a door
// casing or a window, not behind a tall piece of furniture. A lamp that stands
// stands on a table top. A lamp that hangs hangs over floor someone can reach.
scenario('rooms-a-lamps-on-bare-wall', async (t) => {
  const g = await dressedHouse(t, 42), w = g.world;
  const SIDE = { north: 'N', south: 'S', west: 'W', east: 'E' }, LETTER = { north: 'n', south: 's', west: 'w', east: 'e' };
  const HALF = 0.11, GAP = 0.08;       // half the width of a sconce, and the bare wall wanted either side
  let sconces = 0, standing = 0, hanging = 0;
  for (const room of MINE) {
    const records = w.dressing.rooms[room].records, faces = roomFaces(room);
    for (const d of LIGHTS[room]) {
      const name = `${room} ${d.kind} at ${d.wall ? d.wall + ' ' + d.along : d.at.join(', ')}`;
      if (d.wall) {
        sconces++;
        const y = d.y != null ? d.y : 1.8, face = faces.find((f) => f.side === SIDE[d.wall]), m = face.dist(d.along);
        t.expect(m > HALF + GAP && m < face.length - HALF - GAP, `${name}: on its wall`).toBe(true);
        for (const o of face.openings) {
          if (o.top < y - 0.25 || o.bottom > y + 0.4) continue;
          if (m > o.from - 0.13 - HALF - GAP && m < o.to + 0.13 + HALF + GAP) t.fail(`${name}: on the casing of the ${o.kind} ${o.id}`);
        }
        for (const r of records) {
          if (r.kind !== 'model' && r.kind !== 'kit') continue;
          if (r.kit === 'stain' || r.kit === 'cobweb' || r.kit === 'cobwebStrands' || r.item.corner) continue;
          const s = spaceOf(g, r);
          const along = face.isH ? [s.minX, s.maxX] : [s.minZ, s.maxZ];
          const off = face.isH ? Math.min(Math.abs(s.minZ - face.fixed), Math.abs(s.maxZ - face.fixed)) : Math.min(Math.abs(s.minX - face.fixed), Math.abs(s.maxX - face.fixed));
          if (off > 0.75) continue;                                          // nowhere near that wall
          if (d.along < along[0] - HALF - GAP || d.along > along[1] + HALF + GAP) continue;
          const hung = r.item.on === 'wall' && r.item.wall === LETTER[d.wall];
          if (hung && s.maxY > y - 0.2 && s.minY < y + 0.35) t.fail(`${name}: hangs on ${label(r)}`);
          if (!hung && onFloor(r) && s.maxY > y - 0.15) t.fail(`${name}: stands behind ${label(r)}, which is ${s.maxY.toFixed(2)} m tall`);
        }
      } else if (['chandelier', 'bulb', 'fluorescent'].includes(d.kind)) {
        hanging++;
        const [x, z] = d.at;
        const rect = room === 'stair' ? STAIR.vestibule : ROOMS[room];
        t.expect(x > rect.x0 + WT / 2 && x < rect.x1 - WT / 2 && z > rect.z0 + WT / 2 && z < rect.z1 - WT / 2, `${name}: hangs inside the room`).toBe(true);
        const inWall = w.colliders.some((c) => !c.dress && !c.door && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ);
        t.expect(inWall, `${name}: hangs inside a wall or a solid block`).toBe(false);
        t.expect(H - (d.drop || 0.65), `${name}: height of its light above the floor`).toBeGreaterThan(1.95);
      } else {
        standing++;
        const [x, z] = d.at;
        // nothing else stands in the lamp's foot (0.11 m across its middle)
        const foot = { minX: x - 0.09, maxX: x + 0.09, minZ: z - 0.09, maxZ: z + 0.09 };
        for (const r of records) {
          if ((r.kind !== 'model' && r.kind !== 'kit') || r.item.corner || (r.kit && FLAT.has(r.kit))) continue;
          const s = spaceOf(g, r);
          if (s.maxY > d.y + 0.01 && s.minY < d.y + 0.3 && into(s, foot) > 0.01) t.fail(`${name}: stands in ${label(r)}`);
        }
        const top = w.colliders.find((c) => c.dress === room && x > c.minX + 0.05 && x < c.maxX - 0.05 && z > c.minZ + 0.05 && z < c.maxZ - 0.05);
        if (d.y === 0) t.expect(!top, `${name}: on open floor`).toBe(true);
        else if (!top) t.fail(`${name}: stands on nothing`);
        else t.expect(d.y, `${name}: its foot against the top of ${top.what} at ${top.h.toFixed(3)}`).toBeCloseTo(top.h, 0.02);
      }
    }
    t.expect(LIGHTS[room].some((d) => !d.dead && d.on !== false), `${room}: a fitting that is lit`).toBe(true);
  }
  t.info('fittings', { sconces, standing, hanging });
});

// ---------------------------------------------------------------------------
// Every model stands on the floor or rests on the thing it was put on, and
// stays inside the walls of its room. Kit pieces that stand on the floor stay
// inside the walls too.
scenario('rooms-a-nothing-floats', async (t) => {
  const g = await dressedHouse(t, 43), T = g.THREE;
  const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
  let checked = 0, worstGap = 0, worstOut = 0;
  for (const { r, s } of solids(g)) {
    const rect = r.room === 'stair' ? STAIR.vestibule : ROOMS[r.room];
    if (s.minY > -0.5) {            // the cellar landing lies under the yard, outside the plan
      const out = Math.max(rect.x0 + WT / 2 - s.minX, s.maxX - (rect.x1 - WT / 2), rect.z0 + WT / 2 - s.minZ, s.maxZ - (rect.z1 - WT / 2));
      worstOut = Math.max(worstOut, out);
      if (out > (r.kit ? 0.05 : 0.03)) t.fail(`${label(r)} pokes ${out.toFixed(2)} m through a wall of its room`);
    }
    if (r.kind !== 'model' || !r.object) continue;
    checked++;
    if (r.base) {
      if (!r.base.object) continue;
      ray.set(new T.Vector3((s.minX + s.maxX) / 2, r.base.top + 0.4, (s.minZ + s.maxZ) / 2), down);
      ray.far = 3;
      const hit = ray.intersectObject(r.base.object, true)[0];
      if (!hit) { t.fail(`${label(r)} hangs over the edge of ${r.base.item.id}`); continue; }
      const gap = s.minY - hit.point.y;
      worstGap = Math.max(worstGap, Math.abs(gap));
      if (gap > 0.04 || gap < -0.06) t.fail(`${label(r)} is ${gap.toFixed(3)} m off the top of ${r.base.item.id}`);
    } else if (onFloor(r)) {
      const tipped = !!r.item.tilt;
      worstGap = Math.max(worstGap, tipped ? 0 : Math.abs(s.minY));
      if (s.minY > (tipped ? 0.08 : 0.03)) t.fail(`${label(r)} floats ${s.minY.toFixed(3)} m above the floor`);
      if (s.minY < (tipped ? -0.08 : -0.03)) t.fail(`${label(r)} sinks ${(-s.minY).toFixed(3)} m into the floor`);
    }
  }
  t.info('models checked', checked);
  t.info('worst gap under a model (m)', +worstGap.toFixed(3));
  t.info('deepest into a wall (m)', +Math.max(0, worstOut).toFixed(3));
});

// ---------------------------------------------------------------------------
// Creatures see over, and shots pass over, whatever is lower than 1.2 m, and
// that height comes from the collider: so a thing's collider is no taller than
// the thing as it lies there. Furniture a player could stand inside has one,
// and no collider reaches into a wall.
scenario('rooms-a-colliders-fit', async (t) => {
  const g = await dressedHouse(t, 48), w = g.world, walls = wallColliders();
  let checked = 0;
  for (const { r, s } of solids(g)) {
    const c = r.collider, big = Math.min(s.maxX - s.minX, s.maxZ - s.minZ) > 0.3 && s.maxY - s.minY > 0.3 && s.minY < 0.1;
    if (!c) {
      if (big && onFloor(r)) {
        const f = { minX: s.minX, maxX: s.maxX, minZ: s.minZ, maxZ: s.maxZ };
        const covered = w.colliders.some((o) => o.dress === r.room && overlap(o, f) > 0.25);
        if (!covered && !OPEN_FLOOR.has(r.model || r.kit)) t.fail(`${label(r)} can be walked into`);
      }
      continue;
    }
    checked++;
    if (r.kind === 'model' && overlap(c, s) < 0.3 * Math.min(s.maxX - s.minX, s.maxZ - s.minZ)) t.fail(`${label(r)}: its collider is not where it is`);
    if (c.h - s.maxY > 0.12) t.fail(`${label(r)}: its collider is ${c.h.toFixed(2)} m tall, the thing itself ${s.maxY.toFixed(2)}`);
    for (const wall of walls) if (overlap(c, wall) > 0.005) t.fail(`${label(r)}: its collider is ${(overlap(c, wall) * 1000).toFixed(0)} mm into a wall`);
  }
  t.expect(checked, 'colliders checked').toBeGreaterThan(20);
  // the chair on its back in the foyer is blocked by the rubble it lies in, all of it
  const fallen = solids(g).find(({ r }) => r.room === 'foyer' && r.item.tilt && r.model === 'dining_chair_02').s;
  const under = w.colliders.find((c) => c.what === 'rubble');
  t.expect(Math.max(under.minX - fallen.minX, fallen.maxX - under.maxX, under.minZ - fallen.minZ, fallen.maxZ - under.maxZ), 'the fallen chair reaches past what blocks it by (m)').toBeLessThan(0.15);
  // over the chair on its back: a line across the foyer above it is clear
  t.expect(w.los(3, 2.2, 5.7, 2.2), 'a clear line over the fallen chair in the foyer').toBe(true);
  for (const [x, z, what] of [[7.9, 1.5, 'wine rack'], [7.9, 5.5, 'preserves shelf']]) t.expect(w.nav.isFree(x, z, 0.34), `a player can stand in the ${what} on the landing`).toBe(false);
  t.info('colliders checked', checked);
});

// ---------------------------------------------------------------------------
// A saved game remembers a taken pickup by its item and where it lay, so the
// ones in these rooms stay where they have always been.
scenario('rooms-a-pickups-keep-their-ids', async (t) => {
  const g = await dressedHouse(t, 49), all = g.world.interactables.filter((i) => i.type === 'pickup');
  for (const id of ['battery@4.7,1.1', 'ammo@-3.9,-29.0']) t.expect(all.some((i) => i.id === id), `the pickup saved games call ${id}`).toBe(true);
  t.info('pickups', all.map((i) => i.id));
});

// ---------------------------------------------------------------------------
// The first frame of the game, from the player's start looking north: the arch
// down the hall, the clock beside it, the centre table and the note on it are
// all in the picture, the note can be seen, and the two lines the creatures use
// across the foyer are open.
scenario('rooms-a-first-frame', async (t) => {
  const g = await dressedHouse(t, 44), T = g.THREE, w = g.world;
  const s = PLAYER_START;
  t.place(s.pos.x, s.pos.z, s.yaw);
  t.step(4 * DT, DT);
  const cam = g.camera;
  cam.updateMatrixWorld();
  const seen = (x, y, z) => {
    const p = new T.Vector3(x, y, z).project(cam);
    return p.z < 1 && Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.94 ? p : null;
  };
  const records = w.dressing.rooms.foyer.records, byId = (id) => records.find((r) => r.item.id === id);
  const note = w.interactables.find((i) => i.type === 'note' && i.noteId === 'intro');
  const want = {
    'the arch to the hall': [0, 1.3, 0.5], 'the clock face': [byId('clock').x, 1.85, byId('clock').z], 'the centre table': [byId('centre').x, 0.75, byId('centre').z],
    'the first note': [note.pos.x, note.pos.y, note.pos.z], 'the family over their console': [byId('family').x, 2.0, byId('family').z],
    'the chandelier': [w.foyerLight.pos.x, w.foyerLight.pos.y, w.foyerLight.pos.z],
  };
  const where = {};
  for (const [what, p] of Object.entries(want)) {
    const at = seen(...p);
    t.expect(!!at, `${what} is in the first frame`).toBe(true);
    if (at) where[what] = [+at.x.toFixed(2), +at.y.toFixed(2)];
  }
  t.info('where in the frame (-1 to 1)', where);
  // the clock and the table sit either side of the arch, not stacked on one side
  if (where['the clock face'] && where['the centre table']) t.expect(where['the clock face'][0] * where['the centre table'][0], 'clock and table on opposite sides of the arch').toBeLessThan(0);
  t.expect(w.los(s.pos.x, s.pos.z, note.pos.x, note.pos.z, { ignore: (c) => note.pos.x >= c.minX && note.pos.x <= c.maxX && note.pos.z >= c.minZ && note.pos.z <= c.maxZ }), 'a clear line from the start to the note').toBe(true);
  for (let z = 0.9; z <= 7.2; z += 0.3) if (!w.nav.isFree(0, z, 0.6)) t.fail(`the line from the front door to the arch is blocked at z ${z.toFixed(1)}`);
  for (let z = 1.4; z <= 7.1; z += 0.3) if (!w.nav.isFree(3, z, 0.6)) t.fail(`the strip at x 3 is blocked at z ${z.toFixed(1)}`);
  // a creature can stand either side of a player on that line without being squeezed onto them
  for (let z = 1.5; z <= 7; z += 0.25) for (const x of [-0.9, 0.9]) if (!w.nav.isFree(x, z, 0.45)) t.fail(`no room to stand beside the centre line at x ${x}, z ${z.toFixed(2)}`);
  t.expect(w.dressing.rooms.foyer.objects, 'things in the foyer').toBeGreaterThan(35);
});

// ---------------------------------------------------------------------------
// The hall is lit in pools: a lit fitting within two meters of its middle (it
// was black there), no stretch longer than 7.5 m without one, none closer than
// 3.5 m to the next so there is dark between. The chase line down its middle is
// open, and both walls are bare where the player steps aside from a charge.
scenario('rooms-a-hall-rhythm', async (t) => {
  const g = await dressedHouse(t, 45), w = g.world, r = ROOMS.hall;
  const lit = hallLights.filter((d) => !d.dead && d.on !== false).map((d) => (d.wall ? d.along : d.at[1])).sort((a, b) => b - a);
  const middle = (r.z0 + r.z1) / 2;
  t.expect(Math.min(...lit.map((z) => Math.abs(z - middle))), 'meters from the middle of the hall to the nearest lit fitting').toBeLessThan(2);
  const stops = [r.z1, ...lit, r.z0];
  for (let i = 1; i < stops.length; i++) {
    const gap = stops[i - 1] - stops[i], ends = i === 1 || i === stops.length - 1;
    t.expect(gap, `meters of hall without a light after z ${stops[i - 1]}`).toBeLessThan(7.5);
    if (!ends) t.expect(gap, `meters between the lights at z ${stops[i - 1]} and ${stops[i]}`).toBeGreaterThan(3.5);
  }
  t.info('lit fittings at z', lit);
  for (let z = r.z1 - 0.8; z >= r.z0 + 0.8; z -= 0.4) if (!w.nav.isFree(0, z, 0.6)) t.fail(`the middle of the hall is blocked at z ${z.toFixed(1)}`);
  for (let z = -10.1; z >= -12.3; z -= 0.2) for (const x of [-1.4, 1.4]) if (!w.nav.isFree(x, z, 0.4)) t.fail(`no room to step aside at x ${x}, z ${z.toFixed(1)}`);
  // furniture in groups down the walls: at least three stretches of wall with something standing at them
  const pieces = w.colliders.filter((c) => c.dress === 'hall').map((c) => (c.minZ + c.maxZ) / 2).sort((a, b) => b - a);
  let groups = pieces.length ? 1 : 0;
  for (let i = 1; i < pieces.length; i++) if (pieces[i - 1] - pieces[i] > 2.5) groups++;
  t.expect(groups, 'groups of furniture along the hall').toBeGreaterThan(2);
  t.info('furniture at z', pieces.map((z) => +z.toFixed(1)));
});

// ---------------------------------------------------------------------------
// B113 for these rooms. The foyer's sheeted settee shows the furniture under
// the sheet (a back higher than the arms, arms higher than the seat) instead of
// a draped box; no mirror hangs within 6 m of a lit fitting, where the mirror
// material turns into a pale glowing panel; every room has its landmark.
scenario('rooms-a-pieces-read', async (t) => {
  const g = await dressedHouse(t, 46), w = g.world, T = g.THREE;
  const foyer = w.dressing.rooms.foyer.records;
  t.expect(foyer.some((r) => r.kit === 'dustSheet'), 'a plain box under a sheet in the foyer').toBe(false);
  const settee = foyer.find((r) => r.kit === 'sheetedSettee' && r.item.wall);
  t.expect(!!settee, 'the sheeted settee').toBe(true);
  if (settee) {
    const p = settee.piece.slots.fabric.attributes.position;
    const top = (x0, x1, z0, z1) => { let m = 0; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); if (x >= x0 && x <= x1 && z >= z0 && z <= z1) m = Math.max(m, p.getY(i)); } return m; };
    const back = top(-0.3, 0.3, -0.4, -0.25), arm = top(0.75, 0.95, 0.1, 0.3), seat = top(-0.3, 0.3, 0.2, 0.36);
    t.info('settee heights (m)', { back: +back.toFixed(2), arm: +arm.toFixed(2), seat: +seat.toFixed(2) });
    t.expect(back - arm, 'the back stands above the arms by (m)').toBeGreaterThan(0.2);
    t.expect(arm - seat, 'the arms stand above the seat by (m)').toBeGreaterThan(0.08);
  }
  const lamps = [];
  for (const e of w.lights) if (MINE.includes(e.room) && e.on) lamps.push(e);
  let mirrors = 0;
  for (const name of MINE) {
    for (const r of w.dressing.rooms[name].records) {
      if (r.kit !== 'mirror' && r.model !== 'ornate_mirror_01') continue;
      mirrors++;
      const near = Math.min(...lamps.map((e) => Math.hypot(e.pos.x - r.x, e.pos.z - r.z)));
      t.expect(near, `meters from the ${name} mirror to the nearest lit fitting`).toBeGreaterThan(6);
    }
  }
  t.info('mirrors', mirrors);
  const landmark = { foyer: ['clock', 'centre'], hall: ['wheelchair', 'console'], backhall: ['chair'], stair: [] };
  for (const name of MINE) for (const id of landmark[name]) t.expect(w.dressing.rooms[name].records.some((r) => r.item.id === id && (r.object || r.piece)), `${name}: the ${id} is there`).toBe(true);
  // the doll faces out of the back hall's sealed door, the chair's back to it
  const chair = w.dressing.rooms.backhall.records.find((r) => r.item.id === 'chair');
  const front = new T.Vector3(0, 0, 1).applyAxisAngle(new T.Vector3(0, 1, 0), chair.yaw);
  t.expect(front.z, 'the wedged chair faces away from the nursery door (south is +z)').toBeGreaterThan(0.9);
  t.expect(w.dressing.rooms.backhall.records.some((r) => r.kit === 'vigil'), 'the candle stubs at the nursery door').toBe(true);
});

// ---------------------------------------------------------------------------
// B114. The flight down is real and clear: a tread under every step at the
// height layout.floorY says, two meters of headroom, nothing standing in it.
// At its foot is a cellar landing with a floor, a vault and a red glow, and
// with the gate open on the last night that glow can be seen from the foyer.
// The red light burns for someone in the foyer or on the stairs and nowhere else.
scenario('rooms-a-cellar-mouth', async (t) => {
  const g = await dressedHouse(t, 47), w = g.world, T = g.THREE;
  const { topX, steps, rise, run, mouth } = STAIR, zc = mouth.c, drop = steps * rise, footX = topX + steps * run;
  const shell = w.group.children.filter((o) => o.isMesh && o.userData.shell && o.name.startsWith('shell:') && o.name !== 'shell:depth' && o.name !== 'shell:glass');
  const ray = new T.Raycaster();
  const cast = (from, dir, far, objects = shell) => { ray.set(new T.Vector3(...from), new T.Vector3(...dir).normalize()); ray.far = far; return ray.intersectObjects(objects, false)[0] || null; };

  let worstTread = 0, leastHead = 9, mostHead = 0;
  for (let i = 0; i < steps; i++) {
    const x = topX + (i + 0.5) * run, want = floorY(x, zc);
    t.expect(want, `layout.floorY on tread ${i + 1}`).toBeCloseTo(-(i + 1) * rise, 1e-6);
    for (const z of [zc - 0.4, zc, zc + 0.4]) {
      const hit = cast([x, want + 0.6, z], [0, -1, 0], 2);
      if (!hit) { t.fail(`no tread under step ${i + 1} at z ${z}`); continue; }
      worstTread = Math.max(worstTread, Math.abs(hit.point.y - want));
      const up = cast([x, want + 0.05, z], [0, 1, 0], 6);
      leastHead = Math.min(leastHead, up ? up.distance + 0.05 : 9);
      mostHead = Math.max(mostHead, up ? up.distance + 0.05 : 9);
    }
    if (!w.nav.isFree(x, zc, 0.4)) t.fail(`the flight is blocked at tread ${i + 1}`);
  }
  t.expect(worstTread, 'worst difference between a tread and layout.floorY (m)').toBeLessThan(0.015);
  t.expect(leastHead, 'least headroom over a tread (m)').toBeGreaterThan(1.95);
  t.expect(mostHead, 'the flight has a ceiling: most open height over a tread (m)').toBeLessThan(3.2);
  const z = w.descentZone;
  t.expect(w.colliders.some((c) => c.dress && c.maxX > topX - 0.02 && c.minX < z.maxX && c.maxZ > z.minZ && c.minZ < z.maxZ), 'furniture standing in the flight').toBe(false);
  t.expect(w.nav.isFree(topX - 0.5, zc, 0.5), 'the top of the stairs is free').toBe(true);

  // the cellar landing
  const floor = cast([footX + 1.8, -drop + 1, zc - 0.6], [0, -1, 0], 3);
  t.expect(!!floor && Math.abs(floor.point.y + drop) < 0.07, 'a floor on the cellar landing at the foot of the flight').toBe(true);
  const vault = cast([footX + 2.5, -drop + 0.5, zc], [0, 1, 0], 4);
  t.expect(!!vault && vault.point.y < -0.05, 'a vault over the cellar landing, below the ground').toBe(true);
  for (const dz of [-3, 3]) t.expect(!!cast([footX + 2.5, -drop + 1, zc], [0, 0, dz], 3), `a wall on the ${dz < 0 ? 'north' : 'south'} side of the cellar landing`).toBe(true);
  // things are stored down there: casks stand out from the north wall, and there is glass on the racks
  const cask = cast([footX + 3.64, -drop + 0.42, zc], [0, 0, -1], 3);
  t.expect(!!cask && cask.distance < 1.6, 'the casks on the cellar landing stand out from its north wall').toBe(true);
  t.expect(!!w.group.children.find((o) => o.name === 'cellar:glass'), 'bottles and jars on the cellar landing').toBe(true);
  const glow = w.group.children.find((o) => o.name === 'cellar:glow');
  t.expect(!!glow, 'the glowing grille and drain').toBe(true);

  // the red light follows the player: on in the foyer and on the stairs only
  const lightAt = (x, zz) => { t.place(x, zz, 0); t.step(4 * DT, DT); return w.cellarGlow.light.intensity; };
  t.expect(lightAt(0, -12), 'the red light with the player in the hall').toBe(0);
  t.expect(lightAt(-8, -5), 'the red light with the player in the dining room').toBe(0);
  t.expect(lightAt(0, 4), 'the red light with the player in the foyer').toBeGreaterThan(5);
  t.expect(lightAt(topX + 1, zc), 'the red light with the player on the stairs').toBeGreaterThan(5);
  t.expect(w.cellarGlow.doorLight.intensity, 'the light at the last door with the player on the stairs').toBeGreaterThan(3);

  // and it reaches the picture: a light of the pool stands where each red light is and burns
  const pooled = (light) => w.rig.points.filter((p) => p.owner && p.gain > 0.9 && p.light.intensity > 1 && p.light.position.distanceTo(light.position) < 0.01).length;
  t.step(1, DT);
  t.expect(pooled(w.cellarGlow.light), 'pool lights at the foot of the stairs, seen from the stairs').toBe(1);
  t.expect(pooled(w.cellarGlow.doorLight), 'pool lights at the last door, seen from the stairs').toBe(1);
  t.place(5.6, zc, -Math.PI / 2);
  t.step(1, DT);
  t.expect(pooled(w.cellarGlow.light), 'pool lights at the foot of the stairs, seen from the foyer').toBe(1);

  // last night, gate open: from the foyer the eye reaches the glow down the stairs
  g.state.night = 5; g.state.items.cellarKey = true;
  w.unlock('gate');
  t.place(5.6, zc, -Math.PI / 2);
  t.step(1.5);
  w.group.updateMatrixWorld(true);
  const gate = w.doors.find((d) => d.isGate);
  t.expect(gate.angle, 'the gate stands open').toBeCloseTo(1, 0.02);
  const solid = [];
  w.group.traverse((o) => { if (o.isMesh && o.visible && o.name !== 'cellar:haze' && o.name !== 'shell:depth' && !(o.material && o.material.transparent)) solid.push(o); });
  // the drain is the low part of the glow; look at a grid of points across it
  const p = glow.geometry.attributes.position, eye = [5.6, 1.7, zc], box = new T.Box3();
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -drop + 0.2) box.expandByPoint(new T.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
  t.expect(box.isEmpty(), 'the drain has no glow').toBe(false);
  let inView = 0, tried = 0;
  for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
    const to = [box.min.x + (box.max.x - box.min.x) * i / 8, box.max.y, box.min.z + (box.max.z - box.min.z) * j / 8];
    const hit = cast(eye, [to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]], 30, solid);
    tried++;
    if (hit && hit.object === glow) inView++;
  }
  t.info('points of the glow seen from the foyer', `${inView} of ${tried}`);
  t.expect(inView, 'points of the red glow in plain view from the foyer through the open gate').toBeGreaterThan(3);
  t.expect(w.cellarGlow.light.intensity, 'the red light with the gate open').toBeGreaterThan(5);
});
