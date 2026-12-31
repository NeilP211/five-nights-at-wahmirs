// dev/scenarios/tracks/rooms-c.js - scenarios for the master bedroom, parlor, study and nursery.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// What they hold these four rooms to:
//   rooms-c-nothing-in-the-way   nothing stands in a wall, a drape, in front of a
//                                window, in a door's swing, in a built-in or in
//                                another thing
//   rooms-c-things-sit           nothing floats or sinks: floor pieces stand on the
//                                floor, laid things lie on the piece they name, no
//                                wall rail cuts through a picture
//   rooms-c-lamps-on-surfaces    every sconce is on bare wall, every lamp on a table
//   rooms-c-story-things         the landmarks, keys, notes and hiding spots are
//                                where the game expects them, the ways in and through
//                                are open floor, and saved games know the pickups
//                                (that each can be taken: dress-pickups-reachable)
//   rooms-c-dressed              each room is full, in groups, and within budget

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { WT, H, WINDOWS, LINKS, DOORS, doorHang, doorSpecs, roomFaces, builtIns } from '../../../world/layout.js';
import { turned } from '../../../world/placement.js';
import { KITS } from '../../../world/dresskit.js';
import { FINISH } from '../../../world/finishes.js';
import masterLights from '../../../world/rooms/master/lights.js';
import parlorLights from '../../../world/rooms/parlor/lights.js';
import studyLights from '../../../world/rooms/study/lights.js';
import nurseryLights from '../../../world/rooms/nursery/lights.js';

const MINE = ['master', 'parlor', 'study', 'nursery'];
const LIGHTS = { master: masterLights, parlor: parlorLights, study: studyLights, nursery: nurseryLights };
const SWING = 1.42;                 // a door leaf sweeps this far from its hinge
const DRAPE_OUT = 0.35, DRAPE_SIDE = 0.95;
const HEARTH = 0.79;                // the hearth stone lies this far out from the wall

async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await loading.ready;
  await g.world.dressing.ready;
  return g;
}

const name = (r) => r.item.id || r.item.model || r.item.kit || r.item.pickup || ('note ' + r.item.note);
const where = (r) => `${r.room} ${name(r)} at ${r.x.toFixed(2)}, ${r.z.toFixed(2)}`;

// ---------------------------------------------------------------- boxes
// The box a placed thing fills: { cx, cz, hx, hz, yaw, y0, y1 } (a rectangle on
// the floor turned by yaw, and its height span), or null for things that are
// not on the floor at all (cobwebs, strands, stains, wall and ceiling pieces).
function boxOf(r) {
  const i = r.item, on = i.on || 'floor';
  if (i.corner || i.from || i.kit === 'stain' || on === 'wall' || on === 'ceiling') return null;
  return measured(r);
}
function measured(r) {
  const i = r.item;
  let b = r.box;
  if (r.kit && !r.model) {
    const piece = r.piece || KITS[r.kit](i);
    b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const g of Object.values(piece.slots)) {
      g.computeBoundingBox();
      for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], g.boundingBox.min.getComponent(k)); b.max[k] = Math.max(b.max[k], g.boundingBox.max.getComponent(k)); }
    }
  }
  const mid = turned((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, r.yaw);
  return {
    cx: r.x + mid.x, cz: r.z + mid.z, hx: (b.max[0] - b.min[0]) / 2, hz: (b.max[2] - b.min[2]) / 2, yaw: r.yaw,
    y0: r.y + b.min[1], y1: r.y + b.max[1],
  };
}
const flat = (b) => b.y1 - b.y0 < 0.06 && b.y1 < 0.08;      // papers and the like: lie on the floor
const GROUND = ['rug', 'papers', 'debris', 'fallenPlaster'];   // what furniture may stand on or in
const rect = (x0, x1, z0, z1) => ({ cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, yaw: 0 });

function corners(b) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const p = turned(sx * b.hx, sz * b.hz, b.yaw);
    return [b.cx + p.x, b.cz + p.z];
  });
}

