// world/dressing.js - furnishes the house from the room tables in
// rooms/<room>/dressing.js: models (assets/models, sized by models.js), kit
// pieces (dresskit.js), pickups, notes and hiding spots.
//
// buildDressing(world) runs inside the World constructor and is synchronous for
// everything the game logic needs: every furniture collider (a plain box with a
// top height h, taken from models.js, never from a loaded mesh), every pickup
// and note interactable, every hiding spot. What you SEE arrives a moment later,
// room by room, as the model files come in; world.dressing.ready resolves when
// the last room is dressed, and loading.js waits for it.
//
// ROOM TABLE (default export of rooms/<room>/dressing.js, plain data):
//
//   { room: 'foyer', items: [ ... ] }
//
// Every item is one of:
//   { model: 'classicconsole_01', ... }   a model from models.js
//   { kit: 'rug', ... }                   a piece from dresskit.js (KITS)
//   { pickup: 'battery', amount: 1, ... } something the player takes
//   { note: 'intro', ... }                a page the player reads (story.js id)
//   { hide: 'bed', at: [x, z], enter: [x, z], yaw }   a hiding spot
//
// Where it goes (models, kits, pickups, notes):
//   at: [x, z]            world meters, on the floor
//   wall: 'n'|'e'|'s'|'w', at: <meters along that wall>
//                         backed against that wall of the room, facing in
//   on: 'wall'            hung on the wall (needs wall, at and y = height of its
//                         middle for models, of its origin for kit pieces)
//   on: 'ceiling'         hung from the ceiling at [x, z] (drop lowers it)
//   on: '<id>'            resting on the top of the item with that id, earlier
//                         in the same table; at: [dx, dz] is then an offset in
//                         the base's own frame (dx to its right, dz to its
//                         front). It settles on the real surface of the base.
//   y                     lift above the floor; on a base: height above the
//                         base's foot instead of its top (a shelf inside it)
//   face: 'n'|'e'|'s'|'w' which way its front looks (default 's', or away
//                         from its wall); rot: extra turn in DEGREES,
//                         anticlockwise seen from above; tilt: [x, z] degrees
//   scale                 multiplies the model's own scale; stretch: [x, y, z]
//                         scales each axis on top of that
//   corner: 'nw'|'ne'|'se'|'sw'   (cobwebs) a top corner of the room
// What it does:
//   id                    a name others can stand on or tests can look up
//   collide               true, false or [w, d] (a smaller box, in meters).
//                         Default: true for floor furniture, false for small
//                         things, wall and ceiling pieces and kit pieces.
//   shadow                true or false; default: big floor pieces only
//   pick: 'node'          use one named node of the model, on its own
//   hide: ['node', ...]   (with model) nodes of the model to leave out
//   set: { node: { ry: deg } }   turn named nodes (doors ajar, clock hands)
//   when: 'changed' | 'unchanged'   only after, or only before, the house
//                         changes on the last run (world.applyChange)
//   expose: 'name'        also publish its group as world[name]
//   locked                (pickup) not takeable until something unlocks it

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOMS, LINKS, H, WT, doorSpecs } from './layout.js';
import { MODELS, modelBox } from './models.js';
import { KITS, KitMaterials } from './dresskit.js';
import { loadModel, cloneModel, instanceModel } from '../assets.js';
import { loading } from '../loading.js';
import foyer from './rooms/foyer/dressing.js';
import hall from './rooms/hall/dressing.js';
import dining from './rooms/dining/dressing.js';
import kitchen from './rooms/kitchen/dressing.js';
import master from './rooms/master/dressing.js';
import parlor from './rooms/parlor/dressing.js';
import bath from './rooms/bath/dressing.js';
import study from './rooms/study/dressing.js';
import backhall from './rooms/backhall/dressing.js';
import nursery from './rooms/nursery/dressing.js';
import stair from './rooms/stair/dressing.js';

export const TABLES = [foyer, hall, dining, kitchen, master, parlor, bath, study, backhall, nursery, stair];

const DEG = Math.PI / 180;
const FACING = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };      // yaw that turns a front toward that side
const OFF_WALL = { n: 's', s: 'n', e: 'w', w: 'e' };                       // a piece on a wall faces the other way
const WALL_GAP = 0.02;          // furniture stands this far off its wall
const HUNG_GAP = 0.012;         // pictures hang this far off theirs
const INSTANCE_FROM = 4;        // this many plain copies of a model in a room become one InstancedMesh
const PICKUP_RANGE = 1.7, NOTE_RANGE = 1.8;
const PICKUP_MODELS = {
  pistol: { model: 'service_pistol', tilt: [-90, 0], lift: 0.017 },
  axe: { model: 'wooden_axe', tilt: [0, 0], lift: 0 },
};
const SMALL = { min: [-0.06, 0, -0.06], max: [0.06, 0.1, 0.06] };           // stand-in box for picked nodes

