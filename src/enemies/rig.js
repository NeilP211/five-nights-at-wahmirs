// enemies/rig.js - the creature models: loads each .glb once, shapes one template
// per cast member (creature-cast.js) and hands out Actors, animated clones that
// share its geometry, textures and shader programs. A released Actor goes back
// on a shelf for the next creature of its kind, so night after night the GPU
// holds the same textures and geometries and a spawn builds nothing.
//
//   rig.ready                  resolves when loading is over, with the kinds that work
//   rig.has(kind)              false while it loads, or when its file failed
//   rig.acquire(kind, opts)    an Actor, or null; put actor.root in a group
//   rig.release(actor)
//   rig.prewarm(renderer, scene, camera)   compile and upload behind the loading screen

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CAST, shapeCreature, skinCreature } from './creature-cast.js';

const FOLDER = new URL('../../assets/creatures/', import.meta.url).href;
const SAMPLES = 24;          // poses measured per clip
const FADE = 0.22;           // seconds one clip takes to give way to the next
const STRIKE_LEAD = 0.14;    // a blow starts this long before it lands
const AIRBORNE = ['run', 'sprint', 'lunge'];   // clips whose feet really leave the floor
const ARMS = { l: ['upperarm_l', 'lowerarm_l', 'hand_l'], r: ['upperarm_r', 'lowerarm_r', 'hand_r'] };
const ARM = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/;
// clips only a catch scene plays (catch.js), on top of those in creature-cast.js
const CATCH_CLIPS = {
  shambler: { seize: 'reach_hold' }, shambler_b: { seize: 'reach_hold' }, shambler_c: { seize: 'reach_hold' },
  screamer: { seize: 'idle_alert' }, jeyan: { seize: 'reach_hold' }, sickle: { seize: 'idle' },
};
const LOOK_YAW = 0.9, LOOK_PITCH = 0.6;   // how far a head turns, radians

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const fetchGlb = (file) => loader.loadAsync(FOLDER + file);

const templates = new Map();   // kind -> template
const shelves = new Map();     // kind -> Actors nobody uses

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4();
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _axis = new THREE.Vector3(), _q3 = new THREE.Quaternion();
// turn a bone by a rotation given in world space
function turnBy(bone, turn) {
  bone.parent.getWorldQuaternion(_q);
  bone.quaternion.premultiply(_q3.copy(_q).invert().multiply(turn).multiply(_q));
}
const turnWorld = (bone, axis, angle) => turnBy(bone, _q2.setFromAxisAngle(axis, angle));
const breathe = () => new Promise((r) => setTimeout(r));   // let a frame through

// ---------------------------------------------------------------- templates

// A model without bones, as plain meshes in meters: its nodes' scales and packed
// vertex data are baked away, because the ghost skin reads heights from position.
function flatten(scene) {
  const root = new THREE.Group();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const { position, normal, uv } = o.geometry.attributes, geo = new THREE.BufferGeometry().setIndex(o.geometry.index);
    const p = new Float32Array(position.count * 3), n = new Float32Array(position.count * 3), t = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      _v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).toArray(p, i * 3);
      _v.fromBufferAttribute(normal, i).transformDirection(o.matrixWorld).toArray(n, i * 3);
      t[i * 2] = uv.getX(i); t[i * 2 + 1] = uv.getY(i);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(t, 2));
    root.add(new THREE.Mesh(geo, o.material));
  });
  return root;
}

// The vertices that stick out farthest from each bone: wherever the body
// touches the floor or a lintel, it is one of these. { bone, at } in bone space.
function feelers(root) {
  const dirs = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push(new THREE.Vector3(x, y, z).normalize());
  const out = [];
  root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes, { bones, boneInverses } = mesh.skeleton;
    const best = new Map();   // bone index -> the farthest vertex in each direction
    for (let i = 0; i < position.count; i++) {
      let bone = 0, top = -1;
      for (const [index, weight] of [['getX', 'getX'], ['getY', 'getY'], ['getZ', 'getZ'], ['getW', 'getW']]) {
        const w = skinWeight[weight](i);
        if (w > top) { top = w; bone = skinIndex[index](i); }
      }
      _v.fromBufferAttribute(position, i);
      if (!best.has(bone)) best.set(bone, dirs.map(() => ({ d: -Infinity, i: 0 })));
      best.get(bone).forEach((b, k) => { const d = _v.dot(dirs[k]); if (d > b.d) { b.d = d; b.i = i; } });
    }
    for (const [bone, picks] of best) {
      for (const i of new Set(picks.map((b) => b.i))) {
        out.push({ bone: bones[bone], at: _v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(boneInverses[bone]).clone() });
      }
    }
  });
  return out;
}

