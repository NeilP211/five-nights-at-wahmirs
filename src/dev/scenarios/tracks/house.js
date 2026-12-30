// dev/scenarios/tracks/house.js - scenarios for the house track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

// ================================================================ DRESS
// Scenarios for the dressing: furniture colliders, pickups and notes, room
// counts, draw calls, loading and the pooled blood. Keep this block together.

import { loading } from '../../../loading.js';
import { textureStats } from '../../../assets.js';
import { LINKS, WT, DOORS, doorSpecs } from '../../../world/layout.js';
import { KEY_NIGHT } from '../../../core/nights.js';
import { doorClearances, overlap } from '../../../world/placement.js';

// the house with nobody in it, god mode on, every model in
async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await loading.ready;
  await g.world.dressing.ready;
  return g;
}

const frames = (g, n) => new Promise((done) => {
  const until = g.frame + n;
  const tick = () => (g.frame >= until ? done() : setTimeout(tick, 4));
  tick();
});

// stand where a player would, look at it, give the scan a moment
function goTo(t, g, target, label) {
  const at = t.standNear(target);
  if (!at) { t.fail(`${label}: nowhere to stand within reach, in its room, with a clear line to it`); return false; }
  t.place(at.x, at.z, at.yaw);
  t.step(0.1);
  return true;
}

// Every pickup and note can be walked to, is the thing E picks from there, and
// is taken (or read) with E. The two keys only on their nights.
scenario('dress-pickups-reachable', async (t) => {
  const g = await dressedHouse(t, 3);
  const w = g.world;
  const label = (it) => `${it.type} ${it.item || it.noteId} in the ${w.roomAt(it.pos.x, it.pos.z)}`;
  const things = w.interactables.filter((i) => i.type === 'pickup' || i.type === 'note');
  t.expect(things.filter((i) => i.type === 'note').length, 'notes in the house').toBe(9);
  t.expect(things.filter((i) => i.type === 'pickup').length, 'pickups in the house').toBeGreaterThan(11);

  const use = (it) => {
    if (!goTo(t, g, it, label(it))) return;
    if (!t.expect(g.player.nearInteract === it, `${label(it)}: is what E picks from where the player stands`).toBeTruthy()) return;
    t.pressKey('KeyE');
    t.step(0.05);
    if (it.type === 'note') {
      t.expect(g.story.isOpen(), `${label(it)}: opens with E`).toBeTruthy();
      t.pressKey('KeyE');
      t.step(0.05);
      t.expect(g.story.isOpen(), `${label(it)}: closes with E`).toBeFalsy();
    } else {
      t.expect(!!it.taken && it.object.visible === false && !w.interactables.includes(it), `${label(it)}: is taken with E`).toBeTruthy();
    }
  };
  const key = (it) => {
    const night = KEY_NIGHT[it.item];
    g.state.night = night - 1;
    if (!goTo(t, g, it, label(it))) return;
    t.expect(g.player.nearInteract === it, `${label(it)}: offered a night early`).toBeFalsy();
    t.pressKey('KeyE');
    t.step(0.05);
    t.expect(!!it.taken, `${label(it)}: taken a night early`).toBeFalsy();
    if (g.story.isOpen()) g.story.hide();             // E read the note beside it instead
    g.state.night = night;
    use(it);
  };

  const inStudy = (it) => w.roomAt(it.pos.x, it.pos.z) === 'study';
  for (const it of things.filter((i) => !inStudy(i) && !KEY_NIGHT[i.item])) use(it);
  key(things.find((i) => i.item === 'studyKey'));
  t.expect(t.standNear(things.find((i) => i.item === 'cellarKey')), 'a way to the cellar key while the study is locked').toBe(null);
  w.unlock('study');
  t.step(1);
  for (const it of things.filter((i) => inStudy(i) && !KEY_NIGHT[i.item])) use(it);
  key(things.find((i) => i.item === 'cellarKey'));
  t.info('taken or read', things.length);
});