// ---------------------------------------------------------------- placement
// a point on a wall of a room: `along` meters along it, `out` meters into the room
function wallPoint(room, wall, along, out) {
  const r = ROOMS[room], t = WT / 2 + out;
  if (wall === 'n') return { x: along, z: r.z0 + t };
  if (wall === 's') return { x: along, z: r.z1 - t };
  if (wall === 'w') return { x: r.x0 + t, z: along };
  return { x: r.x1 - t, z: along };
}

// model boxes are turned so every front is +Z
function frontedBox(name, scale, stretch) {
  const b = modelBox(name, scale);
  if (stretch) for (let i = 0; i < 3; i++) { b.min[i] *= stretch[i]; b.max[i] *= stretch[i]; }
  if (MODELS[name].front !== '+X') return b;
  return { scale: b.scale, min: [-b.max[2], b.min[1], b.min[0]], max: [-b.min[2], b.max[1], b.max[0]] };
}

function slotsBox(slots) {
  const box = new THREE.Box3();
  for (const g of Object.values(slots)) { g.computeBoundingBox(); box.union(g.boundingBox); }
  return { min: box.min.toArray(), max: box.max.toArray() };
}

// local (dx, dz) of something turned by yaw, in world meters
function turned(dx, dz, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: dx * c + dz * s, z: -dx * s + dz * c };
}

function resolve(R, item, byId) {
  const kind = item.model ? 'model' : item.kit ? 'kit' : item.pickup ? 'pickup' : 'note';
  const r = { item, kind, room: R.name, base: null, settle: false, piece: null, own: false };
  let model = item.model;
  if (kind === 'pickup' && PICKUP_MODELS[item.pickup]) model = PICKUP_MODELS[item.pickup].model;
  r.model = model || null;
  const kit = item.kit || (kind === 'pickup' && !model ? item.pickup : kind === 'note' ? 'noteSheet' : null);
  r.kit = kit;

  const on = item.on || 'floor';
  if (model) r.box = item.pick ? SMALL : frontedBox(model, item.scale || 1, item.stretch);
  else if (kit && (item.collide || item.id || (item.wall && on === 'floor'))) {
    r.piece = KITS[kit](item);
    r.box = slotsBox(r.piece.slots);
  } else r.box = SMALL;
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
function footprint(r) {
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

function collides(r) {
  const want = r.item.collide;
  if (want != null) return !!want;
  if (r.kind !== 'model' || r.base || r.item.pick) return false;
  const on = r.item.on || 'floor';
  if (on !== 'floor') return false;
  const m = MODELS[r.model], b = r.box;
  if (m.mount !== 'floor' || m.cat === 'tabletop clutter') return false;
  return Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) >= 0.35;
}

function castsShadow(r) {
  if (r.item.shadow != null) return !!r.item.shadow;
  if (r.kind !== 'model' || r.base || (r.item.on || 'floor') !== 'floor') return false;
  const b = r.box;
  return (b.max[0] - b.min[0]) * (b.max[2] - b.min[2]) >= 0.2 || b.max[1] >= 0.9;
}

function matrixOf(r, extraYaw = 0, scale = 1) {
  const tilt = r.item.tilt || (r.kind === 'pickup' && PICKUP_MODELS[r.item.pickup] ? PICKUP_MODELS[r.item.pickup].tilt : null);
  const e = new THREE.Euler(tilt ? tilt[0] * DEG : 0, r.yaw + extraYaw, tilt ? tilt[1] * DEG : 0, 'YXZ');
  return new THREE.Matrix4().compose(new THREE.Vector3(r.x, r.y, r.z), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(scale, scale, scale));
}

// ---------------------------------------------------------------- the glint
// A faint mote over things that can be taken or read, so they can be found in
// the dark without a light of their own.
let glintMaterial = null;
function glint() {
  if (!glintMaterial) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,244,214,1)'); g.addColorStop(0.25, 'rgba(255,232,180,0.45)'); g.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    glintMaterial = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3 });
  }
  const s = new THREE.Sprite(glintMaterial);
  s.scale.setScalar(0.11);
  s.position.y = 0.07;
  return s;
}

