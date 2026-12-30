// tools/assets/creatures/build-anims.mjs - builds humanoid_anims.glb: only the
// clips the game uses from the CC0 Quaternius Universal Animation Library 1
// and 2, renamed, on a bare joint hierarchy (no mesh, no skin).
//
//   NODE_PATH=<deps>/node_modules node tools/assets/creatures/build-anims.mjs \
//     --ual1 <UAL1_Standard.glb> --ual2 <UAL2_Standard.glb> --out <folder> [--work <folder>] [--all 1]
//     [--ual1rm <UAL1_Standard_RM.glb> --ual2rm <UAL2_Standard_RM.glb>]   (to record each clip's authored travel)
//
// Tracks kept: rotation for every joint but root, and the pelvis position. The
// bodies in humanoid.glb share the mannequin's rest rotations, so the clips
// bind by bone name. Scale tracks and the other position tracks are constant
// in the library and are dropped so each body keeps its own proportions.
// --all 1 writes every library clip under its own name (for review only).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { require, args } from './lib.mjs';

const THREE = require('three');
const { NodeIO, Document, VertexLayout } = require('@gltf-transform/core');
const { prune, resample } = require('@gltf-transform/functions');

const out = resolve(args('out'));
const work = resolve(args('work', out));
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });

// game name <- library clip(s). Two sources are played back to back.
export const CLIPS = {
  idle: ['Idle_Loop'],
  idle_alert: ['Sword_Idle'],                 // low, coiled stance
  zombie_idle: ['Zombie_Idle_Loop'],          // hunched, arms hanging
  walk: ['Walk_Loop'],
  zombie_walk: ['Zombie_Walk_Fwd_Loop'],
  run: ['Jog_Fwd_Loop'],
  sprint: ['Sprint_Loop'],
  crouch_walk: ['Crouch_Fwd_Loop'],
  crouch_idle: ['Crouch_Idle_Loop'],
  attack_hook: ['Melee_Hook', 'Melee_Hook_Rec'],   // overhand hook and recovery
  attack_swing: ['Sword_Attack'],             // wide two-arm sweep
  attack_scratch: ['Zombie_Scratch'],         // rears up, claws down
  overhead_smash: ['OverhandThrow'],          // one arm raised high, slammed down
  chop: ['TreeChopping_Loop'],                // two-handed overhead chop, loops (door smashing)
  charge: ['Shield_Dash'],                    // coils low, drives a shoulder forward
  push: ['Push_Loop'],                        // both hands thrust forward, head down, walking
  hit_react: ['Hit_Chest'],
  hit_head: ['Hit_Head'],
  knockback: ['Hit_Knockback'],               // thrown onto its back
  get_up: ['LayToIdle'],
  stagger: ['Idle_Shield_Break'],             // reels back, arms flung wide
  dizzy: ['Idle_No_Loop'],                    // slow head shake
  death: ['Death01'],
  reach: ['Interact'],                        // one hand out and back
  reach_hold: ['Spell_Simple_Idle_Loop'],     // one arm held out, palm open
  talk: ['Idle_Talking_Loop'],
  talk_phone: ['Idle_TalkingPhone_Loop'],
  beckon: ['Idle_Rail_Call'],
  lantern_idle: ['Idle_Lantern_Loop'],
};
// Idle_Rail_Call leans on a rail 0.38 m behind the origin: bring it back over the feet
const RECENTER_FORWARD = { beckon: 0.3 };

const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE);
const libs = [await io.read(resolve(args('ual1'))), await io.read(resolve(args('ual2')))];
const all = args('all');

