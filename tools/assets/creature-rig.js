// creature-rig.js - give one shared skinned body many silhouettes (three r160).
//
// reshapeBody(root, spec) rebuilds the bind pose of a skinned model once, at
// load: limbs are stretched or thickened along their own bone, a posture can be
// bent in, and soft brushes can push the surface around (sunken eyes, a long
// jaw, a swollen shoulder). The mesh and the bone offsets are rewritten and the
// bone rest rotations are left alone, so every animation clip still plays, with
// no per-frame cost and none of the shearing that plain bone.scale causes when
// a scaled joint bends.
//
// Call it on a model that is still in its bind pose (fresh from GLTFLoader or
// SkeletonUtils.clone, before a mixer has posed it). It clones the geometry, so
// clones of one model can each take their own shape.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

// component k of element i; interleaved attributes have no getComponent in r160
const GET = ['getX', 'getY', 'getZ', 'getW'];
const comp = (attr, i, k) => attr[GET[k]](i);

function toVec3(v, dflt) {
  if (v == null) return new THREE.Vector3(dflt, dflt, dflt);
  if (typeof v === 'number') return new THREE.Vector3(v, v, v);
  return new THREE.Vector3(v[0], v[1], v[2]);
}

// Smooth normals that ignore UV seams: faces are summed per position, not per vertex.
function weldedNormals(geometry) {
  const pos = geometry.attributes.position, idx = geometry.index;
  const acc = new Map(), keyOf = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    keyOf[i] = Math.round(pos.getX(i) * 2e4) + '_' + Math.round(pos.getY(i) * 2e4) + '_' + Math.round(pos.getZ(i) * 2e4);
    if (!acc.has(keyOf[i])) acc.set(keyOf[i], new THREE.Vector3());
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = idx ? idx.count : pos.count;
  for (let f = 0; f < n; f += 3) {
    const i0 = idx ? idx.getX(f) : f, i1 = idx ? idx.getX(f + 1) : f + 1, i2 = idx ? idx.getX(f + 2) : f + 2;
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    b.sub(a); c.sub(a); b.cross(c);   // area weighted
    acc.get(keyOf[i0]).add(b); acc.get(keyOf[i1]).add(b); acc.get(keyOf[i2]).add(b);
  }
  const out = geometry.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    a.copy(acc.get(keyOf[i])).normalize();
    out.setXYZ(i, a.x, a.y, a.z);
  }
  out.needsUpdate = true;
}

/**
 * @param {THREE.Object3D} root  holds the SkinnedMesh(es) and their bones, in bind pose
 * @param {object} spec
 *   scale:  { boneName: [x, y, z] | number }  size of that bone's own segment, in the
 *           bone's local axes. Child joints move with it but keep their own size.
 *   bend:   { boneName: [x, y, z] }  radians (XYZ euler, bone local axes): a rest
 *           posture baked under the animation; everything below the bone follows.
 *   sculpt: [{ at: [x, y, z], r, move: [x, y, z], puff, mirror }]  soft brushes in
 *           model space, applied before the bones: move pushes the surface, puff
 *           inflates along the normal, mirror repeats it across x.
 * @param {object} opts
 *   hip:  name of the bone whose position track carries the body height
 *   legs: names of the bones that start each leg
 * @returns {{ hipScale: number }} how much taller the hip now stands. When the hip
 *   bone has a parent bone the change is folded into the rig (parent scaled up, hip
 *   scaled back down) so shared clips keep the feet on the floor. Otherwise scale
 *   the hip position tracks by hipScale yourself.
 */
