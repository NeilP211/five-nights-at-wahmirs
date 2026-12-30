// tools/assets/creatures/cumshas-convert.js - runs inside fbx-export.html.
// Turns the five "3D Horror Game Monster" FBX files (one mesh and one baked clip
// each) into one skinned mesh, one skeleton and a set of clips: bones renamed,
// centimeters to meters, bind pose as the rest pose, root motion stripped.

import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { reshapeBody } from '../creature-rig.js';

// the rig's bones by their path from the hips (the raw names repeat)
const NAMES = {
  'joint1': 'hips',
  'joint1/joint2': 'spine',
  'joint1/joint2/joint3': 'chest',
  'joint1/joint2/joint3/joint4': 'neck',
  'joint1/joint2/joint3/joint4/joint15': 'head',
  'joint1/joint2/joint3/joint4/joint19': 'upper_jaw',
  'joint1/joint2/joint3/joint4/joint19/joint20': 'upper_jaw_end',
  'joint1/joint2/joint3/joint4/Jaw': 'Jaw',
  'joint1/joint2/joint3/joint4/Jaw/joint18': 'jaw_end',
};
const ARM = 'joint1/joint2/joint3/Clav_';
const FINGERS = { joint21: 'index', joint26: 'middle', joint27: 'ring', joint28: 'pinky', joint30: 'thumb', Thumb_1: 'thumb' };
function friendly(path) {
  if (NAMES[path]) return NAMES[path];
  let m = path.match(/^joint1\/(joint5|joint64)(\/.*)?$/);
  if (m) {
    const side = m[1] === 'joint5' ? 'l' : 'r';
    const depth = m[2] ? m[2].split('/').length - 1 : 0;
    return ['thigh', 'calf', 'foot', 'ball', 'toe_end'][depth] + '_' + side;
  }
  if (path.startsWith(ARM)) {
    const parts = path.slice(ARM.length).split('/');
    const side = parts[0].toLowerCase();   // 'l' or 'r'
    if (parts.length <= 5) return ['clavicle', 'upperarm', 'lowerarm', 'wrist', 'hand'][parts.length - 1] + '_' + side;
    const finger = FINGERS[parts[5]];
    if (finger) return finger + '_0' + (parts.length - 5) + '_' + side;
  }
  return null;
}

const bare = (name) => name.replace(/__\d+$/, '');
function pathOf(bone) {
  const parts = [];
  for (let b = bone; b && b.isBone; b = b.parent) parts.unshift(bare(b.name));
  return parts.join('/');
}

async function loadFile(url) {
  const root = await window.loadFbx(url);
  let mesh = null;
  root.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
  const bones = new Map();   // path -> bone
  root.traverse((o) => { if (o.isBone) { const p = pathOf(o); if (p.startsWith('joint1')) bones.set(p, o); } });
  return { root, mesh, bones, clip: root.animations[0] };
}

/**
 * @param {object} cfg { files: { key: url }, base: key of the file whose mesh is used, height (m),
 *   rawHeight (file units), reshape (creature-rig spec),
 *   clips: { clipName: { file, frames: [first, last] } | { file, keys: [[sourceKey, seconds], ...] } } }
 */