// how deep two turned rectangles are into each other (0 when apart)
function depth(a, b) {
  const pa = corners(a), pb = corners(b);
  let least = Infinity;
  for (const box of [a, b]) {
    for (const [ax, az] of [[Math.cos(box.yaw), -Math.sin(box.yaw)], [Math.sin(box.yaw), Math.cos(box.yaw)]]) {
      const span = (pts) => { let lo = Infinity, hi = -Infinity; for (const [x, z] of pts) { const d = x * ax + z * az; lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
      const [a0, a1] = span(pa), [b0, b1] = span(pb);
      const o = Math.min(a1, b1) - Math.max(a0, b0);
      if (o <= 0) return 0;
      least = Math.min(least, o);
    }
  }
  return least;
}

// is any part of the rectangle inside the quarter circle a door leaf sweeps?
function inSwing(b, s) {
  const n = 12;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const p = turned((i / n * 2 - 1) * b.hx, (j / n * 2 - 1) * b.hz, b.yaw);
    const dx = b.cx + p.x - s.hx, dz = b.cz + p.z - s.hz;
    const along = s.isH ? dx * s.dir : dz * s.dir, out = s.isH ? dz * s.side : dx * s.side;
    if (along > 0.01 && out > 0.01 && Math.hypot(dx, dz) < SWING - 0.01) return true;
  }
  return false;
}

// the hinge of each door that opens into `room`, and which way its leaf lies and sweeps
function swingsInto(room) {
  const out = [];
  for (const id of Object.keys(doorSpecs())) {
    const h = doorHang(id);
    if (!h || h.into !== room || DOORS.sealed.includes(id) || id === DOORS.gate) continue;
    const at = h.hinge === 'lo' ? h.c - h.w / 2 : h.c + h.w / 2, dir = h.hinge === 'lo' ? 1 : -1;
    out.push({ id, isH: h.isH, hx: h.isH ? at : h.fixed, hz: h.isH ? h.fixed : at, dir, side: h.side });
  }
  return out;
}

// a strip of floor along one wall of a room: from..to along it, `out` meters deep
function strip(R, side, from, to, out) {
  const t = WT / 2;
  if (side === 'N') return rect(from, to, R.z0 + t, R.z0 + t + out);
  if (side === 'S') return rect(from, to, R.z1 - t - out, R.z1 - t);
  if (side === 'W') return rect(R.x0 + t, R.x0 + t + out, from, to);
  return rect(R.x1 - t - out, R.x1 - t, from, to);
}

function records(g, room) { return g.world.dressing.rooms[room].records; }

// ---------------------------------------------------------------- nothing in the way
scenario('rooms-c-nothing-in-the-way', async (t) => {
  const g = await dressedHouse(t, 31);
  const w = g.world;
  let checked = 0;
  for (const room of MINE) {
    const R = w.rooms[room], recs = records(g, room);
    const boxes = recs.map((r) => ({ r, b: boxOf(r) })).filter((e) => e.b);
    const wins = WINDOWS.filter((x) => x.room === room);
    const swings = swingsInto(room);
    const fixtures = builtIns().filter((f) => f.room === room);
    for (const { r, b } of boxes) {
      checked++;
      // inside the walls
      for (const [x, z] of corners(b)) {
        if (x < R.x0 + WT / 2 - 0.02 || x > R.x1 - WT / 2 + 0.02 || z < R.z0 + WT / 2 - 0.02 || z > R.z1 - WT / 2 + 0.02) { t.fail(`${where(r)} pokes through a wall`); break; }
      }
      // drapes, and the glass behind them
      for (const win of wins) {
        if (!flat(b) && r.item.kit !== 'rug' && depth(b, strip(R, win.side, win.c - DRAPE_SIDE, win.c + DRAPE_SIDE, DRAPE_OUT)) > 0.005) t.fail(`${where(r)} stands in the drapes of window ${win.id}`);
        if (b.y1 > win.sill + 0.1 && !r.item.byWindow && depth(b, strip(R, win.side, win.c - win.w / 2, win.c + win.w / 2, 1.0)) > 0.02) t.fail(`${where(r)} stands in front of window ${win.id}`);
      }
      // door swings
      if (b.y1 > 0.012) for (const s of swings) if (inSwing(b, s)) t.fail(`${where(r)} is in the swing of door ${s.id}`);
      // the fireplace with its hearth, the bookcases
      for (const f of fixtures) {
        const reach = f.kind === 'fireplace' ? HEARTH : f.depth;
        if (b.y0 < f.h - 0.01 && depth(b, strip(R, f.side, f.c - f.w / 2, f.c + f.w / 2, reach)) > 0.01) t.fail(`${where(r)} is in the ${f.kind}`);
      }
    }
    // one another: things that stand on the floor, not what lies on them
    const solid = boxes.filter((e) => !e.r.base && !flat(e.b) && !GROUND.includes(e.r.item.kit));
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], c = solid[j];
      if (a.b.y1 <= c.b.y0 + 0.02 || c.b.y1 <= a.b.y0 + 0.02) continue;
      const ia = a.r.item, ic = c.r.item;      // a bed and its posts are one thing
      if ((ia.with && (ia.with === ic.id || ia.with === ic.with)) || (ic.with && ic.with === ia.id)) continue;
      const d = depth(a.b, c.b);
      if (d > 0.05) t.fail(`${where(a.r)} is ${d.toFixed(2)} m into ${name(c.r)}`);
    }
  }
  t.info('things checked', checked);
});

