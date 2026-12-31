// catch.js - what happens when something gets you. One short scene per creature:
// the view is wrenched to its face at arm's length, the light fails, one hard
// hit, black, and then the death card. While a scene plays state.caught is true,
// so no key acts, no creature moves and nothing else can hurt the player.
//
//   const catches = createCatch({ camera, state, hud, audio, world, player, enemies, weapons, phone });
//   catches.killer()               { enemy, type } of whoever dealt the last blow
//   catches.begin(killer, done)    play its scene, then call done(type) once
//   catches.update(dt)             every tick (flow.js); holds still while the game is paused
//   catches.end()                  give everything back (a retry), at any moment
//   catches.playing
//
// A scene is a table of tracks over its own clock, so it cannot get stuck: the
// card comes at `secs` whatever happens to the creature, its model or its clips.
// The creature is placed by its face: every tick it is moved so that its face is
// `near` meters from the lens, so no pose can put it inside the camera or out of
// the picture. Nothing here adds, hides or shows a light.

import * as THREE from 'three';
import { poseCatch, dropCatch, faceOf } from './enemies/body.js';
import { segmentHit } from './core/geom.js';

const NEAR_ENOUGH = 2.8;     // a killer this close to the player, in the open, comes from where it stands
const NAMED_WITHIN = 6;      // without a blow on record, the nearest one this near to it is the killer
const BODY = 0.5;            // meters of floor a creature takes up behind its face
const SIDE = 0.3;            // and to each side of the line to it
const HIDE_NEAR = 1.3;       // others this close to the lens or to the killer are left out of the picture
const EYE = 1.7;             // height of a standing player's eyes
const TORCH_AT = [0.03, -0.21, -0.03];   // the flashlight has slipped down: it lights the face from below, between the hands
const TORCH_ANGLE = 0.5;     // and only the face
const TORCH_BOOST = 2.2;     // how much stronger than in play, where it must not burn out a wall
// A ghost that turns solid: pale, and dark where it is painted dark. rim is minus half of core then, so no part
// of it gives less than no light.
const SOLID = { solid: true, rimPower: 0.25, color: 0xd3dde4 };
const HEADROOM = 2.05;       // no lens goes higher than this on the stairs, under their sloping ceiling

const { clamp, lerp } = THREE.MathUtils;
const smooth = (k) => k * k * (3 - 2 * k);

// The value of a track at t. A key is [time, value, ease]: how it gets there from
// the key before, 'cut' at once, 'in' ever faster, 'out' ever slower, else smoothly.
function at(track, t) {
  if (typeof track === 'number') return track;
  if (t <= track[0][0]) return track[0][1];
  for (let i = 1; i < track.length; i++) {
    const [t1, v1, ease] = track[i];
    if (t >= t1) continue;
    const [t0, v0] = track[i - 1], k = (t - t0) / (t1 - t0);
    return ease === 'cut' ? v0 : lerp(v0, v1, ease === 'in' ? k * k * k : ease === 'out' ? 1 - (1 - k) ** 3 : smooth(k));
  }
  return track[track.length - 1][1];
}

