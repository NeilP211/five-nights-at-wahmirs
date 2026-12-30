// world/lights.js - the house lights. Every fixture in the house hands its
// light to the kit's FIXED pool (lightrig.js: 8 point lights and 2 shadow
// spots, plus the flashlight), so the number of lights the shaders are built
// for never changes after load and nothing ever recompiles. Nothing here
// toggles .visible on a light that counts: off is intensity zero.
//
// Fixtures are data, one table per room in rooms/<room>/lights.js. An entry:
//   kind      chandelier | sconce | bulb | fluorescent | tableLamp | oilLamp |
//             candle | fire
//   at        [x, z] for ceiling and standing kinds, or
//   wall      'north' | 'south' | 'east' | 'west' with `along` (the x or z
//             along that wall of the room) and y (height) for wall kinds
//   y, yaw    height of the base and facing, for standing kinds
//   color, strength (candela), range (meters), flicker (candle | fire | dying
//             | fluorescent), shadow (may take a shadow spot), angle, priority
//   id        the name it gets on the world (world.foyerLight ...)
//   on: false starts dark; dead: true is a fitting that never lights
//   rest: 'table' only exists when a table-like collider (with a height h) is
//             under it, and stands on it
//   arms, radius, drop, candle, count, length: passed to the kit's builder
//
// Moonlight comes through world.windows = [{ x, z, facing: [nx, nz] pointing
// out, width, height, sill }] (the shell publishes it; MOON_WINDOWS below
// stands in until it does). Each window gets a cookie spot from outside (when
// it wins a shadow slot), a floor pool that stands in for it at a distance and
// a cold fill.

import * as THREE from 'three';
import {
  LightRig, chandelierFixture, sconceFixture, tableLampFixture, oilLampFixture,
  candleFixture, bulbFixture, fluorescentFixture, fireGlow,
} from './lightrig.js';
import { place, mergeSlots } from './archkit.js';
import { H, WT, ROOMS } from './layout.js';
import { image } from '../gfx.js';
import { audio } from '../audio.js';
import { setFlashlightWorld } from '../flashlight.js';
import foyer from './rooms/foyer/lights.js';
import hall from './rooms/hall/lights.js';
import dining from './rooms/dining/lights.js';
import kitchen from './rooms/kitchen/lights.js';
import master from './rooms/master/lights.js';
import parlor from './rooms/parlor/lights.js';
import bath from './rooms/bath/lights.js';
import study from './rooms/study/lights.js';
import backhall from './rooms/backhall/lights.js';
import nursery from './rooms/nursery/lights.js';
import stair from './rooms/stair/lights.js';

const ROOM_LIGHTS = { foyer, hall, dining, kitchen, master, parlor, bath, study, backhall, nursery, stair };

// Stand-in windows, in the shape of world.windows: used only until the shell
// publishes the real ones.
const MOON_WINDOWS = [
  { x: -4.5, z: 8, facing: [0, 1] }, { x: 4.5, z: 8, facing: [0, 1] },              // foyer, by the front door
  { x: -14, z: -5.35, facing: [-1, 0] }, { x: -10.5, z: -1, facing: [0, 1] },       // dining
  { x: -14, z: -13.35, facing: [-1, 0] },                                           // kitchen
  { x: -14, z: -21.5, facing: [-1, 0] }, { x: -10.5, z: -26, facing: [0, -1] },     // master
  { x: 14, z: -3.0, facing: [1, 0] }, { x: 14, z: -7.7, facing: [1, 0] },           // parlor, either side of the fire
  { x: 11, z: -12.85, facing: [1, 0], width: 0.8, height: 1.0, sill: 1.35 },        // bath
  { x: 14, z: -22, facing: [1, 0] },                                                // study
  { x: -7, z: -27.75, facing: [-1, 0] }, { x: 7, z: -27.75, facing: [1, 0] },       // back hall ends
];

// lux is what the beam puts on the floor (the strength follows from it), slope
// its fall per meter inward, back how far outside the wall the light stands
// (far enough that the panes land nearly square), skew its lean along the wall
const MOON = { color: 0x8fb0ff, lux: 2.0, slope: 0.7, back: 7, skew: 0.2, fill: 1.0, floor: 0.16 };
const FIRST_STRIKE = 14;            // seconds into a night before the first lightning
const STRIKE_MIN = 40, STRIKE_MAX = 90;
const GLOW_NEAR = 7;                // pickup glows only get a pool light this close
const GLOW_COUNT = 2;               // and only this many of them at once
const SHADOW_EVERY = 3;            // frames between redraws of a fixture's shadow map
const CLIP_SLOTS = 9;               // one per pooled point light, plus slot 0 for "not clipped"

