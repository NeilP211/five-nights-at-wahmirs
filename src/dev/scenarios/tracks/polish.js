// dev/scenarios/tracks/polish.js - scenarios for close-up looks.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// What they hold the small things to:
//   polish-candles-are-wax      every candle in the house, burning or burned out,
//                               is matte wax with a hollow top and a dark wick,
//                               stands on what it stands on, and a taper only
//                               glows while its lamp is lit
//   polish-books-are-books      a book has boards that overhang a paler block of
//                               pages and a rounded spine, piles differ in size
//                               and colour, and no pile lies in a wall or in the air
//   polish-stair-stone          the arches, piers and flags of the cellar stair are
//                               stone: a grain, a tone to every block and dark
//                               joints, by the flashlight and by the red from below
//   polish-listener-is-seen     whatever stands at a hiding place and listens shows
//                               from inside: a wardrobe's doors stir and its gap
//                               changes, a shadow crosses the strip under a bed,
//                               and both are still again when it has gone

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { candle } from '../../../world/kits/wax.js';
import { book, bookPile } from '../../../world/kits/books.js';
import { KITS } from '../../../world/dresskit.js';
import { WT } from '../../../world/layout.js';

// the house with everything in it and nobody else about
async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await g.loaded;
  await loading.ready;
  await g.world.dressing.ready;
  t.step(0.5);
  return g;
}

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// what one candle of the kit is, read off its geometry (meters)
function measure(geo) {
  const p = geo.attributes.position, c = geo.attributes.color;
  let low = Infinity, top = -Infinity, reach = 0, axisTop = -Infinity, wickTop = -Infinity, pale = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), l = luma(c.getX(i), c.getY(i), c.getZ(i));
    low = Math.min(low, y); reach = Math.max(reach, r);
    if (l < 0.02) wickTop = Math.max(wickTop, y);          // charred: only the wick is this dark
    else { top = Math.max(top, y); pale = Math.max(pale, l); if (r < 1e-4) axisTop = Math.max(axisTop, y); }
  }
  return { low, top, reach, hollow: top - axisTop, wick: wickTop - axisTop, pale };
}