// A clip with a longer stride: the thighs swing `k` times as far about the middle
// of their swing. The hunter's run was made for half the speed it hunts at.
function longerStride(clip, k) {
  const out = clip.clone();
  for (const track of out.tracks) {
    if (!/^thigh_[lr]\.quaternion$/.test(track.name)) continue;
    const v = track.values, mid = new THREE.Quaternion(0, 0, 0, 0);
    for (let i = 0; i < v.length; i += 4) {
      _q.fromArray(v, i);
      const s = _q.dot(mid) < 0 ? -1 : 1;
      mid.set(mid.x + s * _q.x, mid.y + s * _q.y, mid.z + s * _q.z, mid.w + s * _q.w);
    }
    mid.normalize();
    for (let i = 0; i < v.length; i += 4) {
      // mid * (mid^-1 * q)^k
      _q.fromArray(v, i).premultiply(_q2.copy(mid).invert());
      if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      const half = Math.acos(Math.min(1, _q.w)), sin = Math.sin(half);
      if (sin > 1e-5) { const f = Math.sin(half * k) / sin; _q.set(_q.x * f, _q.y * f, _q.z * f, Math.cos(half * k)); }
      _q.premultiply(mid).toArray(v, i);
    }
  }
  return out;
}

// Play a clip through once: how low and high the body gets at each moment, and
// when it reaches farthest forward (the moment a blow lands).
function measure(root, mixer, clip, points, lying) {
  const lows = [], highs = [];
  let reach = -Infinity, strikeAt = 0;
  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  for (let k = 0; k < SAMPLES; k++) {
    const t = clip.duration * 0.9999 * k / (SAMPLES - 1);
    mixer.setTime(t);
    root.updateMatrixWorld(true);
    let low = Infinity, high = -Infinity;
    for (const { bone, at } of points) {
      _v.copy(at).applyMatrix4(bone.matrixWorld);
      if (!lying || !ARM.test(bone.name)) low = Math.min(low, _v.y);   // _restArms() sees to those high = Math.max(high, _v.y);
      if (_v.z > reach) { reach = _v.z; strikeAt = t; }
    }
    lows.push(low); highs.push(high);
  }
  return { lows, floor: AIRBORNE.includes(clip.name) ? Math.max(0, Math.min(...lows)) : null, top: Math.max(...highs), strikeAt };
}

function buildTemplate(kind, files) {
  const recipe = { ...CAST[kind], clips: { ...CAST[kind].clips, ...CATCH_CLIPS[kind] } }, model = files.get(recipe.file);
  const anims = recipe.anims ? files.get(recipe.anims) : model;
  if (!model || !anims) return null;
  let skinned = false;
  model.scene.traverse((o) => { skinned = skinned || o.isSkinnedMesh; });
  const root = skinned ? SkeletonUtils.clone(model.scene) : flatten(model.scene);
  shapeCreature(root, kind);
  // the bounds of the bind pose do not follow the animation: one ball around
  // everything it does, in model space
  root.traverse((o) => { if (o.isSkinnedMesh) o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2); });

  const clips = new Map();   // state -> { clip, lows, floor, top, strikeAt }; floor: null when a foot is always down
  if (skinned) {
    const probe = SkeletonUtils.clone(root), mixer = new THREE.AnimationMixer(probe), points = feelers(probe), done = new Map();
    for (const [state, name] of Object.entries(recipe.clips)) {
      let clip = THREE.AnimationClip.findByName(anims.animations, name);
      if (!clip) throw new Error(`${kind}: no clip ${name}`);
      if (recipe.stride && recipe.stride[name] && !done.has(name)) clip = longerStride(clip, recipe.stride[name]);
      if (!done.has(name)) done.set(name, { clip, ...measure(probe, mixer, clip, points, state === 'death') });
      clips.set(state, done.get(name));
    }
    mixer.stopAllAction();
  }
  return { kind, recipe, root, clips };
}

// ---------------------------------------------------------------- actors

