// enemies/index.js - the EnemyManager and the director that paces the threats.
// The first stretch has almost no combat: dread, sound, one scripted scare.
// Then shamblers, then the wardrobe screamer, with the stalker haunting the
// edges throughout, and finally the unkillable Entity once the player takes the
// cellar key and has to run the whole house back to the stairs.

import * as THREE from 'three';
import { Shambler } from './shambler.js';
import { Screamer } from './screamer.js';
import { Stalker } from './stalker.js';
import { Entity } from './entity.js';
import { Peal } from './peal.js';
import { Sickle } from './sickle.js';
import { Jeyan } from './jeyan.js';
import { separateCircles } from '../core/geom.js';

const BODILESS = ['peal', 'sickle'];   // these pass through others and through the player
const PLAYER_GAP = 0.45;               // a creature's edge stays this far from the player's center
const SEPARATE_ROUNDS = 3;             // pushing apart can push into a wall, and back out of it into another

export class EnemyManager {
  constructor(world, audio) {
    this.world = world;
    this.audio = audio;
    this.enemies = [];
    this.flags = {};
    this.t = 0;
    this.entity = null;
    this.stalker = null;
    this.kitchenShamblers = [];
    this._posCache = [];
    this._fwd = new THREE.Vector3();
    this.directorEnabled = true;   // NightManager sets false and drives spawns itself
  }

  clearAll() {
    for (const e of this.enemies) { try { e.remove(); } catch (err) {} }
    this.enemies.length = 0;
    this.entity = null;
    this.parlorScreamer = null;
    this.kitchenShamblers = [];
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
    return C ? this.spawn(C, x, z, opts) : null;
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
    return warded;
  }

  positions() {
    this._posCache.length = 0;
    for (const e of this.enemies) if (e.alive && e.group.visible) this._posCache.push(e.pos);
    return this._posCache;
  }

  // weapon hitscan: nearest enemy along the ray within maxDist. The bullet ends
  // at the first wall or closed door it meets.
  shoot(origin, dir, damage, maxDist, ctx) {
    let best = null, bestT = Infinity;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const stop = this.world.firstHit(ox, oz, ox + dir.x * maxDist, oz + dir.z * maxDist) * maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const cx = e.pos.x, cy = 1.2 * e.scale, cz = e.pos.z;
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

  // ----------------------------------------------------------- director
  _director(dt, ctx) {
    const st = ctx.state, w = this.world;
    const room = w.roomAt(ctx.playerPos.x, ctx.playerPos.z);
    const f = this.flags;

    // first scripted scare: a figure at the end of the hall + a far door
    if (!f.scare1 && room === 'hall' && (this.t > 6 || ctx.playerPos.z < -7)) {
      f.scare1 = true;
      this.audio.duckAmbient(0.06, 0.2);
      this.audio.door(false);
      setTimeout(() => this.audio.stinger('sting'), 400);
      setTimeout(() => this.audio.duckAmbient(0.4, 1.5), 1800);
      // the stalker takes up residence at the far end, then haunts the edges
      this.stalker = this.spawn(Stalker, 0, -24, {});
      this.stalker.lurkDist = 13;
      this.stalker.targetOpacity = 0.7;
    }

    // kitchen: a knot of shamblers. Gated behind the scripted scare and the
    // deeper kitchen room so dread always precedes the first real combat.
    if (!f.kitchen && f.scare1 && room === 'kitchen') {
      f.kitchen = true;
      this.kitchenShamblers.push(this.spawn(Shambler, -11, -14, {}));
      this.kitchenShamblers.push(this.spawn(Shambler, -5, -15, {}));
      this.kitchenShamblers.push(this.spawn(Shambler, -10, -6, {}));
      this.audio.stinger('reveal');
    }
    if (f.kitchen && !f.axeFreed && this.kitchenShamblers.length && this.kitchenShamblers.every(e => !e.alive)) {
      f.axeFreed = true;
      if (w.axePickup) w.axePickup.locked = false;
      ctx.hud && ctx.hud.message('Something gives. The fire axe comes loose from the wall.');
      this.audio.stinger('reveal');
    }

    // parlor wardrobe screamer: bursts out when the player gets close
    if (!f.parlorPlaced && room === 'parlor') {
      f.parlorPlaced = true;
      this.parlorScreamer = this.spawn(Screamer, 12.4, -8.2, {});
      this.parlorScreamer.detectRange = 0.1; // only the director triggers it
    }
    if (this.parlorScreamer && this.parlorScreamer.mode === 'dormant') {
      const d = Math.hypot(ctx.playerPos.x - 12.6, ctx.playerPos.z - (-8.4));
      if (d < 2.8) this.parlorScreamer.trigger(ctx);
    }

    // THE ENTITY: armed once the player takes the cellar key and must run back.
    if (!f.entity && st.items.cellarKey) {
      f.entity = true;
      this.world.applyChange();
      ctx.hud && ctx.hud.message('The house exhales. Something heavy shifts in the dark behind you.');
      this.audio.duckAmbient(0.0, 0.8);
      setTimeout(() => this.audio.stinger('drone'), 300);
      // spawn it deep in the back hall, between the player and nothing good
      this.entity = this.spawn(Entity, 4.5, -28, {});
      this.entity.activate();
      // a couple of wanderers join the run home
      this.spawn(Shambler, 0, -18, {});
      this.spawn(Shambler, -3, -4, {});
    }
  }

  // Push apart the bodies that overlap, and out of the player's space, then out
  // of the walls. A bigger one gives less ground, and nothing bends a charge.
  _separate(player) {
    const solid = this.enemies.filter((e) => e.alive && e.group.visible && !BODILESS.includes(e.type));
    const circles = solid.map((e) => ({ x: e.pos.x, z: e.pos.z, r: e.radius, weight: e.mode === 'charge' ? Infinity : e.radius * e.radius }));
    circles.push({ x: player.x, z: player.z, r: PLAYER_GAP, weight: Infinity });
    for (let i = 0; i < SEPARATE_ROUNDS; i++) {
      separateCircles(circles);
      solid.forEach((e, k) => Object.assign(circles[k], this.world.collide(circles[k].x, circles[k].z, e.radius, { forEnemy: true })));
    }
    solid.forEach((e, k) => { e.pos.x = circles[k].x; e.pos.z = circles[k].z; });
  }

  update(dt, ctx) {
    this.t += dt;
    ctx.playerPos = ctx.camera.position;
    ctx.time = this.t;
    this._lastPlayerPos = ctx.playerPos;
    if (ctx.phone) ctx.phone.pealAlert = 0;   // Peal re-raises it each frame if active

    // decay entity proximity; the entity (if any) re-raises it
    ctx.state.entityNear *= 0.92;
    if (ctx.state.entityNear < 0.01) ctx.state.entityNear = 0;

    if (this.directorEnabled) this._director(dt, ctx);

    for (const e of this.enemies) e.update(dt, ctx);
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
