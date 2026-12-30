// tools/assets/creatures/build-cumshas.mjs - builds cumshas.glb from the CC0
// OpenGameArt "3D Horror Game Monster" (HorrorGameMaker.com).
//
//   NODE_PATH=<deps>/node_modules node tools/assets/creatures/build-cumshas.mjs \
//     --src <folder with Idle/Walk/Run/Jump/Poses.fbx and the three UnityTexture PNGs> \
//     --out <folder> [--work <scratch folder>]
//
// FBX is read in headless Chromium by three r160's FBXLoader (fbx-export.html),
// exported with GLTFExporter, then textured and cleaned with gltf-transform.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withPage, require, args } from './lib.mjs';
import { resizeRaw, normalMapWebp, cavityFromNormals, webp } from './textures.mjs';

const src = resolve(args('src'));
const out = resolve(args('out'));
const work = resolve(args('work', out));
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });

const SIZE = 1024;
const HEIGHT = Number(args('height', '2.3'));   // meters, standing in the idle pose

// Proportions (bone local axes, x runs along each bone): longer arms, hands and
// claws, a little more leg and neck. Reads as a hunter, not as a man.
const FINGERS = {};
for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const side of ['l', 'r']) for (let i = 1; i <= 5; i++) FINGERS[`${f}_0${i}_${side}`] = [1.3, 1, 1];
const RESHAPE = {
  scale: {
    upperarm_l: [1.2, 1, 1], upperarm_r: [1.2, 1, 1],
    lowerarm_l: [1.32, 0.96, 0.96], lowerarm_r: [1.32, 0.96, 0.96],
    wrist_l: [1.1, 1, 1], wrist_r: [1.1, 1, 1],
    hand_l: [1.2, 1.12, 1.12], hand_r: [1.2, 1.12, 1.12],
    ...FINGERS,
    thigh_l: [1.05, 1, 1], thigh_r: [1.05, 1, 1],
    calf_l: [1.1, 1, 1], calf_r: [1.1, 1, 1],
    neck: [1.2, 1, 1],
  },
};

// Poses.fbx is 17 key poses one frame apart: head thrown back (0), head cocked
// to the side (2 to 4), arms up (7 to 9), a crouching swipe (10 to 13), neutral (16).
const cfg = {
  base: 'idle',
  files: { idle: '/__x/src/Idle.fbx', walk: '/__x/src/Walk.fbx', run: '/__x/src/Run.fbx', jump: '/__x/src/Jump.fbx', poses: '/__x/src/Poses.fbx' },
  clips: {
    idle: { file: 'idle' },
    walk: { file: 'walk' },
    run: { file: 'run' },
    // Jump.fbx starts 1 m under the floor; the body clears it at key 14
    lunge: { file: 'jump', frames: [14, 39] },
    roar: { file: 'poses', keys: [[16, 0], [0, 0.4], [1, 1.3], [16, 1.8]] },
    listen: { file: 'poses', keys: [[16, 0], [3, 0.45], [4, 1.6], [16, 2.1]] },
    attack: { file: 'poses', keys: [[16, 0], [8, 0.22], [9, 0.4], [10, 0.52], [11, 0.62], [12, 0.74], [13, 0.9], [14, 1.05], [16, 1.35]] },
  },
  height: HEIGHT,   // provisional; finish() rescales to the idle pose
  rawHeight: 186.5,
  reshape: args('no-reshape') ? null : RESHAPE,
};
const finishOpts = {
  rootMotion: { walk: 'strip', run: 'strip', lunge: 'inplace' },
  height: HEIGHT, heightClip: 'idle', gaits: ['walk', 'run'], floorClamp: ['lunge', 'roar', 'listen', 'attack'],
};