// the rails that run along the walls of a room: [bottom, top, how far they stand out]
function rails(room) {
  const { chairRail, pictureRail, upper } = FINISH[room].trim, out = [];
  if (chairRail) out.push([chairRail.y - 0.035, chairRail.y + 0.035, 0.035]);
  if (upper) out.push([upper.top - 0.035, upper.top + 0.035, 0.035]);
  if (pictureRail) out.push([pictureRail.y, pictureRail.y + 0.046, 0.031]);
  return out;
}

// ---------------------------------------------------------------- things sit
// no two blocks of a pile share a place (a block standing on another does)
function blocksApart(t, r) {
  const pos = KITS.toyBlocks(r.item).slots.paintWood.attributes.position, mids = [];
  for (let k = 0; k < pos.count; k += 24) {              // 24 corners to a block
    const m = [0, 0, 0];
    for (let v = k; v < k + 24; v++) { m[0] += pos.getX(v) / 24; m[1] += pos.getY(v) / 24; m[2] += pos.getZ(v) / 24; }
    mids.push(m);
  }
  t.expect(mids.length, `${where(r)}: blocks`).toBeGreaterThan(12);
  for (let a = 0; a < mids.length; a++) for (let b = a + 1; b < mids.length; b++) {
    const d = Math.hypot(...mids[a].map((v, k) => v - mids[b][k]));
    if (d < 0.074) t.fail(`${where(r)}: blocks ${a} and ${b} are in each other (${d.toFixed(3)} m apart)`);
  }
}

scenario('rooms-c-things-sit', async (t) => {
  const g = await dressedHouse(t, 32);
  const w = g.world;
  let laid = 0, standing = 0, hung = 0;
  for (const room of MINE) {
    const fixtures = builtIns().filter((f) => f.room === room);
    for (const r of records(g, room)) {
      const i = r.item, on = i.on || 'floor';
      if (on === 'wall' && !['stain', 'fallenPlaster'].includes(i.kit)) {
        hung++;
        const b = measured(r);
        for (const [lo, hi, out] of rails(room)) {
          if (b.y1 > lo && b.y0 < hi && 0.012 + (i.gap || 0) < out) t.fail(`${where(r)}: the rail at ${lo.toFixed(2)} m cuts through it`);
        }
      }
      if (i.corner || i.from || on === 'wall' || on === 'ceiling') continue;
      if (i.kit === 'toyBlocks') blocksApart(t, r);
      if (r.base) {
        laid++;
        if (r.kind === 'note') t.expect(i.lift || 0, `${where(r)}: a flat page lifted clear of the table top, or the two flicker`).toBeGreaterThan(0.002);
        // over the piece it names, inside its edge
        const bb = r.base.box, at = i.at || [0, 0];
        const inX = at[0] >= bb.min[0] - 0.01 && at[0] <= bb.max[0] + 0.01, inZ = at[1] >= bb.min[2] - 0.01 && at[1] <= bb.max[2] + 0.01;
        t.expect(inX && inZ, `${where(r)}: lies over ${name(r.base)}, inside its edge`).toBeTruthy();
        if (i.y == null) t.expect(r.floor >= r.base.floor + 0.05 && r.floor <= r.base.top + 0.03, `${where(r)}: rests on ${name(r.base)} (foot at ${r.floor.toFixed(2)}, its top ${r.base.top.toFixed(2)})`).toBeTruthy();
        continue;
      }
      if (r.kind !== 'model') continue;
      standing++;
      if (i.tilt) continue;                      // lying on its side: looked at by eye
      if (!i.y) { t.expect(Math.abs(r.floor) < 0.012, `${where(r)}: foot on the floor (at ${r.floor.toFixed(3)})`).toBeTruthy(); continue; }
      // lifted: it needs a shelf under it (the mantel, or a piece of furniture)
      const shelf = fixtures.some((f) => Math.abs(f.h - i.y) < 0.03 && r.x >= f.collider.minX && r.x <= f.collider.maxX && r.z >= f.collider.minZ && r.z <= f.collider.maxZ)
        || w.colliders.some((c) => c.dress === room && Math.abs(c.h - i.y) < 0.03 && r.x >= c.minX && r.x <= c.maxX && r.z >= c.minZ && r.z <= c.maxZ);
      t.expect(shelf, `${where(r)}: lifted to ${i.y} m with something under it`).toBeTruthy();
    }
  }
  t.info('laid on furniture', laid);
  t.info('standing models', standing);
  t.info('hung on walls', hung);
});