const _v = new THREE.Vector3();

// ---------------------------------------------------------------- room clip
// Point lights cast no shadows, so a lamp would light the floor of the room
// behind its own wall. Each pooled point light is clipped to the rectangle of
// its room instead, fading out a little way past it (through a doorway, into a
// wall). The slot number rides in the light's decay (2 + 8 * slot) and the
// rectangles live in two vec4 arrays every lit material shares. A light with
// the plain decay 2 is not clipped. A pooled light is also treated as the
// lamp-sized source it is, not a point: within arm's reach of it the inverse
// square law is eased, so a sconce does not burn a white hole in its own wall.
const SOURCE_SIZE = '0.2';        // square meters added to the squared distance
const clipA = new Float32Array(4 * CLIP_SLOTS);   // x0, x1, z0, z1
const clipB = new Float32Array(4 * CLIP_SLOTS);   // 1 / fade width for each side
const clipPatched = (() => {
  const chunk = THREE.ShaderChunk.lights_pars_begin;
  const pool = 'uniform PointLight pointLights[ NUM_POINT_LIGHTS ];';
  const falloff = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );';
  if (!chunk || !chunk.includes(pool) || !chunk.includes(falloff)) return false;
  THREE.ShaderChunk.lights_pars_begin = chunk
    .replace(pool, `${pool}
	uniform vec4 roomClipA[ ${CLIP_SLOTS} ];
	uniform vec4 roomClipB[ ${CLIP_SLOTS} ];`)
    .replace(falloff, `float clipSlot = floor( pointLight.decay * 0.125 );
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay - 8.0 * clipSlot );
		if ( clipSlot > 0.5 ) {
			light.color *= lightDistance * lightDistance / ( lightDistance * lightDistance + ${SOURCE_SIZE} );
			vec3 clipAt = cameraPosition + ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz;
			vec4 clipRect = roomClipA[ int( clipSlot ) ];
			vec4 clipIn = vec4( clipAt.x - clipRect.x, clipRect.y - clipAt.x, clipAt.z - clipRect.z, clipRect.w - clipAt.z );
			vec4 clipFade = clamp( clipIn * roomClipB[ int( clipSlot ) ] + 1.0, 0.0, 1.0 );
			light.color *= clipFade.x * clipFade.y * clipFade.z * clipFade.w;
		}`);
  for (const name of ['standard', 'physical', 'phong', 'lambert', 'toon', 'shadow']) {
    const lib = THREE.ShaderLib[name];
    if (!lib) continue;
    lib.uniforms.roomClipA = { value: clipA };
    lib.uniforms.roomClipB = { value: clipB };
  }
  return true;
})();

// Two more edits to the stock shaders, both for speed and neither changing a
// lit pixel. A light that does not reach a pixel (out of range, outside its
// cone or its room, or an idle pool light at zero) skips its whole BRDF: with
// a fixed pool most pixels are in reach of two or three lights, not eleven.
// And the spot shadows are filtered with 5 taps in place of 17.
(() => {
  const begin = THREE.ShaderChunk.lights_fragment_begin;
  const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  if (begin && begin.includes(direct)) {
    THREE.ShaderChunk.lights_fragment_begin = begin.split(direct).join(`if ( directLight.visible ) { ${direct} }`);
  }
  const shadow = THREE.ShaderChunk.shadowmap_pars_fragment;
  const from = shadow ? shadow.indexOf('#if defined( SHADOWMAP_TYPE_PCF )') : -1;
  const to = shadow ? shadow.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )') : -1;
  if (from >= 0 && to > from) {
    THREE.ShaderChunk.shadowmap_pars_fragment = `${shadow.slice(0, from)}#if defined( SHADOWMAP_TYPE_PCF )
			vec2 tap = shadowRadius / shadowMapSize;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) * 2.0 +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( - tap.x, - tap.y * 0.4 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( tap.x * 0.4, - tap.y ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( tap.x, tap.y * 0.4 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( - tap.x * 0.4, tap.y ), shadowCoord.z )
			) * ( 1.0 / 6.0 );
		${shadow.slice(to)}`;
  }
})();