class Actor {
  constructor(template) {
    const { kind, recipe, root, clips } = template;
    this.template = template; this.kind = kind; this.recipe = recipe; this.clips = clips;
    this.model = SkeletonUtils.clone(root);
    this.mats = skinCreature(this.model, kind);
    this.root = new THREE.Group();
    this.root.add(this.model);
    this.solid = recipe.skin.kind !== 'ghost';
    this.mixer = clips.size ? new THREE.AnimationMixer(this.model) : null;
    this.actions = new Map();       // clip -> { action, info, weight }
    this.bones = {};
    this.model.traverse((o) => { if (o.isBone) this.bones[o.name.toLowerCase()] = o; });
    // which way the face points in the head bone's own axes
    if (this.bones.head) {
      this.model.updateMatrixWorld(true);
      this._face = new THREE.Vector3(0, 0, 1).applyQuaternion(this.bones.head.getWorldQuaternion(_q).invert());
      this._up = new THREE.Vector3(0, 0.07, 0).applyQuaternion(_q);   // from the head's joint to the bridge of the nose
    }
    this._top = this.bones.head ? 0 : new THREE.Box3().setFromObject(this.model).max.y / this.model.scale.y;
    this._bent = new Map();         // bones turned by hand after the clips -> how the clips left them
    for (const n of ['neck', 'head', 'jaw', 'upper_jaw', ...ARMS.l, ...ARMS.r]) if (this.bones[n]) this._bent.set(this.bones[n], this.bones[n].quaternion.clone());
    this._look = new THREE.Quaternion();
    this.reset({});
  }

  // as good as new, for the next creature
  reset({ seed, at = 0 }) {
    this.state = null; this.shot = null; this._base = null; this._phase = at % 1;
    for (const e of this.actions.values()) { e.action.stop(); e.weight = 0; }
    this._look.identity(); this._jaw = 0; this._time = at * 10;
    this.lift = 0; this.model.position.set(0, 0, 0);
    this.root.visible = true;
    this.root.position.set(0, 0, 0); this.root.rotation.set(0, 0, 0);
    this.gape = null;                       // a jaw held this far open, whatever the clip
    this.crane = 1;                         // how many times as far as usual it bends its neck to stare up or down
    this.grip = { k: 0, l: null, r: null }; // world points the hands are drawn to, k of the way
    for (const m of this.mats) {
      const u = m.userData.skin;
      if (u.uSeed) u.uSeed.value = seed != null ? seed : (this.recipe.skin.seed || 1);
      if (u.uClothSeed) u.uClothSeed.value = u.uSeed.value;
      if (u.uBloodAmt) u.uBloodAmt.value = this.recipe.skin.blood;
      m.emissive.setHex(0);
    }
    this.fade(1); this.eyes(1); this.shine();
  }

  // the name of the clip it is showing or fading to
  get clip() { const e = this.shot ? this.shot.e : this._base; return e ? e.info.clip.name : null; }

  _entry(state) {
    const info = this.clips.get(state) || this.clips.get('idle');
    let e = this.actions.get(info.clip);
    if (!e) this.actions.set(info.clip, e = { action: this.mixer.clipAction(info.clip), info, weight: 0 });
    return e;
  }

  // Loop the clip of a state from now on. speed is the ground speed in m/s: a
  // gait steps to it, any other clip plays at its own rate.
  play(state, speed = 0) {
    if (!this.mixer) return;
    const e = this._entry(state), r = this.recipe, gait = r.gait && r.gait[e.info.clip.name];
    if (state !== this.state) {
      this.state = state;
      if (e.weight === 0 || e.action.loop === THREE.LoopOnce) {
        e.action.reset().setLoop(THREE.LoopRepeat).play();
        e.action.time = this._phase * e.info.clip.duration;
      }
      this._base = e;
    }
    e.action.timeScale = gait ? THREE.MathUtils.clamp(speed / gait, 0.5, r.fast) : (r.rate && r.rate[state]) || 1;
  }

