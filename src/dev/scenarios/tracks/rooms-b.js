// dev/scenarios/tracks/rooms-b.js - scenarios for the dining room, kitchen and bathroom.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// They measure what was built, not what the tables ask for: the box of every
// placed thing is taken from its loaded mesh (or from its kit geometry), then
// checked against the walls, the door swings, the drapes, the windows and the
// surface it claims to rest on.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { ROOMS, H, WT, DOOR_HANG, LINKS, doorHang, doorSpecs, windowSpecs, builtIns } from '../../../world/layout.js';
import { DEG } from '../../../world/placement.js';
import { KITS } from '../../../world/dresskit.js';
import diningLights from '../../../world/rooms/dining/lights.js';
import kitchenLights from '../../../world/rooms/kitchen/lights.js';
import bathLights from '../../../world/rooms/bath/lights.js';

const MINE = ['dining', 'kitchen', 'bath'];
const LIGHTS = { dining: diningLights, kitchen: kitchenLights, bath: bathLights };
const SWING = 1.42;                 // a door leaf, hinge to edge
const DRAPE_OUT = 0.35, DRAPE_HALF = 0.95;

async function house(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await loading.ready;
  await g.world.dressing.ready;
  g.world.group.updateMatrixWorld(true);
  return g;
}

const frames = (g, n) => new Promise((done) => {
  const until = g.frame + n;
  const tick = () => (g.frame >= until ? done() : setTimeout(tick, 4));
  tick();
});

const name = (r) => r.item.id || r.item.model || r.item.kit || r.item.pickup || ('note ' + r.item.note);

// the world box of one placed record, from what was really built
function boxOf(g, r) {
  const T = g.THREE, box = new T.Box3();
  if (r.object) return box.setFromObject(r.object);
  const tilt = r.item.tilt;
  const m = new T.Matrix4().compose(new T.Vector3(r.x, r.y, r.z),
    new T.Quaternion().setFromEuler(new T.Euler(tilt ? tilt[0] * DEG : 0, r.yaw, tilt ? tilt[1] * DEG : 0, 'YXZ')), new T.Vector3(1, 1, 1));
  if (r.kit && !r.own) {
    const piece = KITS[r.kit](r.item);
    for (const geo of Object.values(piece.slots)) { geo.computeBoundingBox(); box.union(geo.boundingBox); }
    return box.applyMatrix4(m);
  }
  if (r.group && r.group.children.some((c) => c.isMesh)) {
    for (const c of r.group.children) if (c.isMesh) box.expandByObject(c);
    return box;
  }
  return box.set(new T.Vector3(...r.box.min), new T.Vector3(...r.box.max)).applyMatrix4(m);   // an instanced copy
}

// a kit piece again, on its own and where it stands (in the house it is merged with the room's others)
function kitMesh(g, r) {
  const T = g.THREE, group = new T.Group(), both = new T.MeshBasicMaterial({ side: T.DoubleSide });
  for (const geo of Object.values(KITS[r.kit](r.item).slots)) group.add(new T.Mesh(geo, both));
  group.position.set(r.x, r.y, r.z);
  group.rotation.y = r.yaw;
  group.updateMatrixWorld(true);
  return group;
}

// everything placed in a room, with its box. Flat things lying on the floor
// (rugs, stains, paper) and cobwebs are left out of the solid checks.
function placed(g, room) {
  const out = [];
  for (const r of g.world.dressing.rooms[room].records) {
    const box = boxOf(g, r);
    if (box.isEmpty()) continue;
    const flat = box.max.y < 0.06, web = /^cobweb/.test(r.item.kit || ''), decal = r.item.kit === 'stain';
    out.push({ r, box, what: name(r), solid: !flat && !web && !decal, line: !!r.item.from });
  }
  return out;
}

