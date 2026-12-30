// world/lights.js - the room lights and their fixtures, the flicker patterns,
// and the distance culling that keeps the active light count low.

import * as THREE from 'three';
import * as MAT from '../materials.js';
import { H } from './layout.js';

const MAX_ACTIVE_LIGHTS = 7;
const GLOW_RANGE2 = 36;   // glow lights only render within ~6m of the camera

function byDist(a, b) { return a._d - b._d; }

function addLight(world, room, x, z, y, color, intensity, range, cfg) {
  const L = new THREE.PointLight(color, intensity, range, 2);
  L.position.set(x, y, z);
  world.group.add(L);
  const entry = { light: L, base: intensity, color, cfg: cfg || { type: 'steady' }, room, pos: new THREE.Vector3(x, y, z), on: true };
  world.lights.push(entry);
  return entry;
}

function fixtureMesh(world, x, z, y, color, intensity, size = 0.5) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, 0.1, size * 0.5), MAT.makeEmissiveMaterial(color, intensity));
  m.position.set(x, y, z);
  world.group.add(m);
  return m;
}

export function buildLights(world) {
  const P = MAT.PALETTE;
  // foyer: dying amber chandelier
  fixtureMesh(world, 0, 4, H - 0.25, P.amberGlow, 1.6, 0.7);
  world.foyerLight = addLight(world, 'foyer', 0, 4, H - 0.4, 0xc1851f, 5, 9, { type: 'dying', period: 5.5 });
  // hall: failing sconces down the long corridor
  addLight(world, 'hall', 1.6, -4, 2.4, 0xb98a3a, 3.2, 6, { type: 'fluorescent' });
  addLight(world, 'hall', -1.6, -13, 2.4, 0x9a7a3a, 3.0, 6, { type: 'dying', period: 4 });
  addLight(world, 'hall', 1.6, -22, 2.4, 0x88963a, 2.6, 6, { type: 'fluorescent' });
  // dining: candle chandelier
  fixtureMesh(world, -8, -5, H - 0.3, P.amber, 1.2, 0.5);
  addLight(world, 'dining', -8, -5, H - 0.5, 0xc78a30, 3.4, 7, { type: 'candle' });
  // kitchen: bare swinging bulb
  addLight(world, 'kitchen', -8, -13, 2.6, 0xb0a070, 3.0, 6.5, { type: 'dying', period: 3.2 });
  // bath: the signature failing fluorescent green
  world.bathFixture = fixtureMesh(world, 6, -13, H - 0.18, P.sickGreen, 2.4, 0.9);
  world.bathLight = addLight(world, 'bath', 6, -12.5, H - 0.35, 0x7ea33f, 5.5, 8, { type: 'fluorescent', sick: true });
  // parlor: dim lamp
  addLight(world, 'parlor', 9, -4, 1.1, 0xb87a30, 2.6, 6, { type: 'flicker', amt: 0.12 });
  // master: bedside lamp
  addLight(world, 'master', -11, -23, 0.9, 0xb07a3a, 2.4, 6, { type: 'dying', period: 6 });
  // backhall: weak bulb
  addLight(world, 'backhall', 0, -27.5, 2.6, 0x8f8a5a, 2.4, 6, { type: 'fluorescent' });
  // study lamp (lit once entered; bright amber, reward room)
  world.studyLight = addLight(world, 'study', 11, -22, 1.0, 0xc88a32, 0, 7, { type: 'steady' });
  fixtureMesh(world, 11, -22, 1.05, P.amberGlow, 0.0, 0.3);
  // nursery nightlight (very faint, sick)
  world.nurseryLight = addLight(world, 'nursery', 0, -33, 0.5, 0x6a8a6a, 0, 5, { type: 'steady' });
}

// the light part of World.update
export function updateLights(world, dt, ctx) {
  const t = ctx.time || 0;
  const cam = ctx.cameraPos;

  // light flicker
  for (const e of world.lights) {
    if (!e.on) { e.light.intensity = 0; continue; }
    const cfg = e.cfg; let f = 1;
    if (cfg.type === 'fluorescent') {
      const buzz = Math.sin(t * 44 + e.pos.x) * 0.5 + 0.5;
      f = 0.55 + buzz * 0.45;
      if (Math.sin(t * 2.1 + e.pos.z) > 0.96) f *= 0.12;
      if (Math.random() < 0.01) f = 0.05;
    } else if (cfg.type === 'dying') {
      const p = cfg.period || 5;
      const ph = (t % p) / p;
      f = ph > 0.85 ? 0.1 + Math.random() * 0.3 : 0.8 + Math.sin(t * 7) * 0.1;
      if (Math.random() < 0.006) f = 0.0;
    } else if (cfg.type === 'candle') {
      f = 0.75 + Math.sin(t * 9 + e.pos.x) * 0.12 + (Math.random() - 0.5) * 0.12;
    } else if (cfg.type === 'flicker') {
      f = 1 - Math.random() * (cfg.amt || 0.1);
    }
    e.light.intensity = e.base * f;
    if (e === world.bathLight && world.bathFixture) world.bathFixture.material.emissiveIntensity = 2.4 * f;
  }

  // distance cull point lights to keep the draw cheap. Throttled (every few
  // frames) and allocation-free: forward rendering loops every visible light
  // per fragment, so capping the active set is the main integrated-GPU win.
  world._cullTick = (world._cullTick || 0) + 1;
  if (cam && world._cullTick % 4 === 0) {
    for (const e of world.lights) e._d = e.on ? e.pos.distanceToSquared(cam) : Infinity;
    world.lights.sort(byDist);
    for (let i = 0; i < world.lights.length; i++) world.lights[i].light.visible = world.lights[i].on && i < MAX_ACTIVE_LIGHTS;
    for (const g of world.glowLights) g.light.visible = g.pos.distanceToSquared(cam) < GLOW_RANGE2;
  }
}
