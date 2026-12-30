// tools/assets/creatures/catalog.mjs - writes catalog-creatures.json (what is
// in each staged creature file and how to use it) and manifest-creatures.json
// (where each file came from, its license and hashes).
//
//   node tools/assets/creatures/catalog.mjs --stage <folder> --work <folder with verify.json,
//     cumshas.report.json, ual-library.json, humanoid_anims.json> --cache <asset cache "3d" folder>
//     --catalog <catalog-creatures.json> --manifest <manifest-creatures.json> [--date 2026-12-30]

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { args } from './lib.mjs';

const stage = resolve(args('stage'));
const work = resolve(args('work'));
const cache = resolve(args('cache'));
const date = args('date', new Date().toISOString().slice(0, 10));
const json = (f) => JSON.parse(readFileSync(join(work, f), 'utf8'));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const size = (file) => readFileSync(file).length;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

const verify = json('verify.json');
const cum = json('cumshas.report.json');
const library = json('ual-library.json');
const animSources = json('humanoid_anims.json');
const libByName = new Map(library.map((c) => [c.name, c]));

// ---------------------------------------------------------------------------
// cumshas.glb
// ---------------------------------------------------------------------------
const CUMSHAS_CLIP_NOTES = {
  idle: { loops: true, source: 'Idle.fbx', use: 'standing, breathing, hands flexing' },
  walk: { loops: true, source: 'Walk.fbx', use: 'patrol' },
  run: { loops: true, source: 'Run.fbx', use: 'the hunt; bounding gait with the arms swinging wide' },
  lunge: { loops: false, source: 'Jump.fbx keys 14 to 39', use: 'the catch: springs up from a crouch, arms flung wide, jaw open, then holds 0.25 s' },
  roar: { loops: false, source: 'Poses.fbx keys 16, 0, 1, 16 re-timed', use: 'head thrown back to the ceiling and held; drive the Jaw bone during the hold' },
  listen: { loops: false, source: 'Poses.fbx keys 16, 3, 4, 16 re-timed', use: 'stops and cocks its head sharply to one side (heard a noise)' },
  attack: { loops: false, source: 'Poses.fbx keys 8 to 14 re-timed', use: 'arms up, a crouching forward swipe, recovers to standing' },
};
const cumClips = {};
for (const [name, v] of Object.entries(verify.files['cumshas.glb'].clips)) {
  const rep = cum.clips[name] || {};
  const note = CUMSHAS_CLIP_NOTES[name] || {};
  let root = 'hips.position only bobs and sways; the clip stays over the origin';
  if (name === 'lunge') root = `in place: the source leapt ${r2(rep.strippedTravel[1])} m forward in the first 0.17 s and that travel was removed, so move the creature in code. The hips were also lifted key by key so nothing dips under the floor (the source began below it).`;
  else if (name === 'walk') root = `in place (the source had no travel). The planted feet slide back at ${r2(v.groundSpeed)} m/s at timeScale 1: timeScale = moveSpeed / ${r2(v.groundSpeed)} keeps them planted.`;
  else if (name === 'run') root = `in place (the source had no travel). It is a slow bounding lope: the planted feet slide back at only ${r2(v.groundSpeed)} m/s at timeScale 1. For a 3 m/s hunt use a timeScale near 2 and accept some slide; past 2.5 it looks frantic.`;
  else if (name === 'attack') root = `hips.position carries a ${r2(v.front - verify.files['cumshas.glb'].clips.idle.front)} m forward lean and return; it ends where it began`;
  cumClips[name] = {
    duration: v.duration, loops: !!note.loops, loopErrorDeg: r2(rep.loopErrorDeg), use: note.use, source: note.source,
    rootMotion: root, groundSpeed: v.groundSpeed, lowest: v.lowest, highest: v.highest, halfWidth: v.halfWidth, front: v.front, back: v.back,
  };
}