// the clip rectangle of a light at (x, z) in a room: the room out to the middle
// of its walls, with a fade past each side that is wider the farther the light
// is from that side (a sconce does not shine through its own wall)
function clipFor(room, x, z) {
  const r = ROOMS[room];
  if (!r) return null;
  const x0 = r.x0 - WT / 2, x1 = r.x1 + WT / 2, z0 = r.z0 - WT / 2, z1 = r.z1 + WT / 2;
  const fade = (d) => 1 / THREE.MathUtils.clamp(0.3 * d, 0.05, 1);
  return [x0, x1, z0, z1, fade(x - x0), fade(x1 - x), fade(z - z0), fade(z1 - z)];
}

// ---------------------------------------------------------------- materials
function bodyMaterials() {
  const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const metal = std(0x9a7444, 0.4, 0.72);
  metal.emissive.setHex(0x1c1209);
  const glass = new THREE.MeshStandardMaterial({
    color: 0xa9b5bf, roughness: 0.16, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false,
  });
  return {
    metal, glass,
    wax: std(0xd9c9a2, 0.62),
    socket: std(0x1c1614, 0.6),
    paintWood: std(0xb9b19c, 0.82),
    binding: std(0x4a2a1c, 0.8),
    char: std(0x16100e, 1),
    dead: std(0x2b2620, 0.7),       // the glass and wick of a fitting that no longer lights
  };
}

// emissive colour and strength of each glowing part of a fitting
const GLOW = { flame: [0xffb657, 5], opal: [0xffb56a, 2.6], fabric: [0xff9e54, 1.95], ember: [0xff4308, 2.2] };

function glowMaterial(slot, kind, color) {
  let [hex, power] = GLOW[slot] || GLOW.opal;
  if (color != null && slot !== 'ember') hex = color;
  if (slot === 'opal' && kind === 'bulb') power = 4.5;
  if (slot === 'opal' && kind === 'fluorescent') power = 3.4;
  return new THREE.MeshStandardMaterial({
    color: 0x291b12, roughness: 0.87, side: THREE.DoubleSide, emissive: hex, emissiveIntensity: power,
  });
}

// ---------------------------------------------------------------- fixtures
const BUILDERS = {
  chandelier: (d) => chandelierFixture({ arms: d.arms, radius: d.radius, drop: d.drop }),
  sconce: (d) => sconceFixture({ candle: d.candle }),
  bulb: (d) => bulbFixture({ drop: d.drop }),
  fluorescent: (d) => fluorescentFixture({ length: d.length }),
  tableLamp: () => tableLampFixture(),
  oilLamp: () => oilLampFixture(),
  candle: (d) => candleFixture({ count: d.count }),
  fire: () => fireGlow({ seed: 7 }),
};
const CEILING = ['chandelier', 'bulb', 'fluorescent'];

// where a fixture's base goes and which way it faces: a Matrix4
function mount(room, d) {
  const r = ROOMS[room];
  let x, y, z, yaw = d.yaw || 0;
  if (d.wall) {
    y = d.y != null ? d.y : 1.8;
    const off = WT / 2 + 0.012;   // just proud of the wall face
    if (d.wall === 'north') { x = d.along; z = r.z0 + off; yaw = 0; }
    else if (d.wall === 'south') { x = d.along; z = r.z1 - off; yaw = Math.PI; }
    else if (d.wall === 'west') { x = r.x0 + off; z = d.along; yaw = Math.PI / 2; }
    else { x = r.x1 - off; z = d.along; yaw = -Math.PI / 2; }
  } else {
    [x, z] = d.at;
    y = CEILING.includes(d.kind) ? H : (d.y || 0);
  }
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}