// ---------------------------------------------------------------- lamps
const WALLS = { north: 'N', south: 'S', east: 'E', west: 'W' };
const SIDE_OF = { n: 'N', s: 'S', e: 'E', w: 'W' };

scenario('rooms-c-lamps-on-surfaces', async (t) => {
  const g = await dressedHouse(t, 33);
  const w = g.world;
  let wall = 0, stood = 0;
  for (const room of MINE) {
    const R = w.rooms[room], recs = records(g, room), faces = roomFaces(room);
    const wins = WINDOWS.filter((x) => x.room === room), fixtures = builtIns().filter((f) => f.room === room);
    const lit = w.lights.filter((e) => e.room === room).length;
    const live = LIGHTS[room].filter((d) => !d.dead).length;
    t.expect(lit, `${room}: fixtures that found their place (of ${live} in the table)`).toBe(live);
    t.expect(LIGHTS[room].some((d) => !d.dead && d.on !== false), `${room}: has a light that burns from the start`).toBeTruthy();
    for (const d of LIGHTS[room]) {
      const what = `${room} ${d.kind}${d.id ? ' ' + d.id : ''}`;
      if (d.rest) t.fail(`${what}: would only be built once play has started; give it the height of its table`);
      if (d.wall) {
        wall++;
        const side = WALLS[d.wall], face = faces.find((f) => f.side === side), m = face.dist(d.along), y = d.y != null ? d.y : 1.8;
        t.expect(m > 0.3 && m < face.length - 0.3, `${what}: on its wall, clear of the corners`).toBeTruthy();
        for (const o of face.openings) {
          const pad = 0.22;                      // the casing round the opening
          if (m > o.from - pad && m < o.to + pad && y > o.bottom - pad && y < o.top + pad + 0.35) t.fail(`${what}: on the casing of ${o.kind} ${o.id}`);
        }
        for (const win of wins) if (win.side === side && Math.abs(d.along - win.c) < DRAPE_SIDE + 0.12) t.fail(`${what}: in the drapes of window ${win.id}`);
        for (const f of fixtures) if (f.side === side && Math.abs(d.along - f.c) < f.w / 2 + 0.1 && y < f.h + (f.kind === 'fireplace' ? H : 0.3)) t.fail(`${what}: on the ${f.kind}`);
        for (const r of recs) {
          const i = r.item;
          if (i.on === 'wall' && SIDE_OF[i.wall] === side) {
            const half = i.kit === 'stain' ? 0 : (i.width || (r.box.max[0] - r.box.min[0])) / 2 + 0.1;
            const tall = i.kit ? (i.height || 1) : (r.box.max[1] - r.box.min[1]);
            const mid = i.kit && i.kit !== 'portrait' ? i.y + tall / 2 : (i.y != null ? i.y : 1.6);
            if (half && Math.abs(i.at - d.along) < half && Math.abs(mid - y) < tall / 2 + 0.22) t.fail(`${what}: on top of ${name(r)}`);
            continue;
          }
          const b = boxOf(r);
          if (!b || r.base || b.y1 < y - 0.3) continue;
          if (depth(b, strip(R, side, d.along - 0.14, d.along + 0.14, 0.34)) > 0.01) t.fail(`${what}: behind ${name(r)}`);
        }
      } else if (['tableLamp', 'oilLamp', 'candle'].includes(d.kind)) {
        stood++;
        const [x, z] = d.at;
        const under = w.colliders.filter((c) => c.dress === room && x > c.minX + 0.08 && x < c.maxX - 0.08 && z > c.minZ + 0.08 && z < c.maxZ - 0.08);
        const mantel = fixtures.find((f) => f.kind === 'fireplace' && x > f.collider.minX && x < f.collider.maxX && z > f.collider.minZ && z < f.collider.maxZ);
        t.expect(under.some((c) => Math.abs(c.h - (d.y || 0)) < 0.03) || (mantel && Math.abs(mantel.h - d.y) < 0.03), `${what}: stands on a surface at ${d.y} m`).toBeTruthy();
        // and not in something else that lies there
        for (const r of recs) {
          if (!r.base) continue;
          const b = boxOf(r);
          if (b && depth(b, rect(x - 0.1, x + 0.1, z - 0.1, z + 0.1)) > 0.03 && b.y1 - b.y0 > 0.03) t.fail(`${what}: stands in ${name(r)}`);
        }
      } else if (d.kind === 'fire') {
        const f = fixtures.find((k) => k.kind === 'fireplace'), [x, z] = d.at;
        t.expect(!!f && x > f.collider.minX && x < f.collider.maxX && z > f.collider.minZ && z < f.collider.maxZ, `${what}: burns in the fireplace`).toBeTruthy();
      } else {
        t.expect(Array.isArray(d.at) && d.at[0] > R.x0 + 0.6 && d.at[0] < R.x1 - 0.6 && d.at[1] > R.z0 + 0.6 && d.at[1] < R.z1 - 0.6, `${what}: hangs from the ceiling, clear of the walls`).toBeTruthy();
        // nothing tall stands up into it
        const low = H - (d.drop || 0.9) - 0.35;
        for (const r of recs) {
          const b = boxOf(r);
          if (b && b.y1 > low && depth(b, rect(d.at[0] - 0.4, d.at[0] + 0.4, d.at[1] - 0.4, d.at[1] + 0.4)) > 0.01) t.fail(`${what}: ${name(r)} stands up into it`);
        }
      }
    }
  }
  t.info('wall fixtures', wall);
  t.info('standing lamps', stood);
});