scenario('polish-candles-are-wax', async (t) => {
  // the kit by itself: a stub and a taper
  const stub = measure(candle({ height: 0.08, radius: 0.026, seed: 3, pool: 0.05 }));
  const taper = measure(candle({ height: 0.13, radius: 0.0175, seed: 4, lit: true }));
  t.info('a stub', stub); t.info('a taper', taper);
  for (const [name, m, h] of [['stub', stub, 0.08], ['taper', taper, 0.13]]) {
    t.expect(m.low, `the ${name} stands on its foot (lowest point)`).toBeCloseTo(0, 1e-4);
    t.expect(m.top, `the ${name} is as tall as asked`).toBeCloseTo(h, 0.004);
    t.expect(m.hollow, `the top of the ${name} is burned into a hollow (meters deep)`).toBeGreaterThan(0.004);
    t.expect(m.wick, `the wick of the ${name} stands up out of the hollow (meters)`).toBeGreaterThan(0.004);
    t.expect(m.pale, `the wax of the ${name} is pale`).toBeGreaterThan(0.3);
  }
  t.expect(stub.reach, 'the stub stands in a pool of its own wax, wider than itself').toBeGreaterThan(0.035);
  t.expect(taper.reach, 'the taper has none').toBeLessThan(0.03);

  const g = await dressedHouse(t, 51), w = g.world;
  // every burned out candle the room tables place is drawn in wax
  const KITS = ['candle', 'vigil', 'candleHuddle'];
  let placed = 0;
  for (const [room, R] of Object.entries(w.dressing.rooms)) {
    const mine = R.records.filter((r) => KITS.includes(r.item.kit));
    if (!mine.length) continue;
    placed += mine.length;
    const mesh = R.group.children.find((o) => o.isMesh && o.name === 'kit:wax');
    if (!t.expect(!!mesh, `the ${room} draws its candles in wax`).toBe(true)) continue;
    const m = mesh.material;
    t.expect(m.roughness, `the wax in the ${room} is matte (roughness)`).toBeGreaterThan(0.6);
    t.expect(m.metalness, `the wax in the ${room} is no metal`).toBe(0);
    t.expect(m.envMapIntensity, `the wax in the ${room} mirrors nothing (reflection strength)`).toBeLessThan(0.2);
    t.expect(luma(m.emissive.r, m.emissive.g, m.emissive.b) * m.emissiveIntensity, `a candle that is out in the ${room} gives off no light`).toBe(0);
    // each one stands on what it was put on: its foot at the height the dresser settled it at
    mesh.geometry.computeBoundingBox();
    const floor = Math.min(...mine.map((r) => r.y));
    t.expect(mesh.geometry.boundingBox.min.y, `the lowest candle of the ${room} stands on its surface (y, meters)`).toBeCloseTo(floor, 0.002);
  }
  t.info('burned out candles placed', placed);
  t.expect(placed, 'burned out candles in the house').toBeGreaterThan(12);

  // every fitting that burns candles: wax that takes the light, and glows only while the lamp is lit
  const tapers = [];
  w.group.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'taper') tapers.push(o); });
  t.info('fittings that burn candles', tapers.length);
  t.expect(tapers.length, 'fittings with burning candles').toBeGreaterThan(6);
  for (const o of tapers) {
    t.expect(o.material.roughness, 'a burning candle is matte wax too (roughness)').toBeGreaterThan(0.6);
    t.expect(!!o.geometry.attributes.color, 'a burning candle has its wick and its wax in one piece').toBe(true);
  }
  const lamp = w.lights.find((l) => l.def.kind === 'candle' && l.on), wax = lamp && lamp.def.glow.find((m) => m.name === 'taper');
  t.expect(!!wax, 'a candle fitting has wax among its glowing parts').toBe(true);
  if (wax) {
    t.place(lamp.pos.x, lamp.pos.z + 1.2, 0);
    t.step(1);
    t.expect(wax.emissiveIntensity, 'the wax under a flame glows').toBeGreaterThan(0.2);
    lamp.on = false;
    t.step(3);
    t.expect(wax.emissiveIntensity, 'a candle that has gone out does not glow').toBeLessThan(0.02);
    lamp.on = true;
    t.step(3);
    t.expect(wax.emissiveIntensity, 'lit again, it glows again').toBeGreaterThan(0.2);
  }
});

// the box of the vertices of a geometry that pass `keep(luma)`: { x0, x1, y0, y1, z0, z1, n }
function extent(geo, keep = () => true) {
  const p = geo.attributes.position, c = geo.attributes.color, b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity, n: 0 };
  for (let i = 0; i < p.count; i++) {
    if (!keep(luma(c.getX(i), c.getY(i), c.getZ(i)))) continue;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); b.z0 = Math.min(b.z0, z); b.z1 = Math.max(b.z1, z); b.n++;
  }
  return b;
}

const PAGE = 0.25;      // paper is paler than this, every binding (cloth, calf, gilt) darker