// No furniture collider stands more than 5 cm inside a wall, a doorway
// clearance (0.7 m in front of each door) or another piece, and a 1.1 m wide
// body can walk between every pair of doorways of every room.
scenario('dress-colliders-clear', async (t) => {
  const g = await dressedHouse(t, 4);
  const w = g.world;
  const dress = w.colliders.filter((c) => c.dress);
  t.expect(dress.length, 'furniture colliders').toBeGreaterThan(80);
  const clear = doorClearances();
  let worst = 0;
  for (const a of dress) {
    for (const c of clear) {
      const d = overlap(a, c);
      if (d > 0.05) t.fail(`${a.dress} ${a.what} is ${d.toFixed(2)} m into the clearance of doorway ${c.id}`);
    }
    for (const b of w.colliders) {
      if (b === a || b.door || (b.dress && dress.indexOf(b) < dress.indexOf(a))) continue;
      const d = overlap(a, b);
      worst = Math.max(worst, d);
      if (d > 0.05) t.fail(`${a.dress} ${a.what} overlaps ${b.dress ? b.what : 'a wall'} by ${d.toFixed(2)} m`);
    }
    t.expect(a.h > 0.1 && a.h < 3.4, `${a.dress} ${a.what}: top height ${a.h}`).toBeTruthy();
  }
  t.info('worst overlap (m)', +worst.toFixed(3));

  // a point just inside `room` at each of its doorways
  const specs = Object.values(doorSpecs());
  const inside = (room, p) => {
    const s = specs.find((d) => Math.abs((d.isH ? d.c : d.fixed) - p[0]) < 0.01 && Math.abs((d.isH ? d.fixed : d.c) - p[1]) < 0.01);
    const r = w.rooms[room], step = WT / 2 + 0.75;
    if (s.isH) return { x: s.c, z: s.fixed + (r.z0 + r.z1 > 2 * s.fixed ? step : -step), id: s.id };
    return { x: s.fixed + (r.x0 + r.x1 > 2 * s.fixed ? step : -step), z: s.c, id: s.id };
  };
  let pairs = 0;
  for (const room in w.rooms) {
    // a sealed doorway never opens: nobody walks to it
    const doors = LINKS.filter((l) => l[0] === room || l[1] === room).map((l) => inside(room, l[2])).filter((d) => !DOORS.sealed.includes(d.id));
    for (const d of doors) t.expect(w.nav.isFree(d.x, d.z, 0.55), `${room}: 0.55 m of room just inside doorway ${d.id}`).toBeTruthy();
    for (let i = 0; i < doors.length; i++) for (let j = i + 1; j < doors.length; j++) {
      const a = doors[i], b = doors[j];
      const path = w.nav.findPath(a.x, a.z, b.x, b.z, { radius: 0.55, canPassDoor: () => false });
      pairs++;
      if (!path || path.partial) t.fail(`${room}: no 1.1 m wide way from doorway ${a.id} to doorway ${b.id}`);
    }
  }
  t.info('doorway pairs walked', pairs);
});

// Every room has at least 10 placed objects (the foyer and the hall 15), every
// one of them arrived, and each room has something to name it by.
scenario('dress-rooms-furnished', async (t) => {
  const g = await dressedHouse(t, 5);
  const D = g.world.dressing;
  t.expect(loading.failed.length, 'files that did not load: ' + loading.failed.join(', ')).toBe(0);
  const counts = {};
  for (const [name, R] of Object.entries(D.rooms)) {
    counts[name] = R.objects;
    t.expect(R.objects, `objects in the ${name}`).toBeGreaterThan(name === 'foyer' || name === 'hall' ? 14 : 9);
    t.expect(R.dressed, `the ${name} is dressed`).toBeTruthy();
    for (const r of R.records) {
      if (r.kind === 'model' && !r.instanced) t.expect(!!r.object, `${name}: ${r.model} arrived`).toBeTruthy();
      if (r.kind === 'pickup') t.expect(r.group.children.length > 1, `${name}: pickup ${r.item.pickup} has a mesh`).toBeTruthy();
    }
    t.expect(R.group.children.some((c) => c.isMesh && c.name.startsWith('kit:')), `${name}: merged kit meshes`).toBeTruthy();
  }
  t.info('objects', counts);
  t.info('build ms', D.timing);
});