// ---------------------------------------------------------------- sync build
export function buildDressing(world) {
  const D = world.dressing = { rooms: {}, mats: new KitMaterials(), ready: null, colliders: 0, glints: [], conditional: [] };
  for (const table of TABLES) {
    const R = { name: table.room, table, group: new THREE.Group(), records: [], objects: 0 };
    R.group.name = 'dressing:' + R.name;
    world.group.add(R.group);
    D.rooms[R.name] = R;
    const byId = new Map();

    for (const item of table.items) {
      if (item.hide && !item.model) {
        const bed = item.hide === 'bed';
        world.hidingSpots.push({
          type: item.hide, pos: new THREE.Vector3(item.at[0], bed ? 0.35 : 1.0, item.at[1]),
          enter: new THREE.Vector3(item.enter[0], bed ? 0.35 : 1.5, item.enter[1]), yaw: item.yaw || 0,
        });
        continue;
      }
      const r = resolve(R, item, byId);
      R.records.push(r);
      if (item.id) byId.set(item.id, r);
      if (r.kind === 'model' || r.kind === 'kit') R.objects++;

      if (collides(r)) {
        const c = footprint(r);
        c.door = null; c.h = r.top; c.dress = R.name; c.what = item.id || item.model || item.kit;
        world.colliders.push(c);
        r.collider = c;
      }

      // a group now, for everything that game code holds on to; its mesh comes later
      r.own = r.kind === 'pickup' || !!item.when || !!item.expose;
      if (r.kind === 'model' || r.own || r.kind === 'note') {
        r.group = new THREE.Group();
        r.group.position.set(r.x, r.y, r.z);
        r.group.rotation.y = r.yaw;
        R.group.add(r.group);
      }
      if (item.expose) world[item.expose] = r.kind === 'pickup' ? null : r.group;
      if (item.when) { D.conditional.push(r); r.group.visible = item.when === 'unchanged'; }

      if (r.kind === 'pickup') {
        const it = { object: r.group, type: 'pickup', item: item.pickup, amount: item.amount || 1, pos: r.group.position.clone(), range: item.range || PICKUP_RANGE };
        if (item.locked) it.locked = true;
        world.interactables.push(it);
        r.interact = it;
        if (item.expose) world[item.expose] = it;
      } else if (r.kind === 'note') {
        const it = { object: r.group, type: 'note', noteId: item.note, pos: r.group.position.clone(), range: NOTE_RANGE };
        world.interactables.push(it);
        r.interact = it;
      }
      if (r.interact) {
        const g = glint();
        r.group.add(g);
        D.glints.push({ sprite: g, phase: D.glints.length * 1.7 });
      }
    }
  }
  D.colliders = world.colliders.length;
  D.ready = loading.track(dressAll(world), 'dressing');
  D.ready.catch((e) => console.error('dressing failed:', e));
  cull(world, world.playerStart.pos);
}

// ---------------------------------------------------------------- async build
async function dressAll(world) {
  // nearest rooms to the player's start first
  const start = world.playerStart.pos;
  const order = Object.values(world.dressing.rooms).sort((a, b) => roomDist(a.name, start) - roomDist(b.name, start));
  // ask for every file at once, then dress room by room as they arrive
  for (const R of order) for (const r of R.records) if (r.model) fetchModel(r.model);
  for (const R of order) await dressRoom(world, R);
}

function roomDist(name, p) {
  const r = ROOMS[name];
  return Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1));
}

const fetched = new Map();
function fetchModel(name) {
  let p = fetched.get(name);
  if (!p) {
    p = loadModel(MODELS[name].file).then((t) => { tweak(name, t); return t; }, (e) => { console.error(`model ${name} did not load:`, e && e.message || e); return null; });
    fetched.set(name, p);
  }
  return p;
}

// one-off fixes to a model's shared materials
function tweak(name, template) {
  if (name === 'brass_candleholders') {
    template.traverse((o) => {            // the candles in this house are not lit
      if (o.isMesh && /flame/i.test(o.material.name)) { o.material.emissiveIntensity = 0; o.material.color.set(0x1a1410); }
    });
  }
}

// one node of a model, re-centered so its foot is at the origin
function pickNode(template, name) {
  const node = template.getObjectByName(name);
  if (!node) { console.error(`model has no node "${name}"`); return new THREE.Group(); }
  const copy = node.clone(true);
  node.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
  const holder = new THREE.Group();
  holder.add(copy);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(copy);
  copy.position.x -= (box.min.x + box.max.x) / 2;
  copy.position.y -= box.min.y;
  copy.position.z -= (box.min.z + box.max.z) / 2;
  return holder;
}

