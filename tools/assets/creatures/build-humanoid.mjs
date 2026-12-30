// tools/assets/creatures/build-humanoid.mjs - builds humanoid.glb and
// humanoid_f.glb from the CC0 Quaternius Universal Base Characters.
//
//   NODE_PATH=<deps>/node_modules node tools/assets/creatures/build-humanoid.mjs \
//     --ubc <"Godot - UE" folder of the pack, plus the two Light base colors> \
//     --ual <UAL1_Standard.glb> --out <folder> [--work <scratch folder>]
//
// What changes from the source:
//  - eyebrow and hair cards dropped; body and eyes kept on the full 65 joint rig
//  - the rest pose of every joint is turned to match the Universal Animation
//    Library mannequin (joint positions stay), so UAL rotation tracks play on it
//    by bone name with no retarget and no distortion
//  - root is scaled by (body hip height / mannequin hip height) and pelvis by the
//    inverse, so the mannequin's pelvis position track keeps the feet on the floor
//  - the painted underwear is filled in with skin on the color, normal and
//    roughness maps; the color map is drained to a pallid grey; textures are
//    1024 px WebP
//  - a _RESTPOS attribute keeps each vertex's untouched position for the skin shader

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { require, args } from './lib.mjs';
import { resizeRaw, normalMapWebp, cavityFromNormals, webp, clothMask, inpaint } from './textures.mjs';

const THREE = require('three');
const sharp = require('sharp');
const { NodeIO, VertexLayout } = require('@gltf-transform/core');
const { EXTTextureWebP } = require('@gltf-transform/extensions');
const { prune, dedup } = require('@gltf-transform/functions');

const ubc = resolve(args('ubc'));
const out = resolve(args('out'));
const work = resolve(args('work', out));
const rebind = args('rebind', '1') !== '0';
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });
const SIZE = 1024;

const BODIES = [
  { out: 'humanoid.glb', gltf: 'Superhero_Male_FullBody.gltf', color: 'T_Superhero_Male_Ligh.png', normal: 'T_Superhero_Male_Normal.png', rough: 'T_Superhero_Male_Roughness.png' },
  { out: 'humanoid_f.glb', gltf: 'Superhero_Female_FullBody.gltf', color: 'T_Superhero_Female_Light_BaseColor.png', normal: 'T_Superhero_Female_Normal.png', rough: 'T_Superhero_Female_Roughness.png' },
];

const io = new NodeIO().registerExtensions([EXTTextureWebP]).setVertexLayout(VertexLayout.SEPARATE);

// world matrices of every node of a document, by name
function worldMatrices(doc) {
  const world = new Map();
  const visit = (node, parent) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...node.getTranslation()), new THREE.Quaternion(...node.getRotation()), new THREE.Vector3(...node.getScale()));
    if (parent) m.premultiply(parent);
    world.set(node.getName(), m);
    for (const c of node.listChildren()) visit(c, m);
  };
  for (const scene of doc.getRoot().listScenes()) for (const n of scene.listChildren()) visit(n, null);
  return world;
}

const ual = await io.read(resolve(args('ual')));
const ualWorld = worldMatrices(ual);
const ualPelvis = ual.getRoot().listNodes().find((n) => n.getName() === 'pelvis').getTranslation();