scenario('polish-books-are-books', async (t) => {
  // one book by itself, twelve times: boards, pages, spine
  const sizes = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const g = book(seed), all = extent(g), pages = extent(g, (l) => l > PAGE), cover = extent(g, (l) => l <= PAGE);
    const what = `book ${seed}`;
    t.expect(all.y0, `${what} lies on its back board`).toBeCloseTo(0, 1e-4);
    t.expect(pages.n, `${what} has pages paler than its binding`).toBeGreaterThan(0);
    t.expect(Math.min(pages.x0 - cover.x0, cover.x1 - pages.x1), `${what}: its boards overhang the pages at head and tail (meters)`).toBeGreaterThan(0.002);
    t.expect(pages.z0 - cover.z0, `${what}: its boards overhang the pages at the fore-edge (meters)`).toBeGreaterThan(0.002);
    t.expect(pages.y0, `${what}: the pages lie between the boards`).toBeGreaterThan(0.002);
    t.expect(cover.y1 - pages.y1, `${what}: and under the upper board (meters)`).toBeGreaterThan(0.002);
    t.expect(cover.z1 + cover.z0, `${what}: its spine is rounded, out past the boards (meters)`).toBeGreaterThan(0.003);
    sizes.add(Math.round((all.x1 - all.x0) * 100) + 'x' + Math.round((all.y1 - all.y0) * 200));
  }
  t.info('sizes among twelve books (cm long x half cm thick)', [...sizes]);
  t.expect(sizes.size, 'different sizes among twelve books').toBeGreaterThan(5);

  const g = await dressedHouse(t, 52), w = g.world, T = g.THREE;
  let piles = 0, rooms = 0;
  const m = new T.Matrix4(), box = new T.Box3();
  for (const [room, R] of Object.entries(w.dressing.rooms)) {
    const mine = R.records.filter((r) => r.item.kit === 'books' || r.item.kit === 'bookRow');
    if (!mine.length) continue;
    rooms++; piles += mine.length;
    const mesh = R.group.children.find((o) => o.isMesh && o.name === 'kit:books');
    if (!t.expect(!!mesh, `the ${room} draws its books as books`).toBe(true)) continue;
    t.expect(mesh.material.roughness, `cloth and paper in the ${room} are matte (roughness)`).toBeGreaterThan(0.7);
    const rect = w.rooms[room];
    for (const r of mine) {
      // the pile as the dresser placed it: on its surface, and inside the walls of its room
      const geo = KITS[r.item.kit](r.item).slots.books;
      geo.applyMatrix4(m.makeRotationY(r.yaw).setPosition(r.x, r.y, r.z));
      geo.computeBoundingBox(); box.copy(geo.boundingBox);
      const where = `the ${r.item.kit} in the ${room} at ${r.x.toFixed(2)}, ${r.z.toFixed(2)}`;
      t.expect(box.min.y, `${where} lies on what it was put on (y, meters)`).toBeCloseTo(r.y, 0.002);
      const inWall = Math.max(rect.x0 + WT / 2 - box.min.x, box.max.x - (rect.x1 - WT / 2), rect.z0 + WT / 2 - box.min.z, box.max.z - (rect.z1 - WT / 2));
      t.expect(inWall, `${where}: how far it reaches into a wall (meters)`).toBeLessThan(0.005);
      geo.dispose();
    }
  }
  t.info('piles and rows', { piles, rooms });
  t.expect(piles, 'piles and rows of books in the house').toBeGreaterThan(12);

  // no two piles alike: the colours of five piles of the study
  const hues = new Set();
  for (let seed = 1; seed <= 5; seed++) {
    const c = bookPile({ count: 4, seed }, true).attributes.color;
    for (let i = 0; i < c.count; i += 24) if (luma(c.getX(i), c.getY(i), c.getZ(i)) <= PAGE) hues.add([c.getX(i), c.getY(i), c.getZ(i)].map((v) => Math.round(v * 12)).join());
  }
  t.info('distinct binding colours in five piles', hues.size);
  t.expect(hues.size, 'distinct binding colours in five piles of four').toBeGreaterThan(8);
});

// draw a frame now and read it back small: (x, y) -> luma, 0 to 255
const W = 320, H = 180;
function picture(g) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0, {});
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);   // same task: the canvas still holds the frame
  const px = ctx.getImageData(0, 0, W, H).data;
  return (x, y) => { const o = 4 * (y * W + x); return luma(px[o], px[o + 1], px[o + 2]); };
}

// The runner's window is 320 by 180, where a grain is smaller than a pixel: draw
// at the size a player sees (the picture is still read back small) while fn runs.
function atPlaySize(g, fn) {
  const was = g.renderer.getSize(new g.THREE.Vector2());
  const set = (w, h) => { g.renderer.setSize(w, h, false); g.postfx.setSize(w, h); };
  set(1280, 720);
  try { return fn(); } finally { set(was.x, was.y); }
}

// The grain of `mesh` as the picture shows it within `reach` meters: over every
// point of it whose four neighbours two pixels off are on it too, how far the
// point is from their mean, as a share of that mean. A surface in one flat tone
// scores next to nothing however the light falls off across it.
function grainOf(g, mesh, reach) {
  const T = g.THREE, ray = new T.Raycaster(), at = picture(g), on = new Uint8Array(W * H), v = new T.Vector2();
  g.camera.updateMatrixWorld(true);
  ray.far = reach;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    ray.setFromCamera(v.set((x + 0.5) / W * 2 - 1, 1 - (y + 0.5) / H * 2), g.camera);
    if (ray.intersectObject(mesh, false).length) on[y * W + x] = 1;
  }
  let sum = 0, n = 0, light = 0;
  for (let y = 2; y < H - 2; y += 2) for (let x = 2; x < W - 2; x += 2) {
    if (!(on[y * W + x] && on[y * W + x - 2] && on[y * W + x + 2] && on[(y - 2) * W + x] && on[(y + 2) * W + x])) continue;
    const round = (at(x - 2, y) + at(x + 2, y) + at(x, y - 2) + at(x, y + 2)) / 4;
    sum += Math.abs(at(x, y) - round) / (round + 4); light += at(x, y); n++;
  }
  return { pixels: n, mean: +(light / (n || 1)).toFixed(1), grain: +(sum / (n || 1)).toFixed(3) };
}