// ---------------------------------------------------------------- story things
scenario('rooms-c-story-things', async (t) => {
  const g = await dressedHouse(t, 34);
  const w = g.world, D = w.dressing;
  const rec = (room, id) => D.rooms[room].records.find((r) => r.item.id === id);
  const col = (room, what) => w.colliders.find((c) => c.dress === room && c.what === what);
  const inside = (c, p, pad = 0) => !!c && p.x >= c.minX - pad && p.x <= c.maxX + pad && p.z >= c.minZ - pad && p.z <= c.maxZ + pad;
  const start = w.playerStart.pos;

  // the landmarks other checks and the game look up by name
  for (const [room, id] of [['master', 'bed'], ['master', 'dresser'], ['master', 'armoire'], ['parlor', 'sofa'], ['parlor', 'piano'], ['parlor', 'wardrobe'], ['study', 'desk'], ['nursery', 'crib']]) {
    t.expect(!!rec(room, id) && !!rec(room, id).object, `${room}: the ${id} is there`).toBeTruthy();
  }

  // hiding: under the bed, in the armoire; both ways in are open floor the player can reach
  const bed = w.hidingSpots.find((h) => h.type === 'bed'), robe = w.hidingSpots.find((h) => h.type === 'wardrobe' && w.roomAt(h.pos.x, h.pos.z) === 'master');
  t.expect(w.hidingSpots.length, 'hiding spots in the house').toBeGreaterThan(5);
  t.expect(inside(col('master', 'bed'), bed.pos), 'the bed hiding spot is under the bed').toBeTruthy();
  t.expect(inside(col('master', 'armoire'), robe.pos, 0.05), 'the wardrobe hiding spot is in the armoire').toBeTruthy();
  for (const [h, label] of [[bed, 'bed'], [robe, 'armoire']]) {
    t.expect(w.nav.isFree(h.enter.x, h.enter.z, 0.4), `${label}: the way in is open floor`).toBeTruthy();
    t.expect(Math.hypot(h.enter.x - h.pos.x, h.enter.z - h.pos.z), `${label}: the way in is beside it`).toBeLessThan(2.2);
    t.expect(w.pathDistance(start.x, start.z, h.enter.x, h.enter.z, 0.4) < 200, `${label}: can be walked to from the front door`).toBeTruthy();
  }

  // the keys, the gun and the pages
  const lies = (room, pickup) => D.rooms[room].records.find((r) => r.item.pickup === pickup);
  t.expect(lies('master', 'studyKey') && lies('master', 'studyKey').base === rec('master', 'dresser'), 'the study key lies on the master bedroom dresser').toBeTruthy();
  t.expect(lies('study', 'cellarKey') && lies('study', 'cellarKey').base === rec('study', 'desk'), 'the cellar key lies on the study desk').toBeTruthy();
  t.expect(lies('study', 'shotgun') && !!w.shotgunPickup, 'the shotgun lies in the study').toBeTruthy();
  for (const room of ['master', 'parlor', 'study']) t.expect(D.rooms[room].records.some((r) => r.item.note === room), `${room}: its page is there`).toBeTruthy();

  // the pickups that moved keep the names saved games know them by
  const KNOWN = { master: ['pills@-9.3,-25.6'], parlor: ['pills@11.9,-5.6'], study: ['shotgun@10.1,-21.9', 'shells@10.4,-22.6'], nursery: [] };
  for (const room of MINE) {
    const ids = D.rooms[room].records.filter((r) => r.kind === 'pickup' && !/Key$/.test(r.item.pickup)).map((r) => r.item.saveId);
    t.expect(ids.join(' '), `${room}: the names of its pickups in saved games`).toBe(KNOWN[room].join(' '));
  }

  // the wardrobe the screamer waits in: a step in front of it, in sight of the room
  const wd = w.parlorWardrobe;
  t.expect(!!wd, 'world.parlorWardrobe').toBeTruthy();
  const a = wd.rotation.y, step = w.nav.nearestFree(wd.position.x + Math.sin(a) * 0.8, wd.position.z + Math.cos(a) * 0.8, 0.4);
  t.expect(!!step && Math.hypot(step.x - wd.position.x, step.z - wd.position.z) < 1.5, 'open floor in front of the parlor wardrobe').toBeTruthy();
  const door = doorSpecs().parlor;
  if (step) t.expect(w.pathDistance(door.fixed + 0.9, door.c, step.x, step.z, 0.4) < 30, 'a way from the wardrobe to the hall door').toBeTruthy();

  // creatures get through: a wide body can cross each room between its doors, and to its middle
  for (const room of ['master', 'parlor', 'study']) {
    const R = w.rooms[room], mid = t.freeSpotIn(room, (R.x0 + R.x1) / 2, (R.z0 + R.z1) / 2, 0.55);
    t.expect(!!mid && Math.hypot(mid.x - (R.x0 + R.x1) / 2, mid.z - (R.z0 + R.z1) / 2) < 2, `${room}: open floor near its middle`).toBeTruthy();
    for (const l of LINKS.filter((k) => k[0] === room || k[1] === room)) {
      const s = Object.values(doorSpecs()).find((d) => Math.abs((d.isH ? d.c : d.fixed) - l[2][0]) < 0.01 && Math.abs((d.isH ? d.fixed : d.c) - l[2][1]) < 0.01);
      const inX = s.isH ? s.c : s.fixed + (R.x0 + R.x1 > 2 * s.fixed ? 0.9 : -0.9), inZ = s.isH ? s.fixed + (R.z0 + R.z1 > 2 * s.fixed ? 0.9 : -0.9) : s.c;
      const path = mid && w.nav.findPath(inX, inZ, mid.x, mid.z, { radius: 0.55, canPassDoor: () => false });
      t.expect(!!path && !path.partial, `${room}: a 1.1 m body gets from doorway ${s.id} to the middle of the room`).toBeTruthy();
    }
  }
});

