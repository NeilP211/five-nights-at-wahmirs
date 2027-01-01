// world/kits/wax.js - candles made of wax. The stubs the dresser stands about
// the house (the kits candle, candleHuddle and vigil) and the tapers that burn
// in the light fittings (lightrig.js) are all built here and share one
// material, so a candle looks like a candle wherever it is: out of round, its
// top burned into a hollow with a charred wick in it, runs of wax down its
// side and, where it burned down where it stood, the pool it stands in.
//
//   candle(opts)    one candle as a single geometry (position, normal, uv and a
//                   colour per vertex), its foot on the origin. opts:
//     height, radius   meters
//     seed             no two alike
//     melt             how much lower one side of the rim has burned, meters
//     drips            how many runs of wax down the side
//     pool             radius of the wax round its foot (0 for none)
//     lit              a taper still burning: a straight wick up into the flame,
//                      and uv.y says how much of the flame's light comes through
//                      the wax at each point (1 at the rim, dying away down it)
//     tint             the wax, a hex colour (default: one of TALLOW by seed)
//   waxMaterial()   the one material the unlit ones are drawn with
//   taperMaterial() the same wax for one burning fitting: its emissive is the
//                   glow under the flame, for the light rig to turn up and down
//                   with the lamp (a candle that goes out stops glowing)
//
// Pure three.js: no DOM, so the kit checks under tools/ can load it.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const TALLOW = [0xbfb18d, 0xb3a27b, 0xc6ba99, 0xa89873];   // old candles under years of dust: ivory to yellowed tallow
const SOOT = new THREE.Color(0x4a3d2b), CHAR = new THREE.Color(0x120e0a), DIRT = 0.8;
const GRIME = new THREE.Color(0x5c5038);   // a pool of wax on a floor: thin at its edge, and the dust of years in it
const GLOW_FALL = 0.04;      // meters down a burning taper in which the glow under its flame falls to a third,
const GLOW_FOOT = 0.14;      // and what is left of it at the foot: the pan throws some of the flame back up
const GLOW = [0xff9a4a, 0.62]; // its colour and its strength at the rim