// Build one fixture of a room: its body into `bodies` (merged per room later),
// its glowing parts as their own meshes, and its light into the rig.
function addFixture(world, L, room, d, bodies) {
  const model = BUILDERS[d.kind](d);
  const matrix = mount(room, d);
  const at = (p) => new THREE.Vector3(...p).applyMatrix4(matrix).toArray();

  bodies.push(place(model.slots, matrix));
  if (d.dead) {
    for (const g of Object.values(place(model.glowSlots, matrix))) bodies.push({ dead: g });
    return null;
  }
  const glow = [];
  for (const [slot, g] of Object.entries(place(model.glowSlots, matrix))) {
    const material = glowMaterial(slot, d.kind, d.glowColor);
    glow.push(material);
    world.group.add(new THREE.Mesh(g, material));
  }

  const pos = at(model.light);
  const def = {
    room, kind: d.kind, pos, aim: at(model.aim), glow,
    color: d.color, strength: d.strength, range: d.range, flicker: d.flicker,
    shadow: !!d.shadow, angle: d.angle, priority: d.priority, near: d.near,
    clip: clipFor(room, pos[0], pos[2]),
  };
  const handle = L.rig.addFixture(def);
  const started = d.on !== false;
  if (!started) { handle.setOn(false); L.rig.fixtures[L.rig.fixtures.length - 1].lit = 0; }

  // The entry the rest of the game knows: world.lights[], world.foyerLight ...
  // `on` and `base` are what older callers set (base > 0 lights a lamp that
  // started dark); `light` is a stand-in, the pool owns the real lights.
  const entry = { room, def, handle, pos: new THREE.Vector3(...pos), cfg: { type: d.flicker || 'steady' }, light: { intensity: 0 } };
  let on = started, base = started ? d.strength : 0;
  Object.defineProperty(entry, 'on', { get: () => on, set(v) { on = !!v; handle.setOn(on); } });
  Object.defineProperty(entry, 'base', {
    get: () => base,
    set(v) { base = v; if (v > 0 && d.wake) handle.setStrength(d.wake); entry.on = v > 0; },
  });
  world.lights.push(entry);
  if (d.id) world[d.id] = entry;
  return entry;
}

function addBodies(world, L, bodies) {
  for (const [slot, g] of Object.entries(mergeSlots(bodies))) {
    const mesh = new THREE.Mesh(g, L.materials[slot] || L.materials.metal);
    mesh.receiveShadow = slot !== 'glass';
    world.group.add(mesh);
  }
}

// a table-like collider under (x, z): one with a top between 0.6 and 1 m and
// room to stand a candlestick on
function tableUnder(world, x, z) {
  for (const c of world.colliders) {
    if (c.h == null || c.h < 0.6 || c.h > 1.0 || c.door) continue;
    if (x < c.minX + 0.15 || x > c.maxX - 0.15 || z < c.minZ + 0.15 || z > c.maxZ - 0.15) continue;
    if (Math.min(c.maxX - c.minX, c.maxZ - c.minZ) >= 0.7) return c;
  }
  return null;
}

// Every cookie a spot can hold is sampled the same way (linear, no mips), the
// rig's plain white one included, so handing a slot to another fixture changes
// a texture and nothing else about the pipeline.
function plainSampler(texture) {
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------- moonlight
// the glass of one sash window as quads on the wall plane: [[a, b, c, d] ...]
function paneQuads(center, tx, tz, width, height, sill, boarded) {
  const quads = [];
  const w = width - 0.2, h = (height - 0.062) / 2 - 0.1, cols = 2, rows = 2, bar = 0.07;
  const corner = (u, y) => new THREE.Vector3(center.x + tx * u, y, center.z + tz * u);
  for (const sash of [0.5, 1.5]) {
    const y0 = sill + (h + 0.1) * sash - h / 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      if (boarded && (i + j + (sash > 1 ? 1 : 0)) % 2) continue;   // boards leave slits
      const u0 = -w / 2 + (w / cols) * i + bar / 2, u1 = -w / 2 + (w / cols) * (i + 1) - bar / 2;
      let v0 = y0 + (h / rows) * j + bar / 2, v1 = y0 + (h / rows) * (j + 1) - bar / 2;
      if (boarded) { v0 += (v1 - v0) * 0.55; }
      quads.push([corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)]);
    }
  }
  return quads;
}

