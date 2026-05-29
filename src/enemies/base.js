// enemies/base.js - shared enemy behavior: stylized low-poly humanoid
// silhouettes (the dark and fog hide detail), nav-graph movement, line of
// sight, lurching limb animation, melee attacks, damage, and death. Each threat
// type extends this and overrides update().

import * as THREE from 'three';
import * as MAT from '../materials.js';

let _idCounter = 0;

export class Enemy {
  constructor(world, audio, opts = {}) {
    this.id = ++_idCounter;
    this.world = world;
    this.audio = audio;
    this.type = opts.type || 'enemy';
    this.health = opts.health != null ? opts.health : 30;
    this.maxHealth = this.health;
    this.alive = true;
    this.dying = false;
    this.dyingT = 0;
    this.removeMe = false;
    this.radius = opts.radius || 0.4;
    this.speed = opts.speed || 1.4;
    this.senseRange = opts.senseRange || 14;
    this.attackRange = opts.attackRange || 1.5;
    this.attackDamage = opts.attackDamage || 12;
    this.attackCd = 0;
    this.attackInterval = opts.attackInterval || 1.3;
    this.scale = opts.scale || 1;
    this.color = opts.color != null ? opts.color : 0x241d18; // dark: enemies are silhouettes, not lit models
    this.walkPhase = Math.random() * 10;
    this.facing = 0;
    this.eyeColor = opts.eyeColor != null ? opts.eyeColor : 0xc2b83a; // sickly glowing eyes
    this.eyeGlow = opts.eyeGlow;
    this.headY = opts.headY;
    this.hasHair = !!opts.hair;
    this.hairLen = opts.hairLen;
    this.group = new THREE.Group();
    this.parts = {};
    this.faceMats = [];
    this.buildMesh();
    this.group.scale.setScalar(this.scale);
    world.group.add(this.group);
    this.group.visible = false; // until spawned
    this._tmp = new THREE.Vector3();
    this._np = new THREE.Vector3();
  }