function random(seed = 1) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// A surface of revolution that need not be round: rings[j](a) gives [radius, y,
// shade] at the angle a, foot first. Smooth all round, closed at the seam.
function turned(rings, n, tint) {
  const m = rings.length, at = [], uv = [], col = [], index = [], c = new THREE.Color();
  for (let i = 0; i <= n; i++) {
    const a = (i % n) / n * TAU, sin = Math.sin(a), cos = Math.cos(a);
    for (let j = 0; j < m; j++) {
      const [r, y, shade, toward] = rings[j](a);
      at.push(r * sin, y, r * cos);
      uv.push(i / n, j / (m - 1));
      c.copy(tint).multiplyScalar(shade);
      if (toward) c.lerp(toward[0], toward[1]);
      col.push(c.r, c.g, c.b);
      if (i < n && j < m - 1) { const k = i * m + j; index.push(k, k + m, k + 1, k + 1, k + m, k + m + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // the first and the last column are the same points: one normal for both, or the seam shows
  const nor = g.attributes.normal;
  for (let j = 0; j < m; j++) {
    const p = j, q = n * m + j;
    const x = nor.getX(p) + nor.getX(q), y = nor.getY(p) + nor.getY(q), z = nor.getZ(p) + nor.getZ(q), len = Math.hypot(x, y, z) || 1;
    nor.setXYZ(p, x / len, y / len, z / len); nor.setXYZ(q, x / len, y / len, z / len);
  }
  return g;
}

function coloured(g, colour, shadeAt) {
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(colour);
    if (shadeAt) shadeAt(c, p.getX(i), p.getY(i), p.getZ(i));
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function candle({ height = 0.08, radius = 0.026, seed = 1, melt, drips, pool = 0, lit = false, tint } = {}) {
  const rand = random(seed * 7919 + 13);
  const wax = new THREE.Color(tint != null ? tint : TALLOW[Math.floor(rand() * TALLOW.length)]);
  const R = radius, h = Math.max(height, 0.012), n = R > 0.02 ? 14 : 10;
  const p1 = rand() * TAU, p2 = rand() * TAU, low = rand() * TAU;      // out of round, and the side that burned lower
  if (melt == null) melt = lit ? R * 0.18 : Math.min(h * 0.3, R * (0.25 + rand() * 0.55));
  const well = Math.min(R * 0.42, h * 0.3);                            // how deep the hollow round the wick is
  const round = (a) => 1 + 0.03 * Math.sin(2 * a + p1) + 0.018 * Math.sin(5 * a + p2);
  const rim = (a) => h - melt * (0.5 + 0.5 * Math.cos(a - low)) + R * 0.05 * Math.sin(3 * a + p2);
  const floor = h - melt - well;                                        // the bottom of the hollow
  const dirty = pool ? 1 : DIRT;                                        // a foot that stands in its own wax is clean
  // the side from the foot up, over the rim, and down into the hollow to the wick
  const parts = [turned([
    (a) => [R * 1.05 * round(a), 0, dirty],
    (a) => [R * round(a), Math.min(0.006, h * 0.2), 0.5 + dirty / 2],
    (a) => [R * round(a) * 0.995, rim(a) * 0.5, 1],
    (a) => [R * round(a) * 0.99, rim(a) * 0.8, 1],
    (a) => [R * round(a) * 0.985, rim(a) - R * 0.16, 1.02],
    (a) => [R * round(a) * 0.93, rim(a), 1.1],                         // the rim is thin: paler, light comes through it
    (a) => [R * round(a) * 0.78, rim(a) - R * 0.07, 1.02],
    (a) => [R * 0.5, floor + (rim(a) - floor) * 0.32, 0.92, [SOOT, lit ? 0 : 0.18]],
    (a) => [R * 0.2, floor + (rim(a) - floor) * 0.05, 0.85, [SOOT, lit ? 0.1 : 0.5]],
    () => [0, floor, 0.8, [SOOT, lit ? 0.2 : 0.7]],
  ], n, wax)];

  // runs of wax: each starts under the rim and hangs in a bead, most of them on the low side
  const runs = drips != null ? drips : lit ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 3);
  for (let i = 0; i < runs; i++) {
    const a = low + (rand() - 0.5) * (i < 2 ? 1.1 : TAU), top = rim(a) - R * 0.1;
    const len = Math.min(top - 0.002, (lit ? 0.25 + rand() * 0.4 : 0.3 + rand() * 0.75) * h);
    if (len < 0.008) continue;
    const w = R * (lit ? 0.2 : 0.16) * (0.75 + rand() * 0.6), end = top - len;
    const drop = new THREE.LatheGeometry([
      [0, end], [w * 0.75, end + w * 0.35], [w, end + w * 1.1], [w * 0.8, end + w * 2.2], [w * 0.55, end + len * 0.55], [w * 0.3, top - w], [0, top],
    ].map(([r, y]) => new THREE.Vector2(r, y)), 6);
    const d = R * round(a) * 0.97;
    drop.translate(Math.sin(a) * d, 0, Math.cos(a) * d);
    parts.push(coloured(drop, wax, (c, x, y) => c.multiplyScalar(1.02 + 0.1 * Math.max(0, 1 - (y - end) / (w * 3)))));   // the bead is the thinnest
  }

  // The wax it stands in: a pool that ran furthest on the low side, in tongues.
  // It is thick and pale against the candle and thins to a rounded edge, where
  // what it lies on shows through and darkens it.
  if (pool > 0) {
    const q1 = rand() * TAU, q2 = rand() * TAU, q3 = rand() * TAU;
    const edge = (a) => pool * (0.74 + 0.13 * Math.sin(2 * a + q1) + 0.09 * Math.sin(3 * a + q2) + 0.05 * Math.sin(7 * a + q3) + 0.26 * Math.max(0, Math.cos(a - low)) ** 2);
    const t = Math.min(0.0075, h * 0.4), foot = (a) => R * round(a);
    const out = (a, k) => foot(a) + (edge(a) - foot(a)) * k;
    parts.push(turned([
      (a) => [out(a, 1), 0, 0.4, [GRIME, 0.6]],
      (a) => [out(a, 0.975), t * 0.3, 0.46, [GRIME, 0.5]],
      (a) => [out(a, 0.88), t * 0.62, 0.56, [GRIME, 0.4]],
      (a) => [out(a, 0.6), t * (0.74 + 0.08 * Math.sin(4 * a + q2)), 0.68, [GRIME, 0.25]],
      (a) => [out(a, 0.22), t * 0.95, 0.84, [GRIME, 0.1]],
      (a) => [foot(a) * 0.9, t * 1.6, 1],                                // it climbs the foot a little
    ], 22, wax));
  }

  // the wick: a charred stump bent over, or standing up into the flame
  const tip = lit ? [0.0006, 0.012, 0.0003] : [0.0035 * Math.sin(p1), 0.004 + R * 0.22, 0.0035 * Math.cos(p1)];
  const path = new THREE.CatmullRomCurve3([new THREE.Vector3(0, floor - 0.001, 0), new THREE.Vector3(tip[0] * 0.25, floor + tip[1] * 0.6, tip[2] * 0.25), new THREE.Vector3(tip[0], floor + tip[1], tip[2])]);
  parts.push(coloured(new THREE.TubeGeometry(path, 3, Math.max(0.0011, R * 0.055), 4, false), CHAR));

  const wickAt = parts.length - 1;
  // uv is not used to map anything: its y carries the glow of a burning taper, 0 on one that is out
  parts.forEach((p, k) => {
    const uv = p.attributes.uv, at = p.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, lit && k !== wickAt ? GLOW_FOOT + (1 - GLOW_FOOT) * Math.exp(-Math.max(0, h - at.getY(i)) / GLOW_FALL) : 0);
  });
  const g = mergeGeometries(parts, false);   // every part is indexed and carries position, normal, uv and colour
  for (const p of parts) p.dispose();
  return g;
}

// The material of every candle. Wax is matte, and it is not opaque: where it is
// thin, seen edge on, some of the light that falls on it comes through warm, and
// under a flame it glows (emissive times the glow in uv.y; nothing on a candle
// that is out, whose emissive is black). One shader for all of them.
function translucent(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vWaxGlow;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvWaxGlow = uv.y;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vWaxGlow;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vWaxGlow;')
    .replace('#include <opaque_fragment>', `
	{
		float thin = pow( 1.0 - abs( dot( normalize( vViewPosition ), normal ) ), 2.0 );
		outgoingLight += ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * thin * vec3( 0.5, 0.33, 0.15 );
	}
	#include <opaque_fragment>`);
}
const wax = (o) => {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74, metalness: 0, envMapIntensity: 0.1, vertexColors: true, ...o });
  m.onBeforeCompile = translucent;
  return m;
};

let shared = null;
export function waxMaterial() {
  if (!shared) { shared = wax({ emissive: 0x000000 }); shared.name = 'wax'; }
  return shared;
}

export function taperMaterial() {
  const m = wax({ emissive: GLOW[0], emissiveIntensity: GLOW[1] });
  m.name = 'taper';
  return m;
}