// The stone as it was, a smooth slab in one grey, scored 0.08 by the flashlight and
// 0.156 in the red light; dressed blocks score 0.208 and 0.233.
const GRAIN_LIT = 0.14, GRAIN_RED = 0.19;

scenario('polish-stair-stone', async (t) => {
  const g = await dressedHouse(t, 53), w = g.world;
  const stone = w.group.children.find((o) => o.name === 'cellar:stone');
  if (!t.expect(!!stone, 'the cellar stair has its stone').toBe(true)) return;
  const m = stone.material, c = stone.geometry.attributes.color;
  t.expect(!!(m.map && m.normalMap), 'the stone has a grain: a colour map and a relief').toBe(true);
  // a tone to every block, and joints darker than any block
  const tones = new Set();
  let dark = 0;
  for (let i = 0; i < c.count; i++) {
    const l = luma(c.getX(i), c.getY(i), c.getZ(i));
    tones.add(Math.round(l * 40));
    if (l < 0.2) dark++;
  }
  t.info('stone', { vertices: c.count, tones: tones.size, 'vertices down in a joint': dark });
  t.expect(tones.size, 'different tones among the blocks').toBeGreaterThan(12);
  t.expect(dark, 'vertices at the bottom of a joint').toBeGreaterThan(200);
  if (g.postfx.image.software) { t.info('note', 'software renderer: the pixels were not read'); return; }

  for (const d of w.doors) { if (d.sealed) continue; d.locked = false; d.lockedBy = null; w.openDoor(d); }
  t.step(1.5);
  // by the flashlight, from the vestibule, where the piers of the mouth stand either side
  t.place(7.6, 3.5, -Math.PI / 2);
  g.state.battery = 100; g.state.flashlightOn = true;
  t.step(1);
  const lit = atPlaySize(g, () => grainOf(g, stone, 2.2));
  t.info('by the flashlight, from the vestibule', lit);
  t.expect(lit.pixels, 'points of stone in the picture from the vestibule').toBeGreaterThan(150);
  t.expect(lit.grain, 'the grain of the stone by the flashlight (one flat grey scored 0.08)').toBeGreaterThan(GRAIN_LIT);
  // by the red from below alone, a third of the way down: the rib overhead
  t.place(9.8, 3.5, -Math.PI / 2);
  g.camera.position.y = 1.7 + w.floorY(9.8, 3.5);
  g.camera.rotation.x = 0.1;
  g.state.flashlightOn = false;
  t.step(1);
  g.camera.position.y = 1.7 + w.floorY(9.8, 3.5);
  const red = atPlaySize(g, () => grainOf(g, stone, 4.5));
  t.info('by the red from below, on the flight', red);
  t.expect(red.pixels, 'points of stone in the picture from the flight').toBeGreaterThan(40);
  t.expect(red.grain, 'the grain of the stone in the red light (one flat grey scored 0.156)').toBeGreaterThan(GRAIN_RED);
});

