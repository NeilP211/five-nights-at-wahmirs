// enemies/index.js - the EnemyManager: spawns the creatures, updates them,
// carries noises and the flashlight to them, resolves shots, blows and wards, and
// keeps their bodies apart. Who comes on which night, when, and how dangerous
// they are is up to its director (director.js).

import * as THREE from 'three';
import { Shambler } from './shambler.js';
import { Screamer } from './screamer.js';
import { Stalker } from './stalker.js';
import { Entity } from './entity.js';
import { Peal } from './peal.js';
import { Sickle } from './sickle.js';
import { Jeyan } from './jeyan.js';
import { separateCircles } from '../core/geom.js';
import { NOISE } from '../core/perception.js';
import { warn } from './base.js';
import { Director } from './director.js';

const BODILESS = ['peal', 'sickle'];   // these pass through others and through the player
const PLAYER_GAP = 0.45;               // a creature's edge stays this far from the player's center
const SEPARATE_ROUNDS = 3;             // pushing apart can push into a wall, and back out of it into another
const BEAM_RANGE = 22;                 // how far the flashlight gives the player away
const BEAM_COS = 0.82;                 // and how wide: about 35 degrees to each side

export class EnemyManager {
  constructor(world, audio) {
    this.world = world;
    this.audio = audio;
    this.enemies = [];
    this.t = 0;
    this.entity = null;
    this.wards = 0;                // wards that reached a Peal, ever
    this._posCache = [];
    this._noises = [];             // heard by every creature on the next update
    this._fwd = new THREE.Vector3();
    this.director = new Director(this, world);
  }

  clearAll() {
    for (const e of this.enemies) { try { e.remove(); } catch (err) { warn('remove ' + e.type, err); } }
    this.enemies.length = 0;
    this._noises.length = 0;
    this.entity = null;
  }

  spawn(EnemyClass, x, z, opts) {
    const e = new EnemyClass(this.world, this.audio, opts), nav = this.world.nav;
    // The first path for a radius maps the whole floor for it: do that now, not
    // in the middle of a chase.
    nav.randomFree(this.world.rooms.hall, e.radius, () => 0.5);
    const at = (!BODILESS.includes(e.type) && nav.nearestFree(x, z, e.radius)) || { x, z };
    e.spawnAt(at.x, at.z);
    this.enemies.push(e);
    return e;
  }

  spawnType(name, x, z, opts) {
    const C = { shambler: Shambler, screamer: Screamer, stalker: Stalker, entity: Entity, cumshas: Entity, peal: Peal, sickle: Sickle, jeyan: Jeyan }[name];
    const e = C ? this.spawn(C, x, z, opts) : null;
    if (e && e.type === 'cumshas') this.entity = e;   // flow.js silences it behind an end screen
    return e;
  }

  // the phone's ward: throws back every Peal it reaches, true if it reached one
  wardPeal() {
    const p = this._lastPlayerPos;
    let warded = false;
    if (!p) return warded;
    for (const e of this.enemies) {
      if (e.type !== 'peal' || !e.alive || Math.hypot(e.pos.x - p.x, e.pos.z - p.z) > e.wardRange) continue;
      e.pushBack(p.x, p.z);
      warded = true;
    }
    if (warded) this.wards++;
    return warded;
  }

  positions() {
    this._posCache.length = 0;
    for (const e of this.enemies) if (e.alive && e.group.visible) this._posCache.push(e.pos);
    return this._posCache;
  }

  // something made a noise at (x, z) that carries `radius` meters
  noise(x, z, radius, kind) { this._noises.push({ x, z, radius, kind }); }

  // the noise the player makes by moving or by holding the phone up
  _playerNoise({ player, state, playerPos: { x, z } }) {
    if (player.moving && !state.hidden) {
      const gait = player.crouching ? 'crouch' : player.sprinting ? 'sprint' : 'walk';
      this.noise(x, z, NOISE[gait], gait);
    }
    if (state.phoneUp) this.noise(x, z, NOISE.phone, 'phone');
  }

  // The lit flashlight as core/perception.js wants it, with the spot of wall it
  // falls on, or null when it is off or shut in with a hiding player.
  _flashlight({ camera, state, playerPos: { x, z } }) {
    if (!state.flashlightOn || state.hidden) return null;
    const f = camera.getWorldDirection(this._fwd), flat = Math.hypot(f.x, f.z) || 1, dx = f.x / flat, dz = f.z / flat;
    const hit = this.world.firstHit(x, z, x + dx * BEAM_RANGE, z + dz * BEAM_RANGE) * BEAM_RANGE, d = hit - 0.05;
    return { x, z, dx, dz, range: BEAM_RANGE, cos: BEAM_COS, spot: hit <= BEAM_RANGE ? { x: x + dx * d, z: z + dz * d } : null };
  }