export function reshapeBody(root, spec = {}, opts = {}) {
  const meshes = [], bones = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); if (o.isBone) bones.push(o); });
  if (!meshes.length) return { hipScale: 1 };
  const byName = new Map(bones.map((b) => [b.name, b]));

  // bind world matrix of every bone (skin space)
  const bind = new Map();
  for (const mesh of meshes) {
    mesh.skeleton.bones.forEach((b, i) => { if (!bind.has(b)) bind.set(b, mesh.skeleton.boneInverses[i].clone().invert()); });
  }
  for (const b of bones) {   // traverse order: parents first
    if (bind.has(b)) continue;
    const pb = b.parent && bind.get(b.parent);
    bind.set(b, pb ? pb.clone().multiply(b.matrix) : b.matrixWorld.clone());
  }

  const data = new Map();
  for (const b of bones) {
    const d = { p: new THREE.Vector3(), R: new THREE.Quaternion(), S: new THREE.Vector3() };
    bind.get(b).decompose(d.p, d.R, d.S);
    d.s = toVec3(spec.scale && spec.scale[b.name], 1);
    const e = spec.bend && spec.bend[b.name];
    d.q = e ? new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'XYZ')) : new THREE.Quaternion();
    d.Rinv = d.R.clone().invert();
    data.set(b, d);
  }

  // new joint positions P and deformed frames F, parents first
  for (const b of bones) {
    const d = data.get(b), par = b.parent && data.get(b.parent);
    if (par) {
      d.P = _p.copy(d.p).sub(par.p).applyQuaternion(par.Rinv).multiply(par.s).applyQuaternion(par.F).add(par.P).clone();
      d.F = par.F.clone().multiply(par.Rinv).multiply(d.R).multiply(d.q);
    } else {
      d.P = d.p.clone();
      d.F = d.R.clone().multiply(d.q);
    }
    // vertex matrix: T(P) Rot(F) Scale(s) Rot(R^-1) T(-p), and its normal counterpart
    d.M = new THREE.Matrix4().compose(d.P, d.F, d.s)
      .multiply(_m.makeRotationFromQuaternion(d.Rinv))
      .multiply(new THREE.Matrix4().makeTranslation(-d.p.x, -d.p.y, -d.p.z));
    d.N = new THREE.Matrix4().compose(_p.set(0, 0, 0), d.F, _s.set(1 / d.s.x, 1 / d.s.y, 1 / d.s.z))
      .multiply(_m.makeRotationFromQuaternion(d.Rinv));
  }

  // which bones belong to a leg (for the floor fix)
  const legSet = new Set();
  for (const name of opts.legs || []) {
    const leg = byName.get(name);
    if (leg) leg.traverse((o) => { if (o.isBone) legSet.add(o); });
  }
  let floorOld = Infinity, floorNew = Infinity;

  const v = new THREE.Vector3(), n = new THREE.Vector3(), tv = new THREE.Vector3(), tn = new THREE.Vector3();
  const acc = new THREE.Vector3(), accN = new THREE.Vector3();
  for (const mesh of meshes) {
    const geo = mesh.geometry = mesh.geometry.clone();
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const skel = mesh.skeleton.bones;
    const toSkin = mesh.bindMatrix, fromSkin = mesh.bindMatrixInverse;

    // 1. soft brushes, in skin space
    const brushes = [];
    for (const b of spec.sculpt || []) {
      brushes.push(b);
      if (b.mirror) brushes.push({ ...b, at: [-b.at[0], b.at[1], b.at[2]], move: b.move && [-b.move[0], b.move[1], b.move[2]], mirror: false });
    }
    if (brushes.length) {
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toSkin);
        n.fromBufferAttribute(nor, i).transformDirection(toSkin);
        acc.set(0, 0, 0);
        for (const b of brushes) {
          const dist = Math.hypot(v.x - b.at[0], v.y - b.at[1], v.z - b.at[2]) / b.r;
          if (dist >= 1) continue;
          const f = (1 - dist * dist) * (1 - dist * dist);
          if (b.move) acc.x += b.move[0] * f, acc.y += b.move[1] * f, acc.z += b.move[2] * f;
          if (b.puff) acc.addScaledVector(n, b.puff * f);
        }
        v.add(acc).applyMatrix4(fromSkin);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      weldedNormals(geo);
    }

    // 2. bone scales and bends
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toSkin);
      n.fromBufferAttribute(nor, i).transformDirection(toSkin);
      acc.set(0, 0, 0); accN.set(0, 0, 0);
      let wsum = 0, top = 0, topBone = null;
      for (let k = 0; k < 4; k++) {
        const w = comp(sw, i, k);
        if (w <= 0) continue;
        const bone = skel[comp(si, i, k)], d = data.get(bone);
        acc.addScaledVector(tv.copy(v).applyMatrix4(d.M), w);
        accN.addScaledVector(tn.copy(n).transformDirection(d.N), w);
        wsum += w;
        if (w > top) { top = w; topBone = bone; }
      }
      if (wsum > 0) acc.multiplyScalar(1 / wsum); else acc.copy(v);
      if (legSet.has(topBone)) { floorOld = Math.min(floorOld, v.y); floorNew = Math.min(floorNew, acc.y); }
      acc.applyMatrix4(fromSkin);
      accN.transformDirection(fromSkin);
      pos.setXYZ(i, acc.x, acc.y, acc.z);
      nor.setXYZ(i, accN.x, accN.y, accN.z);
    }
    pos.needsUpdate = true; nor.needsUpdate = true;
    geo.computeBoundingBox(); geo.computeBoundingSphere();
  }

  // 3. new bind matrices: moved joints, original rest rotations
  const world = new Map();
  for (const b of bones) { const d = data.get(b); world.set(b, new THREE.Matrix4().compose(d.P, d.R, d.S)); }

  // 4. keep the feet on the floor under clips that were made for the old leg length
  let hipScale = 1;
  const hip = byName.get(opts.hip);
  if (hip && floorOld < Infinity) {
    const hd = data.get(hip);
    hipScale = (hd.p.y - floorNew) / (hd.p.y - floorOld);
    if (hip.parent && hip.parent.isBone && Math.abs(hipScale - 1) > 1e-4) {
      const pd = data.get(hip.parent);
      // parent grows by hipScale, hip shrinks back: the hip's position track is
      // scaled by the rig, and nothing below the hip changes size
      const lift = _p.copy(hd.P).sub(pd.P).multiplyScalar(hipScale - 1).clone();
      world.set(hip.parent, new THREE.Matrix4().compose(pd.P, pd.R, _s.copy(pd.S).multiplyScalar(hipScale)));
      hip.traverse((o) => { if (o.isBone) { const w = world.get(o); w.elements[12] += lift.x; w.elements[13] += lift.y; w.elements[14] += lift.z; } });
      for (const mesh of meshes) {
        // every vertex follows the lifted hip: shift them all by the same amount
        const pos = mesh.geometry.attributes.position;
        const l = _p.copy(lift).transformDirection(mesh.bindMatrixInverse).multiplyScalar(lift.length());
        for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) + l.x, pos.getY(i) + l.y, pos.getZ(i) + l.z);
        mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
      }
    }
  }

  // 5. write local transforms and inverse binds back
  for (const b of bones) {
    let parentWorld;
    if (b.parent && world.has(b.parent)) parentWorld = world.get(b.parent);
    else parentWorld = bind.get(b).clone().multiply(_m.copy(b.matrix).invert());   // the armature's own space
    _m.copy(parentWorld).invert().multiply(world.get(b)).decompose(_p, _q, _s);
    b.position.copy(_p); b.scale.copy(_s);
    b.updateMatrix();
  }
  for (const mesh of meshes) {
    // new matrices, not edits in place: SkeletonUtils.clone shares the source's inverses
    mesh.skeleton.boneInverses = mesh.skeleton.bones.map((b) => world.get(b).clone().invert());
  }
  root.updateMatrixWorld(true);
  return { hipScale };
}

// name -> bone lookup for a loaded creature
export function boneMap(root) {
  const map = {};
  root.traverse((o) => { if (o.isBone && !(o.name in map)) map[o.name] = o; });
  return map;
}