// ---------------------------------------------------------------------------
// humanoid clips
// ---------------------------------------------------------------------------
const HUMANOID_USE = {
  idle: 'upright, breathing', idle_alert: 'low coiled stance, weight forward', zombie_idle: 'hunched, arms hanging, swaying',
  walk: 'plain walk', zombie_walk: 'lurching hunched walk', run: 'jog', sprint: 'flat out run', crouch_walk: 'low creeping walk', crouch_idle: 'crouched on the floor, one knee down',
  attack_hook: 'overhand hook with a 0.33 m lunge, then recovery', attack_swing: 'wide two-arm sweep ending in a low lunge', attack_scratch: 'rears up with an arm high, claws down and across',
  overhead_smash: 'one arm raised high and slammed down', chop: 'two-handed chop from over the shoulder, loops (door smashing)',
  charge: 'coils low with an arm back, drives a shoulder forward, returns to idle', push: 'both hands thrust forward, head down between the arms, walking',
  hit_react: 'short flinch from a chest hit', hit_head: 'head snaps back', knockback: 'thrown onto its back, ends lying down', get_up: 'from lying on its back to standing',
  stagger: 'reels backward with the arms flung wide and the chest out, recovers (also reads as a roar or shriek)', dizzy: 'slow head shake, loops',
  death: 'buckles and falls backward, ends lying 0.46 m behind the origin',
  reach: 'one hand out and back', reach_hold: 'one arm held out toward the player, palm open, loops',
  talk: 'both hands gesturing, loops', talk_phone: 'a hand at the ear, the other gesturing, loops', beckon: 'leaning forward, waving someone over', lantern_idle: 'one arm held out as if carrying a lantern, loops',
};
const humanoidClips = {};
const MALE_HIP_SCALE = 1.035;   // root scale of humanoid.glb: its hip height over the library mannequin's
for (const [name, v] of Object.entries(verify.files['humanoid.glb'].clips)) {
  const from = animSources[name].from;
  const parts = from.map((n) => libByName.get(n));
  const first = parts[0], last = parts[parts.length - 1];
  const isLoop = (from.length === 1 && /_Loop$/.test(from[0])) || ['idle_alert', 'beckon'].includes(name);   // two held poses the library does not label as loops
  const endsWhereItStarts = Math.abs(last.pelvis.endForward - first.pelvis.startForward) < 0.03 && Math.abs(parts.reduce((s, p) => s + p.pelvis.endDrop, 0)) < 0.03 && (from.length > 1 || first.loopErrorDeg < 2);
  const travel = r3(last.pelvis.endForward - first.pelvis.startForward);
  const drop = parts.reduce((s, p) => s + p.pelvis.endDrop, 0);
  const range = [Math.min(...parts.map((p) => p.pelvis.forwardRange[0])), Math.max(...parts.map((p) => p.pelvis.forwardRange[1]))];
  const authored = parts.reduce((s, p) => s + (p.authoredTravel ? p.authoredTravel.forward : 0), 0);
  const notes = ['in place'];
  if (drop < -0.3) notes.push('ends lying on the floor');
  if (drop > 0.3) notes.push('starts low and ends standing');
  if (Math.abs(travel) > 0.05) notes.push(`the pelvis finishes ${Math.abs(travel)} m ${travel < 0 ? 'behind' : 'ahead of'} where it began`);
  else if (range[1] - range[0] > 0.15) notes.push(`the pelvis reaches ${r2(range[1] - first.pelvis.startForward)} m ahead of and ${r2(first.pelvis.startForward - range[0])} m behind its start, then returns`);
  let groundSpeed = null;
  if (isLoop && authored > 0.05) {
    groundSpeed = r2(authored / v.duration * MALE_HIP_SCALE);
    notes.push(`made to travel ${r2(authored)} m per cycle: ${groundSpeed} m/s on the unscaled male body at timeScale 1 (times the creature's scale). timeScale = moveSpeed / (groundSpeed * scale) keeps the feet planted`);
  } else if (Math.abs(authored) > 0.05) {
    notes.push(`the library's root motion version carries the body ${Math.abs(r2(authored))} m ${authored < 0 ? 'backward' : 'forward'} over the clip; that travel is not in this file, so add it in code if wanted`);
  }
  const f = verify.files['humanoid_f.glb'].clips[name];
  humanoidClips[name] = {
    from: from.join(' + '), library: parts[0].library, duration: v.duration, loops: isLoop, endsWhereItStarts, loopErrorDeg: from.length === 1 ? first.loopErrorDeg : null, use: HUMANOID_USE[name],
    rootMotion: notes.join('; '), groundSpeed, footSlideEstimate: v.groundSpeed != null ? v.groundSpeed : undefined, authoredTravel: Math.abs(authored) > 0.01 ? r3(authored) : 0,
    onMale: { lowest: v.lowest, highest: v.highest, halfWidth: v.halfWidth, front: v.front, back: v.back },
    onFemale: { lowest: f.lowest, highest: f.highest, halfWidth: f.halfWidth, front: f.front, back: f.back },
  };
}

