// tools/assets/creatures/verify.mjs - loads every staged creature file in
// three r160 (GLTFLoader, headless Chromium), plays every clip and measures it.
// Fails on a console error, an unbound track, a non-finite vertex or a clip
// that sinks through the floor. Writes verify.json for the catalog.
//
//   NODE_PATH=<deps>/node_modules node tools/assets/creatures/verify.mjs --stage <folder> [--out <folder>]

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withPage, args } from './lib.mjs';

const stage = resolve(args('stage'));
const out = resolve(args('out', stage));

const result = await withPage({ stage }, async (page, base, errors) => {
  await page.goto(base + '/tools/assets/creature-viewer.html?auto=0&base=/__x/stage/');
  await page.waitForFunction(() => window.viewer && window.viewer.ready, null, { timeout: 60000 });
  const data = await page.evaluate(async () => {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const SkeletonUtils = await import('three/addons/utils/SkeletonUtils.js');
    const { CAST, dressCreature } = await import('/tools/assets/creature-cast.js');
    const loader = new GLTFLoader();
    const load = (f) => loader.loadAsync('/__x/stage/' + f);
    const v = new THREE.Vector3();
    const r3 = (x) => Math.round(x * 1000) / 1000;

    const measure = (root) => {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      let finite = true;
      root.traverse((o) => {
        if (!o.isSkinnedMesh || !o.visible) return;
        o.skeleton.update();
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          o.applyBoneTransform(i, v).applyMatrix4(o.matrixWorld);
          if (!Number.isFinite(v.x + v.y + v.z)) finite = false;
          box.expandByPoint(v);
        }
      });
      return { box, finite };
    };
    // every frame-ish of a clip: extents, and whether all tracks found their bone
    const playClip = (root, mixer, clip, feet) => {
      const unbound = clip.tracks.filter((t) => !THREE.PropertyBinding.findNode(root, THREE.PropertyBinding.parseTrackName(t.name).nodeName)).map((t) => t.name);
      mixer.stopAllAction();
      const action = mixer.clipAction(clip);
      action.play();
      const steps = Math.max(2, Math.min(40, Math.round(clip.duration * 30)));
      const all = new THREE.Box3();
      let finite = true;
      for (let i = 0; i <= steps; i++) {
        mixer.setTime(clip.duration * i / steps * 0.9999);
        const m = measure(root);
        all.union(m.box); finite = finite && m.finite;
      }
      const info = { duration: r3(clip.duration), tracks: clip.tracks.length, unbound, finite, lowest: r3(all.min.y), highest: r3(all.max.y), halfWidth: r3(Math.max(-all.min.x, all.max.x)), front: r3(all.max.z), back: r3(all.min.z) };
      if (feet) {
        // a planted foot slides back at the speed the body should travel
        const N = 120, track = feet.map(() => []);
        for (let i = 0; i <= N; i++) {
          mixer.setTime(clip.duration * i / N * 0.9999);
          root.updateMatrixWorld(true);
          feet.forEach((b, k) => { v.setFromMatrixPosition(b.matrixWorld); track[k].push([v.y, v.z]); });
        }
        let sum = 0, count = 0;
        for (const tr of track) {
          const minY = Math.min(...tr.map((p) => p[0]));
          for (let i = 1; i <= N; i++) {
            const back = -(tr[i][1] - tr[i - 1][1]);   // a dragged foot also stays low while it swings forward: skip those frames
            if (tr[i][0] < minY + 0.025 && tr[i - 1][0] < minY + 0.025 && back > 0) { sum += back / (clip.duration / N); count++; }
          }
        }
        info.groundSpeed = r3(count ? sum / count : 0);
      }
      action.stop();
      mixer.uncacheClip(clip);
      return info;
    };
    const describe = (gltf) => {
      let tris = 0, verts = 0;
      const meshes = [], bones = new Set(), materials = new Set(), textures = [];
      gltf.scene.traverse((o) => {
        if (o.isBone) bones.add(o.name);
        if (!o.isMesh) return;
        const n = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        tris += n; verts += o.geometry.attributes.position.count;
        meshes.push({ name: o.name, skinned: !!o.isSkinnedMesh, triangles: n, vertices: o.geometry.attributes.position.count, attributes: Object.keys(o.geometry.attributes), joints: o.isSkinnedMesh ? o.skeleton.bones.length : 0, material: o.material.name });
        materials.add(o.material.name);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
          const t = o.material[k];
          if (t && t.image) textures.push({ material: o.material.name, slot: k, width: t.image.width, height: t.image.height });
        }
      });
      const m = measure(gltf.scene);
      return { triangles: tris, vertices: verts, meshes, bones: [...bones], materials: [...materials], textures, bind: { height: r3(m.box.max.y - m.box.min.y), min: m.box.min.toArray().map(r3), max: m.box.max.toArray().map(r3) } };
    };

    const out = { files: {}, cast: {}, recipes: {} };
    const GAITS = { 'cumshas.glb': ['walk', 'run'], 'humanoid_anims.glb': ['walk', 'zombie_walk', 'run', 'sprint', 'crouch_walk', 'push'] };
    const FEET = { 'cumshas.glb': ['ball_l', 'ball_r'], 'humanoid.glb': ['ball_l', 'ball_r'], 'humanoid_f.glb': ['ball_l', 'ball_r'] };

    const cumshas = await load('cumshas.glb'), male = await load('humanoid.glb'), female = await load('humanoid_f.glb'), anims = await load('humanoid_anims.glb');
    const runFile = (name, body, clips, gaitKey) => {
      const root = body.scene, mixer = new THREE.AnimationMixer(root);
      const feet = FEET[name].map((n) => root.getObjectByName(n));
      const res = {};
      for (const clip of clips) res[clip.name] = playClip(root, mixer, clip, GAITS[gaitKey].includes(clip.name) ? feet : null);
      mixer.stopAllAction();
      root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.pose(); });
      return res;
    };
    out.files['cumshas.glb'] = { ...describe(cumshas), clips: runFile('cumshas.glb', cumshas, cumshas.animations, 'cumshas.glb') };
    out.files['humanoid.glb'] = { ...describe(male), clips: runFile('humanoid.glb', male, anims.animations, 'humanoid_anims.glb') };
    out.files['humanoid_f.glb'] = { ...describe(female), clips: runFile('humanoid_f.glb', female, anims.animations, 'humanoid_anims.glb') };
    let animNodes = 0, animMeshes = 0;
    anims.scene.traverse((o) => { animNodes++; if (o.isMesh) animMeshes++; });
    out.files['humanoid_anims.glb'] = { nodes: animNodes, meshes: animMeshes, clips: Object.fromEntries(anims.animations.map((c) => [c.name, { duration: r3(c.duration), tracks: c.tracks.length }])) };

    // the dressed cast: how big each one is in the states it uses
    const sources = { 'cumshas.glb': cumshas, 'humanoid.glb': male, 'humanoid_f.glb': female };
    for (const [kind, recipe] of Object.entries(CAST)) {
      out.recipes[kind] = recipe;
      if (kind.startsWith('raw_')) continue;
      const src = sources[recipe.file];
      const root = SkeletonUtils.clone(src.scene);
      dressCreature(root, kind);
      const holder = new THREE.Group(); holder.add(root);
      const clips = recipe.anims ? anims.animations : src.animations;
      const mixer = new THREE.AnimationMixer(root);
      const states = {};
      for (const [state, clipName] of Object.entries(recipe.clips || {})) {
        if (!clipName) continue;
        const clip = clips.find((c) => c.name === clipName);
        if (!clip) { states[state] = { missing: clipName }; continue; }
        const feet = /walk|hunt|charge/.test(state) ? ['ball_l', 'ball_r'].map((n) => root.getObjectByName(n)) : null;
        states[state] = { clip: clipName, ...playClip(holder, mixer, clip, feet) };
      }
      out.cast[kind] = { file: recipe.file, scale: recipe.scale || 1, states };
    }
    return out;
  });
  return { data, errors: [...new Set(errors)].filter((e) => !/favicon/.test(e)) };
});