  // Play the clip of a state once over whatever loops, in at most `secs`, from
  // `lead` seconds before its blow when strike is set. hold keeps the last frame.
  once(state, { secs = Infinity, strike = false, lead = STRIKE_LEAD, hold = false } = {}) {
    if (!this.mixer || !this.clips.has(state)) return false;
    const e = this._entry(state), { duration } = e.info.clip;
    if (e === this._base) return false;
    const rate = (this.recipe.rate && this.recipe.rate[state]) || 1;
    const from = strike ? Math.max(0, e.info.strikeAt - lead * rate) : 0;
    e.action.reset().setLoop(THREE.LoopOnce).play();
    e.action.clampWhenFinished = true;
    e.action.time = from;
    e.action.timeScale = Math.max(rate, (duration - from) / secs);
    this.shot = { e, state, left: hold ? Infinity : (duration - from) / e.action.timeScale - FADE };
    return true;
  }

  // dt seconds of animation. lookAt: a world point the head turns to, or null;
  // roll: how far it tips to one side.
  update(dt, lookAt = null, roll = 0) {
    this._time += dt;
    for (const m of this.mats) if (m.userData.skin.uTime) m.userData.skin.uTime.value = this._time;
    if (!this.mixer || !this._base) return;
    if (this.shot && (this.shot.left -= dt) <= 0) this.shot = null;

    // the wanted clip fades in as the others fade out; the very first one is just there
    const want = this.shot ? this.shot.e : this._base;
    const step = dt / (this.shot ? FADE * 0.4 : FADE);
    let sum = 0;
    for (const e of this.actions.values()) {
      e.weight = THREE.MathUtils.clamp(e.weight + (e === want ? step : -step), 0, 1);
      sum += e.weight;
    }
    if (sum === 0) sum = want.weight = 1;
    for (const e of this.actions.values()) {
      const w = e.weight / sum;
      e.weight = w;
      if (w === 0 && e !== this._base) { e.action.stop(); continue; }
      e.action.setEffectiveWeight(w);
    }
    // the mixer only writes what its clips changed: take last frame's turns back first
    for (const [bone, q] of this._bent) bone.quaternion.copy(q);
    this.mixer.update(dt);
    for (const [bone, q] of this._bent) q.copy(bone.quaternion);
    this.lift = 0;
    for (const e of this.actions.values()) if (e.weight > 0) this.lift += e.weight * this._lift(e);
    this.model.position.y = this.lift;
    if (this.bones.jaw) this._openJaw(dt);
    if (this._face) this._turnHead(dt, lookAt, roll);
    if (this.shot && this.shot.state === 'death') this._restArms();
    if (this.grip.k > 0) for (const side of ['l', 'r']) if (this.grip[side]) this._reach(side, this.grip[side], this.grip.k);
  }

  // Where its face is, in the world: between the eyes and the mouth, on the skin.
  face(out) {
    const { jaw, upper_jaw: upper, head } = this.bones;
    this.root.updateWorldMatrix(true, true);
    if (jaw) {
      out.setFromMatrixPosition(jaw.matrixWorld).add(_v.setFromMatrixPosition(upper.matrixWorld)).multiplyScalar(0.5);
      return out.addScaledVector(this.root.getWorldDirection(_v), 0.1);
    }
    if (head) return out.copy(this._face).multiplyScalar(0.1).add(this._up).applyMatrix4(head.matrixWorld);
    return out.set(0, this._top * 0.87, 0.05).applyMatrix4(this.model.matrixWorld);
  }

  // Bend one arm so that its hand comes k of the way to a point in the world:
  // the elbow opens or closes to the right reach, then the whole arm turns.
  _reach(side, point, k) {
    const [upper, lower, hand] = ARMS[side].map((n) => this.bones[n]);
    if (!upper || !lower || !hand) return;
    hand.updateWorldMatrix(true, false);
    const a = _a.setFromMatrixPosition(upper.matrixWorld), b = _b.setFromMatrixPosition(lower.matrixWorld), c = _c.setFromMatrixPosition(hand.matrixWorld);
    const to = _w.copy(c).lerp(point, k);
    const ab = a.distanceTo(b), bc = b.distanceTo(c), far = THREE.MathUtils.clamp(a.distanceTo(to), Math.abs(ab - bc) + 0.02, ab + bc - 0.005);
    // the elbow: about the axis it is bent on already
    const angle = (x, y, z) => Math.acos(THREE.MathUtils.clamp((x * x + y * y - z * z) / (2 * x * y), -1, 1));
    const now = angle(ab, bc, a.distanceTo(c)), want = angle(ab, bc, far);
    _axis.subVectors(a, b).cross(_v.subVectors(c, b));
    if (_axis.lengthSq() < 1e-8) return;
    turnWorld(lower, _axis.normalize(), want - now);
    // then the shoulder: from where the hand is now to where it should be
    hand.updateWorldMatrix(true, false);
    _c.setFromMatrixPosition(hand.matrixWorld).sub(a).normalize();
    _v.copy(to).sub(a).normalize();
    _q2.setFromUnitVectors(_c, _v);
    turnBy(upper, _q2);
  }