// ---------------------------------------------------------------------------
// catalog
// ---------------------------------------------------------------------------
const fileInfo = (name) => {
  const v = verify.files[name];
  return {
    bytes: size(join(stage, name)), triangles: v.triangles, vertices: v.vertices, boneCount: v.bones.length, height: v.bind.height,
    bindBox: { min: v.bind.min, max: v.bind.max }, meshes: v.meshes, textures: v.textures,
  };
};
const HUMANOID_BONES = {
  root: 'root (scaled; do not animate)', hips: 'pelvis (the only bone with a position track)', spine: ['spine_01', 'spine_02', 'spine_03'], neck: 'neck_01', head: 'Head',
  arms: ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'],
  fingers: 'thumb|index|middle|ring|pinky _01 _02 _03 (_04_leaf) _l|_r',
  legs: ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'],
  jaw: 'none: the UBC face has no jaw bone; the gaping mouth is a sculpt brush in creature-cast.js plus the skin shader',
  axes: 'y runs along each bone; x and z are its thickness. +x of the model is its left, +z its front.',
};

const cast = {};
const NOTES = {
  cumshas: 'Already 2.3 m with long arms and claws: no reshape, scale 1. Unkillable, so stunned and hit both use listen. To scream, add a rotation to the Jaw bone after mixer.update(): local +x drops the lower jaw (0 to 0.5 rad); upper_jaw local +z lifts the top of the maw (0 to 0.4 rad).',
  jeyan: 'The widest thing in the house: shoulders about 1.0 m across, 2.2 m tall. Windup is the stagger clip played at 0.7 speed (rears back, chest out, arms wide: reads as a roar), then sprint for the charge. chop loops for battering a door.',
  stalker: 'Rail thin, 2.3 m, long neck, arms past the knees, pale with lit pupils. To fade it in and out without sorting seams, animate material.userData.skin.uFade.value from 0 to 1 on both materials. Play idle at 0.4 speed so it stands almost still.',
  shambler: 'Three variants so a group is not clones: shambler (lean, head cocked left), shambler_b (bloated, heavy right arm, short), shambler_c (female body, head lolling right). Give each instance its own skin seed.',
  shambler_b: 'See shambler.',
  shambler_c: 'See shambler.',
  screamer: 'Female body, gaunt and chalk white with the jaw hanging open. Dormant state is crouch_idle (down on the floor, 1.0 m tall); the shriek is stagger (rears up, arms flung wide); then sprint.',
  cumbert: 'Unreshaped male body with the ghost skin: additive amber, brighter at the edges, legs fading into the floor. Eye mesh hidden. Fade with material.userData.skin.uStrength.value. Does not cast shadows.',
};
for (const [kind, c] of Object.entries(verify.cast)) {
  const r = verify.recipes[kind];
  const states = {};
  for (const [state, s] of Object.entries(c.states)) states[state] = { clip: s.clip, duration: s.duration, highest: s.highest, lowest: s.lowest, halfWidth: s.halfWidth, front: s.front, back: s.back, ...(s.groundSpeed != null ? { groundSpeed: s.groundSpeed } : {}) };
  cast[kind] = {
    body: r.file, anims: r.anims || r.file, bodyMarks: r.body || null, scale: r.scale || 1,
    standingHeight: c.states.idle ? c.states.idle.highest : null,
    tallestInAnyState: Math.max(...Object.values(c.states).map((s) => s.highest || 0)),
    widestHalfWidth: Math.max(...Object.values(c.states).map((s) => s.halfWidth || 0)),
    reshape: r.reshape || null, skin: r.skin, clips: r.clips, measured: states, notes: NOTES[kind],
  };
}