const { report, glb } = await withPage({ src }, async (page, base, errors) => {
  await page.goto(base + '/tools/assets/creatures/fbx-export.html');
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  await page.evaluate(async (c) => (await import('/tools/assets/creatures/cumshas-convert.js')).convert(c), cfg);
  const res = await page.evaluate(async (o) => (await import('/tools/assets/creatures/cumshas-convert.js')).finish(o), finishOpts);
  if (errors.length) console.error('page errors:', errors);
  return res;
});
writeFileSync(join(work, 'cumshas.report.json'), JSON.stringify(report, null, 1));
const rawGlb = Buffer.from(glb, 'base64');
writeFileSync(join(work, 'cumshas.raw.glb'), rawGlb);
console.log('raw glb', rawGlb.length, 'bytes;', report.vertices, 'verts', report.triangles, 'tris', report.bones.length, 'bones');
for (const [n, c] of Object.entries(report.clips)) console.log(' ', n.padEnd(8), c.duration.toFixed(3) + 's', 'tracks', c.tracks, 'loopErr', c.loopErrorDeg.toFixed(1), 'lo', c.lowest.toFixed(3), 'hi', c.highest.toFixed(3), 'front', c.front.toFixed(2), 'back', c.back.toFixed(2), 'stripped', JSON.stringify(c.strippedTravel || null), 'speed', c.groundSpeed != null ? c.groundSpeed.toFixed(2) : '-');
console.log('rescale', report.rescale, 'hipScale', report.hipScale, 'bind', JSON.stringify(report.bind));
if (report.notes.length) console.log('notes:', [...new Set(report.notes)].join('; '));

// ---- textures ----
const albedo = await resizeRaw(join(src, 'test_StingrayPBS1SG_AlbedoTransparency.png'), SIZE, 3);
const normal = await resizeRaw(join(src, 'test_StingrayPBS1SG_Normal.png'), SIZE, 3);
const ms = await resizeRaw(join(src, 'test_StingrayPBS1SG_MetallicSmoothness.png'), SIZE, 4);
// Unity packs metallic in R and smoothness in A; glTF wants occlusion R, roughness G, metallic B
const cavity = cavityFromNormals(normal, SIZE);
const orm = Buffer.alloc(SIZE * SIZE * 3);
for (let i = 0; i < SIZE * SIZE; i++) {
  orm[i * 3] = cavity[i];
  orm[i * 3 + 1] = 255 - ms[i * 4 + 3];
  orm[i * 3 + 2] = ms[i * 4];
}
const tex = {
  albedo: await webp(albedo, SIZE, 3, { quality: 90 }),
  normal: await normalMapWebp(normal, SIZE),
  orm: await webp(orm, SIZE, 3, { quality: 92, smartSubsample: true }),
};
for (const [k, b] of Object.entries(tex)) { writeFileSync(join(work, `cumshas_${k}.webp`), b); console.log('texture', k, b.length); }

// ---- assemble ----
const { NodeIO, VertexLayout } = require('@gltf-transform/core');
const { EXTTextureWebP } = require('@gltf-transform/extensions');
const { prune, dedup, resample } = require('@gltf-transform/functions');
const io = new NodeIO().registerExtensions([EXTTextureWebP]).setVertexLayout(VertexLayout.SEPARATE);
const doc = await io.readBinary(new Uint8Array(rawGlb));
doc.createExtension(EXTTextureWebP).setRequired(true);
const root = doc.getRoot();
const mat = root.listMaterials()[0];
const mk = (name, buf) => doc.createTexture(name).setImage(new Uint8Array(buf)).setMimeType('image/webp');
const ormTex = mk('cumshas_orm', tex.orm);
mat.setName('cumshas')
  .setBaseColorTexture(mk('cumshas_albedo', tex.albedo)).setBaseColorFactor([1, 1, 1, 1])
  .setNormalTexture(mk('cumshas_normal', tex.normal))
  .setMetallicRoughnessTexture(ormTex).setOcclusionTexture(ormTex)
  .setRoughnessFactor(1).setMetallicFactor(1);
root.getAsset().generator = 'three r160 FBXLoader + GLTFExporter, gltf-transform';
root.getAsset().copyright = 'CC0 1.0: 3D Horror Game Monster by HorrorGameMaker.com (opengameart.org/content/3d-horror-game-monster)';
await doc.transform(resample({ tolerance: 1e-5 }), dedup(), prune({ keepLeaves: true, keepAttributes: true }));
const bytes = await io.writeBinary(doc);
writeFileSync(join(out, 'cumshas.glb'), bytes);
console.log('wrote', join(out, 'cumshas.glb'), bytes.length, 'bytes');