  // What to add to the body's height so that its lowest point is on the floor, or
  // in a run, that no step goes through it.
  _lift({ action, info: { clip, lows, floor } }) {
    const f = Math.min(1, action.time / clip.duration) * (SAMPLES - 1), i = Math.min(SAMPLES - 2, Math.floor(f));
    const low = lows[i] + (lows[i + 1] - lows[i]) * (f - i);
    return low < 0 || floor === null ? -low : -floor;
  }

  // Cumshas has a jaw above and one below; the clips leave both nearly shut
  _openJaw(dt) {
    const want = this.gape != null ? this.gape : (this.recipe.jaw && this.recipe.jaw[this.shot ? this.shot.state : this.state]) || 0;
    this._jaw += (want - this._jaw) * Math.min(1, dt * 9);
    const open = this._jaw * (1 + 0.12 * Math.sin(this._time * 23));
    this.bones.jaw.rotateX(0.5 * open);
    this.bones.upper_jaw.rotateZ(0.4 * open);
  }

  // turn the head from wherever the clip left it toward a point, within reason
  _turnHead(dt, point, roll) {
    const head = this.bones.head;
    let yaw = 0, pitch = 0;
    if (point) {
      head.updateWorldMatrix(true, false);
      const inv = _m.copy(this.root.matrixWorld).invert();
      const to = _v.copy(point).applyMatrix4(inv).sub(_w.setFromMatrixPosition(head.matrixWorld).applyMatrix4(inv));
      yaw = Math.atan2(to.x, to.z);
      if (Math.abs(yaw) > 2) yaw = 0;               // behind it
      else {
        pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
        // where the face points now, in the same space
        const now = _w.copy(this._face).transformDirection(head.matrixWorld).transformDirection(inv);
        yaw = THREE.MathUtils.clamp(yaw - Math.atan2(now.x, now.z), -LOOK_YAW, LOOK_YAW);
        pitch = THREE.MathUtils.clamp(pitch - Math.asin(THREE.MathUtils.clamp(now.y, -1, 1)), -LOOK_PITCH * this.crane, LOOK_PITCH * this.crane);
      }
    }
    // the turn is kept in body space (yaw about up, pitch about the side) and eased
    _q.setFromEuler(_e.set(-pitch, yaw, roll, 'YXZ'));
    this._look.slerp(_q, Math.min(1, dt * 7));
    if (Math.abs(this._look.w) > 0.99999) return;
    // body-space turn -> the parent space of the bone that carries the face
    // (Cumshas' jaws hang off its neck, not its head)
    const turned = this.bones.jaw ? this.bones.neck : head;
    turned.parent.getWorldQuaternion(_q).premultiply(this.root.getWorldQuaternion(_q2).invert());
    _q2.copy(_q).invert().multiply(this._look).multiply(_q);
    turned.quaternion.premultiply(_q2);
  }

  // the fall was made for a thinner body: lift each arm until it lies on the floor
  _restArms() {
    for (const side of ['l', 'r']) {
      const arm = this.bones['upperarm_' + side];
      arm.updateWorldMatrix(true, false);
      _w.setFromMatrixPosition(arm.matrixWorld);
      let rise = 0, dx = 0, dz = 0;
      for (const n of ['lowerarm_', 'hand_', 'middle_02_']) {
        const b = this.bones[n + side];
        b.updateWorldMatrix(true, false);
        _v.setFromMatrixPosition(b.matrixWorld).sub(_w);
        const flat = Math.hypot(_v.x, _v.z), need = Math.atan2(0.06 - _w.y - _v.y, flat);
        if (need > rise) { rise = need; dx = _v.x / flat; dz = _v.z / flat; }
      }
      if (!rise) continue;
      // turn it up about the level axis across it, in world space
      _q2.setFromAxisAngle(_v.set(-dz, 0, dx), rise);
      arm.parent.getWorldQuaternion(_q);
      arm.quaternion.premultiply(_q.clone().invert().multiply(_q2).multiply(_q));
    }
  }