// ---- checks ----
const problems = [];
const { data, errors } = result;
for (const e of errors) problems.push('console error: ' + e);
for (const [file, f] of Object.entries(data.files)) {
  for (const [clip, c] of Object.entries(f.clips)) {
    if (c.unbound && c.unbound.length) problems.push(`${file} ${clip}: ${c.unbound.length} tracks found no bone (${c.unbound.slice(0, 3).join(', ')})`);
    if (c.finite === false) problems.push(`${file} ${clip}: non-finite vertices`);
    if (c.lowest != null && c.lowest < -0.12) problems.push(`${file} ${clip}: sinks ${c.lowest} m under the floor`);
  }
}
for (const [kind, c] of Object.entries(data.cast)) for (const [state, s] of Object.entries(c.states)) if (s.missing) problems.push(`${kind}: state ${state} names a missing clip ${s.missing}`);

// bytes, and the Mixamo bone-name search over every staged file
const staged = readdirSync(stage).filter((f) => statSync(join(stage, f)).isFile());
let total = 0;
const bytes = {}, mixamo = [];
for (const f of staged) {
  const buf = readFileSync(join(stage, f));
  bytes[f] = buf.length; total += buf.length;
  if (buf.toString('latin1').toLowerCase().includes('mixamorig')) mixamo.push(f);
}
if (mixamo.length) problems.push('mixamorig found in: ' + mixamo.join(', '));

writeFileSync(join(out, 'verify.json'), JSON.stringify({ ...data, bytes, totalBytes: total, mixamorig: mixamo, consoleErrors: errors, problems }, null, 1));
for (const [file, f] of Object.entries(data.files)) {
  const clips = Object.entries(f.clips);
  console.log(`${file}: ${f.triangles != null ? f.triangles + ' tris, ' + f.bones.length + ' bones, bind height ' + f.bind.height + ' m, ' : ''}${clips.length} clips played`);
}
for (const [kind, c] of Object.entries(data.cast)) {
  const s = c.states;
  const tallest = Math.max(...Object.values(s).filter((x) => x.highest).map((x) => x.highest));
  const widest = Math.max(...Object.values(s).filter((x) => x.halfWidth).map((x) => x.halfWidth));
  console.log(`  ${kind.padEnd(11)} idle top ${s.idle ? s.idle.highest : '-'} m, tallest in any state ${tallest} m, widest half width ${widest} m`);
}
console.log('staged bytes', total, '(' + (total / 1048576).toFixed(2) + ' MiB) in', staged.length, 'files; mixamorig:', mixamo.length ? mixamo.join(', ') : 'none');
console.log(problems.length ? 'verify: FAIL\n  ' + problems.join('\n  ') : 'verify: PASS');
process.exit(problems.length ? 1 : 0);