// The furniture colliders exist when the World constructor returns, before any
// model file has arrived and before the first frame: the list taken there is
// the list after loading, and the nav grid was baked with it.
scenario('dress-colliders-before-first-frame', async (t) => {
  const g = t.start({ seed: 6, god: true });
  t.freezeNight();
  const w = g.world, D = w.dressing;
  const now = () => JSON.stringify(w.colliders.filter((c) => c.dress).map((c) => [c.minX, c.maxX, c.minZ, c.maxZ, c.h]));
  t.expect(D.syncColliders.length, 'furniture colliders made in the constructor').toBeGreaterThan(80);
  t.expect(now() === JSON.stringify(D.syncColliders), 'colliders now are the ones from the constructor').toBeTruthy();
  await loading.ready;
  await D.ready;
  t.step(1);
  t.expect(now() === JSON.stringify(D.syncColliders), 'colliders after loading are the ones from the constructor').toBeTruthy();
  t.expect(w.colliders.length, 'collider count after loading').toBe(D.colliders);
  const table = w.colliders.find((c) => c.dress === 'dining' && c.what === 'table');
  t.expect(w.nav.isFree((table.minX + table.maxX) / 2, (table.minZ + table.maxZ) / 2, 0.3), 'the nav grid lets a creature stand in the dining table').toBeFalsy();
  t.expect(w.los(-8.2, -3.2, -8.2, -7.2), 'a creature sees over the dining table').toBeTruthy();
  const hutch = w.colliders.find((c) => c.dress === 'dining' && c.what === 'hutch');
  t.expect(w.los((hutch.minX + hutch.maxX) / 2, hutch.maxZ + 0.5, (hutch.minX + hutch.maxX) / 2, hutch.minZ - 0.5), 'a creature sees through the tall hutch').toBeFalsy();
});

// Draw calls and triangles looking around every room, against the budget of
// 500 draw calls, then the heaviest view again with one of every creature in it.
scenario('dress-draw-calls', async (t) => {
  const g = await dressedHouse(t, 7);
  const w = g.world, info = g.renderer.info;
  // Without a GPU a frame of the dressed house takes seconds: look four ways
  // round the two finished rooms only, and leave the cast out.
  const software = w.dressing.hidden;
  w.dressing.show();
  g.state.flashlightOn = true; g.state.battery = 100;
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
  const rooms = {};
  let worst = { calls: 0 };
  for (const name in w.rooms) {
    if (name === 'nursery') continue;                 // sealed: nobody stands in it
    if (software && name !== 'foyer' && name !== 'hall') continue;
    const spot = t.freeSpotIn(name);
    let most = { calls: 0, tris: 0 };
    const ways = software ? 4 : 8;
    for (let k = 0; k < ways; k++) {
      const yaw = k * 2 * Math.PI / ways;
      const m = await measure(spot.x, spot.z, yaw);
      if (m.calls > most.calls) most = m;
      if (m.calls > worst.calls) worst = { ...m, room: name, x: spot.x, z: spot.z, yaw };
    }
    rooms[name] = most.calls + ' calls, ' + Math.round(most.tris / 1000) + 'k tris';
    t.expect(most.calls, `draw calls in the ${name}`).toBeLessThan(501);
  }
  t.info('heaviest view per room', rooms);
  if (software) { t.info('note', 'software renderer: foyer and hall only, no cast'); return; }

  // the whole cast, three meters ahead in the heaviest view
  const types = ['shambler', 'screamer', 'stalker', 'cumshas', 'peal', 'sickle', 'jeyan'];
  types.forEach((type, i) => {
    const a = worst.yaw + (i - 3) * 0.16;
    const p = w.nav.nearestFree(worst.x - Math.sin(a) * 3.2, worst.z - Math.cos(a) * 3.2, 0.3, 3) || worst;
    const e = t.spawn(type, p.x, p.z);
    if (e) { e.update = () => {}; e.group.visible = true; }
  });
  await new Promise((r) => setTimeout(r, 2500));      // their model files
  const cast = await measure(worst.x, worst.z, worst.yaw);
  t.info('heaviest view', `${worst.room}: ${worst.calls} calls, with the cast ${cast.calls} calls, ${Math.round(cast.tris / 1000)}k tris`);
  t.expect(cast.calls, 'draw calls in the heaviest view with the cast').toBeLessThan(501);
  t.info('shader programs', info.programs.length);
});