function addMoon(world, L, win, index) {
  const width = win.width || 1.1, height = win.height || 1.7, sill = win.sill != null ? win.sill : 0.85;
  let [ox, oz] = win.facing || [0, 1];
  const len = Math.hypot(ox, oz) || 1;
  ox /= len; oz /= len;
  let room = world.roomAt(win.x - ox * 0.7, win.z - oz * 0.7);
  if (!room) {   // facing points in, not out
    room = world.roomAt(win.x + ox * 0.7, win.z + oz * 0.7);
    if (!room) return;
    ox = -ox; oz = -oz;
  }
  // the beam comes down from outside: no window that looks into another room
  if (world.roomAt(win.x + ox * 1.5, win.z + oz * 1.5) || world.roomAt(win.x + ox * 4, win.z + oz * 4)) return;
  const tx = -oz, tz = ox;                          // along the wall
  const side = index % 2 ? MOON.skew : -MOON.skew;  // the pools lean a little, not all one way
  const center = new THREE.Vector3(win.x, sill + height / 2, win.z);
  const ray = new THREE.Vector3(-ox + tx * side, -MOON.slope, -oz + tz * side);   // per meter inward
  const pos = center.clone().addScaledVector(ray, -MOON.back);
  const aim = center.clone().addScaledVector(ray, center.y / MOON.slope);

  // the spot's view of the window, to draw the panes into its cookie
  const quads = paneQuads(center, tx, tz, width, height, sill, !!win.boarded);
  const axis = aim.clone().sub(pos).normalize();
  let spread = 0;
  for (const q of quads) for (const p of q) spread = Math.max(spread, p.clone().sub(pos).normalize().angleTo(axis));
  const angle = Math.min(1.2, spread / 0.8);
  const view = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(angle * 2), 1, 0.1, 40);
  view.position.copy(pos);
  view.lookAt(aim);
  view.updateMatrixWorld();

  const SIZE = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.filter = 'blur(1.2px)';
  const floor = [], shade = [];
  let n = 0;
  for (const q of quads) {
    const dirt = 205 + ((index * 31 + n++ * 17) % 50);   // grimy glass: no two panes alike
    ctx.fillStyle = `rgb(${dirt},${dirt},${dirt})`;
    ctx.beginPath();
    const ground = [];
    q.forEach((p, i) => {
      const s = p.clone().project(view);
      const cx = (s.x * 0.5 + 0.5) * SIZE, cy = (1 - (s.y * 0.5 + 0.5)) * SIZE;
      if (i) ctx.lineTo(cx, cy); else ctx.moveTo(cx, cy);
      const d = p.clone().sub(pos);
      ground.push(pos.clone().addScaledVector(d, (0.014 - pos.y) / d.y));
    });
    ctx.closePath();
    ctx.fill();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      floor.push(ground[i].x, ground[i].y, ground[i].z);
      shade.push(dirt / 255, dirt / 255, dirt / 255);
    }
  }
  const cookie = plainSampler(new THREE.CanvasTexture(canvas));

  // The shadow map starts just inside the wall, at the deepest corner of the
  // opening: the wall, the frame and the glass never block the beam (the cookie
  // is the opening), and everything in the room still casts into it.
  let near = 0;
  for (const u of [-width / 2, width / 2]) for (const y of [sill, sill + height]) {
    _v.set(win.x + tx * u - ox * (WT / 2 + 0.12), y, win.z + tz * u - oz * (WT / 2 + 0.12));
    near = Math.max(near, _v.sub(pos).dot(axis));
  }
  const reach = pos.distanceTo(aim);
  const scale = win.boarded ? 0.6 : 1;
  const def = {
    room, kind: 'moon', pos: pos.toArray(), aim: aim.toArray(), cookie,
    color: MOON.color, strength: scale * MOON.lux * reach * reach / -axis.y, range: reach * 1.7,
    angle, shadow: true, spill: 0, priority: 1.5, penumbra: 0.12, near,
  };
  const handle = L.rig.addFixture(def);

  // the pool on the floor while this window holds no shadow slot
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(floor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  const mat = new THREE.MeshBasicMaterial({
    color: MOON.color, vertexColors: true, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const pool = new THREE.Mesh(geo, mat);
  pool.renderOrder = 1;
  world.group.add(pool);
  L.moons.push({ handle, pool: mat, level: scale * MOON.lux * MOON.floor / Math.PI });   // lux on a floor of that albedo
  L.moonRooms.add(room);

  // the cold glow of the lit patch on the room around it
  const fill = center.clone().addScaledVector(ray, 0.6 * center.y / MOON.slope);
  fill.y = 1.1;
  L.rig.addFixture({
    room, kind: 'moonfill', pos: fill.toArray(), color: 0x7f9ee6, strength: MOON.fill * (win.boarded ? 0.4 : 1),
    range: 5.5, priority: 0.8, clip: clipFor(room, fill.x, fill.z),
  });
}

function buildMoon(world, L) {
  (world.windows || MOON_WINDOWS).forEach((win, i) => { if (win.moon !== false) addMoon(world, L, win, i); });
}

// ---------------------------------------------------------------- strays
// Lights other systems own (pickup and note glows, the stair glow, the phone
// screen, Cumbert): each one is hidden for good, so it never counts, and
// mirrored by a rig fixture that follows its place, colour and intensity.
function adopt(L, light, opts) {
  light.visible = false;
  const def = { kind: 'stray', pos: [0, 0, 0], color: light.color, strength: 0, range: light.distance || 6, priority: opts.priority };
  const handle = L.rig.addFixture(def);
  handle.setOn(false);
  L.strays.push({ light, def, handle, glow: !!opts.glow, d2: 0 });
  L.adopted.add(light);
}

function findStrays(world, L) {
  for (const g of world.glowLights) {
    if (L.adopted.has(g.light)) continue;
    const small = (g.light.distance || 6) < 4;
    adopt(L, g.light, { priority: small ? 0.3 : 1, glow: small });
  }
  world.scene.traverse((o) => {
    if (!o.isPointLight || L.adopted.has(o) || L.pool.has(o)) return;
    if (o.parent && o.parent.isCamera) return;   // always on the camera, always counted (the muzzle flash)
    adopt(L, o, { priority: 3 });
  });
}

function shown(o) {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function updateStrays(L, eye) {
  const near = [];
  for (const s of L.strays) {
    const lit = s.light.intensity > 0.001 && shown(s.light.parent);
    if (!lit) { s.handle.setOn(false); continue; }
    s.light.getWorldPosition(_v);
    s.handle.group.position.copy(_v);
    s.def.strength = s.light.intensity;
    s.def.range = s.light.distance || 6;
    if (!s.glow) { s.handle.setOn(true); continue; }
    s.d2 = _v.distanceToSquared(eye);
    s.handle.setOn(false);
    if (s.d2 < GLOW_NEAR * GLOW_NEAR) near.push(s);
  }
  near.sort((a, b) => a.d2 - b.d2);
  for (let i = 0; i < Math.min(GLOW_COUNT, near.length); i++) near[i].handle.setOn(true);
}

// ---------------------------------------------------------------- build
export function buildLights(world) {
  // the pool: fixed for the life of the page. A software renderer gets a
  // smaller one, since its shaders are built on the CPU and their size is time.
  const rig = new LightRig(world.scene, {
    points: image.software ? 4 : 8, shadowSpots: image.software ? 1 : 2, shadowMapSize: 1024, seed: 11,
    ambient: { intensity: 0 }, hemi: { intensity: 0 },   // the base fill is gfx.js's; these two only flash
  });
  const L = world._light = {
    rig, materials: bodyMaterials(), moons: [], moonRooms: new Set(), strays: [], adopted: new Set(),
    pool: new Set(), rested: [], owners: [], eye: new THREE.Vector3(), tick: 0,
    storm: { wait: FIRST_STRIKE, seed: 20260 },
  };
  L.view = { getWorldPosition: (v) => v.copy(L.eye) };   // the rig only asks the camera where it is
  plainSampler(rig.white);
  world.rig = rig;

  rig.points.forEach((slot, i) => {
    L.pool.add(slot.light);
    if (clipPatched) slot.light.decay = 2 + 8 * (i + 1);
  });
  for (const slot of rig.spots) {
    L.pool.add(slot.light);
    slot.light.shadow.radius = 1.8;
  }

  for (const room in ROOM_LIGHTS) {
    const bodies = [];
    for (let d of ROOM_LIGHTS[room]) {
      const f = d.hearth && world.fireplace;   // the shell's firebox, if it says where it is
      if (f) d = Object.assign({}, d, { at: [f.x, f.z], yaw: f.yaw != null ? f.yaw : d.yaw });
      if (d.rest) L.rested.push({ room, d });
      else addFixture(world, L, room, d, bodies);
    }
    if (bodies.length) addBodies(world, L, bodies);
  }
  if (world.windows) buildMoon(world, L);   // otherwise once the house is whole: settle()

  setFlashlightWorld(world);
  world.setBrightness = (k) => { image.brightness = k; };
  world.lightning = (strength) => strike(world, L, strength);
  world.lightStats = () => rig.stats();

  // hand the pool out for the first frame, as seen from where the player starts
  const s = world.playerStart.pos;
  L.eye.set(s.x, s.y, s.z);
  rig.update(1, 0, L.view, { room: world.roomAt(s.x, s.z) });
  afterRig(L);
}

// What can only be placed once the whole house exists: fixtures that stand on
// furniture, the hearth, and the windows if the shell published them late.
function settle(world, L) {
  for (const { room, d } of L.rested) {
    const table = tableUnder(world, d.at[0], d.at[1]);
    if (!table) continue;
    const bodies = [];
    addFixture(world, L, room, Object.assign({}, d, { y: table.h }), bodies);
    addBodies(world, L, bodies);
  }
  L.rested.length = 0;
  if (!L.moons.length) buildMoon(world, L);
}

// ---------------------------------------------------------------- update
function strike(world, L, strength) {
  const room = world.roomAt(L.eye.x, L.eye.z);
  // a room with no window only gets what comes through its doorways
  const k = strength != null ? strength : (L.moonRooms.has(room) ? 0.6 : 0.22);
  L.rig.lightning(k);
  if (world.exterior && world.exterior.flash) world.exterior.flash(1);
  const delay = 0.5 + rand(L) * 2.2;
  if (audio && typeof audio.thunder === 'function') audio.thunder(delay);
}

function rand(L) {
  L.storm.seed = (Math.imul(L.storm.seed, 1664525) + 1013904223) >>> 0;
  return L.storm.seed / 4294967296;
}

// what follows the rig each frame: the spot each shadow slot now is, the room
// clip of each point slot, and the moon pools and shafts
function afterRig(L) {
  const rig = L.rig;
  rig.spots.forEach((slot, i) => {
    const def = slot.owner && slot.owner.def;
    const shadow = slot.light.shadow, cam = shadow.camera;
    const near = (def && def.near) || 0.08;
    if (cam.near !== near) { cam.near = near; cam.updateProjectionMatrix(); }
    slot.light.penumbra = (def && def.penumbra) || 0.38;
    // A fixture does not move: its shadow map is redrawn every frame only while
    // the slot changes hands, otherwise on every third frame (for the doors and
    // creatures that do move), the two slots on different frames. An idle slot
    // draws none.
    const moved = L.owners[i] !== slot.owner || slot.gain < 1;
    L.owners[i] = slot.owner;
    shadow.autoUpdate = false;
    shadow.needsUpdate = !!slot.owner && (moved || (L.tick + i) % SHADOW_EVERY === 0);
  });
  if (clipPatched) {
    rig.points.forEach((slot, i) => {
      const clip = slot.owner && slot.owner.def.clip, o = 4 * (i + 1);
      for (let k = 0; k < 4; k++) { clipA[o + k] = clip ? clip[k] : 0; clipB[o + k] = clip ? clip[4 + k] : 0; }
    });
  }
  const pulse = (t) => (t < 0 ? 0 : 1 - THREE.MathUtils.smoothstep(t, 0.012, 0.12));
  const flash = rig.flashStrength * (pulse(rig.flashAge) + 0.67 * pulse(rig.flashAge - 0.164));
  for (const m of L.moons) {
    const slot = rig.spots.find((s) => s.owner && s.owner.handle === m.handle);
    const beam = slot ? THREE.MathUtils.smoothstep(slot.gain, 0, 1) : 0;
    m.pool.opacity = m.level * (1 - beam) * (1 + 5 * flash);
  }
}

// the light part of World.update
export function updateLights(world, dt, ctx) {
  const L = world._light;
  const t = ctx.time || 0;
  if (ctx.cameraPos) L.eye.copy(ctx.cameraPos);

  if (L.tick === 0) settle(world, L);
  if (L.tick++ % 90 === 0) findStrays(world, L);
  updateStrays(L, L.eye);

  if ((L.storm.wait -= dt) <= 0) {
    strike(world, L);
    L.storm.wait = STRIKE_MIN + (STRIKE_MAX - STRIKE_MIN) * rand(L);
  }

  L.rig.update(dt, t, L.view, { room: world.roomAt(L.eye.x, L.eye.z) });
  afterRig(L);
}