const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
// the height of the base's real surface under (x, z), or its box top
function surfaceY(base, x, z) {
  if (base.object) {
    ray.set(new THREE.Vector3(x, base.top + 0.5, z), DOWN);
    ray.far = base.top + 0.5 - base.floor + 0.05;
    const hit = ray.intersectObject(base.object, true)[0];
    if (hit) return hit.point.y;
  }
  return base.top;
}

function normalized(g) {
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  return g;
}

async function dressRoom(world, R) {
  const D = world.dressing;
  const templates = new Map();
  for (const r of R.records) if (r.model && !templates.has(r.model)) templates.set(r.model, await fetchModel(r.model));

  // plain repeats of one model become instances
  const repeats = new Map();
  for (const r of R.records) {
    const i = r.item;
    if (r.kind !== 'model' || i.id || i.expose || i.when || i.pick || i.hide || i.set) continue;
    const key = r.model + '|' + castsShadow(r);
    if (!repeats.has(key)) repeats.set(key, []);
    repeats.get(key).push(r);
  }
  for (const [key, list] of repeats) if (list.length < INSTANCE_FROM) repeats.delete(key); else for (const r of list) r.instanced = key;

  const buckets = new Map();      // material key | cast -> geometries
  const put = (slots, use, cast, matrix) => {
    for (const [slot, g] of Object.entries(slots)) {
      const key = (use && use[slot]) || slot;
      const sheer = D.mats.get(key).transparent;
      const b = key + '|' + (cast && !sheer ? 1 : 0);
      if (!buckets.has(b)) buckets.set(b, []);
      buckets.get(b).push(normalized(g.clone().applyMatrix4(matrix)));
    }
  };

  for (const r of R.records) {
    const item = r.item;
    if (r.settle) {
      r.y = surfaceY(r.base, r.x, r.z) + r.lift;
      if (r.kind === 'pickup' && PICKUP_MODELS[item.pickup]) r.y += PICKUP_MODELS[item.pickup].lift;
      r.top = r.y + r.box.max[1];
      r.floor = r.y + r.stand;
      if (r.group) r.group.position.y = r.y;
      if (r.interact) r.interact.pos.y = r.y;
    }
    const fix = r.model && MODELS[r.model].front === '+X' ? -Math.PI / 2 : 0;

    if (r.model) {
      const template = templates.get(r.model);
      if (!template) continue;
      if (r.instanced) continue;
      const obj = item.pick ? pickNode(template, item.pick) : cloneModel(template);
      for (const name of item.hide || []) { const n = obj.getObjectByName(name); if (n) n.visible = false; }
      for (const [name, t] of Object.entries(item.set || {})) {
        const n = obj.getObjectByName(name);
        if (n) { if (t.rx != null) n.rotation.x = t.rx * DEG; if (t.ry != null) n.rotation.y = t.ry * DEG; if (t.rz != null) n.rotation.z = t.rz * DEG; }
      }
      const tilt = item.tilt || (r.kind === 'pickup' ? PICKUP_MODELS[item.pickup].tilt : null);
      obj.rotation.set(tilt ? tilt[0] * DEG : 0, fix, tilt ? tilt[1] * DEG : 0, 'YXZ');
      obj.scale.multiplyScalar(item.pick ? MODELS[r.model].scale * (item.scale || 1) : r.box.scale);
      if (item.stretch) obj.scale.multiply(new THREE.Vector3(...item.stretch));
      const cast = castsShadow(r);
      obj.traverse((o) => { if (o.isMesh) o.castShadow = cast && !o.material.transparent; });
      r.group.add(obj);
      r.group.updateMatrixWorld(true);
      r.object = obj;
      if (item.pick) {              // now its real size is known
        const b = new THREE.Box3().setFromObject(obj);
        r.top = b.max.y;
      }
    } else if (r.kit) {
      const piece = r.piece || KITS[r.kit](item);
      if (r.own) {
        for (const [slot, g] of Object.entries(piece.slots)) {
          const m = new THREE.Mesh(normalized(g), D.mats.get((piece.use && piece.use[slot]) || slot));
          m.castShadow = !!piece.cast && !m.material.transparent; m.receiveShadow = true;
          if (item.tilt) m.rotation.set(item.tilt[0] * DEG, 0, item.tilt[1] * DEG);
          r.group.add(m);
        }
      } else put(piece.slots, piece.use, item.shadow != null ? item.shadow : piece.cast, matrixOf(r));
    }
  }

  for (const [key, list] of repeats) {
    const name = key.split('|')[0], template = templates.get(name);
    if (!template) continue;
    const fix = MODELS[name].front === '+X' ? -Math.PI / 2 : 0;
    const inst = instanceModel(template, list.map((r) => matrixOf(r, fix, r.box.scale)));
    const cast = key.endsWith('true');
    inst.traverse((o) => { if (o.isMesh) o.castShadow = cast && !o.material.transparent; });
    R.group.add(inst);
  }

  for (const [key, geos] of buckets) {
    const cut = key.lastIndexOf('|');
    const material = D.mats.get(key.slice(0, cut));
    const merged = mergeGeometries(geos, false);
    if (!merged) { console.error(`dressing: ${R.name} could not merge ${key}`); continue; }
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = key.endsWith('|1');
    mesh.receiveShadow = true;
    if (material.transparent) mesh.renderOrder = 2;
    mesh.name = 'kit:' + key.slice(0, cut);
    R.group.add(mesh);
    for (const g of geos) g.dispose();
  }
  R.dressed = true;
  // let a frame through between rooms
  await new Promise((done) => setTimeout(done, 0));
}