// ---- every library clip: duration, loop error, travel ----
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion();
const library = [];
const source = new Map();   // clip name -> { anim, lib }
libs.forEach((doc, li) => {
  for (const anim of doc.getRoot().listAnimations()) {
    const name = anim.getName();
    if (source.has(name)) continue;   // A_TPose is in both
    source.set(name, { anim, lib: li + 1 });
    let duration = 0, loopErr = 0, scaleVaries = false, offsetVaries = false, rootMoves = false;
    const info = { name, library: 'UAL' + (li + 1) };
    for (const ch of anim.listChannels()) {
      const s = ch.getSampler(), times = s.getInput().getArray(), vals = s.getOutput().getArray();
      const path = ch.getTargetPath(), bone = ch.getTargetNode().getName(), n = times.length;
      duration = Math.max(duration, times[n - 1]);
      const size = path === 'rotation' ? 4 : 3;
      let varies = false;
      for (let i = size; i < vals.length && !varies; i++) if (Math.abs(vals[i] - vals[i % size]) > 1e-4) varies = true;
      if (path === 'rotation' && bone !== 'root') {
        q0.fromArray(vals, 0); q1.fromArray(vals, (n - 1) * 4);
        loopErr = Math.max(loopErr, q0.angleTo(q1) * 180 / Math.PI);
      }
      if (path === 'scale' && varies) scaleVaries = true;
      if (path === 'translation' && bone !== 'pelvis' && bone !== 'root' && varies) offsetVaries = true;
      if (bone === 'root' && varies) rootMoves = true;
      if (path === 'translation' && bone === 'pelvis') {
        // root space is z up, y back: forward is -y
        let minF = Infinity, maxF = -Infinity, minS = Infinity, maxS = -Infinity, minU = Infinity, maxU = -Infinity;
        for (let i = 0; i < n; i++) {
          const side = vals[i * 3], fwd = -vals[i * 3 + 1], up = vals[i * 3 + 2];
          minF = Math.min(minF, fwd); maxF = Math.max(maxF, fwd); minS = Math.min(minS, side); maxS = Math.max(maxS, side); minU = Math.min(minU, up); maxU = Math.max(maxU, up);
        }
        const r = (v) => Math.round(v * 1000) / 1000;
        info.pelvis = {
          startForward: r(-vals[1]), endForward: r(-vals[(n - 1) * 3 + 1]), forwardRange: [r(minF), r(maxF)],
          sideRange: [r(minS), r(maxS)], heightRange: [r(minU), r(maxU)],
          endOffset: r(Math.hypot(vals[(n - 1) * 3] - vals[0], vals[(n - 1) * 3 + 1] - vals[1])),
          endDrop: r(vals[(n - 1) * 3 + 2] - vals[2]),
        };
      }
    }
    info.duration = Math.round(duration * 1000) / 1000;
    info.loopErrorDeg = Math.round(loopErr * 10) / 10;
    info.loops = /_Loop$/.test(name) || (loopErr < 2 && info.pelvis.endOffset < 0.02 && Math.abs(info.pelvis.endDrop) < 0.02);
    Object.assign(info, { scaleVaries, offsetVaries, rootMoves });
    library.push(info);
  }
});
// The library's root motion twins say how far each clip was meant to travel.
// The in-place files used here have that travel removed; record it.
for (const key of ['ual1rm', 'ual2rm']) {
  if (!args(key)) continue;
  const rm = await io.read(resolve(args(key)));
  for (const anim of rm.getRoot().listAnimations()) {
    const info = library.find((c) => c.name === anim.getName());
    const ch = anim.listChannels().find((c) => c.getTargetNode().getName() === 'root' && c.getTargetPath() === 'translation');
    if (!info || !ch) continue;
    const t = ch.getSampler().getInput().getArray(), v = ch.getSampler().getOutput().getArray(), n = t.length;
    // the root bone's own axes: z is forward here, y is up
    const forward = v[(n - 1) * 3 + 2] - v[2], up = v[(n - 1) * 3 + 1] - v[1];
    if (Math.abs(forward) > 0.01 || Math.abs(up) > 0.01) info.authoredTravel = { forward: Math.round(forward * 1000) / 1000, up: Math.round(up * 1000) / 1000, speed: Math.round(forward / t[n - 1] * 100) / 100 };
  }
}
writeFileSync(join(work, 'ual-library.json'), JSON.stringify(library, null, 1));
const odd = library.filter((c) => c.scaleVaries || c.offsetVaries || c.rootMoves);
console.log(library.length, 'library clips;', odd.length ? 'clips with animated scale, bone offsets or root: ' + odd.map((c) => `${c.name}(${c.scaleVaries ? 's' : ''}${c.offsetVaries ? 't' : ''}${c.rootMoves ? 'r' : ''})`).join(' ') : 'no clip animates scale, bone offsets or the root bone');