const catalog = {
  generated: date,
  conventions: 'meters, y up, facing +z, origin on the floor between the feet. three r160 GLTFLoader loads every file as is: textures are WebP (EXT_texture_webp, built into the loader), vertex data is plain floats, no Draco, meshopt or KTX2 decoder is needed.',
  budget: { totalBytes: verify.totalBytes, limitBytes: 10 * 1024 * 1024 },
  mixamorig: verify.mixamorig.length ? verify.mixamorig : 'not found in any staged file',
  files: {
    'cumshas.glb': {
      ...fileInfo('cumshas.glb'),
      what: 'The hunter. One skinned mesh (cumshas_body), one 61 joint skeleton, 7 clips. Baked 2.3 m tall in the idle pose with the arms, hands, claws, calves and neck lengthened. Albedo, normal and occlusion-roughness-metallic at 1024 px (occlusion is a crease map derived from the normal map; roughness is 1 minus Unity smoothness; metallic is 0).',
      bones: {
        hips: 'hips (root of the skeleton, the only bone with an animated position besides jaw_end)', spine: ['spine', 'chest'], neck: 'neck', head: 'head',
        jaw: 'Jaw (hinge) with jaw_end carrying the lower jaw skin', upperJaw: 'upper_jaw (hinge) with upper_jaw_end carrying the top of the maw',
        arms: ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'wrist_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'wrist_r', 'hand_r'],
        fingers: 'thumb_01..02, index_01..05, middle_01..05, ring_01..04, pinky_01, each _l and _r',
        legs: ['thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'],
        axes: 'x runs along each bone (Maya joints). +x of the model is its left, +z its front.',
        all: verify.files['cumshas.glb'].bones,
      },
      clips: cumClips,
    },
    'humanoid.glb': {
      ...fileInfo('humanoid.glb'),
      what: 'Quaternius UBC male body. Two skinned meshes on one 65 joint skeleton: body (material body) and eyes (material eyes). No clips: use humanoid_anims.glb. Underwear painted out of the color, normal and roughness maps. Both meshes carry a _RESTPOS vertex attribute (three: geometry.attributes._restpos) that creature-skin.js needs.',
      bones: { ...HUMANOID_BONES, all: verify.files['humanoid.glb'].bones },
    },
    'humanoid_f.glb': {
      ...fileInfo('humanoid_f.glb'),
      what: 'Quaternius UBC female body, same skeleton and bone names, narrower shoulders and a 1.77 m frame. Used for the screamer and one shambler. Same treatment as humanoid.glb.',
      bones: 'same names as humanoid.glb',
    },
    'humanoid_anims.glb': {
      bytes: size(join(stage, 'humanoid_anims.glb')), triangles: 0, meshes: 0, nodes: verify.files['humanoid_anims.glb'].nodes,
      what: 'Animation only: a bare joint tree and 29 clips. Load it once and play its gltf.animations on any clone of humanoid.glb or humanoid_f.glb with new THREE.AnimationMixer(bodyRoot).clipAction(clip): tracks bind by bone name.',
      tracks: 'rotation for every joint except root, plus pelvis.position. No scale tracks and no other position tracks, so each body keeps its own proportions and creature-rig.js can change them.',
      retarget: 'None needed at runtime. The bodies were re-bound so every joint rests in the same world orientation as the library mannequin, and root is scaled by body hip height over mannequin hip height (pelvis by the inverse) so the shared pelvis track keeps the feet on the floor.',
      stripRootMotion: 'pelvis.position is the only track that moves the body. It is in root space (x left, y back, z up, mannequin meters). To pin a clip, overwrite x and y of every key with the first key. To remove the bob as well, drop the track.',
      clips: humanoidClips,
    },
    'creature-skin.js': { bytes: size(join(stage, 'creature-skin.js')), exports: ['applyCorpseSkin(material, opts)', 'applyHunterSkin(material, opts)', 'applyGhostSkin(material, opts)', 'BODY_MARKS'], what: 'Material patches (onBeforeCompile). Options and defaults are documented at the top of each section. Live uniforms end up on material.userData.skin.' },
    'creature-rig.js': { bytes: size(join(stage, 'creature-rig.js')), exports: ['reshapeBody(root, spec, opts)', 'boneMap(root)'], what: 'Bakes bone scales, a bent posture and soft sculpt brushes into a clone at load: no per-frame cost and no shearing. Use it instead of setting bone.scale.' },
    'creature-cast.js': { bytes: size(join(stage, 'creature-cast.js')), exports: ['CAST', 'dressCreature(root, kind, opts)'], what: 'The recipes below as code, and the function the viewer uses to dress a clone.' },
  },
  cast,
  integration: [
    'Load cumshas.glb, humanoid.glb, humanoid_f.glb and humanoid_anims.glb once with GLTFLoader.',
    'Per creature: root = SkeletonUtils.clone(gltf.scene); dressCreature(root, kind) (clones materials, reshapes, skins, sets root.scale); put root in a holder Group and move the holder.',
    'mixer = new THREE.AnimationMixer(root); actions from humanoid_anims.glb clips (or cumshas.glb own clips); crossFadeTo over 0.15 to 0.25 s between states.',
    'Call dressCreature before the first mixer.update: reshapeBody needs the bind pose.',
    'Skinned bounds do not follow the animation: dressCreature sets mesh.frustumCulled = false.',
    'Feet: gait clips are in place. timeScale = moveSpeed / (groundSpeed * scale) keeps the feet from sliding. The cast entries list groundSpeed per state with the scale and reshape already applied (a foot slide estimate, within about 15% of the authored speed).',
    'One-shot clips (attack, stagger, knockback, death, get_up) do not loop: play them with LoopOnce and clampWhenFinished.',
    'Eye glow: the glint eyes emit above 1.0 so the bloom pass picks them up; change material.userData.skin.uEyeGlow.value on the eyes material.',
  ],
  library: library.map((c) => ({
    name: c.name, library: c.library, duration: c.duration, loops: /_Loop$/.test(c.name), endsWhereItStarts: c.loops, loopErrorDeg: c.loopErrorDeg,
    pelvisForwardRange: c.pelvis.forwardRange, endsDisplaced: c.pelvis.endOffset > 0.05, endsOnFloor: c.pelvis.endDrop < -0.3, authoredTravel: c.authoredTravel || null,
    usedAs: Object.entries(animSources).filter(([, v]) => v.from.includes(c.name)).map(([k]) => k),
  })),
  libraryNote: 'Every clip in Universal Animation Library 1 and 2 (Standard). To add one, put it in CLIPS in tools/assets/creatures/build-anims.mjs and rebuild; no retargeting step is involved.',
};
writeFileSync(resolve(args('catalog')), JSON.stringify(catalog, null, 1));

