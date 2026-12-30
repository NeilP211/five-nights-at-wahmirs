// creature-cast.js - the recommended look of every cast member: which body
// file, how it is reshaped, how it is skinned and which clip plays each state.
// The viewer and the contact sheets dress creatures from this table, and
// catalog-creatures.json carries the same data for the game.
//
// Bone scales are [x, y, z] in the bone's own axes. On the humanoid rig y runs
// along the bone, so [0.7, 1.3, 0.7] is a limb 30% longer and 30% thinner.

import { reshapeBody } from './creature-rig.js';
import { applyCorpseSkin, applyHunterSkin, applyGhostSkin } from './creature-skin.js';

const M = { file: 'humanoid.glb', anims: 'humanoid_anims.glb', body: 'male' };
const F = { file: 'humanoid_f.glb', anims: 'humanoid_anims.glb', body: 'female' };

// the same value on the left and right bone
const both = (name, v) => ({ [name + '_l']: v, [name + '_r']: v });
const fingers = (v, sides = ['l', 'r']) => {
  const out = {};
  for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (const s of sides) for (const i of [1, 2, 3]) out[`${f}_0${i}_${s}`] = v;
  return out;
};

export const CAST = {
  // ---- the eldest: the unkillable hunter, its own model, already 2.3 m with long arms ----
  cumshas: {
    file: 'cumshas.glb',
    skin: { kind: 'hunter', wetness: 0.75, blood: 0.6, folds: 0.85 },
    clips: { idle: 'idle', walk: 'walk', hunt: 'run', investigate: 'listen', windup: 'roar', attack: 'attack', charge: 'run', stunned: 'listen', hit: 'listen', death: null, catch: 'lunge' },
  },

  // ---- the brute: wide, heavy, head sunk between the shoulders ----
  jeyan: {
    ...M, scale: 1.34,
    reshape: {
      scale: {
        pelvis: [1.3, 1, 1.25], spine_01: [1.35, 1, 1.4], spine_02: [1.4, 1.05, 1.45], spine_03: [1.45, 1.05, 1.45],
        neck_01: [1.55, 0.7, 1.5], Head: [0.92, 0.92, 0.92],
        ...both('clavicle', [1.1, 1.24, 1.1]), ...both('upperarm', [1.55, 1.05, 1.55]), ...both('lowerarm', [1.5, 1.08, 1.5]), ...both('hand', [1.4, 1.4, 1.4]),
        ...both('thigh', [1.45, 0.9, 1.45]), ...both('calf', [1.4, 0.92, 1.4]), ...both('foot', [1.3, 1.2, 1.3]),
      },
      bend: { spine_02: [0.16, 0, 0], spine_03: [0.14, 0, 0], neck_01: [0.2, 0, 0] },
      sculpt: [
        { at: [0, 1.725, 0.085], r: 0.07, move: [0, -0.004, 0.012] },               // heavy brow
        { at: [0.05, 1.6, 0.07], r: 0.06, move: [0.008, -0.006, 0.006], mirror: true },   // broad jaw
      ],
    },
    skin: { kind: 'corpse', skin: 0x51433c, skinAlt: 0x67544a, bruise: 0x2c1a22, vein: 0x120d10, veins: 1, grime: 0.9, blood: 0.5, wetness: 0.45, mottle: 1, mouth: 0.55, eyes: 'glint', eyeColor: 0xd9701f, eyeGlow: 2.6, seed: 4 },
    clips: { idle: 'idle', walk: 'walk', hunt: 'walk', windup: 'stagger', charge: 'sprint', attack: 'attack_swing', smash: 'chop', stunned: 'dizzy', hit: 'hit_react', death: 'death', catch: 'attack_hook' },
  },

  // ---- the stalker: stretched tall and thin, arms past the knees ----
  stalker: {
    ...M, scale: 1.16,
    reshape: {
      scale: {
        pelvis: [0.8, 1, 0.8], spine_01: [0.72, 1.12, 0.72], spine_02: [0.72, 1.12, 0.72], spine_03: [0.76, 1.1, 0.74],
        neck_01: [0.68, 1.9, 0.68], Head: [0.9, 1.06, 0.92],
        ...both('clavicle', [0.8, 0.78, 0.8]), ...both('upperarm', [0.68, 1.3, 0.68]), ...both('lowerarm', [0.64, 1.45, 0.64]), ...both('hand', [0.82, 1.3, 0.82]),
        ...fingers([0.8, 1.55, 0.8]),
        ...both('thigh', [0.72, 1.1, 0.72]), ...both('calf', [0.68, 1.14, 0.68]), ...both('foot', [0.86, 1.08, 0.86]),
      },
      bend: { spine_03: [0.1, 0, 0], neck_01: [0.12, 0, 0.1] },
      sculpt: [
        { at: [0, 1.79, -0.02], r: 0.13, move: [0, 0.035, -0.012] },                 // long skull
        { at: [0.047, 1.64, 0.07], r: 0.04, move: [-0.008, 0, -0.008], mirror: true },   // hollow cheeks
        { at: [0, 1.59, 0.08], r: 0.05, move: [0, -0.022, -0.004] },                  // long jaw
      ],
    },
    skin: { kind: 'corpse', skin: 0x8b8d84, skinAlt: 0xa3a299, bruise: 0x4a4756, mottle: 0.45, veins: 1, blood: 0, wetness: 0.15, socketRadius: 0.056, sink: 0.01, eyes: 'glint', eyeColor: 0xd2dad6, eyeGlow: 1.2, seed: 7 },
    clips: { idle: 'idle', walk: 'walk', hunt: 'run', windup: 'reach_hold', attack: 'attack_scratch', stunned: 'stagger', hit: 'hit_head', death: 'knockback', catch: 'push' },
  },

  // ---- shamblers: hunched, uneven, three variants so a group is not clones ----
  shambler: {
    ...M, scale: 0.97,
    reshape: {
      scale: {
        spine_01: [1.12, 1, 1.25], spine_03: [0.9, 1, 0.9], neck_01: [0.8, 1.15, 0.8],
        clavicle_l: [0.9, 0.9, 0.9], upperarm_l: [0.8, 1.1, 0.8], lowerarm_l: [0.8, 1.22, 0.8], hand_l: [1.15, 1.2, 1.15],
        clavicle_r: [0.9, 0.8, 0.9], upperarm_r: [0.76, 0.95, 0.76], lowerarm_r: [0.82, 1, 0.82],
        thigh_l: [0.86, 1, 0.86], thigh_r: [0.9, 1, 0.9], calf_l: [0.85, 1, 0.85], calf_r: [1.2, 1, 1.2], foot_r: [1.2, 1, 1.2],
      },
      // the zombie clips already fold the body forward: lean it back a little so the face shows, and cock the head
      bend: { spine_02: [-0.1, 0, 0.07], spine_03: [0, 0.1, 0], neck_01: [-0.28, 0, 0.3], clavicle_l: [0, 0, 0.18] },
      sculpt: [
        { at: [0.2, 1.5, -0.03], r: 0.12, puff: 0.03 },                               // swollen shoulder
        { at: [-0.047, 1.64, 0.07], r: 0.04, move: [0.008, 0, -0.008] },              // one caved cheek
      ],
    },
    skin: { kind: 'corpse', blood: 0.55, wetness: 0.4, eyes: 'dead', seed: 2 },
    clips: { idle: 'zombie_idle', walk: 'zombie_walk', hunt: 'zombie_walk', windup: 'zombie_idle', attack: 'attack_scratch', stunned: 'stagger', hit: 'hit_react', death: 'death', catch: 'attack_scratch' },
  },
  shambler_b: {
    ...M, scale: 0.94,
    reshape: {
      scale: {
        pelvis: [1.15, 1, 1.2], spine_01: [1.4, 1, 1.55], spine_02: [1.25, 0.95, 1.35], neck_01: [1.1, 0.8, 1.1],
        upperarm_r: [1.05, 1.12, 1.05], lowerarm_r: [1.15, 1.2, 1.15], hand_r: [1.3, 1.25, 1.3],
        clavicle_l: [1, 0.82, 1], lowerarm_l: [0.8, 0.9, 0.8],
        ...both('thigh', [1.2, 0.92, 1.2]), ...both('calf', [1.1, 0.92, 1.1]),
      },
      bend: { spine_01: [-0.08, 0, 0], spine_02: [-0.16, 0, -0.09], spine_03: [0, -0.12, 0], neck_01: [-0.38, 0, -0.22], clavicle_r: [0, 0, -0.2] },
      sculpt: [
        { at: [0, 1.12, 0.12], r: 0.2, puff: 0.035 },                                 // bloated belly
        { at: [0.03, 1.72, 0.08], r: 0.05, puff: 0.012 },                             // lump over one eye
      ],
    },
    skin: { kind: 'corpse', skin: 0x6e6b50, skinAlt: 0x7f795f, bruise: 0x452d3b, blood: 0.35, wetness: 0.55, eyes: 'dead', seed: 5 },
    clips: { idle: 'zombie_idle', walk: 'zombie_walk', hunt: 'zombie_walk', windup: 'zombie_idle', attack: 'attack_scratch', stunned: 'stagger', hit: 'hit_react', death: 'death', catch: 'attack_scratch' },
  },
  shambler_c: {
    ...F, scale: 0.98,
    reshape: {
      scale: {
        spine_01: [0.9, 1, 0.9], neck_01: [0.8, 1.25, 0.8],
        ...both('upperarm', [0.85, 1.05, 0.85]), lowerarm_r: [0.8, 1.2, 0.8], hand_r: [1.1, 1.2, 1.1],
        thigh_l: [0.9, 1, 0.9], calf_l: [0.85, 1, 0.85],
      },
      bend: { spine_01: [0, 0, 0.1], spine_02: [-0.14, 0, 0], neck_01: [-0.1, 0.1, -0.4], clavicle_r: [0, 0, -0.22] },
      sculpt: [
        { at: [0.045, 1.6, 0.065], r: 0.04, move: [-0.008, 0, -0.008], mirror: true },       // hollow cheeks
        { at: [0.075, 1.285, 0.1], r: 0.09, move: [-0.006, 0.01, -0.045], mirror: true },    // flat, starved chest
      ],
    },
    skin: { kind: 'corpse', skin: 0x5f665a, skinAlt: 0x78776b, blood: 0.6, wetness: 0.35, eyes: 'black', seed: 9 },
    clips: { idle: 'zombie_idle', walk: 'zombie_walk', hunt: 'zombie_walk', windup: 'zombie_idle', attack: 'attack_scratch', stunned: 'stagger', hit: 'hit_react', death: 'death', catch: 'attack_scratch' },
  },

  // ---- the screamer: gaunt, chalk white, the jaw hanging open ----
  screamer: {
    ...F, scale: 1.0,
    reshape: {
      scale: {
        pelvis: [0.86, 1, 0.84], spine_01: [0.7, 1.05, 0.7], spine_02: [0.78, 1.05, 0.76], spine_03: [0.9, 1.02, 0.86],
        neck_01: [0.72, 1.4, 0.72], Head: [1, 1.04, 1],
        ...both('upperarm', [0.72, 1.14, 0.72]), ...both('lowerarm', [0.7, 1.24, 0.7]), ...both('hand', [0.9, 1.2, 0.9]), ...fingers([0.85, 1.3, 0.85]),
        ...both('thigh', [0.74, 1.03, 0.74]), ...both('calf', [0.72, 1.05, 0.72]),
      },
      bend: { spine_03: [0.12, 0, 0], neck_01: [-0.08, 0, 0] },
      sculpt: [
        { at: [0, 1.545, 0.075], r: 0.055, move: [0, -0.04, -0.006] },                // the jaw hangs
        { at: [0.047, 1.6, 0.065], r: 0.042, move: [-0.01, -0.004, -0.01], mirror: true },   // hollow cheeks
        { at: [0.075, 1.285, 0.1], r: 0.09, move: [-0.006, 0.01, -0.05], mirror: true },   // flat, starved chest
        { at: [0, 1.12, 0.1], r: 0.14, move: [0, 0, -0.03] },                          // sunken belly
      ],
    },
    skin: { kind: 'corpse', skin: 0x93928a, skinAlt: 0xa9a79f, bruise: 0x4c3f50, mottle: 0.55, blood: 0.3, wetness: 0.2, mouth: 1, socketRadius: 0.058, sink: 0.011, eyes: 'black', seed: 3 },
    clips: { idle: 'crouch_idle', walk: 'zombie_walk', hunt: 'sprint', windup: 'stagger', attack: 'attack_hook', stunned: 'dizzy', hit: 'hit_head', death: 'death', catch: 'push' },
  },

  // ---- the ally: an ordinary man made of warm light ----
  cumbert: {
    ...M, scale: 1.0,
    skin: { kind: 'ghost', color: 0xffb060 },
    clips: { idle: 'lantern_idle', walk: 'walk', talk: 'talk', phone: 'talk_phone', beckon: 'beckon' },
  },

  // ---- the untouched sources, for comparison ----
  raw_cumshas: { file: 'cumshas.glb' },
  raw_m: { ...M },
  raw_f: { ...F },
};

const HUMANOID_RIG = { hip: 'pelvis', legs: ['thigh_l', 'thigh_r'] };

/**
 * Dress a freshly loaded or SkeletonUtils-cloned model as a cast member.
 * Clones the materials (and, when reshaped, the geometry) so clones stay independent.
 */
export function dressCreature(root, kind, { skin = true, reshape = true } = {}) {
  const r = CAST[kind];
  if (!r) throw new Error('unknown cast member ' + kind);
  if (reshape && r.reshape) reshapeBody(root, r.reshape, HUMANOID_RIG);
  if (r.scale) root.scale.setScalar(r.scale);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.frustumCulled = false;   // the bind-pose bounds do not follow the animation
    if (!skin || !r.skin) return;
    const opts = { body: r.body, ...r.skin };
    if (r.skin.kind === 'corpse') applyCorpseSkin(o.material, opts);
    else if (r.skin.kind === 'hunter') applyHunterSkin(o.material, opts);
    else if (r.skin.kind === 'ghost') {
      applyGhostSkin(o.material, opts);
      o.castShadow = false;
      if (o.name === 'eyes') o.visible = false;   // lit eyeballs read as spectacles
    }
  });
  return root;
}