// the same uneven flicker every time: no Math.random in here
const noise = (n) => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------ scenes
//   secs, black    when the card comes, and when the picture goes
//   from           'front': it comes from where it struck. 'behind': the player
//                  turns round to find it there
//   turn           seconds the view takes to reach it
//   near           meters from the lens to its face
//   eye            height of the lens over the floor (null: as it was)
//   aim            how far above its face the view is centred
//   lean, cock     how far it leans over from its feet, how its head tips
//   roll, fov, shake   of the camera
//   light, flick   the flashlight, 0 to 1, and how badly it gutters
//   dark           black over the picture, 0 to 1
//   hands          [x, y, z] from the lens, for its left hand; the right one mirrors it. grab: how far they get there
//   clip           the cast state it holds
//   fade, glow, jaw, core, rim, tear, feet   its body, its eyes, its mouth, a ghost's own light (rig.js)
//   solid          when a ghost stops being see-through
//   cold           the light turns blue and no blood runs into the picture
//   hit            { t, secs, color, alpha }: the one hard frame
//   sounds         [time, (audio) => ...]
export const SCENES = {
  // It hangs its weight on you and drags you down with it.
  shambler: {
    secs: 2.3, black: 1.86, from: 'front', turn: 0.24, clip: 'seize',
    near: [[0, 1.5], [0.4, 0.68], [0.95, 0.58], [1.5, 0.5], [1.8, 0.3, 'in']],
    eye: [[0, null], [0.45, 1.56], [0.8, 1.42], [1.42, 0.55, 'in'], [1.9, 0.5]],
    aim: [[0, -0.08], [1.3, -0.06], [1.8, 0]],
    lean: [[0, 0], [0.5, 0.12], [1.42, 0.85, 'in'], [1.86, 1.0]],
    cock: [[0, 0.1], [0.6, -0.25], [1.2, 0.3], [1.8, 0.1]],
    roll: [[0, 0], [0.5, 0.07], [0.9, -0.1], [1.42, 0.42, 'in'], [1.86, 0.36]],
    fov: [[0, 74], [0.5, 66], [1.8, 60]],
    shake: [[0, 0], [0.3, 0.5], [1.3, 0.4], [1.42, 1.6], [1.8, 0.4]],
    light: [[0, 1], [0.9, 0.9], [1.42, 0.55], [1.8, 0.5]], flick: 0.35,
    dark: [[0, 0], [1.42, 0], [1.44, 0.75, 'cut'], [1.56, 0.1]],
    hands: [0.24, -0.24, 0.34], grab: [[0.15, 0], [0.42, 1]],
    hit: { t: 1.8, secs: 0.06, color: '#3a0503', alpha: 0.85 },
    sounds: [[0.1, (a) => a.play('shamblerAlert')], [0.42, (a) => a.play('wetStep')], [1.42, (a) => a.play('bodyFall')], [1.5, (a) => a.catchSting('shambler')]],
  },

  // It stands there. Then it is in your face, and you never saw it move.
  screamer: {
    secs: 1.75, black: 1.32, from: 'front', turn: 0.2, clip: 'seize',
    near: [[0, 2.1], [0.5, 2.1], [0.501, 0.42, 'cut'], [1.1, 0.36], [1.3, 0.24, 'in']],
    eye: [[0, null], [0.4, 1.66], [0.6, 1.58]],
    aim: [[0, -0.15], [0.5, -0.15], [0.501, -0.04, 'cut']],
    lean: [[0, 0], [0.5, 0], [0.501, 0.14, 'cut'], [1.3, 0.2]],
    cock: [[0, 0.35], [0.5, 0.35], [0.501, -0.12, 'cut'], [1.3, 0.12]],
    roll: [[0, 0], [0.5, 0], [0.501, -0.1, 'cut'], [1.3, 0.08]],
    fov: [[0, 74], [0.45, 62], [0.501, 70, 'cut'], [1.3, 56]],
    shake: [[0, 0], [0.5, 0], [0.501, 2.2, 'cut'], [1.3, 1.6]],
    light: [[0, 1], [0.36, 0.8], [0.4, 0, 'cut'], [0.501, 1, 'cut']], flick: 0.25,
    dark: [[0, 0], [0.4, 0], [0.401, 0.97, 'cut'], [0.501, 0, 'cut']],
    hands: [0.22, -0.05, 0.4], grab: [[0.5, 0], [0.501, 1, 'cut']],
    hit: { t: 1.24, secs: 0.08, color: '#dfe3dc', alpha: 0.9 },
    sounds: [[0.501, (a) => { a.stinger('jump'); a.play('screamerShriek'); }]],
  },

  // You turn round, and it is simply there.
  stalker: {
    secs: 2.5, black: 2.12, from: 'behind', turn: 0.85, clip: 'idle',
    near: [[0, 0.95], [1.78, 0.9], [1.9, 0.34, 'cut'], [2.12, 0.28]],
    eye: [[0, null], [0.8, 1.68], [2, 1.62]],
    aim: [[0, -0.1], [1.78, -0.06], [1.9, 0, 'cut']],
    lean: [[0, 0.05], [1.78, 0.12], [1.9, 0.3, 'cut']],
    cock: [[0.7, 0], [1.75, 0.5], [1.9, 0.25, 'cut']],
    roll: 0,
    fov: [[0, 74], [0.85, 72], [1.8, 62], [2.1, 58]],
    shake: [[0, 0], [1.8, 0.15], [1.9, 0.9, 'cut']],
    light: [[0, 0.9], [0.3, 0.45], [0.85, 0.7], [1.7, 0.4], [1.78, 0, 'cut'], [1.9, 0.75, 'cut']], flick: 0.2,
    dark: [[0, 0], [0.3, 0.35], [0.7, 0.1], [1.74, 0.2], [1.78, 0.98, 'cut'], [1.9, 0, 'cut']],
    glow: [[0, 1], [1.7, 1.6]],
    hands: [0.2, -0.17, 0.36], grab: [[1.89, 0], [1.9, 1, 'cut']],
    hit: { t: 2.06, secs: 0.06, color: '#0b0d10', alpha: 0.9 },
    sounds: [[1.9, (a) => { a.stinger('jump'); a.play('shamblerHit'); }]],
  },

  // He takes you by the chest, off the floor, and breaks you.
  jeyan: {
    secs: 2.4, black: 1.9, from: 'front', turn: 0.16, clip: 'seize',
    near: [[0, 1.6], [0.26, 0.72, 'in'], [0.9, 0.62], [1.5, 0.52], [1.72, 0.32, 'in']],
    eye: [[0, null], [0.26, 1.6], [0.95, 2.02], [1.5, 2.06], [1.72, 1.7, 'in'], [1.9, 1.1, 'in']],
    aim: [[0, -0.12], [1, -0.1], [1.7, -0.02]],
    lean: [[0, 0.1], [0.26, 0.16], [1, 0], [1.72, 0.2]],
    cock: [[0, 0], [1.4, 0.16]],
    roll: [[0, 0], [0.26, 0.12, 'out'], [0.95, -0.06], [1.5, -0.1], [1.72, 0.95, 'in']],
    fov: [[0, 74], [0.26, 70], [1.5, 64], [1.72, 78, 'in']],
    shake: [[0, 0], [0.26, 2.4, 'in'], [0.6, 0.5], [1.5, 1.2], [1.72, 2]],
    light: [[0, 1], [0.24, 1], [0.26, 0.3, 'cut'], [0.5, 1], [1.7, 0.9]], flick: 0.3,
    dark: [[0, 0], [0.26, 0], [0.27, 0.6, 'cut'], [0.4, 0]],
    glow: [[0, 1], [1.5, 1.7]],
    hands: [0.36, -0.36, 0.34], grab: [[0.1, 0], [0.26, 1]],
    hit: { t: 1.72, secs: 0.09, color: '#ffffff', alpha: 0.95 },
    sounds: [[0.24, (a) => a.play('shamblerHit')], [0.6, (a) => a.catchSting('jeyan')], [1.72, (a) => { a.play('jeyanCrash'); a.play('bodyFall'); }]],
  },

  // It knocks you flat and comes down on you with its jaws unhinged.
  cumshas: {
    secs: 2.4, black: 1.94, from: 'front', turn: 0.14, clip: 'search',
    near: [[0, 1.6], [0.3, 1.0], [0.62, 1.0], [1.35, 0.55], [1.9, 0.2, 'in']],
    eye: [[0, null], [0.2, 1.6], [0.5, 0.34, 'in'], [1.9, 0.36]],
    aim: [[0, -0.1], [1.3, -0.05], [1.9, 0]],
    lean: [[0, 0.1], [0.5, 0.45], [1.35, 0.8], [1.9, 0.85]],
    cock: [[0.6, 0], [1.1, 0.4], [1.5, 0.1]],
    roll: [[0, 0], [0.5, -0.5, 'in'], [0.75, -0.25], [1.9, 0.12]],
    fov: [[0, 74], [0.5, 80], [1.35, 62], [1.9, 66]],
    shake: [[0, 0], [0.2, 1], [0.5, 3, 'in'], [0.8, 0.4], [1.3, 0.6], [1.9, 1.8]],
    light: [[0, 1], [0.5, 1], [0.51, 0, 'cut'], [0.64, 0.8, 'cut'], [1.9, 0.75]], flick: 0.45,
    dark: [[0, 0], [0.5, 0], [0.51, 0.9, 'cut'], [0.64, 0, 'cut']],
    jaw: [[0, 0.6], [0.7, 0.5], [1.3, 0.9], [1.85, 1.7, 'in']],
    hands: [0.4, -0.31, 0.5], grab: [[0.5, 0], [0.9, 1]],
    hit: { t: 1.88, secs: 0.06, color: '#2a0202', alpha: 0.95 },
    sounds: [[0.12, (a) => a.play('cumshasStep')], [0.5, (a) => a.play('bodyFall')], [1.0, (a) => a.catchSting('cumshas')]],
  },

  // No blow at all. The light goes cold, and each time it comes back she is nearer.
  // (She stays a ghost to the end and at arm's length: turned solid and held 40 cm from the lens for a
  // second, the mesh was read as a grey lump. The lunge itself goes by under the flash.)
  peal: {
    secs: 2.45, black: 2.05, from: 'front', turn: 0.55, clip: 'idle', cold: true,
    near: [[0, 2.2], [0.8, 2.2], [0.86, 1.25, 'cut'], [1.4, 1.25], [1.46, 0.78, 'cut'], [1.9, 0.7], [2.05, 0.3, 'in']],
    eye: [[0, null], [0.6, 1.5], [1.6, 1.02], [2.05, 0.98]],
    aim: [[0, -0.05], [2, 0]],
    lean: 0, cock: 0, roll: [[0, 0], [2.05, 0.05]],
    fov: [[0, 74], [2, 60]],
    shake: [[0, 0], [2, 0.1]],
    light: [[0, 0.7], [0.7, 0.35], [0.8, 0, 'cut'], [0.86, 0.3, 'cut'], [1.36, 0.25], [1.4, 0, 'cut'], [1.46, 0.22, 'cut'], [2.05, 0.12]], flick: 0.15,
    dark: [[0, 0], [0.6, 0.3], [0.8, 0.98, 'cut'], [0.86, 0.25, 'cut'], [1.4, 0.98, 'cut'], [1.46, 0.2, 'cut']],
    fade: [[0, 0.5], [0.86, 0.7], [1.46, 0.82, 'cut']],
    core: [[0, 0.12], [0.86, 0.35, 'cut'], [1.46, 0.5, 'cut']], rim: [[0, 1], [0.86, 0.3, 'cut'], [1.46, 0.45, 'cut']], feet: [[0, 0.07], [0.86, 0.3, 'cut'], [1.46, 0.4, 'cut']],
    hit: { t: 1.95, secs: 0.1, color: '#c9dcee', alpha: 0.85 },
    sounds: [[0.05, (a) => a.play('pealBell')], [0.86, (a) => a.play('pealBell')], [1.46, (a) => a.play('pealBell')], [1.65, (a) => a.catchSting('peal')]],
  },

  // A figure that is not all there, and less so each time you look at it.
  sickle: {
    secs: 2.2, black: 1.8, from: 'front', turn: 0.4, clip: 'seize', cold: true, torn: true,
    near: [[0, 2.4], [0.6, 2.4], [0.7, 1.5, 'cut'], [1.0, 1.5], [1.1, 0.9, 'cut'], [1.4, 0.9], [1.5, 0.28, 'cut'], [1.8, 0.23]],
    eye: [[0, null], [0.5, 1.66]],
    aim: [[0, -0.1], [1.5, 0]],
    lean: 0, cock: [[0, 0.2], [1.1, -0.35, 'cut'], [1.5, 0.05, 'cut']], roll: 0,
    fov: [[0, 74], [1.7, 60]],
    shake: [[0, 0], [1.5, 0.2], [1.8, 0.5]],
    light: [[0, 0.8], [0.5, 0.4], [0.6, 0, 'cut'], [0.7, 0.3, 'cut'], [1.0, 0, 'cut'], [1.1, 0.25, 'cut'], [1.4, 0, 'cut'], [1.5, 0.2, 'cut']], flick: 0.8,
    dark: [[0, 0.1], [0.6, 0.98, 'cut'], [0.7, 0.2, 'cut'], [1.0, 0.98, 'cut'], [1.1, 0.2, 'cut'], [1.4, 0.98, 'cut'], [1.5, 0.15, 'cut']],
    fade: [[0, 0.5], [1.5, 0.6]],
    core: [[0, 0.2], [1.5, 0.2, 'cut']], rim: [[0, 0.9], [1.5, 0.7, 'cut']], feet: 0.5, tear: [[0, 1], [1.5, 0, 'cut']],
    hit: { t: 1.72, secs: 0.08, color: '#b9d6d2', alpha: 0.8 },
    sounds: [[0.05, (a) => a.sickleGlitch()], [0.7, (a) => a.sickleGlitch()], [1.1, (a) => a.sickleGlitch()], [1.5, (a) => a.sickleScreech()]],
  },

  // nothing to show: the legs go, then the light
  unknown: {
    secs: 1.5, black: 1.05, from: 'front', turn: 0.3,
    eye: [[0, null], [0.85, 0.4, 'in']],
    roll: [[0, 0], [0.85, 0.7, 'in']],
    fov: 74, shake: [[0, 0.4], [0.85, 2, 'in'], [1, 0.4]],
    light: [[0, 0.9], [0.85, 0.3]], flick: 0.6,
    dark: [[0, 0], [0.85, 0.3], [1.05, 1]],
    hit: { t: 0.86, secs: 0.05, color: '#3a0503', alpha: 0.7 },
    sounds: [[0.85, (a) => a.play('bodyFall')]],
  },
};
SCENES.entity = SCENES.cumshas;