scenario('polish-listener-is-seen', async (t) => {
  const g = await dressedHouse(t, 54), w = g.world, d = g.enemies.director, T = g.THREE;
  const DT = 1 / 60, gpu = !g.postfx.image.software;
  // one tick of the game, and of the visit: the night is frozen here, so the director is run by hand
  const tick = () => { t.step(DT, DT); if (d._search) d._lookInside(DT, { state: g.state, player: g.player }); };
  const lights = () => { let n = 0; g.scene.traverse((o) => { if (o.isLight) n++; }); return n; };
  const count = () => ({ lights: lights(), programs: g.renderer.info.programs.length });
  const spots = {
    wardrobe: w.hidingSpots.find((s) => s.type !== 'bed' && w.roomAt(s.enter.x, s.enter.z) === 'hall'),
    bed: w.hidingSpots.find((s) => s.type === 'bed'),
  };
  for (const [kind, spot] of Object.entries(spots)) {
    if (!t.expect(!!spot, `the house has a ${kind} to hide in`).toBe(true)) continue;
    t.place(spot.enter.x, spot.enter.z, Math.atan2(spot.enter.x - spot.pos.x, spot.enter.z - spot.pos.z));
    g.player._enterHide(spot);
    t.step(3);
    const place = g.player.hiding.place, signs = place && place.signs;
    if (!t.expect(!!(signs && (signs.leaves || signs.shadow)), `the ${kind} can show somebody at it`).toBe(true)) continue;
    g.postfx.render(0);
    const before = count();
    // what shows, as one number: the width of the gap against its width at rest, or the shadow's strength
    const rest = signs.leaves ? signs.leaves[1].position.x - signs.leaves[0].position.x : 0;
    const shown = () => (signs.leaves ? signs.leaves[1].position.x - signs.leaves[0].position.x - rest : (signs.shadow.visible ? signs.shadow.material.color.r : 0));
    t.expect(shown(), `the ${kind} is still with nobody there`).toBe(0);

    // somebody comes to it and listens
    const out = new T.Vector3(spot.enter.x - spot.pos.x, 0, spot.enter.z - spot.pos.z).normalize();
    const from = w.nav.nearestFree(spot.enter.x + out.x * 0.9, spot.enter.z + out.z * 0.9, 0.5) || spot.enter;
    const e = t.spawn('shambler', from.x, from.z);
    e.sleepT = 0; e.attackCd = 99;
    d._search = { e, spot, t: 0, at: w.nav.nearestFree(spot.enter.x, spot.enter.z, e.radius) || spot.enter };
    e._patrol = d._search.at; e._restT = 0;
    let least = 0, most = 0, across = [Infinity, -Infinity], secs = 0, changed = null;
    for (let i = 0; i < 60 * 30 && d._search && d._search.t < 4.8; i++) {
      tick();
      if (!(d._search && d._search.t > 0)) continue;
      secs = d._search.t;
      least = Math.min(least, shown()); most = Math.max(most, shown());
      if (signs.shadow && signs.shadow.visible) { across[0] = Math.min(across[0], signs.shadow.position.x); across[1] = Math.max(across[1], signs.shadow.position.x); }
      // once, mid way: is it in the picture? The same instant drawn with the sign and without it.
      if (gpu && changed === null && secs > 1.2) {
        const withIt = picture(g), was = signs.leaves ? signs.leaves.map((m) => [m.position.x, m.rotation.y]) : null;
        if (signs.leaves) signs.leaves.forEach((m, k) => { m.position.x = (k ? 1 : -1) * rest / 2; m.rotation.y = 0; }); else signs.shadow.visible = false;
        const without = picture(g);
        if (signs.leaves) signs.leaves.forEach((m, k) => { m.position.x = was[k][0]; m.rotation.y = was[k][1]; }); else signs.shadow.visible = true;
        changed = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.abs(withIt(x, y) - without(x, y)) > 6) changed++;
      }
    }
    t.expect(secs, `seconds something stood and listened at the ${kind}`).toBeGreaterThan(4.5);
    if (signs.leaves) {
      t.info('wardrobe: the gap, narrowest and widest against its rest (m)', [+least.toFixed(4), +most.toFixed(4)]);
      t.expect(least, 'the gap narrows as a door is leant on (meters)').toBeLessThan(-0.012);
      t.expect(most, 'and widens as the doors are drawn apart (meters)').toBeGreaterThan(0.012);
      t.expect(most - least, 'the gap changes a little, not a lot (meters)').toBeLessThan(0.09);
    } else {
      t.info('bed: the shadow, its strength and how far it went across (m)', [+most.toFixed(2), +(across[1] - across[0]).toFixed(2)]);
      t.expect(most, 'a shadow lies on the strip of light (0 none, 1 black)').toBeGreaterThan(0.5);
      t.expect(across[1] - across[0], 'and crosses it (meters)').toBeGreaterThan(0.5);
    }
    if (gpu) {
      t.info(`${kind}: points of the picture it changes`, changed);
      t.expect(changed, `points of the picture from inside the ${kind} that show it (of ${W * H})`).toBeGreaterThan(120);
    }
    g.postfx.render(0);
    const during = count();
    t.expect(during.lights, `lights in the scene while the ${kind} shows it (no new light)`).toBe(before.lights);
    t.expect(during.programs, `shaders compiled while the ${kind} shows it (no new shader)`).toBe(before.programs);

    // it goes away again: everything settles
    d._search = null;
    t.clearEnemies();
    t.step(2.5);
    t.expect(Math.abs(shown()), `the ${kind} is still again once it has gone`).toBeLessThan(0.002);
    g.player.hidden = false;
    t.step(1);
  }
});