// loading.js reaches 1 and resolves once every model and texture is in (B71),
// and each texture image is held once however many materials use it (B68).
scenario('dress-loading-ready', async (t) => {
  const g = t.start({ seed: 8, god: true });
  t.freezeNight();
  const seen = [];
  loading.onChange((l) => seen.push(l.progress));
  await loading.ready;
  t.expect(loading.done, 'loading.done').toBeTruthy();
  t.expect(loading.progress, 'loading.progress').toBe(1);
  t.expect(loading.pending, 'files still pending').toBe(0);
  t.expect(loading.failed.length, 'files that failed: ' + loading.failed.join(', ')).toBe(0);
  t.expect(seen.every((p, i) => i === 0 || p >= seen[i - 1]), 'progress never goes down').toBeTruthy();
  const D = g.world.dressing;
  t.expect(Object.values(D.rooms).every((R) => R.dressed), 'every room is dressed when loading.ready resolves').toBeTruthy();

  const m = g.world.mats;
  t.expect(m.wall.map !== m.ceil.map && m.wall.map.source === m.ceil.map.source, 'wall and ceiling share one plaster image').toBeTruthy();
  t.expect(m.wall.map.source.data, 'the shared image has arrived').toBeTruthy();
  const stats = textureStats();
  t.expect(stats.textures, 'textures made from files').toBeGreaterThan(stats.images);
  // one upload per image: every texture of a file points at the same source
  const sources = new Map();
  g.scene.traverse((o) => {
    for (const mat of [].concat(o.material || [])) for (const key of ['map', 'normalMap', 'roughnessMap']) {
      const tex = mat[key];
      if (!tex || !tex.source || !tex.source.data || !tex.source.data.src) continue;
      const url = tex.source.data.src;
      if (!sources.has(url)) sources.set(url, new Set());
      sources.get(url).add(tex.source);
    }
  });
  for (const [url, set] of sources) t.expect(set.size, 'copies of ' + url.split('/').pop()).toBe(1);
  t.info('images', stats.images);
  t.info('textures sharing them', stats.textures);
});

// Blood: a long fight makes no new materials, textures or geometry (B67).
scenario('dress-blood-pooled', async (t) => {
  const g = await dressedHouse(t, 9);
  const w = g.world, mem = g.renderer.info.memory;
  for (let i = 0; i < 80; i++) w.bloodSpatter(0, 4, 0.7);
  for (let i = 0; i < 30; i++) w._floorDecal('blood', 1, 4, 2, i * 29 % 89 + 1);
  t.step(0.2);
  await frames(g, 2);
  const before = { geometries: mem.geometries, textures: mem.textures, children: w.group.children.length };
  for (let i = 0; i < 400; i++) w.bloodSpatter(Math.random() * 4 - 2, 4 + Math.random(), 0.5 + Math.random());
  for (let i = 0; i < 200; i++) w._floorDecal('blood', Math.random() * 4 - 2, 5, 2, i * 29 % 89 + 1);
  t.step(0.2);
  await frames(g, 2);
  t.expect(mem.geometries, 'geometries after 400 more hits').toBe(before.geometries);
  t.expect(mem.textures, 'textures after 400 more hits').toBe(before.textures);
  t.expect(w.group.children.length, 'meshes in the world after 400 more hits').toBe(before.children);
  const mats = new Set(w._gore.spatters.map((s) => s.material));
  t.expect(mats.size, 'spatter materials').toBeLessThan(5);
  t.expect(w._gore.spatters.length, 'spatter meshes').toBe(60);
});