for (const body of BODIES) {
  // the pack's glTF points at two texture files that are not in the zip
  const json = JSON.parse(readFileSync(join(ubc, body.gltf), 'utf8'));
  const resources = {};
  for (const img of json.images) img.uri = img.uri.replace('_png.png', '.png');
  for (const item of [...json.images, ...json.buffers]) resources[item.uri] = new Uint8Array(readFileSync(join(ubc, item.uri)));
  const doc = await io.readJSON({ json, resources });
  const root = doc.getRoot();
  doc.createExtension(EXTTextureWebP).setRequired(true);

  // ---- meshes: drop the brow cards, keep body and eyes ----
  let bodyNode = null, eyesNode = null;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const matName = mesh.listPrimitives()[0].getMaterial().getName();
    if (/Hair/.test(matName)) { mesh.dispose(); node.dispose(); }
    else if (/Eyes/.test(matName)) eyesNode = node;
    else bodyNode = node;
  }
  for (const node of [bodyNode, eyesNode]) {
    for (const prim of node.getMesh().listPrimitives()) {
      for (const sem of prim.listSemantics()) if (/^(TEXCOORD_[1-9]|COLOR_)/.test(sem)) prim.setAttribute(sem, null);
    }
  }
  const bodyPrim = bodyNode.getMesh().listPrimitives()[0];
  for (const node of [bodyNode, eyesNode]) {
    const prim = node.getMesh().listPrimitives()[0];
    prim.setAttribute('_RESTPOS', prim.getAttribute('POSITION').clone());
  }
  bodyNode.setName('body'); bodyNode.getMesh().setName('body_mesh');
  eyesNode.setName('eyes'); eyesNode.getMesh().setName('eyes_mesh');

  // ---- rig: mannequin rest rotations on this body's joint positions ----
  const skin = root.listSkins()[0];
  const joints = skin.listJoints();
  const world = worldMatrices(doc);
  const jointNames = new Set(joints.map((j) => j.getName()));
  const newWorld = new Map();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Qr = new THREE.Quaternion();
  let hipScale = 1;
  if (rebind) {
    const pelvisPos = new THREE.Vector3().setFromMatrixPosition(world.get('pelvis'));
    const ualPelvisPos = new THREE.Vector3().setFromMatrixPosition(ualWorld.get('pelvis'));
    hipScale = pelvisPos.y / ualPelvisPos.y;
    for (const j of joints) {
      const name = j.getName();
      world.get(name).decompose(P, Q, S);
      ualWorld.get(name).decompose(new THREE.Vector3(), Qr, new THREE.Vector3());
      if (name === 'root') S.setScalar(hipScale);
      else S.setScalar(1);
      if (name === 'pelvis') {
        // where the mannequin's own pelvis offset lands under the scaled root
        P.set(...ualPelvis).multiplyScalar(hipScale).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(ualWorld.get('root')));
      }
      newWorld.set(name, new THREE.Matrix4().compose(P, Qr, S));
    }
    const ibm = skin.getInverseBindMatrices();
    joints.forEach((j, i) => {
      const name = j.getName();
      const parent = j.getParentNode();
      const pw = parent && jointNames.has(parent.getName()) ? newWorld.get(parent.getName()) : (parent ? world.get(parent.getName()) : new THREE.Matrix4());
      new THREE.Matrix4().copy(pw).invert().multiply(newWorld.get(name)).decompose(P, Q, S);
      j.setTranslation(P.toArray()).setRotation(Q.toArray()).setScale(S.toArray());
      ibm.setElement(i, new THREE.Matrix4().copy(newWorld.get(name)).invert().toArray());
    });
  }

  // ---- textures ----
  let color = await resizeRaw(join(ubc, body.color), SIZE, 3);
  let normal = await resizeRaw(join(ubc, body.normal), SIZE, 3);
  const roughSrc = await resizeRaw(join(ubc, body.rough), SIZE, 3);
  const mask = clothMask(color, SIZE);
  writeFileSync(join(work, body.out.replace('.glb', '_clothmask.png')), await sharp(Buffer.from(mask.map((v) => v * 255)), { raw: { width: SIZE, height: SIZE, channels: 1 } }).png().toBuffer());
  color = inpaint(color, SIZE, 3, mask);
  // Ship the skin drained of most of its color. The corpse and ghost skins only
  // read its shading, and a grey figure is a better fallback than a clean pink one.
  for (let i = 0; i < SIZE * SIZE; i++) {
    const l = 0.2126 * color[i * 3] + 0.7152 * color[i * 3 + 1] + 0.0722 * color[i * 3 + 2];
    for (let k = 0; k < 3; k++) color[i * 3 + k] = Math.round(l + (color[i * 3 + k] - l) * 0.22);
  }
  normal = inpaint(normal, SIZE, 3, mask, 200);
  const cavity = cavityFromNormals(normal, SIZE, 0.6);
  let orm = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE; i++) { orm[i * 3] = cavity[i]; orm[i * 3 + 1] = roughSrc[i * 3 + 1]; orm[i * 3 + 2] = 0; }
  orm = inpaint(orm, SIZE, 3, mask);
  const tex = {
    color: await webp(color, SIZE, 3, { quality: 90 }),
    normal: await normalMapWebp(normal, SIZE),
    orm: await webp(orm, SIZE, 3, { quality: 92, smartSubsample: true }),
    // a clouded, colorless version of the pack's iris: the default dead eye
    eye: await sharp(join(ubc, 'T_Eye_Brown.png')).resize(128, 128).removeAlpha().modulate({ saturation: 0.25, brightness: 0.9 }).webp({ quality: 88 }).toBuffer(),
  };
  const tag = body.out.replace('.glb', '');
  for (const [k, b] of Object.entries(tex)) writeFileSync(join(work, `${tag}_${k}.webp`), b);

  const mk = (name, buf) => doc.createTexture(name).setImage(new Uint8Array(buf)).setMimeType('image/webp');
  const bodyMat = bodyPrim.getMaterial();
  const ormTex = mk(tag + '_orm', tex.orm);
  bodyMat.setName('body').setDoubleSided(false)
    .setBaseColorTexture(mk(tag + '_color', tex.color)).setBaseColorFactor([1, 1, 1, 1])
    .setNormalTexture(mk(tag + '_normal', tex.normal))
    .setMetallicRoughnessTexture(ormTex).setOcclusionTexture(ormTex)
    .setRoughnessFactor(1).setMetallicFactor(1);
  const eyeMat = eyesNode.getMesh().listPrimitives()[0].getMaterial();
  eyeMat.setName('eyes').setDoubleSided(false)
    .setBaseColorTexture(mk(tag + '_eye', tex.eye)).setNormalTexture(null)
    .setRoughnessFactor(0.22).setMetallicFactor(0);

  root.getAsset().generator = 'gltf-transform (tools/assets/creatures/build-humanoid.mjs)';
  root.getAsset().copyright = 'CC0 1.0: Universal Base Characters by Quaternius (quaternius.com)';
  root.listScenes()[0].setName('humanoid');
  await doc.transform(dedup(), prune({ keepLeaves: true, keepAttributes: true }));
  const bytes = await io.writeBinary(doc);
  writeFileSync(join(out, body.out), bytes);
  const tris = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + p.getIndices().getCount() / 3, 0), 0);
  console.log('wrote', join(out, body.out), bytes.length, 'bytes;', tris, 'tris;', joints.length, 'joints; hipScale', hipScale.toFixed(4),
    '; textures', Object.entries(tex).map(([k, b]) => `${k} ${b.length}`).join(', '), '; cloth pixels', mask.reduce((a, b) => a + b, 0));
}