export function createCatch({ camera, state, hud, audio, world, player, enemies, weapons, phone }) {
  const up = new THREE.Vector3(0, 1, 0), face = new THREE.Vector3(), want = new THREE.Vector3(), aim = new THREE.Vector3();
  const qLook = new THREE.Quaternion(), qRoll = new THREE.Quaternion(), forward = new THREE.Vector3(0, 0, 1), look = new THREE.Matrix4();
  const ray = new THREE.Raycaster(), grip = { k: 0, l: new THREE.Vector3(), r: new THREE.Vector3() };
  const torch = player.flashlight, rest = { color: torch.color.clone(), at: torch.position.clone(), angle: torch.angle };
  const fov = camera.fov, cold = new THREE.Color(0xa9c4e6);
  let play = null;           // the scene under way
  let blow = null;           // { enemy, x, z }: whose blow landed last, and where it stood

  // Who struck last, by the position it hands over: a creature that is thrown
  // back or fades the moment it has struck is still the one that did it.
  const hurt = player.takeDamage.bind(player);
  player.takeDamage = (amount, from) => {
    const health = state.health;
    hurt(amount, from);
    if (state.health >= health) return;
    const enemy = from ? enemies.enemies.find((e) => e.pos === from) : null;
    blow = enemy ? { enemy, x: from.x, z: from.z } : null;
  };

  function killer() {
    if (blow && enemies.enemies.includes(blow.enemy)) return { ...blow, type: blow.enemy.type };
    const from = player.lastHurt || camera.position;
    let best = null, nearest = NAMED_WITHIN;
    for (const enemy of enemies.enemies) {
      if (enemy.dying || enemy.type === 'sickle') continue;   // Sickle never strikes: being near proves nothing
      const d = Math.hypot(enemy.pos.x - from.x, enemy.pos.z - from.z);
      if (d < nearest) { nearest = d; best = { enemy, type: enemy.type, x: enemy.pos.x, z: enemy.pos.z }; }
    }
    return best || { enemy: null, type: 'unknown' };
  }

  // ---------------------------------------------------------------- the stage
  // open floor from (x, z) for `depth` meters in direction a, with no furniture,
  // wall, shut door or open door leaf in the way
  function clear(x, z, a, depth) {
    const tx = x + Math.sin(a) * depth, tz = z + Math.cos(a) * depth;
    for (const c of world.colliders) if (!(c.door && !c.door.closed) && segmentHit(x, z, tx, tz, c, SIDE) >= 0) return false;
    ray.set(want.set(x, 1.5, z), face.set(Math.sin(a), 0, Math.cos(a)));
    ray.far = depth;
    for (const d of world.doors) for (const leaf of d.leaves || []) if (ray.intersectObjects(leaf.meshes, false).length) return false;
    return true;
  }

  // Where the lens goes and which way the creature stands from it: as near to
  // direction a as there is room, stepping aside only when there is none at all.
  function findStage(x, z, a, depth) {
    const spots = [{ x, z }];
    for (const r of [0.5, 1, 1.5]) for (let k = 0; k < 8; k++) {
      const p = { x: x + Math.sin(k * Math.PI / 4) * r, z: z + Math.cos(k * Math.PI / 4) * r };
      if (world.nav.isFree(p.x, p.z, 0.34) && world.los(x, z, p.x, p.z)) spots.push(p);
    }
    const down = world.floorY(x, z) < 0;   // on the cellar stairs the ceiling slopes down with them: look up the flight
    for (const need of [depth, depth * 0.7]) {
      for (const p of spots) {
        for (let k = 0; k <= 24; k++) {
          const turn = Math.ceil(k / 2) * (k % 2 ? 1 : -1) * Math.PI / 12, b = a + turn;
          if (down && Math.sin(b) > 0.3) continue;
          if (clear(p.x, p.z, b, need)) return { ...p, a: b, depth: need };
        }
      }
    }
    return { x, z, a, depth: 0.7 };
  }

  // ---------------------------------------------------------------- the scene
  function begin({ enemy, type, x, z }, done) {
    const scene = SCENES[enemy && SCENES[type] ? type : 'unknown'];
    state.dead = false; state.caught = true;       // hud.onDeathCard makes it a death again
    // out of a wardrobe or from under a bed, on to the floor in front of it
    const spot = player.hidden && player.hideSpot, eye = camera.position;
    player.hidden = false; player.hideSpot = null; state.hidden = false;
    const start = spot ? { x: spot.enter.x, z: spot.enter.z } : { x: eye.x, z: eye.z };
    phone.lower();
    for (const k in weapons.models) weapons.models[k].visible = false;
    weapons.muzzle.intensity = 0;
    torch.shadow.autoUpdate = true;
    audio.duckAmbient(0, 0.1);

    const view = camera.getWorldDirection(aim), yaw = Math.atan2(view.x, view.z);
    const far = !enemy || Math.hypot(x - start.x, z - start.z) > NEAR_ENOUGH || !world.los(x, z, start.x, start.z);
    const wanted = scene.from === 'behind' ? yaw + Math.PI : enemy && Math.hypot(x - start.x, z - start.z) > 0.05 ? Math.atan2(x - start.x, z - start.z) : yaw;
    const depth = scene.near ? Math.max(...scene.near.map((k) => k[1])) + BODY : 1;
    const stage = findStage(start.x, start.z, wanted, depth);
    play = {
      scene, enemy, done, type, lens: camera.fov, t: 0, heard: 0, stage, start,
      reach: stage.depth - BODY,                   // its face stays this near in a tight spot
      first: far || scene.from === 'behind' ? null : { a: Math.atan2(x - start.x, z - start.z), d: Math.hypot(x - start.x, z - start.z) },
      blink: far && scene.from !== 'behind',       // it is not where the scene needs it: put it there in a blink of the light
      floor: world.floorY(stage.x, stage.z), y: eye.y - world.floorY(eye.x, eye.z), q: camera.quaternion.clone(),
      p: eye.clone(), stood: enemy ? enemy.group.position.clone() : null, placed: false, over: false, hidden: [],
    };
    if (spot) play.y = 1;
    // nobody else stands in the picture
    const cx = stage.x + Math.sin(stage.a) * 0.8, cz = stage.z + Math.cos(stage.a) * 0.8;
    for (const e of enemies.enemies) {
      if (e === enemy || !e.group.visible) continue;
      if (Math.min(Math.hypot(e.pos.x - cx, e.pos.z - cz), Math.hypot(e.pos.x - stage.x, e.pos.z - stage.z)) < HIDE_NEAR) { e.group.visible = false; play.hidden.push(e); }
    }
    draw(0);
  }

  function update(dt) {
    if (!play || play.over || state.paused) return;
    play.t += dt;
    try { draw(dt); } catch (e) { console.warn('[wahmirs] catch scene cut short', e); play.t = play.scene.secs; }
    if (play.t < play.scene.secs) return;
    play.over = true;
    play.done(play.type);    // the card goes up over the black
    hud.setCover(0);
  }

  // everything as it is at play.t
  function draw(dt) {
    const p = play, { scene: s, stage, t: now } = p, t = Math.min(now, s.black);
    for (const [when, sound] of s.sounds.slice(p.heard)) { if (now < when) break; p.heard++; sound(audio); }
    player.damageFlash = Math.max(0, player.damageFlash - dt * (s.cold ? 5 : 2.2));

    // the cover: black at the end, the hit just before it, else the failing light
    const hit = now >= s.hit.t && now < s.hit.t + s.hit.secs;
    const beat = Math.floor(now * 12), gutter = 1 - s.flick * (noise(beat) > 0.6 ? noise(beat + 40) : 0);
    const dark = p.blink && now < 0.12 ? 0.97 : at(s.dark, t) + (1 - gutter) * 0.35;
    if (now >= s.black) { hud.setCover(1); torch.intensity = 0; return; }
    hud.setBlood(s.cold ? 0 : 0.45);
    if (hit) hud.setCover(s.hit.alpha, s.hit.color); else hud.setCover(clamp(dark, 0, 1), '#000');

    // the lens
    const turned = 1 - (1 - clamp(t / s.turn, 0, 1)) ** 3;
    const eye = camera.position, height = (key) => (key[1] == null ? [key[0], p.y] : key);
    let y = at(s.eye.map(height), t);
    if (p.floor < 0) y = Math.min(y, HEADROOM);
    eye.set(lerp(p.start.x, stage.x, turned), p.floor + y, lerp(p.start.z, stage.z, turned));
    const width = at(s.fov, t) + (p.lens - 74) * (1 - turned);   // from the player's own field of view
    if (camera.fov !== width) { camera.fov = width; camera.updateProjectionMatrix(); }

    if (p.enemy && p.enemy.gone) p.enemy = null;   // taken out of the house mid-scene: the rest plays without it
    const seen = p.enemy && placeCreature(dt, t, turned);
    if (!seen) aim.set(eye.x + Math.sin(stage.a), eye.y - 0.1, eye.z + Math.cos(stage.a));
    qLook.setFromRotationMatrix(look.lookAt(eye, aim, up));
    camera.quaternion.copy(p.q).slerp(qLook, turned);
    // the roll and the shaking, about the lens's own axes
    const k = at(s.shake, t) * 0.012;
    aim.set(Math.sin(t * 61) + 0.6 * Math.sin(t * 97), Math.sin(t * 53 + 1) + 0.6 * Math.sin(t * 83), 0).multiplyScalar(k);
    camera.quaternion.multiply(qRoll.setFromAxisAngle(forward, at(s.roll, t) + aim.y * 0.6));
    camera.rotateX(aim.x); camera.rotateY(aim.y);
    camera.updateMatrixWorld();

    // the light: out of the hand, down and turned up at the face
    torch.intensity = player.flash.baseIntensity * at(s.light, t) * gutter * lerp(1, TORCH_BOOST, turned);
    torch.color.copy(rest.color).lerp(cold, s.cold ? turned : 0);
    torch.angle = lerp(rest.angle, TORCH_ANGLE, turned);
    torch.position.copy(rest.at).lerp(want.fromArray(TORCH_AT), turned);
    if (seen) torch.target.position.copy(camera.worldToLocal(face));
  }

  // Stand the creature so that its face is where the scene wants it, and aim the
  // view at it. False when it has no face to show.
  function placeCreature(dt, t, turned) {
    const p = play, s = p.scene, e = p.enemy, eye = camera.position;
    let a = p.stage.a, d = Math.min(at(s.near, t), Math.max(0.45, p.reach));
    if (p.first) {           // from where it struck, round to the clear side and in
      const swing = Math.atan2(Math.sin(a - p.first.a), Math.cos(a - p.first.a));
      a = p.first.a + swing * turned;
      d = lerp(p.first.d, d, smooth(clamp(t / 0.3, 0, 1)));
    }
    if (s.torn) a += (noise(Math.floor(t * 14)) - 0.5) * 0.12 / Math.max(0.6, d);
    e.facing = e.group.rotation.y = a + Math.PI;
    if (!p.placed) { e.group.position.set(eye.x + Math.sin(a) * d, p.floor, eye.z + Math.cos(a) * d); }

    const hands = s.hands && at(s.grab, t);
    grip.k = hands || 0;
    if (hands) for (const [side, sign] of [['l', 1], ['r', -1]]) {
      // its left hand is on the right of the picture
      const [hx, hy, hz] = s.hands, wobble = 0.012 * Math.sin(t * 17 + sign);
      grip[side].set(sign * hx, hy + wobble, -hz).applyMatrix4(camera.matrixWorld);
    }
    const pose = { clip: s.clip, at: eye, tilt: at(s.lean, t), roll: at(s.cock, t), jaw: s.jaw ? at(s.jaw, t) : null, fade: s.fade ? at(s.fade, t) : 1, glow: s.glow ? at(s.glow, t) : 1, grip };
    if (s.core) pose.shine = { core: at(s.core, t), rim: at(s.rim, t), tear: s.tear ? at(s.tear, t) : 0, feetFade: at(s.feet, t), ...(t >= (s.solid || Infinity) ? SOLID : null) };
    // The first time round nothing is known of its height or its reach: look twice.
    for (let pass = p.placed ? 1 : 0; pass < 2; pass++) {
      e.group.updateMatrixWorld(true);
      poseCatch(e, pass ? dt || 1e-4 : 1e-4, pose);
      if (!faceOf(e, face)) return false;
      const dy = clamp(face.y - eye.y, -d * 0.92, d * 0.92), flat = Math.sqrt(d * d - dy * dy);
      want.set(eye.x + Math.sin(a) * flat, 0, eye.z + Math.cos(a) * flat);
      // no farther than the reach of its lean lets it: lower or lift it to stay in the picture
      e.group.position.x += want.x - face.x;
      e.group.position.z += want.z - face.z;
      e.group.position.y += eye.y + dy - face.y;
      face.set(want.x, eye.y + dy, want.z);
      p.placed = true;
    }
    aim.copy(face); aim.y += at(s.aim, t);
    e.group.updateMatrixWorld(true);
    return true;
  }

  // the camera, the light and the screen as they were; safe to call at any time
  function end() {
    blow = null;
    hud.setCover(0);
    if (!play) return;
    const { hidden, enemy, stood, p, q } = play;
    for (const e of hidden) if (!e.gone) e.group.visible = true;
    if (enemy && !enemy.gone) { enemy.group.position.copy(stood); dropCatch(enemy); }
    camera.position.copy(p); camera.quaternion.copy(q);
    play = null;
    state.caught = false;
    camera.fov = fov; camera.updateProjectionMatrix();
    torch.color.copy(rest.color); torch.position.copy(rest.at); torch.angle = rest.angle;
    torch.target.position.set(0, -0.12, -5);
    hud.setBlood(1);
    player.damageFlash = 0;
  }

  return { killer, begin, update, end, get playing() { return !!play && state.caught; } };
}