// how far a box reaches into the quarter circle a door leaf sweeps (0 when clear)
function intoSwing(box, hang) {
  const along = hang.hinge === 'lo' ? hang.c - hang.w / 2 : hang.c + hang.w / 2, dir = hang.hinge === 'lo' ? 1 : -1;
  const face = hang.fixed + hang.side * WT / 2;
  // the box in door space: u along the wall from the hinge toward the latch, v out into the room
  const a0 = hang.isH ? box.min.x : box.min.z, a1 = hang.isH ? box.max.x : box.max.z;
  const b0 = hang.isH ? box.min.z : box.min.x, b1 = hang.isH ? box.max.z : box.max.x;
  const u0 = Math.max(0, Math.min((a0 - along) * dir, (a1 - along) * dir)), u1 = Math.min(SWING, Math.max((a0 - along) * dir, (a1 - along) * dir));
  const v0 = Math.max(0, Math.min((b0 - face) * hang.side, (b1 - face) * hang.side)), v1 = Math.min(SWING, Math.max((b0 - face) * hang.side, (b1 - face) * hang.side));
  if (u1 <= u0 || v1 <= v0) return 0;
  return Math.max(0, SWING - Math.hypot(u0, v0));
}

// Nothing solid stands in a door's swing, in a drape, across a window's glass,
// in a built-in or through a wall, in any of the three rooms.
scenario('rooms-b-nothing-in-the-way', async (t) => {
  const g = await house(t, 31);
  const hangs = Object.keys(DOOR_HANG).map((id) => doorHang(id)).filter((h) => h && MINE.includes(h.into));
  t.expect(hangs.length, 'doors that swing into these rooms').toBe(3);
  let checked = 0, worstWall = 0;
  for (const room of MINE) {
    const rect = ROOMS[room], things = placed(g, room);
    const wins = windowSpecs().filter((w) => w.room === room);
    for (const p of things) {
      const b = p.box;
      checked++;
      // inside the room's own four wall faces (3 cm of slack for things hung flat on a wall)
      // (and 7 cm above the ceiling plane, where the back of a plaster patch is out of sight)
      const out = Math.max(rect.x0 + WT / 2 - b.min.x, b.max.x - (rect.x1 - WT / 2), rect.z0 + WT / 2 - b.min.z, b.max.z - (rect.z1 - WT / 2), b.max.y - H - 0.04, -b.min.y);
      worstWall = Math.max(worstWall, out);
      if (out > 0.03) t.fail(`${room}: ${p.what} goes ${out.toFixed(3)} m through a wall, the floor or the ceiling`);
      if (!p.solid) continue;
      for (const h of hangs) {
        if (h.into !== room || b.min.y > 2.42) continue;
        const d = intoSwing(b, h);
        if (d > 0.02) t.fail(`${room}: ${p.what} is ${d.toFixed(2)} m inside the swing of door ${h.id}`);
      }
      for (const w of wins) {
        const [nx, nz] = w.normal, face = w.fixed + (w.isH ? nz : nx) * WT / 2, sign = w.isH ? nz : nx;
        const a0 = w.isH ? b.min.x : b.min.z, a1 = w.isH ? b.max.x : b.max.z;
        const near = Math.min((( w.isH ? b.min.z : b.min.x) - face) * sign, ((w.isH ? b.max.z : b.max.x) - face) * sign);   // its nearest side, meters off the wall
        if (w.drapes && near < DRAPE_OUT && a1 > w.c - DRAPE_HALF && a0 < w.c + DRAPE_HALF && b.min.y < 2.8) {
          t.fail(`${room}: ${p.what} stands in the drapes of window ${w.id}`);
        }
        // nothing covers the glass: within 0.6 m of it, only things that stop below the sill
        if (!p.line && near < 0.6 && a1 > w.c - w.w / 2 && a0 < w.c + w.w / 2 && b.max.y > w.sill + 0.05 && b.min.y < w.sill + w.h) {
          t.fail(`${room}: ${p.what} covers the glass of window ${w.id}`);
        }
      }
      for (const bi of builtIns()) {
        if (bi.room !== room) continue;
        const c = bi.collider;
        if (b.max.x > c.minX + 0.02 && b.min.x < c.maxX - 0.02 && b.max.z > c.minZ + 0.02 && b.min.z < c.maxZ - 0.02) t.fail(`${room}: ${p.what} stands in the ${bi.kind}`);
      }
    }
  }
  t.info('things checked', checked);
  t.info('deepest into a wall (m)', +worstWall.toFixed(3));

  // A body shoved into a piece of furniture leaves it by its nearest side. If
  // that is the back of a piece standing against a wall, the body can come out
  // in the next room. The player walking at a creature shoves it at most its
  // own radius plus the player's space: no piece here may let a creature of any
  // size through its back at that. (Boxes flush with the wall, and either under
  // 0.68 m deep or over 0.9 m, never do; nor do ones 0.45 m clear of the wall.)
  const PLAYER_GAP = 0.45;                      // as in enemies/index.js
  for (const c of g.world.colliders) {
    if (!MINE.includes(c.dress)) continue;
    const rect = ROOMS[c.dress];
    const sides = [[1, 0, c.maxX, c.minX - rect.x0], [-1, 0, c.minX, rect.x1 - c.maxX], [0, 1, c.maxZ, c.minZ - rect.z0], [0, -1, c.minZ, rect.z1 - c.maxZ]]
      .filter((s) => s[3] < 1);                  // the fronts of pieces whose back is near a wall
    for (const r of [0.34, 0.36, 0.42, 0.5, 0.6]) for (const [nx, nz, front] of sides) {
      for (const along of [0.1, 0.3, 0.5, 0.7, 0.9]) for (let push = 0; push <= r + PLAYER_GAP; push += 0.02) {
        let x = nx ? front + nx * (r - push) : c.minX + (c.maxX - c.minX) * along;
        let z = nz ? front + nz * (r - push) : c.minZ + (c.maxZ - c.minZ) * along;
        if (x < rect.x0 + WT / 2 || x > rect.x1 - WT / 2 || z < rect.z0 + WT / 2 || z > rect.z1 - WT / 2) continue;   // past the piece and into the wall itself
        for (let k = 0; k < 4; k++) ({ x, z } = g.world.collide(x, z, r, { forEnemy: true }));
        if (x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1) continue;
        t.fail(`${c.dress}: a ${r} m body shoved ${push.toFixed(2)} m into ${c.what} comes out behind the wall, at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        push = Infinity;
      }
    }
  }
});

// Nothing floats and nothing sinks: floor pieces stand on the floor, things laid
// on furniture touch the surface under them, hung things touch their wall or
// the ceiling (a piece on the floor may also hang from the ceiling, as the tub's
// curtain does).
scenario('rooms-b-nothing-floats', async (t) => {
  const g = await house(t, 32);
  const T = g.THREE, ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
  ray.camera = g.camera;
  let rested = 0, stood = 0, hung = 0;
  for (const room of MINE) {
    const R = g.world.dressing.rooms[room], rect = ROOMS[room];
    const all = placed(g, room);
    for (const p of all) {
      const { r, box: b } = p, on = r.item.on || 'floor';
      if (p.line || r.item.corner) continue;                       // cables and pipes run where they are told, cobwebs sit in corners
      if (r.base) {
        // under its middle, the real surface of what it stands on
        ray.set(new T.Vector3(r.x, b.min.y + 0.3, r.z), down);
        ray.far = 1.2;
        const hit = ray.intersectObject(r.base.object || kitMesh(g, r.base), true)[0];
        if (!hit) { t.fail(`${room}: ${p.what} has nothing under it`); continue; }
        const gap = b.min.y - hit.point.y;
        rested++;
        if (gap > 0.035 || gap < -0.06) t.fail(`${room}: ${p.what} is ${gap.toFixed(3)} m ${gap > 0 ? 'above' : 'into'} the ${name(r.base)}`);
      } else if (on === 'floor') {
        stood++;
        const lifted = r.item.y != null || r.item.tilt;              // toppled or stacked by hand
        if (b.min.y > (lifted ? 0.4 : 0.03) && b.max.y < H - 0.03) t.fail(`${room}: ${p.what} floats ${b.min.y.toFixed(3)} m above the floor`);
        if (b.min.y < -0.03) t.fail(`${room}: ${p.what} sinks ${(-b.min.y).toFixed(3)} m into the floor`);
      } else if (on === 'ceiling') {
        hung++;
        if (b.max.y < H - 0.03) t.fail(`${room}: ${p.what} hangs ${(H - b.max.y).toFixed(3)} m below the ceiling with nothing holding it`);
      } else if (on === 'wall') {
        hung++;
        const reach = (q) => [q.min.x - (rect.x0 + WT / 2), rect.x1 - WT / 2 - q.max.x, q.min.z - (rect.z0 + WT / 2), rect.z1 - WT / 2 - q.max.z];
        const off = Math.min(...reach(b));
        if (off <= 0.05) continue;
        // or it hangs over something that is itself on that wall (the cloth over the cabinet door)
        const side = reach(b).indexOf(off), deep = (q) => [q.max.x - (rect.x0 + WT / 2), rect.x1 - WT / 2 - q.min.x, q.max.z - (rect.z0 + WT / 2), rect.z1 - WT / 2 - q.min.z][side];
        const held = all.some((o) => o !== p && (o.r.item.on === 'wall') && reach(o.box)[side] <= 0.05 && o.box.intersectsBox(b.clone().expandByScalar(0.12)) && deep(o.box) > off - 0.12);
        if (!held) t.fail(`${room}: ${p.what} hangs ${off.toFixed(3)} m off its wall`);
      }
    }
  }
  t.info('on the floor', stood); t.info('on furniture', rested); t.info('on walls and the ceiling', hung);
  t.expect(rested, 'things laid on furniture').toBeGreaterThan(40);
});

// Every lamp of the three rooms was built, the ceiling ones hang from the
// ceiling, and each standing one has its foot on a real surface: the dining
// candelabra on the cloth of the table, not above it.
scenario('rooms-b-lamps-on-surfaces', async (t) => {
  const g = await house(t, 33);
  const T = g.THREE, ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
  ray.camera = g.camera;
  t.step(0.5);                                                       // lamps that rest on furniture are set down once the house is whole
  for (const room of MINE) {
    const R = g.world.dressing.rooms[room], rect = ROOMS[room];
    const built = g.world.lights.filter((l) => l.room === room);
    t.expect(built.length, `${room}: fixtures built`).toBe(LIGHTS[room].length);
    t.expect(built.length, `${room}: light sources`).toBeGreaterThan(0);
    for (const l of built) {
      const d = l.def, kind = d.kind, [x, y, z] = d.pos;
      t.expect(x > rect.x0 + 0.3 && x < rect.x1 - 0.3 && z > rect.z0 + 0.3 && z < rect.z1 - 0.3, `${room}: the ${kind} is inside the room`).toBeTruthy();
      if (['chandelier', 'bulb', 'fluorescent'].includes(kind)) {
        t.expect(y > 1.9 && y < H, `${room}: the ${kind} hangs from the ceiling at ${y.toFixed(2)}`).toBeTruthy();
        continue;
      }
      // a standing lamp: its flame is 0.2 to 0.5 m above its foot, and the foot is on something
      ray.set(new T.Vector3(x, y, z), down);
      ray.far = 0.7;
      const hit = ray.intersectObject(R.group, true).find((h) => !h.object.isSprite);
      if (!t.expect(!!hit, `${room}: the ${kind} at ${x.toFixed(2)}, ${z.toFixed(2)} stands on something`).toBeTruthy()) continue;
      const table = LIGHTS[room].find((f) => f.kind === kind && f.at && Math.abs(f.at[0] - x) < 0.05 && Math.abs(f.at[1] - z) < 0.05);
      const foot = table && table.y != null ? table.y : null;
      if (t.expect(foot != null, `${room}: the ${kind} has a stated foot height`).toBeTruthy()) {
        t.expect(foot - hit.point.y, `${room}: the ${kind}: gap between its foot and the surface under it`).toBeCloseTo(0, 0.012);
      }
      t.expect(hit.point.y, `${room}: the ${kind} stands on furniture, not the floor`).toBeGreaterThan(0.5);
      if (room === 'dining' && Math.abs(x + 7.4) < 0.05 && kind === 'candle') {
        t.expect(/cloth/.test(hit.object.name), `dining: the candelabra stands on the cloth (on ${hit.object.name})`).toBeTruthy();
      }
    }
  }
});

// The story each room tells is in place, the things the game needs kept their
// names, and the spots the creature scenarios use are still free floor.
scenario('rooms-b-rooms-tell-it', async (t) => {
  const g = await house(t, 34);
  const w = g.world, D = w.dressing;
  const rec = (room) => D.rooms[room].records;
  const kits = (room, kit) => rec(room).filter((r) => r.item.kit === kit);
  const ids = (room) => new Set(rec(room).map((r) => r.item.id).filter(Boolean));
  for (const room of MINE) t.expect(D.rooms[room].objects, `objects in the ${room}`).toBeGreaterThan(29);

  // dining: five places, one sweet left uneaten, the platter, the pistol and the page on the table
  const places = kits('dining', 'diningSetting');
  t.expect(places.length, 'places laid at the dining table').toBe(5);
  t.expect(places.filter((r) => r.item.opts && r.item.opts.gummy != null).length, 'plates with their sweet still on them').toBe(1);
  t.expect(kits('dining', 'diningPlatter').length, 'platters of sweets').toBe(1);
  const table = rec('dining').find((r) => r.item.id === 'table');
  for (const r of rec('dining')) if (r.item.pickup === 'pistol' || r.item.note === 'dining') t.expect(r.base === table, `dining: the ${r.item.pickup || 'page'} lies on the table`).toBeTruthy();
  for (const id of ['table', 'hutch', 'sideboard', 'fireplace', 'pier']) t.expect(ids('dining').has(id), `dining: a piece called ${id}`).toBeTruthy();
  // kitchen: the range in its hearth, the body under the hooks, the axe on its wall
  for (const id of ['hearth', 'range', 'larder', 'worktable', 'sink', 'block']) t.expect(ids('kitchen').has(id), `kitchen: a piece called ${id}`).toBeTruthy();
  t.expect(!!w.kitchenBody && !!w.axePickup, 'kitchen: the body and the axe are published').toBeTruthy();
  const hooks = kits('kitchen', 'meatHooks')[0], body = kits('kitchen', 'sheetedBody')[0];
  t.expect(Math.hypot(hooks.x - body.x, hooks.z - body.z), 'kitchen: the body lies under the meat hooks').toBeLessThan(0.5);
  // bath: the tub off the wall, wires into it, the fuse board and the telephone
  for (const id of ['tub', 'sink', 'cabinet', 'stool']) t.expect(ids('bath').has(id), `bath: a piece called ${id}`).toBeTruthy();
  const tub = rec('bath').find((r) => r.item.id === 'tub'), rect = ROOMS.bath;
  t.expect(Math.min(tub.x - rect.x0, rect.x1 - tub.x, tub.z - rect.z0, rect.z1 - tub.z), 'bath: the tub stands out in the room').toBeGreaterThan(1.8);
  const wires = kits('bath', 'bathCable');
  t.expect(wires.filter((r) => Math.hypot(r.item.to[0] - tub.x, r.item.to[2] - tub.z) < 0.8 && r.item.to[1] < 0.5).length, 'bath: wires that end in the tub water').toBeGreaterThan(2);
  t.expect(kits('bath', 'bathFuseBox').length + kits('bath', 'bathPhone').length, 'bath: the fuse board and the telephone').toBe(2);

  // the curtain stops a line of sight, and the open side of the tub does not
  t.expect(w.los(6.4, -15.1, 6.4, -12), 'bath: a creature behind the curtain sees through it').toBeFalsy();
  t.expect(w.los(4.6, -13.9, 6.4, -13.9), 'bath: a creature past the curtained end sees into the tub').toBeFalsy();
  t.expect(w.los(6.4, -13.9, 6.4, -12), 'bath: a clear view into the tub from its open side').toBeTruthy();
  // the flour sacks are closed and the right way out
  const V = w.group.position.constructor, cloth = KITS.kitchenSacks({}).slots.fabric, q = cloth.attributes.position, ix = cloth.index, v = [new V(), new V(), new V()];
  let volume = 0;
  for (let i = 0; i < ix.count; i += 3) { v.forEach((p, k) => p.fromBufferAttribute(q, ix.getX(i + k))); volume += v[0].dot(v[1].cross(v[2])) / 6; }
  t.expect(volume, 'kitchen: cubic meters of flour in the sacks').toBeGreaterThan(0.25);
  // what the player takes and reads here
  // (the names saves know the pickups by: one that changes is back on its table in every old save)
  const want = {
    dining: ['pistol@-8.1,-4.7', 'ammo@-2.5,-2.3', 'note dining'],
    kitchen: ['axe@-13.8,-15.6', 'ammo@-6.8,-14.3', 'note kitchen'],
    bath: ['battery@8.8,-10.2', 'note bath'],
  };
  for (const room of MINE) {
    const have = rec(room).filter((r) => r.interact).map((r) => (r.item.pickup ? r.interact.id : 'note ' + r.item.note)).sort();
    t.expect(JSON.stringify(have), `${room}: pickups and notes`).toBe(JSON.stringify(want[room].slice().sort()));
  }

  // the spots and lines the creature scenarios stand creatures on
  for (const [x, z] of [[-5, -5.25], [-6, -4], [-5, -8.5], [-5, -4], [-8, -8.3], [-4, -8.3], [-5, -11.5], [6, -12], [10, -12]]) {
    t.expect(w.nav.isFree(x, z, 0.6), `free floor for a 0.6 m body at ${x}, ${z}`).toBeTruthy();
  }
  for (const [ax, az, bx, bz] of [[-8, -8.3, -4, -8.3], [6, -12, 10, -12], [-5, -4, -5, -8.5], [-2.9, -5.25, -5, -5.25], [-8, -10.6, -8, -16.1]]) {
    t.expect(w.nav.segmentClear(ax, az, bx, bz, 0.6), `a clear line for a 0.6 m body from ${ax}, ${az} to ${bx}, ${bz}`).toBeTruthy();
  }
});

// What each room costs to draw from each of its doorways, flashlight on, and
// from its middle looking eight ways: under 230 draw calls, which leaves the
// whole cast its share of the 500 budget.
scenario('rooms-b-draw-calls', async (t) => {
  const g = await house(t, 35);
  const w = g.world, info = g.renderer.info;
  if (w.dressing.hidden) { t.info('note', 'software renderer: the furniture is not drawn, nothing measured'); return; }
  g.state.flashlightOn = true; g.state.battery = 100;
  // the ally's ghost would walk into a view and be counted with the furniture
  g.cumbert.flush(); g.cumbert._appear = false; g.cumbert._tutStep = 99;
  const measure = async (x, z, yaw) => {
    t.place(x, z, yaw);
    t.step(0.05);
    await frames(g, 1);
    info.autoReset = false; info.reset();
    await frames(g, 1);
    const out = { calls: info.render.calls, tris: info.render.triangles };
    info.autoReset = true;
    return out;
  };
  const specs = Object.values(doorSpecs());
  const report = {};
  for (const room of MINE) {
    const r = w.rooms[room], cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const views = [];
    for (const [a, b, p] of LINKS) {
      if (a !== room && b !== room) continue;
      const s = specs.find((d) => Math.abs((d.isH ? d.c : d.fixed) - p[0]) < 0.01 && Math.abs((d.isH ? d.fixed : d.c) - p[1]) < 0.01);
      const step = WT / 2 + 0.75;
      const x = s.isH ? s.c : s.fixed + (cx > s.fixed ? step : -step), z = s.isH ? s.fixed + (cz > s.fixed ? step : -step) : s.c;
      views.push({ tag: 'door ' + s.id, x, z, yaw: Math.atan2(x - cx, z - cz) });
    }
    const mid = t.freeSpotIn(room);
    for (let k = 0; k < 8; k++) views.push({ tag: 'middle ' + k * 45, x: mid.x, z: mid.z, yaw: k * Math.PI / 4 });
    let most = { calls: 0 };
    for (const v of views) {
      const m = await measure(v.x, v.z, v.yaw);
      if (m.calls > most.calls) most = { ...m, tag: v.tag };
    }
    report[room] = `${most.calls} calls, ${Math.round(most.tris / 1000)}k tris (${most.tag})`;
    t.expect(most.calls, `draw calls in the heaviest view of the ${room}`).toBeLessThan(230);
  }
  t.info('heaviest view per room', report);
});