// ---- visual3: what the look of the shipped house still gets wrong, where it can be measured.
//   visual3-doors-stay-mahogany-from-afar    red wood is not pink across a room
//   visual3-picture-is-not-a-white-sheet     the foyer landscape under the flashlight
//   visual3-cellar-floor-has-no-ember        no glowing blob on the wet patch
//   visual3-blood-pool-spreads               a pool grows, it does not pop in
//   visual3-beam-from-the-hand-that-holds-it the beam and the flashlight are on one side
//   visual3-pause-menu-keeps-its-shape       "click again" moves nothing
//   visual3-sconce-has-a-flame-in-it         the lit glass is hot in the middle, not one white shape
//   visual3-armoires-keep-their-colour-from-afar  brown wood and green paint, not pale grey

// The mean colour, and the spread of lightness over the mean, of a flat patch of the house in
// the picture at the size a player sees. a and b: two opposite corners of the patch. The view is
// narrowed to `tall` meters about its middle first, so a patch is as large from afar as from near.
function patch(t, g, a, b, tall) {
  const T = g.THREE, cam = g.camera, fov = cam.fov, mid = new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  const d = mid.clone().sub(cam.position), flat = Math.hypot(d.x, d.z);
  cam.rotation.set(Math.atan2(d.y, flat), Math.atan2(-d.x, -d.z), 0, 'YXZ');
  cam.fov = 2 * Math.atan(tall / 2 / flat) * 180 / Math.PI;
  cam.updateProjectionMatrix();
  t.step(1 / 60);
  const was = g.renderer.getSize(new T.Vector2()), c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  try {
    g.renderer.setSize(1280, 720, false); g.postfx.setSize(1280, 720);
    g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
    g.postfx.render(0, {});
    ctx.drawImage(g.renderer.domElement, 0, 0, 1280, 720);
  } finally { g.renderer.setSize(was.x, was.y, false); g.postfx.setSize(was.x, was.y); }
  cam.updateMatrixWorld(true);
  const px = [a, b].map((v) => { const p = new T.Vector3(...v).project(cam); return [(p.x + 1) * 640, (1 - p.y) * 360]; });
  const x0 = Math.round(Math.min(px[0][0], px[1][0])), y0 = Math.round(Math.min(px[0][1], px[1][1]));
  const data = ctx.getImageData(x0, y0, Math.round(Math.abs(px[0][0] - px[1][0])), Math.round(Math.abs(px[0][1] - px[1][1]))).data;
  cam.fov = fov; cam.updateProjectionMatrix();
  const rgb = [0, 0, 0], n = data.length / 4; let sum = 0, sq = 0;
  for (let i = 0; i < data.length; i += 4) {
    for (let k = 0; k < 3; k++) rgb[k] += data[i + k] / n;
    const l = luma(data[i], data[i + 1], data[i + 2]); sum += l; sq += l * l;
  }
  const mean = sum / n;
  return { points: n, rgb: rgb.map(Math.round), mean: +mean.toFixed(1), contrast: +(Math.sqrt(sq / n - mean * mean) / mean).toFixed(3), saturation: +((Math.max(...rgb) - Math.min(...rgb)) / Math.max(...rgb)).toFixed(3) };
}