  // weapon hitscan: nearest enemy along the ray within maxDist. The bullet ends
  // at the first wall or closed door it meets.
  shoot(origin, dir, damage, maxDist, ctx) {
    let best = null, bestT = Infinity;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const stop = this.world.firstHit(ox, oz, ox + dir.x * maxDist, oz + dir.z * maxDist) * maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const cx = e.pos.x, cy = e.aimY || 1.2, cz = e.pos.z;   // chest height of the real models (the old bodies scaled it, which put the hunter's at 2 m)
      let t = (cx - ox) * dir.x + (cy - oy) * dir.y + (cz - oz) * dir.z;
      if (t < 0 || t > maxDist) continue;
      t = Math.min(t, stop - 0.01);     // as near as the bullet gets to it
      const px = ox + dir.x * t, py = oy + dir.y * t, pz = oz + dir.z * t;
      const d2 = (px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2;
      const hitR = (e.radius + 0.3) * (e.type === 'entity' ? 1.5 : 1.1);
      // hitR is wider than a wall is thick, so a bullet in this room can be that
      // near to an enemy in the next one: nothing may stand between them
      if (d2 < hitR * hitR && t < bestT && this.world.los(px, pz, cx, cz)) { bestT = t; best = e; }
    }
    if (best) {
      best.takeDamage(damage, ctx);
      this.audio.playAt('wetStep', best.pos.x, 1.3, best.pos.z, { volume: 0.4 });
      return best;
    }
    return null;
  }

  // melee: hit all enemies in a short arc in front of the player, but none
  // behind a wall or a closed door
  melee(origin, dir, damage, range, ctx) {
    let hit = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - origin.x, dz = e.pos.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range) continue;
      const dot = (dx / dist) * dir.x + (dz / dist) * dir.z;
      if (dot < 0.4 || !this.world.los(origin.x, origin.z, e.pos.x, e.pos.z)) continue;
      e.takeDamage(damage, ctx);
      hit++;
    }
    if (hit) this.audio.meleeHit();
    return hit;
  }

  // Push apart the bodies that overlap, and out of the player's space, then out
  // of the walls. A bigger one gives less ground, and nothing bends a charge or
  // moves one that sleeps.
  _separate(player) {
    const solid = this.enemies.filter((e) => e.alive && e.group.visible && !BODILESS.includes(e.type));
    const circles = solid.map((e) => ({ x: e.pos.x, z: e.pos.z, r: e.radius, weight: e.mode === 'charge' || e.sleepT > 0 ? Infinity : e.radius * e.radius }));
    circles.push({ x: player.x, z: player.z, r: PLAYER_GAP, weight: Infinity });
    for (let i = 0; i < SEPARATE_ROUNDS; i++) {
      separateCircles(circles);
      solid.forEach((e, k) => Object.assign(circles[k], this.world.collide(circles[k].x, circles[k].z, e.radius, { forEnemy: true })));
    }
    // A shove never carries a body across a wall or a shut door: the far side
    // of a thin wall is otherwise the shortest way out of the overlap.
    solid.forEach((e, k) => {
      const c = circles[k], t = this.world.firstHit(e.pos.x, e.pos.z, c.x, c.z);
      if (t > 0 && t <= 1) return;
      e.pos.x = c.x; e.pos.z = c.z;
    });
  }

  update(dt, ctx) {
    if (ctx.state.reading) return;   // a note is open: everything in the house waits
    this.t += dt;
    ctx.playerPos = ctx.camera.position;
    ctx.time = this.t;
    this._lastPlayerPos = ctx.playerPos;
    if (ctx.phone) ctx.phone.pealAlert = 0;   // Peal re-raises it each frame if active

    // decay entity proximity; the entity (if any) re-raises it
    ctx.state.entityNear *= 0.92;
    if (ctx.state.entityNear < 0.01) ctx.state.entityNear = 0;

    this._playerNoise(ctx);
    ctx.noises = this._noises;
    ctx.light = this._flashlight(ctx);
    for (const e of this.enemies) e.update(dt, ctx);
    this._noises = [];
    this._separate(ctx.playerPos);

    let threat = 0;
    for (const e of this.enemies) {
      if (e.alive && (e.aggro || e.mode === 'rush' || e.hunting)) {
        const d = e.distToPlayerXZ(ctx);
        threat = Math.max(threat, 1 - d / 10);
      }
    }
    ctx.state.threatNear = threat;

    // reap the dead
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].removeMe) {
        const e = this.enemies[i];
        e.remove();
        if (e.type === 'entity' || e.type === 'cumshas') this.entity = null;
        this.enemies.splice(i, 1);
        ctx.state.killCount++;
      }
    }
  }
}