  // ---- silhouette ---------------------------------------------------------
  buildMesh() {
    const mat = MAT.makeFleshMaterial({ color: this.color, seed: 10 + this.id });
    this.mat = mat;

    // torso as a small group: a tapered body capsule with a broader chest and a
    // pelvis sphere, so it reads as an anatomical trunk, not a single tube
    const torso = new THREE.Group(); torso.position.y = 1.1;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.6, 8, 14), mat); body.castShadow = true;
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), mat); chest.position.y = 0.3; chest.scale.set(1.18, 0.78, 0.82); chest.castShadow = true;
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), mat); pelvis.position.y = -0.34; pelvis.scale.set(1.08, 0.82, 0.92); pelvis.castShadow = true;
    torso.add(body, chest, pelvis);

    // arms: pivot groups hung from the shoulder, smooth capsule + a gaunt hand
    const mkArm = () => {
      const g = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.8, 6, 10), mat); upper.position.y = -0.42; upper.castShadow = true;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 7), mat); hand.position.y = -0.86; hand.scale.set(0.8, 1.35, 0.55); hand.castShadow = true;
      g.add(upper, hand); return g;
    };
    const armL = mkArm(); armL.position.set(-0.25, 1.55, 0);
    const armR = mkArm(); armR.position.set(0.25, 1.55, 0);

    // legs: pivot groups from the hip, capsule thigh + a foot
    const mkLeg = () => {
      const g = new THREE.Group();
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.82, 6, 10), mat); thigh.position.y = -0.45; thigh.castShadow = true;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.22), mat); foot.position.set(0, -0.9, 0.04); foot.castShadow = true;
      g.add(thigh, foot); return g;
    };
    const legL = mkLeg(); legL.position.set(-0.11, 0.92, 0);
    const legR = mkLeg(); legR.position.set(0.11, 0.92, 0);

    // head + face ride on a pivot so the whole face jerks/tilts as one piece;
    // an elongated skull with a protruding jaw
    const headPivot = new THREE.Object3D();
    headPivot.position.y = this.headY != null ? this.headY : 1.64;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), mat);
    head.scale.set(0.92, 1.16, 1.0); head.castShadow = true;
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 9), mat); jaw.position.set(0, -0.1, 0.04); jaw.scale.set(0.85, 0.62, 0.95); jaw.castShadow = true;
    headPivot.add(head, jaw);

    this.group.add(torso, armL, armR, legL, legR, headPivot);
    this.parts = { torso, head, headPivot, armL, armR, legL, legR, body, chest, pelvis, jaw };

    this._buildFace(headPivot);
    if (this.type !== 'stalker') this._addWounds();   // ghosts do not bleed
    if (this.hasHair) this._buildHair(headPivot);
  }

  // wet dark-red gashes across the torso
  _addWounds() {
    const woundMat = new THREE.MeshStandardMaterial({ color: 0x2a0705, roughness: 0.35, metalness: 0, emissive: 0x1a0402, emissiveIntensity: 0.5 });
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.05 + Math.random() * 0.05, 6, 5), woundMat);
      w.position.set((Math.random() - 0.5) * 0.34, 0.82 + Math.random() * 0.6, 0.17 + Math.random() * 0.03);
      w.scale.set(1, 1.3, 0.35);
      this.group.add(w);
    }
  }

  // sunken glowing eyes + a wide lipless grin full of teeth (local coords are
  // relative to the head center at the pivot origin)
  _buildFace(headPivot) {
    this.eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(this.eyeColor), emissiveIntensity: this.eyeGlow != null ? this.eyeGlow : 4.2, roughness: 1, metalness: 0 });
    this.faceMats.push(this.eyeMat);
    const eyeGeo = new THREE.SphereGeometry(0.072, 9, 7);
    const eyeL = new THREE.Mesh(eyeGeo, this.eyeMat); eyeL.position.set(-0.088, 0.035, 0.155);
    const eyeR = new THREE.Mesh(eyeGeo, this.eyeMat); eyeR.position.set(0.088, 0.035, 0.155);
    // dark recessed band so the eyes read as set into the skull
    const socketMat = new THREE.MeshBasicMaterial({ color: 0x050505 }); this.faceMats.push(socketMat);
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.02), socketMat); socket.position.set(0, 0.045, 0.12);
    // wide toothy grin, nearly ear to ear
    const grin = new THREE.Group(); grin.position.set(0, -0.13, 0.145);
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x080302 }); this.faceMats.push(mouthMat);
    grin.add(new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.12, 0.03), mouthMat));
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xb2a892, emissive: 0x4c463a, emissiveIntensity: 1.2, roughness: 0.5 });
    this.faceMats.push(toothMat); this.toothMat = toothMat;
    const nT = 9, span = 0.28;
    for (let i = 0; i < nT; i++) {
      const x = -span / 2 + (i / (nT - 1)) * span;
      const tTop = new THREE.Mesh(new THREE.ConeGeometry(0.021, 0.075, 4), toothMat); tTop.position.set(x, 0.036, 0.008); tTop.rotation.x = Math.PI; grin.add(tTop);
      const tBot = new THREE.Mesh(new THREE.ConeGeometry(0.019, 0.062, 4), toothMat); tBot.position.set(x, -0.036, 0.008); grin.add(tBot);
    }
    headPivot.add(eyeL, eyeR, socket, grin);
    this.parts.eyeL = eyeL; this.parts.eyeR = eyeR; this.parts.grin = grin; this.parts.socket = socket;
  }

  // long stringy hair draping from the head, biased over the face
  _buildHair(headPivot) {
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1, metalness: 0 });
    this.hairMat = hairMat;
    const len = this.hairLen != null ? this.hairLen : 0.8;
    const grp = new THREE.Group();
    const n = 20;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const front = Math.cos(ang) > 0.1;            // +z is the face side
      const r = 0.12 + Math.random() * 0.04;
      const L = len * (front ? 0.85 + Math.random() * 0.55 : 0.45 + Math.random() * 0.4);
      const strand = new THREE.Mesh(new THREE.BoxGeometry(0.02, L, 0.016), hairMat);
      strand.position.set(Math.sin(ang) * r, 0.16 - L / 2, Math.cos(ang) * r);
      strand.rotation.z = (Math.random() - 0.5) * 0.25;
      strand.rotation.x = (Math.random() - 0.5) * 0.15;
      grp.add(strand);
    }
    headPivot.add(grp);
    this.parts.hair = grp;
  }

  // ---- placement ----------------------------------------------------------
  spawnAt(x, z) {
    this.group.position.set(x, 0, z);
    this.group.visible = true;
    this.spawned = true;
  }

  get pos() { return this.group.position; }

  distToPlayerXZ(ctx) {
    const p = ctx.playerPos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    return Math.hypot(dx, dz);
  }

  // ---- perception ---------------------------------------------------------
  canSeePlayer(ctx) {
    if (ctx.state.hidden) return false;
    if (this.distToPlayerXZ(ctx) > this.senseRange) return false;
    this._tmp.set(this.pos.x, 1.5, this.pos.z);
    this._np.set(ctx.playerPos.x, 1.6, ctx.playerPos.z);
    return !this.world.lineBlocked(this._tmp, this._np);
  }

  // is this enemy currently inside the player's view + roughly centered + visible
  isLookedAt(ctx, tolerance = 0.55) {
    const cam = ctx.camera;
    this._tmp.set(this.pos.x, 1.4, this.pos.z);
    const v = this._tmp.clone().project(cam);
    if (v.z > 1) return false;                    // behind camera
    if (Math.abs(v.x) > tolerance || Math.abs(v.y) > tolerance) return false;
    this._np.set(ctx.playerPos.x, 1.6, ctx.playerPos.z);
    return !this.world.lineBlocked(this._tmp, this._np);
  }

  // is this enemy lit by the player's flashlight cone
  isInFlashlight(ctx) {
    if (!ctx.state.flashlightOn) return false;
    const cam = ctx.camera;
    const dx = this.pos.x - cam.position.x, dz = this.pos.z - cam.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 22) return false;
    cam.getWorldDirection(this._tmp); this._tmp.y = 0; this._tmp.normalize();
    const ndx = dx / dist, ndz = dz / dist;
    const dot = ndx * this._tmp.x + ndz * this._tmp.z;
    return dot > 0.82; // within ~35 degrees of look direction
  }

  // ---- movement -----------------------------------------------------------
  moveToward(tx, tz, speed, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.001) return 0;
    const step = Math.min(speed * dt, d);
    let nx = this.pos.x + (dx / d) * step;
    let nz = this.pos.z + (dz / d) * step;
    const res = this.world.collide(nx, nz, this.radius, { forEnemy: true });
    this.pos.x = res.x; this.pos.z = res.z;
    this.faceToward(tx, tz, dt, 6);
    return d;
  }

  navMoveToPlayer(speed, dt, ctx) {
    // cache the waypoint: the room graph is tiny and only changes when the
    // player crosses a room boundary, so recomputing every frame is wasteful.
    this._wpT = (this._wpT || 0) - dt;
    if (!this._wp || this._wpT <= 0) {
      this._wp = this.world.nextWaypoint(this.pos, ctx.playerPos);
      this._wpT = 0.35;
    }
    return this.moveToward(this._wp.x, this._wp.z, speed, dt);
  }

  wander(speed, dt, ctx) {
    if (!this._wanderTarget || this._wanderT <= 0 || this.pos.distanceTo(this._wanderTarget) < 1) {
      const room = this.world.roomAt(this.pos.x, this.pos.z) || 'hall';
      this._wanderTarget = this.world.randomPoint(room);
      this._wanderT = 3 + Math.random() * 4;
    }
    this._wanderT -= dt;
    this.moveToward(this._wanderTarget.x, this._wanderTarget.z, speed, dt);
  }

  faceToward(tx, tz, dt, rate = 5) {
    const want = Math.atan2(tx - this.pos.x, tz - this.pos.z);
    let diff = want - this.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facing += diff * Math.min(1, dt * rate);
    this.group.rotation.y = this.facing;
  }

  // ---- animation ----------------------------------------------------------
  walkAnim(dt, intensity = 1, lurch = 0.2) {
    this.walkPhase += dt * (4 + this.speed) * intensity;
    const s = Math.sin(this.walkPhase), c = Math.cos(this.walkPhase * 0.5);
    const { armL, armR, legL, legR, torso, headPivot } = this.parts;
    if (legL) { legL.rotation.x = s * 0.6 * intensity; legR.rotation.x = -s * 0.6 * intensity; }
    if (armL) { armL.rotation.x = -s * 0.4 * intensity + lurch; armR.rotation.x = s * 0.4 * intensity + lurch; }
    if (torso) torso.rotation.x = lurch * 0.5 + Math.abs(c) * 0.05;
    if (headPivot) headPivot.rotation.z = lurch * 0.3 + Math.sin(this.walkPhase * 0.5) * 0.05;
    if (headPivot && Math.random() < 0.03) headPivot.rotation.z = (Math.random() - 0.5) * 0.7; // sudden sickening head jerk
    if (intensity > 0.01) this.group.position.y = Math.abs(s) * 0.04;
  }

  idleTwitch(dt) {
    this.walkPhase += dt * 2;
    const { headPivot, armR } = this.parts;
    if (Math.random() < 0.04 && headPivot) headPivot.rotation.z = (Math.random() - 0.5) * 0.9;
    if (Math.random() < 0.02 && armR) armR.rotation.x = (Math.random() - 0.5) * 0.7;
  }

  // ---- combat -------------------------------------------------------------
  tryAttack(dt, ctx) {
    if (ctx.state.reading) return false;   // no damage while the player is reading a note
    if (this.attackCd > 0) { this.attackCd -= dt; return false; }
    if (this.distToPlayerXZ(ctx) <= this.attackRange && this.canSeePlayer(ctx)) {
      this.attackCd = this.attackInterval;
      ctx.player.takeDamage(this.attackDamage, this.pos);
      this.onAttack && this.onAttack(ctx);
      return true;
    }
    return false;
  }

  takeDamage(amount, ctx) {
    if (!this.alive) return;
    this.health -= amount;
    this.hitFlash = 0.12;
    try { this.world.bloodSpatter(this.pos.x, this.pos.z, 0.55); } catch (e) {}
    if (this.health <= 0) this.die(ctx);
  }

  die(ctx) {
    this.alive = false; this.dying = true; this.dyingT = 0;
    if (this.eyeMat) this.eyeMat.emissiveIntensity = 0;   // the light goes out
    // a spreading blood pool plus splatter left behind (gore that persists)
    try {
      this.world._floorDecal('blood', this.pos.x, this.pos.z, 2.0, (this.id * 29) % 89 + 1);
      for (let i = 0; i < 4; i++) this.world.bloodSpatter(this.pos.x, this.pos.z, 1.0 + Math.random() * 0.7);
    } catch (e) {}
    this.onDeath && this.onDeath(ctx);
    if (this.voice) { this.voice.stop(); this.voice = null; }
  }

  _updateDeath(dt) {
    this.dyingT += dt;
    // crumple forward and sink into the floor, then remove
    const k = Math.min(1, this.dyingT / 1.2);
    this.group.rotation.x = k * 1.4;
    this.group.position.y = -k * 0.9;
    this.group.scale.setScalar(this.scale * (1 - k * 0.2));
    if (this.dyingT > 1.6) this.removeMe = true;
  }

  remove() {
    if (this.voice) { try { this.voice.stop(); } catch (e) {} this.voice = null; }
    this.world.group.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }

  // ---- per-frame ----------------------------------------------------------
  update(dt, ctx) {
    if (this.dying) { this._updateDeath(dt); return; }
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      if (this.mat && this.mat.emissive) this.mat.emissive.setRGB(this.hitFlash > 0 ? 0.5 : 0, 0, 0);
    }
    this.behave(dt, ctx);
  }

  // subclasses override
  behave(dt, ctx) { this.walkAnim(dt, 0); }
}