export async function convert(cfg) {
  const report = { clips: {}, notes: [] };
  const base = await loadFile(cfg.files[cfg.base]);
  const mesh = base.mesh;
  const skel = mesh.skeleton;

  // ---- which bones to keep: the hips tree minus unskinned leaf joints ----
  const weight = new Map();
  {
    const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > 0) { const b = skel.bones[si.getComponent(i, k)]; weight.set(b, (weight.get(b) || 0) + w); }
    }
  }
  const keep = new Map(base.bones);
  for (let again = true; again;) {
    again = false;
    for (const [path, b] of keep) {
      const hasKeptChild = b.children.some((c) => c.isBone && keep.get(pathOf(c)) === c);
      if (!hasKeptChild && !(weight.get(b) > 0.5)) { keep.delete(path); again = true; }
    }
  }
  for (const path of keep.keys()) if (!friendly(path)) throw new Error('no name for bone ' + path);

  // ---- bind pose as the rest pose ----
  const bindWorld = new Map();
  skel.bones.forEach((b, i) => bindWorld.set(b, skel.boneInverses[i].clone().invert()));
  base.root.updateMatrixWorld(true);
  const ordered = [...keep.entries()].sort((a, b) => a[0].split('/').length - b[0].split('/').length);
  for (const [, b] of ordered) {
    if (!bindWorld.has(b)) {   // an unskinned pivot (neck, jaw hinge): any rest pose is valid, take the file's
      const pw = b.parent.isBone ? bindWorld.get(b.parent) : new THREE.Matrix4();
      bindWorld.set(b, pw.clone().multiply(b.matrix));
    }
  }

  // ---- build the clean skeleton ----
  const S = cfg.height / cfg.rawHeight;   // file units (cm) -> meters at the target height
  const newBones = new Map();   // path -> new Bone
  for (const [path, b] of ordered) {
    const nb = new THREE.Bone();
    nb.name = friendly(path);
    const parentPath = path.split('/').slice(0, -1).join('/');
    const parent = newBones.get(parentPath);
    const local = parent ? bindWorld.get(keep.get(parentPath)).clone().invert().multiply(bindWorld.get(b)) : bindWorld.get(b).clone();
    local.decompose(nb.position, nb.quaternion, nb.scale);
    nb.position.multiplyScalar(S);
    if (Math.abs(nb.scale.x - 1) + Math.abs(nb.scale.y - 1) + Math.abs(nb.scale.z - 1) > 1e-3) report.notes.push('bind scale on ' + nb.name + ' ' + nb.scale.toArray());
    nb.scale.set(1, 1, 1);
    if (parent) parent.add(nb);
    newBones.set(path, nb);
  }
  const boneList = [...newBones.values()];
  const rootBone = newBones.get('joint1');
  const armature = new THREE.Group();
  armature.name = 'cumshas';
  armature.add(rootBone);
  armature.updateMatrixWorld(true);

  // ---- geometry: scale, remap skin indices, weld ----
  let geo = mesh.geometry.clone();
  geo.applyMatrix4(mesh.bindMatrix);
  geo.scale(S, S, S);
  {
    const oldToNew = skel.bones.map((b) => boneList.indexOf(newBones.get(pathOf(b))));
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k), ni = oldToNew[si.getComponent(i, k)];
        if (w > 0 && ni < 0) throw new Error('vertex weighted to a dropped bone');
        si.setComponent(i, k, w > 0 ? ni : 0);
        sum += w;
      }
      for (let k = 0; k < 4; k++) sw.setComponent(i, k, sw.getComponent(i, k) / sum);
    }
  }
  for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(name)) geo.deleteAttribute(name);
  geo.clearGroups();
  const rawVerts = geo.attributes.position.count;
  geo = mergeVertices(geo, 1e-5);
  report.vertices = geo.attributes.position.count; report.rawVertices = rawVerts; report.triangles = geo.index.count / 3;

  const material = new THREE.MeshStandardMaterial({ name: 'cumshas', color: 0xffffff, roughness: 1, metalness: 0 });
  const skinned = new THREE.SkinnedMesh(geo, material);
  skinned.name = 'cumshas_body';
  armature.add(skinned);
  skinned.bind(new THREE.Skeleton(boneList), new THREE.Matrix4());

  // ---- clips ----
  const clips = [];
  const restOf = new Map(boneList.map((b) => [b, { p: b.position.clone(), q: b.quaternion.clone() }]));
  // spec: undefined (the whole baked clip), { frames: [first, last] } (a cut), or
  // { keys: [[sourceKey, time], ...] } (key poses re-timed, eased, baked at 30 fps)
  const makeClip = (file, name, spec = {}) => {
    const tracks = [];
    const byName = new Map(file.clip.tracks.map((t) => [t.name, t]));
    const ref = file.clip.tracks[0].times;
    const first = spec.frames ? spec.frames[0] : 0, last = spec.frames ? spec.frames[1] : ref.length - 1;
    const resample = (t, size, lerp) => {
      if (t.times.length !== ref.length) throw new Error(name + ': track ' + t.name + ' has its own key times');
      const times = [], values = [];
      if (!spec.keys) {
        for (let i = first; i <= last; i++) { times.push(ref[i] - ref[first]); for (let k = 0; k < size; k++) values.push(t.values[i * size + k]); }
        return { times, values };
      }
      const end = spec.keys[spec.keys.length - 1][1], n = Math.round(end * 30);
      for (let f = 0; f <= n; f++) {
        const time = f / 30;
        let seg = 0;
        while (seg < spec.keys.length - 2 && time > spec.keys[seg + 1][1]) seg++;
        const [ka, ta] = spec.keys[seg], [kb, tb] = spec.keys[seg + 1];
        let u = Math.min(1, Math.max(0, (time - ta) / (tb - ta)));
        u = u * u * (3 - 2 * u);
        times.push(time);
        values.push(...lerp(t.values, ka * size, kb * size, u));
      }
      return { times, values };
    };
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    const slerp = (v, a, b, u) => qa.fromArray(v, a).slerp(qb.fromArray(v, b), u).toArray();
    const mix = (v, a, b, u) => [v[a] + (v[b] - v[a]) * u, v[a + 1] + (v[b + 1] - v[a + 1]) * u, v[a + 2] + (v[b + 2] - v[a + 2]) * u];
    for (const [path, nb] of newBones) {
      const fb = file.bones.get(path);
      if (!fb) throw new Error(name + ': bone missing in file: ' + path);
      const rest = restOf.get(nb);
      const qt = byName.get(fb.name + '.quaternion');
      if (qt) { const c = resample(qt, 4, slerp); tracks.push(new THREE.QuaternionKeyframeTrack(nb.name + '.quaternion', c.times, c.values)); }
      else if (fb.quaternion.angleTo(rest.q) > 1e-4) tracks.push(new THREE.QuaternionKeyframeTrack(nb.name + '.quaternion', [0], fb.quaternion.toArray()));
      const pt = byName.get(fb.name + '.position');
      if (pt) {
        const c = resample(pt, 3, mix);
        const vals = c.values.map((v) => v * S);
        let differs = false;
        for (let i = 0; i < vals.length; i += 3) if (Math.abs(vals[i] - rest.p.x) + Math.abs(vals[i + 1] - rest.p.y) + Math.abs(vals[i + 2] - rest.p.z) > 1e-5) differs = true;
        if (differs) tracks.push(new THREE.VectorKeyframeTrack(nb.name + '.position', c.times, vals));
      } else if (fb.position.clone().multiplyScalar(S).distanceTo(rest.p) > 1e-5) {
        tracks.push(new THREE.VectorKeyframeTrack(nb.name + '.position', [0], fb.position.clone().multiplyScalar(S).toArray()));
      }
      const st = byName.get(fb.name + '.scale');
      if (st && st.values.some((v) => Math.abs(v - 1) > 1e-3)) report.notes.push(name + ': dropped a scale track on ' + nb.name);
    }
    let duration = 0;
    for (const t of tracks) duration = Math.max(duration, t.times[t.times.length - 1]);
    const clip = new THREE.AnimationClip(name, duration, tracks);
    clips.push(clip);
    return clip;
  };

  const files = { [cfg.base]: base };
  for (const [name, spec] of Object.entries(cfg.clips)) {
    if (!files[spec.file]) files[spec.file] = await loadFile(cfg.files[spec.file]);
    makeClip(files[spec.file], name, spec);
  }

  // ---- proportions ----
  if (cfg.reshape) {
    const oldRest = Object.fromEntries(boneList.map((b) => [b.name, b.position.toArray()]));
    const r = reshapeBody(armature, cfg.reshape, { hip: 'hips', legs: ['thigh_l', 'thigh_r'] });
    report.hipScale = r.hipScale;
    // longer legs: lift the rest pose by the same factor the hip tracks get
    const lift = rootBone.position.y * (r.hipScale - 1);
    rootBone.position.y += lift;
    skinned.geometry.translate(0, lift, 0);
    armature.updateMatrixWorld(true);
    skinned.skeleton.calculateInverses();
    for (const b of boneList) restOf.set(b, { p: b.position.clone(), q: b.quaternion.clone() });
    // bone offsets changed: constant position tracks of reshaped bones must follow
    for (const clip of clips) for (const t of clip.tracks) {
      if (!t.name.endsWith('.position')) continue;
      const bone = boneList.find((b) => b.name === t.name.split('.')[0]);
      if (bone.name === 'hips') { for (let i = 1; i < t.values.length; i += 3) t.values[i] *= r.hipScale; continue; }
      // animated offsets (the jaw tip): keep the motion, move its origin
      const old = oldRest[bone.name];
      for (let i = 0; i < t.values.length; i += 3) { t.values[i] += bone.position.x - old[0]; t.values[i + 1] += bone.position.y - old[1]; t.values[i + 2] += bone.position.z - old[2]; }
    }
  }

  // ---- measure every clip: root travel, loop error, height, lowest point ----
  const mixer = new THREE.AnimationMixer(armature);
  const v = new THREE.Vector3();
  const pos = skinned.geometry.attributes.position;
  const sample = () => {
    armature.updateMatrixWorld(true);
    skinned.skeleton.update();
    let lo = Infinity, hi = -Infinity, front = -Infinity, back = Infinity, wide = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      skinned.applyBoneTransform(i, v);
      lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); front = Math.max(front, v.z); back = Math.min(back, v.z); wide = Math.max(wide, Math.abs(v.x));
    }
    return { lo, hi, front, back, wide };
  };
  report.bind = sample();
  for (const clip of clips) {
    const hipsT = clip.tracks.find((t) => t.name === 'hips.position');
    const info = { duration: clip.duration, tracks: clip.tracks.length };
    if (hipsT && hipsT.times.length > 1) {
      const n = hipsT.times.length, a = hipsT.values;
      info.rootStart = [a[0], a[1], a[2]]; info.rootEnd = [a[(n - 1) * 3], a[(n - 1) * 3 + 1], a[(n - 1) * 3 + 2]];
      let minZ = Infinity, maxZ = -Infinity, minX = Infinity, maxX = -Infinity;
      for (let i = 0; i < n; i++) { minX = Math.min(minX, a[i * 3]); maxX = Math.max(maxX, a[i * 3]); minZ = Math.min(minZ, a[i * 3 + 2]); maxZ = Math.max(maxZ, a[i * 3 + 2]); }
      info.rootRangeX = [minX, maxX]; info.rootRangeZ = [minZ, maxZ];
    }
    // loop error: largest joint angle between the first and last key
    let worst = 0;
    for (const t of clip.tracks) {
      if (!t.name.endsWith('.quaternion') || t.times.length < 2) continue;
      const n = t.times.length;
      const q0 = new THREE.Quaternion().fromArray(t.values, 0), q1 = new THREE.Quaternion().fromArray(t.values, (n - 1) * 4);
      worst = Math.max(worst, q0.angleTo(q1));
    }
    info.loopErrorDeg = worst * 180 / Math.PI;
    report.clips[clip.name] = info;
  }
  report.bones = boneList.map((b) => b.name);
  report.rest = Object.fromEntries(boneList.map((b) => [b.name, b.position.toArray()]));

  window.__cumshas = { armature, skinned, clips, mixer, sample, boneList, report, THREE };
  return report;
}