// ---- output: a bare joint tree and the chosen clips ----
const doc = new Document();
const buffer = doc.createBuffer();
const srcRoot = libs[0].getRoot().listNodes().find((n) => n.getName() === 'root');
const nodes = new Map();
const copyTree = (src) => {
  const node = doc.createNode(src.getName()).setTranslation(src.getTranslation()).setRotation(src.getRotation());
  nodes.set(src.getName(), node);
  for (const c of src.listChildren()) node.addChild(copyTree(c));
  return node;
};
const armature = doc.createNode('Armature').addChild(copyTree(srcRoot));
doc.getRoot().setDefaultScene(doc.createScene('humanoid_anims').addChild(armature));

const table = all ? Object.fromEntries([...source.keys()].map((n) => [n, [n]])) : CLIPS;
const report = {};
for (const [name, parts] of Object.entries(table)) {
  const anim = doc.createAnimation(name);
  const tracks = new Map();   // "bone/path" -> { times: [], values: [] }
  let offset = 0;
  for (const part of parts) {
    const src = source.get(part);
    if (!src) throw new Error('no library clip named ' + part);
    let dur = 0;
    for (const ch of src.anim.listChannels()) {
      const bone = ch.getTargetNode().getName(), path = ch.getTargetPath();
      const keep = (path === 'rotation' && bone !== 'root') || (path === 'translation' && bone === 'pelvis');
      const times = ch.getSampler().getInput().getArray();
      dur = Math.max(dur, times[times.length - 1]);
      if (!keep) continue;
      const key = bone + '/' + path;
      if (!tracks.has(key)) tracks.set(key, { bone, path, times: [], values: [] });
      const t = tracks.get(key), vals = ch.getSampler().getOutput().getArray(), size = path === 'rotation' ? 4 : 3;
      for (let i = 0; i < times.length; i++) {
        if (offset > 0 && i === 0) continue;   // the join shares one key
        t.times.push(times[i] + offset);
        for (let k = 0; k < size; k++) t.values.push(vals[i * size + k]);
      }
    }
    offset += dur;
  }
  const shift = RECENTER_FORWARD[name];
  if (shift && !all) { const t = tracks.get('pelvis/translation'); for (let i = 1; i < t.values.length; i += 3) t.values[i] -= shift; }   // root space: -y is forward
  for (const t of tracks.values()) {
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(t.times)).setBuffer(buffer);
    const output = doc.createAccessor().setType(t.path === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(t.values)).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setSampler(sampler).setTargetNode(nodes.get(t.bone)).setTargetPath(t.path));
  }
  report[name] = { from: parts, duration: Math.round(offset * 1000) / 1000 };
}
doc.getRoot().getAsset().generator = 'gltf-transform (tools/assets/creatures/build-anims.mjs)';
doc.getRoot().getAsset().copyright = 'CC0 1.0: Universal Animation Library 1 and 2 by Quaternius (quaternius.com)';
await doc.transform(resample({ tolerance: 1e-4 }), prune({ keepLeaves: true }));
const file = all ? 'humanoid_anims_all.glb' : 'humanoid_anims.glb';
const bytes = await io.writeBinary(doc);
writeFileSync(join(out, file), bytes);
writeFileSync(join(work, file.replace('.glb', '.json')), JSON.stringify(report, null, 1));
console.log('wrote', join(out, file), bytes.length, 'bytes;', Object.keys(report).length, 'clips');