// ---------------------------------------------------------------- per frame
const NEAR_DOOR = 0.7;          // this close to a room, the camera counts as in it
const PORTAL_SLACK = 0.15;

function doorState(world, id) {
  if (!world._dressDoors) {
    world._dressDoors = {};
    for (const it of world.interactables) if (it.door && it.id) world._dressDoors[it.id] = it.door;
  }
  return world._dressDoors[id];
}

// can you see through this doorway at all? open arches and the barred gate, yes;
// a shut door leaf, no
function seeThrough(world, spec) {
  const d = doorState(world, spec.id);
  if (!d) return true;
  if (d.isGate || d.sealed) return true;
  return !d.closed || Math.abs(d.angle || 0) > 0.02;
}

let PORTALS = null;
function portals() {
  if (PORTALS) return PORTALS;
  const specs = Object.values(doorSpecs());
  PORTALS = {};
  for (const name in ROOMS) PORTALS[name] = [];
  for (const [a, b, p] of LINKS) {
    const spec = specs.find((s) => Math.abs((s.isH ? s.c : s.fixed) - p[0]) < 0.01 && Math.abs((s.isH ? s.fixed : s.c) - p[1]) < 0.01);
    if (!spec) continue;
    PORTALS[a].push({ to: b, spec });
    PORTALS[b].push({ to: a, spec });
  }
  return PORTALS;
}

// does the sight line from (cx, cz) to (px, pz) pass through the doorway?
function through(spec, cx, cz, px, pz) {
  const a = spec.isH ? cz : cx, b = spec.isH ? pz : px;
  if ((a - spec.fixed) * (b - spec.fixed) >= 0) return false;
  const t = (spec.fixed - a) / (b - a);
  const cross = spec.isH ? cx + (px - cx) * t : cz + (pz - cz) * t;
  return Math.abs(cross - spec.c) <= spec.w / 2 + PORTAL_SLACK;
}

// Show only the rooms the camera can see into: the ones it stands in or beside,
// those through one open doorway, and those through two doorways in a line.
function cull(world, cam) {
  const D = world.dressing, P = portals();
  const seen = new Set();
  for (const name in ROOMS) {
    const r = ROOMS[name];
    if (cam.x >= r.x0 - NEAR_DOOR && cam.x <= r.x1 + NEAR_DOOR && cam.z >= r.z0 - NEAR_DOOR && cam.z <= r.z1 + NEAR_DOOR) seen.add(name);
  }
  for (const here of [...seen]) {
    for (const first of P[here]) {
      if (!seeThrough(world, first.spec)) continue;
      seen.add(first.to);
      for (const second of P[first.to]) {
        if (second.to === here || seen.has(second.to) || !seeThrough(world, second.spec)) continue;
        const s = second.spec;
        for (let k = -2; k <= 2; k++) {
          const along = s.c + k * s.w / 4;
          if (through(first.spec, cam.x, cam.z, s.isH ? along : s.fixed, s.isH ? s.fixed : along)) { seen.add(second.to); break; }
        }
      }
    }
  }
  for (const name in D.rooms) D.rooms[name].group.visible = seen.has(name);
  D.seen = seen;
}

export function updateDressing(world, dt, ctx) {
  const D = world.dressing;
  if (ctx.cameraPos) cull(world, ctx.cameraPos);
  const t = ctx.time || 0;
  for (const g of D.glints) g.sprite.scale.setScalar(0.09 + 0.035 * Math.sin(t * 1.3 + g.phase));
}

// the dressing half of World.applyChange (the backtrack mutation)
export function applyChange(world) {
  for (const r of world.dressing.conditional) r.group.visible = r.item.when === 'changed';
}