// The broken primitive props are gone (B72 to B84): what stands there now is a
// real model or kit piece, on the floor or on its table, not in a wall.
scenario('dress-props-real', async (t) => {
  const g = await dressedHouse(t, 10);
  const w = g.world, D = w.dressing;
  const rec = (room, id) => D.rooms[room].records.find((r) => r.item.id === id);
  const tris = (obj) => { let n = 0; obj.traverse((o) => { if (o.isMesh) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; };
  const world = (obj) => new g.THREE.Box3().setFromObject(obj);

  // B72: everything laid on the dining table lies on it, inside its edge
  const table = rec('dining', 'table'), top = world(table.object);
  let laid = 0;
  for (const r of D.rooms.dining.records) {
    if (r.base !== table) continue;
    laid++;
    t.expect(r.x > top.min.x && r.x < top.max.x && r.z > top.min.z && r.z < top.max.z, `dining: ${r.model || r.kit} is over the table`).toBeTruthy();
    t.expect(r.y > 0.7 && r.y < 0.95, `dining: ${r.model || r.kit} rests at table height (${r.y.toFixed(2)})`).toBeTruthy();
  }
  t.expect(laid, 'things laid on the dining table').toBeGreaterThan(7);

  // B81: tables are table height
  for (const R of Object.values(D.rooms)) for (const r of R.records) {
    if (r.model && w.dressing && r.kind === 'model' && !r.base && /table|console|desk/.test(r.model) && (r.item.on || 'floor') === 'floor') {
      t.expect(r.top, `${R.name}: top of ${r.model}`).toBeLessThan(0.96);
    }
  }

  // B73, B74: the bath basin stands on the floor against the wall, the mirror hangs in front of the wall
  const sink = world(rec('bath', 'sink').object);
  t.expect(sink.min.y, 'bath basin: foot height').toBeCloseTo(0, 0.02);
  t.expect(sink.max.y, 'bath basin: rim height').toBeGreaterThan(0.8);
  t.expect(sink.min.x, 'bath basin: back against the west wall').toBeCloseTo(w.rooms.bath.x0 + WT / 2, 0.06);
  const cabinet = D.rooms.bath.records.find((r) => r.kit === 'medicineCabinet');
  t.expect(cabinet.x, 'bath mirror: in front of the wall face').toBeGreaterThan(w.rooms.bath.x0 + WT / 2);
  t.expect(D.rooms.bath.group.children.some((c) => c.name === 'kit:mirror'), 'bath mirror glass is drawn').toBeTruthy();

  // B76: the fire axe is a model, on the wall, takeable
  const axe = w.axePickup;
  t.expect(tris(axe.object), 'triangles in the fire axe').toBeGreaterThan(1000);
  const ab = world(axe.object.children.find((c) => c.isGroup));
  t.expect(ab.min.x, 'fire axe: clear of the wall face').toBeGreaterThan(w.rooms.kitchen.x0 + WT / 2 - 0.01);
  t.expect(ab.max.y - ab.min.y, 'fire axe: length on the wall').toBeGreaterThan(0.5);

  // B80: the sofa, the armchair and the tub are textured pieces, not black boxes
  for (const [room, id] of [['parlor', 'sofa'], ['parlor', 'piano'], ['master', 'bed'], ['study', 'desk']]) {
    const r = rec(room, id);
    let textured = false;
    r.object.traverse((o) => { if (o.isMesh && o.material.map) textured = true; });
    t.expect(textured && tris(r.object) > 800, `${room} ${id} is a textured model`).toBeTruthy();
  }
  t.expect(D.rooms.bath.group.children.some((c) => c.name === 'kit:enamel'), 'the tub has its enamel').toBeTruthy();

  // B84: what lies in the kitchen is a body under a sheet, and it is gone after the change
  const body = w.kitchenBody;
  t.expect(tris(body), 'triangles in the sheeted body').toBeGreaterThan(1500);
  const bb = world(body);
  t.expect(bb.max.y, 'sheeted body: height').toBeGreaterThan(0.2);
  t.expect(Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z), 'sheeted body: length').toBeGreaterThan(1.6);
  t.expect(body.visible, 'the body lies there before the change').toBeTruthy();
  w.applyChange();
  t.expect(body.visible, 'the body is gone after the change').toBeFalsy();
  t.expect(D.conditional.filter((r) => r.item.when === 'changed').every((r) => r.group.visible), 'the smears appear after the change').toBeTruthy();

  // the wardrobe the screamer waits in has a doorstep
  const wd = w.parlorWardrobe;
  t.expect(!!w.nav.nearestFree(wd.position.x + Math.sin(wd.rotation.y) * 0.8, wd.position.z + Math.cos(wd.rotation.y) * 0.8, 0.45), 'free floor in front of the parlor wardrobe').toBeTruthy();
});