// The doors are red mahogany. By flashlight from across the room they stay so: they do not
// turn the pale pink of bare pine.
scenario('visual3-doors-stay-mahogany-from-afar', async (t) => {
  const g = await dressedHouse(t, 60);
  g.state.flashlightOn = true; g.state.battery = 100;
  const look = (d) => { t.place(0, 7.97 - d, Math.PI); t.step(0.6); return patch(t, g, [-0.95, 1.55, 7.97], [-0.15, 2.1, 7.97], 1.8); };
  const near = look(1.7), far = look(7);
  t.info('the front door from 1.7 m', near); t.info('the front door from 7 m', far);
  t.expect(near.saturation, 'from 1.7 m the wood has a colour (saturation)').toBeGreaterThan(0.35);
  t.expect(far.saturation, 'from 7 m it has the same one (saturation)').toBeGreaterThan(0.45);
});

// The landscape on the foyer's west wall keeps its lights and darks with the flashlight on it.
scenario('visual3-picture-is-not-a-white-sheet', async (t) => {
  const g = await dressedHouse(t, 61);
  g.state.flashlightOn = true; g.state.battery = 100;
  const look = (x) => { t.place(x, 4.9, Math.PI / 2); t.step(0.6); return patch(t, g, [-6.82, 1.75, 4.75], [-6.82, 2.15, 5.05], 0.8); };
  const near = look(-3.9), far = look(0);
  t.info('from 3 m', near); t.info('from 7 m', far);
  for (const [name, s] of [['3 m', near], ['7 m', far]]) {
    t.expect(s.contrast, `lights and darks in the picture from ${name} (spread over mean)`).toBeGreaterThan(0.1);
    t.expect(s.mean, `its lightness from ${name} (of 255)`).toBeLessThan(165);
  }
});

// The wet patch on the cellar floor shines, but no ember hangs over it.
scenario('visual3-cellar-floor-has-no-ember', async (t) => {
  const g = await dressedHouse(t, 62), w = g.world;
  w.unlock('gate');
  t.step(2);
  t.place(11.8, 3.5, -Math.PI / 2);
  g.camera.position.y = g.player.eyeY = 1.7 + w.floorY(11.8, 3.5);
  g.camera.rotation.x = -0.5;
  g.state.flashlightOn = false;
  t.step(0.5);
  let water = null;
  w.group.traverse((o) => { if (o.name === 'cellar:water') water = o; });
  g.camera.updateMatrixWorld(true);
  const wet = atPlaySize(g, () => {
    const at = picture(g), ray = new g.THREE.Raycaster(), v = new g.THREE.Vector2(), out = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      ray.setFromCamera(v.set((x + 0.5) / W * 2 - 1, 1 - (y + 0.5) / H * 2), g.camera);
      if (ray.intersectObject(water, false).length) out.push(at(x, y));
    }
    return out.sort((a, b) => a - b);
  });
  const mid = wet[wet.length >> 1], top = wet[wet.length - 1];
  t.info('the wet patch: points, middle and brightest', [wet.length, +mid.toFixed(1), +top.toFixed(1)]);
  t.expect(wet.length, 'points of the picture that are wet floor').toBeGreaterThan(300);
  t.expect(top, 'the brightest of them against the middle one').toBeLessThan(mid * 4);
});

// Blood runs out of a body: it does not lie there, all of it, before the body has begun to fall.
scenario('visual3-blood-pool-spreads', async (t) => {
  const g = await dressedHouse(t, 63);
  t.place(0, -6, 0);
  const e = t.spawn('shambler', 0, -9);
  e.sleepT = 0;
  t.step(0.2);
  const pools = () => g.world._gore.pools.filter((m) => m.visible).map((m) => m.scale.x);
  t.expect(pools().length, 'pools before anything has died').toBe(0);
  e.takeDamage(99999, g.weapons._ctx());
  t.step(1 / 60);
  const first = Math.max(0, ...pools());
  t.step(5);
  const last = Math.max(0, ...pools());
  t.info('width of the pool on the first frame and after 5 s (m)', [first, last]);
  t.expect(last, 'a pool lies under the body in the end (meters)').toBeGreaterThan(1);
  t.expect(first, 'on the frame of the shot it has hardly begun (meters)').toBeLessThan(last * 0.4);
});