// ---------------------------------------------------------------- dressed
// Each room is full and arranged in groups: plenty of objects, things on the
// surfaces, and furniture out in the room, not only round its walls.
scenario('rooms-c-dressed', async (t) => {
  const g = await dressedHouse(t, 35);
  const w = g.world, D = w.dressing;
  const counts = {};
  for (const room of MINE) {
    const R = w.rooms[room], recs = records(g, room);
    const things = recs.filter((r) => r.kind === 'model' || r.kind === 'kit');
    const laid = recs.filter((r) => r.base).length;
    const cols = w.colliders.filter((c) => c.dress === room);
    const out = cols.filter((c) => Math.min(c.minX - R.x0, R.x1 - c.maxX, c.minZ - R.z0, R.z1 - c.maxZ) > 1.2).length;
    let draws = 0;
    D.rooms[room].group.traverse((o) => { if (o.isMesh) draws++; });
    counts[room] = `${things.length} objects, ${laid} laid on furniture, ${cols.length} colliders (${out} out in the room), ${draws} meshes`;
    t.expect(things.length, `${room}: objects`).toBeGreaterThan(room === 'nursery' ? 27 : 39);
    t.expect(laid, `${room}: things laid on furniture`).toBeGreaterThan(room === 'nursery' ? 3 : 9);
    t.expect(out, `${room}: pieces standing out in the room, away from the walls`).toBeGreaterThan(room === 'nursery' ? 2 : 4);
    t.expect(draws, `${room}: meshes drawn for its dressing`).toBeLessThan(150);
  }
  t.info('rooms', counts);
});