// ---------------------------------------------------------------------------
// manifest
// ---------------------------------------------------------------------------
const raw = (rel) => {
  const file = join(cache, rel);
  return existsSync(file) ? { file: rel.split('/').pop(), bytes: size(file), sha256: sha(file) } : { file: rel, missing: true };
};
const SRC = {
  monster: {
    title: '3D Horror Game Monster', author: 'City Building Game Art (HorrorGameMaker.com)', license: 'CC0 1.0',
    url: 'https://opengameart.org/content/3d-horror-game-monster', download: 'https://opengameart.org/sites/default/files/Poses.zip',
    licenseEvidence: ['licenses/creatures/oga-3d-horror-game-monster.html', 'licenses/creatures/oga-monster-README.txt'], checked: date,
    raw: [raw('oga_horror_game_monster/Poses.zip')],
  },
  ubc: {
    title: 'Universal Base Characters (Standard)', author: 'Quaternius', license: 'CC0 1.0',
    url: 'https://quaternius.itch.io/universal-base-characters', licensePage: 'https://quaternius.com/packs/universalbasecharacters.html',
    licenseEvidence: ['licenses/creatures/quaternius-universalbasecharacters.html', 'licenses/creatures/itch-universal-base-characters.html', 'licenses/creatures/quaternius-UBC-License_Standard.txt'], checked: date,
    raw: [raw('quaternius_UBC_standard/upload_15861669.bin')],
  },
  ual1: {
    title: 'Universal Animation Library (Standard)', author: 'Quaternius', license: 'CC0 1.0',
    url: 'https://quaternius.itch.io/universal-animation-library', licensePage: 'https://quaternius.com/packs/universalanimationlibrary.html',
    licenseEvidence: ['licenses/creatures/quaternius-universalanimationlibrary.html', 'licenses/creatures/itch-universal-animation-library.html', 'licenses/creatures/quaternius-UAL1-License.txt'], checked: date,
    raw: [raw('quaternius_UAL_standard/UAL_standard.zip')],
  },
  ual2: {
    title: 'Universal Animation Library 2 (Standard)', author: 'Quaternius', license: 'CC0 1.0',
    url: 'https://quaternius.itch.io/universal-animation-library-2',
    licenseEvidence: ['licenses/creatures/itch-universal-animation-library-2.html', 'licenses/creatures/quaternius-UAL2-License.txt'], checked: date,
    raw: [raw('quaternius_UAL2_standard/upload_17958478.bin')],
  },
};
const OWN = { title: 'written for this project', author: 'project', license: 'same as the repository', checked: date };
const entry = (file, sources, changes) => ({ file, bytes: size(join(stage, file)), sha256: sha(join(stage, file)), sources, changes });
const manifest = {
  generated: date,
  note: 'All creature sources are CC0 1.0. No CC-BY material, no Mixamo data (no bone named mixamorig in any staged file). The itch zips are stored in the cache under their upload id.',
  totalBytes: verify.totalBytes,
  files: [
    entry('cumshas.glb', [SRC.monster], 'Five FBX files merged into one mesh, skeleton and clip set; bones renamed; meters; bind pose as rest pose; arms, claws, calves and neck lengthened; lunge re-based and lifted to the floor; three clips composed from the key poses in Poses.fbx; textures 2048 to 1024 px WebP; Unity MetallicSmoothness repacked to occlusion-roughness-metallic.'),
    entry('humanoid.glb', [SRC.ubc, SRC.ual1], 'Hair and eyebrow cards removed; rest pose matched to the animation library mannequin (its rest rotations come from the UAL1 file); underwear painted out; textures 2048 to 1024 px WebP; eye texture clouded and shrunk to 128 px.'),
    entry('humanoid_f.glb', [SRC.ubc, SRC.ual1], 'Same treatment as humanoid.glb.'),
    entry('humanoid_anims.glb', [SRC.ual1, SRC.ual2], '29 of the 85 clips, renamed; mannequin mesh, scale tracks and constant position tracks dropped; keys reduced without changing the motion; beckon re-centered over the feet.'),
    entry('creature-skin.js', [OWN], null),
    entry('creature-rig.js', [OWN], null),
    entry('creature-cast.js', [OWN], null),
  ],
};
writeFileSync(resolve(args('manifest')), JSON.stringify(manifest, null, 1));
console.log('catalog', resolve(args('catalog')), size(resolve(args('catalog'))), 'bytes');
console.log('manifest', resolve(args('manifest')), size(resolve(args('manifest'))), 'bytes');
for (const f of manifest.files) console.log(' ', f.file.padEnd(20), String(f.bytes).padStart(8), f.sha256.slice(0, 16), f.sources.map((s) => s.raw ? s.raw.map((r) => r.missing ? 'RAW MISSING ' + r.file : r.sha256.slice(0, 12)).join(',') : 'own').join(' | '));