// The beam comes out of the flashlight on the screen, which is in the left hand.
scenario('visual3-beam-from-the-hand-that-holds-it', async (t) => {
  const g = await dressedHouse(t, 64);
  t.place(0, -6, 0);
  g.state.flashlightOn = true;
  t.step(0.5);
  t.info('the lamp, meters right of the eye', +g.player.flashlight.position.x.toFixed(3));
  t.expect(g.player.flashlight.position.x, 'the lamp is on the left of the eye, as the flashlight is (meters)').toBeLessThan(0);
});

// Asking "click again" in the pause menu changes the words on the button and nothing else.
scenario('visual3-pause-menu-keeps-its-shape', async (t) => {
  const g = t.start({ seed: 65, god: true });
  t.freezeNight();
  g.hud.showPause();
  const panel = document.querySelector('.pause-panel');
  panel.style.width = panel.style.maxWidth = '46rem';   // its width in a window people play in: this one is 320 wide
  const size = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.width, r.height]; };
  const menu = size('.pause-menu'), settings = size('.settings');
  document.getElementById('btnRestart').click();
  const menu2 = size('.pause-menu'), settings2 = size('.settings');
  t.info('menu and settings before', [menu, settings].flat().map(Math.round));
  t.info('menu and settings after', [menu2, settings2].flat().map(Math.round));
  panel.style.width = panel.style.maxWidth = '';
  g.hud.hidePause();
  t.expect(Math.abs(menu2[0] - menu[0]), 'the buttons keep their width (px)').toBeLessThan(2);
  t.expect(Math.abs(settings2[1] - settings[1]), 'the settings keep their height (px)').toBeLessThan(2);
});

// A lit glass shade is brightest where the flame stands and darker at its lip: not a white cut-out.
scenario('visual3-sconce-has-a-flame-in-it', async (t) => {
  const g = await dressedHouse(t, 66);
  const lamp = g.world.lights.find((l) => l.room === 'hall' && Math.hypot(l.pos.x - 1.54, l.pos.z + 1.5) < 0.3);
  t.expect(!!lamp, 'the sconce at the south end of the hall').toBe(true);
  t.place(0.5, lamp.pos.z, -Math.PI / 2);
  g.state.flashlightOn = false;
  t.step(0.5);
  const { x, y, z } = lamp.pos, band = (from, to) => patch(t, g, [x, y + from, z - 0.05], [x, y + to, z + 0.05], 0.6);
  const middle = band(-0.06, 0), lip = band(0.085, 0.115);
  t.info('the glass at the flame', middle); t.info('the glass at the lip', lip);
  t.expect(middle.mean, 'the glass glows (lightness of 255)').toBeGreaterThan(120);
  t.expect(lip.mean, 'the lip against the middle').toBeLessThan(middle.mean * 0.85);
});

// The armoires are brown wood and the parlor's wardrobe is painted grey-green. By flashlight from
// across the room they stay so: neither turns into a pale grey box.
scenario('visual3-armoires-keep-their-colour-from-afar', async (t) => {
  const g = await dressedHouse(t, 67);
  g.state.flashlightOn = true; g.state.battery = 100;
  const look = (x, z, a, b) => { t.place(x, z, Math.atan2(x - (a[0] + b[0]) / 2, z - a[2])); t.step(0.6); return patch(t, g, a, b, 1.8); };
  const panel = [[-5.94, 1.55, -9.01], [-5.7, 1.9, -9.01]], painted = [[9.6, 1.2, -8.91], [9.95, 1.75, -8.91]];
  const near = look(-5.82, -7.31, ...panel), far = look(-5.82, -2.01, ...panel);
  t.info('the dining room armoire from 1.7 m', near); t.info('the dining room armoire from 7 m', far);
  t.expect(near.saturation, 'from 1.7 m the wood has a colour (saturation)').toBeGreaterThan(0.43);
  t.expect(far.saturation, 'from 7 m it has the same one (saturation)').toBeGreaterThan(0.43);
  t.expect(far.mean, 'its lightness from 7 m (of 255)').toBeLessThan(113);
  const near2 = look(9.35, -7.27, ...painted), far2 = look(10.82, -1.99, ...painted);
  t.info('the painted wardrobe from 1.7 m', near2); t.info('the painted wardrobe from 7 m', far2);
  t.expect(far2.mean, 'the lightness of the paint from 7 m, firelight and all (of 255)').toBeLessThan(152);
});
