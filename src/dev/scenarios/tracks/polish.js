// dev/scenarios/tracks/polish.js - scenarios for close-up looks.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// What they hold the small things to:
//   polish-candles-are-wax      every candle in the house, burning or burned out,
//                               is matte wax with a hollow top and a dark wick,
//                               stands on what it stands on, and a taper only
//                               glows while its lamp is lit

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { candle } from '../../../world/kits/wax.js';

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