  // 1 solid, 0 gone
  fade(k) {
    for (const m of this.mats) { const u = m.userData.skin; (u.uFade || u.uStrength).value = k; }
    if (this.solid) for (const o of this.model.children) o.traverse((c) => { if (c.isMesh && c.name !== 'eyes') c.castShadow = k > 0.5; });
  }
  // a ghost's own light: through the middle, at the edges, how torn it is and how
  // high up it fades to nothing; none given, as it was made. solid: it hides what
  // is behind it (a draw state, not a new shader)
  shine({ core, rim, rimPower = 2.2, color = this.recipe.skin.color, tear = 0, feetFade, solid = false } = this.recipe.skin) {
    for (const m of this.mats) {
      const u = m.userData.skin;
      if (!u.uCore) continue;
      u.uCore.value = core; u.uRim.value = rim; u.uRimPower.value = rimPower; u.uGhost.value.setHex(color); u.uTear.value = tear; u.uFeet.value = feetFade;
      m.blending = solid ? THREE.NormalBlending : THREE.AdditiveBlending; m.depthWrite = solid;
    }
  }
  // the light in the eyes, 1 as authored
  eyes(k) {
    for (const m of this.mats) { const u = m.userData.skin; if (u.uEyeGlow) u.uEyeGlow.value = (this.recipe.skin.eyeGlow || 0) * k; }
  }
  // how bloody it is, from 0 to 1 more than it was made
  bleed(k) {
    for (const m of this.mats) { const u = m.userData.skin; if (u.uBloodAmt) u.uBloodAmt.value = Math.min(1.2, this.recipe.skin.blood + k); }
  }
  dispose() {
    for (const m of this.mats) m.dispose();
    this.model.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
  }
  // a red wince as it is hit
  flash(k) { for (const m of this.mats) m.emissive.setRGB(0.09 * k, 0.004 * k, 0.002 * k); }
}

// ---------------------------------------------------------------- the rig

export const rig = {
  ready: null,

  // (Re)load everything. The scenarios pass their own fetch to see a file fail.
  load(fetch = fetchGlb) {
    templates.clear(); shelves.clear();
    const files = new Map();
    const names = new Set(Object.values(CAST).flatMap((r) => [r.file, r.anims]).filter(Boolean));
    const loading = Promise.all([...names].map((n) => fetch(n).then((g) => files.set(n, g), () => {}))).then(async () => {
      for (const kind in CAST) {
        if (this.ready !== loading) return [];     // a newer load took over
        try {
          const t = buildTemplate(kind, files);
          if (t) templates.set(kind, t);
        } catch (e) { console.warn('creature model ' + kind, e); }   // it keeps its stand-in
        await breathe();
      }
      return [...templates.keys()];
    });
    return this.ready = loading;
  },

  has(kind) { return templates.has(kind); },
  template(kind) { return templates.get(kind); },

  acquire(kind, opts = {}) {
    const t = templates.get(kind);
    if (!t) return null;
    const shelf = shelves.get(kind), actor = (shelf && shelf.pop()) || new Actor(t);
    actor.reset(opts);
    return actor;
  },

  release(actor) {
    actor.root.removeFromParent();
    if (templates.get(actor.kind) !== actor.template) { actor.dispose(); return; }   // from before a reload
    if (!shelves.has(actor.kind)) shelves.set(actor.kind, []);
    shelves.get(actor.kind).push(actor);
  },

  // Put one of each on stage for the compiler, so the first one met in the
  // house costs nothing. Call it once the scene and its lights are up.
  async prewarm(renderer, scene, camera) {
    await this.ready;
    const stage = new THREE.Group(), cast = [...templates.keys()].map((kind) => this.acquire(kind));
    for (const actor of cast) {
      stage.add(actor.root);
      for (const m of actor.mats) for (const t of new Set([m.map, m.normalMap, m.roughnessMap, m.aoMap])) if (t) renderer.initTexture(t);
    }
    // the game draws into a target of its own, and the shaders for that are not those for the canvas
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }), was = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const built = renderer.compileAsync(stage, camera, scene);
    renderer.setRenderTarget(was);
    await built;
    target.dispose();
    for (const actor of cast) this.release(actor);
  },
};

rig.load();