// second step, after the script has decided how to treat root motion.
// opts: { rootMotion: { clip: 'strip' | 'center' | 'inplace' }, height, heightClip, gaits: [clip] }
export async function finish(opts) {
  const { armature, skinned, clips, mixer, sample, boneList, report } = window.__cumshas;
  const hips = boneList.find((b) => b.name === 'hips');
  for (const clip of clips) {
    const how = (opts.rootMotion || {})[clip.name];
    const hipsT = clip.tracks.find((t) => t.name === 'hips.position');
    if (!hipsT || hipsT.times.length < 2 || !how) continue;
    const n = hipsT.times.length, a = hipsT.values, dur = hipsT.times[n - 1] || 1;
    const info = report.clips[clip.name];
    if (how === 'strip') {
      // a gait that travels: remove the straight-line drift, keep the bob and sway
      const dx = a[(n - 1) * 3] - a[0], dz = a[(n - 1) * 3 + 2] - a[2];
      for (let i = 0; i < n; i++) { const f = hipsT.times[i] / dur; a[i * 3] -= dx * f; a[i * 3 + 2] -= dz * f; }
      info.strippedTravel = [dx, dz];
    } else if (how === 'inplace') {
      // a leap: drop all horizontal travel, keep the rise
      info.strippedTravel = [a[(n - 1) * 3] - a[0], a[(n - 1) * 3 + 2] - a[2]];
      for (let i = 0; i < n; i++) { a[i * 3] = hips.position.x; a[i * 3 + 2] = hips.position.z; }
    }
  }

  // uniform rescale so the creature stands opts.height tall in opts.heightClip
  const top = (clip) => {
    const action = mixer.clipAction(clip);
    action.play();
    let hi = -Infinity;
    for (let i = 0; i <= 12; i++) { mixer.setTime(clip.duration * i / 12 * 0.9999); hi = Math.max(hi, sample().hi); }
    action.stop();
    return hi;
  };
  mixer.stopAllAction();
  const f = opts.height / top(clips.find((c) => c.name === opts.heightClip));
  skinned.skeleton.pose();
  skinned.geometry.scale(f, f, f);
  for (const b of boneList) b.position.multiplyScalar(f);
  armature.updateMatrixWorld(true);
  skinned.skeleton.calculateInverses();
  for (const clip of clips) for (const t of clip.tracks) if (t.name.endsWith('.position')) for (let i = 0; i < t.values.length; i++) t.values[i] *= f;
  for (const info of Object.values(report.clips)) if (info.strippedTravel) info.strippedTravel = info.strippedTravel.map((v) => v * f);
  report.rescale = f;
  report.bind = sample();
  report.rest = Object.fromEntries(boneList.map((b) => [b.name, b.position.toArray()]));

  // clips that dip under the floor: lift the hips key by key until nothing does
  for (const clip of clips) {
    if (!(opts.floorClamp || []).includes(clip.name)) continue;
    const hipsT = clip.tracks.find((t) => t.name === 'hips.position');
    const action = mixer.clipAction(clip);
    action.play();
    let worst = 0;
    for (let i = 0; i < hipsT.times.length; i++) {
      mixer.setTime(Math.min(hipsT.times[i], clip.duration * 0.9999));
      const lo = sample().lo;
      if (lo < 0) { hipsT.values[i * 3 + 1] -= lo; worst = Math.min(worst, lo); }
    }
    action.stop();
    mixer.uncacheClip(clip);
    report.clips[clip.name].floorClamp = worst;
  }

  // posed extents per clip, and the ground speed of the gaits
  const feet = ['ball_l', 'ball_r'].map((n) => boneList.find((b) => b.name === n));
  const fp = new THREE.Vector3();
  for (const clip of clips) {
    const action = mixer.clipAction(clip);
    action.play();
    let lo = Infinity, hi = -Infinity, front = -Infinity, back = Infinity, wide = 0;
    const steps = Math.max(1, Math.min(24, Math.round(clip.duration * 20)));
    for (let i = 0; i <= steps; i++) {
      mixer.setTime(clip.duration * i / steps * 0.9999);
      const s = sample();
      lo = Math.min(lo, s.lo); hi = Math.max(hi, s.hi); front = Math.max(front, s.front); back = Math.min(back, s.back); wide = Math.max(wide, s.wide);
    }
    const info = report.clips[clip.name];
    Object.assign(info, { lowest: lo, highest: hi, front, back, halfWidth: wide });
    if ((opts.gaits || []).includes(clip.name)) {
      // a planted foot slides back at the speed the body should move forward
      const N = 120, track = feet.map(() => []);
      for (let i = 0; i <= N; i++) {
        mixer.setTime(clip.duration * i / N * 0.9999);
        armature.updateMatrixWorld(true);
        feet.forEach((b, k) => { fp.setFromMatrixPosition(b.matrixWorld); track[k].push([fp.y, fp.z]); });
      }
      let sum = 0, count = 0;
      for (const tr of track) {
        const minY = Math.min(...tr.map((p) => p[0]));
        for (let i = 1; i <= N; i++) if (tr[i][0] < minY + 0.025 && tr[i - 1][0] < minY + 0.025) { sum += -(tr[i][1] - tr[i - 1][1]) / (clip.duration / N); count++; }
      }
      info.groundSpeed = count ? sum / count : 0;
    }
    action.stop();
  }
  mixer.stopAllAction();
  skinned.skeleton.pose();
  armature.updateMatrixWorld(true);
  const b64 = await window.exportGlb(armature, clips);
  return { report, glb: b64 };
}
