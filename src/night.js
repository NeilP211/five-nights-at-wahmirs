// night.js - the 5-night escape structure. Each night has a Cumbert-given
// objective that advances the escape; completing it earns the dawn and the next
// night. The named cast escalates each night (Night 1 is a near-tutorial; by
// Night 5 all five are in play and Cumshas hunts hard). Being caught costs a
// life and restarts the current night (progress kept), so a 5-night run stays
// winnable but tense. Reaching the way out on Night 5 is the win.

import * as THREE from 'three';
import { NIGHTS, nightDone, RESPAWN_ROOM } from './core/nights.js';

export class NightManager {
  constructor(deps) {
    Object.assign(this, deps); // state, world, enemies, hud, cumbert, phone, player, camera, audio
    this.active = false;
    this.transitioning = false;
    this._transT = 0;
    this._next = 1;
    this._tmp = new THREE.Vector3();
  }

  begin() {
    this.state.lives = 3;
    this.active = true;
    this.enemies.directorEnabled = false;   // the night director drives all spawns now
    this.startNight(1, { first: true, reposition: true });
  }

  startNight(n, opts = {}) {
    this.state.night = n;
    const def = NIGHTS[n];
    this.transitioning = false;

    // clear threats, reset the phone; reposition only on night 1 / death respawn
    this.enemies.clearAll();
    this.state.phoneSabotage = 0;
    this.phone && this.phone.lower();
    if (opts.reposition) {
      const room = RESPAWN_ROOM[n] || 'foyer';
      const s = room === 'foyer' ? this.world.playerStart : { pos: this.world.roomCenter(room), yaw: Math.PI };
      this.player.respawn(s.pos.x, s.pos.z, s.yaw);
    }
    this.state.health = this.state.maxHealth;
    this.state.battery = 100; this.state.phoneBattery = 100; this.state.stamina = 100;

    this.hud.showNightCard('NIGHT ' + n, def.sub);
    this.state.objective = def.objective;
    this.hud.showObjective(def.objective);
    this.cumbert.flush();
    if (def.intro) this.cumbert.say(def.intro);
    if (opts.first) this.cumbert.startTutorial();

    this._spawnCast(def.cast, n);
  }

  _spawnCast(cast, n) {
    const far = () => this.world.randomPoint(['kitchen', 'study', 'master', 'bath', 'parlor'][Math.floor(Math.random() * 5)]);
    for (const token of cast) {
      if (token === 'peal') {
        const p = this.world.randomPoint('study');
        const e = this.enemies.spawnType('peal', p.x, p.z);
        if (e) { e.speed = 1.15 + (n - 1) * 0.18; e.warnDist = 9; }
      } else if (token === 'sickle') {
        const p = far(); this.enemies.spawnType('sickle', p.x, p.z);
      } else if (token === 'jeyan') {
        const p = this.world.randomPoint('kitchen'); this.enemies.spawnType('jeyan', p.x, p.z);
      } else if (token === 'cumshas') {
        const p = this.world.roomCenter('backhall');
        const e = this.enemies.spawnType('cumshas', p.x, p.z);
        if (e) { if (e.setNight) e.setNight(n); if (e.activate) e.activate(); }
      }
    }
    // lesser haunts (faded remnants) to keep rooms populated, scaling with night
    const haunts = Math.min(4, n);
    for (let i = 0; i < haunts; i++) {
      const p = this.world.randomPoint(['dining', 'kitchen', 'parlor', 'master'][i % 4]);
      this.enemies.spawnType('shambler', p.x, p.z);
    }
    if (n >= 3) { const p = this.world.randomPoint('parlor'); const sc = this.enemies.spawnType('screamer', p.x, p.z); }
  }

  // returns true if the death was absorbed (respawn), false if it is game over
  onDeath() {
    if (!this.active) return false;
    this.state.lives = (this.state.lives || 1) - 1;
    if (this.state.lives <= 0) return false;     // out of lives -> real game over
    // hid until morning failed... restart the current night, keep items/progress
    this.state.dead = false;
    this.audio && this.audio.stinger && this.audio.stinger('drone');
    setTimeout(() => {
      this.hud.message('You were caught. ' + this.state.lives + ' ' + (this.state.lives === 1 ? 'life' : 'lives') + ' left. The night begins again.', 6);
    }, 200);
    this.startNight(this.state.night, { reposition: true });
    return true;
  }

  update(dt, ctx) {
    if (!this.active) return;
    if (ctx.state.reading) return;   // a note is open: the night and its dawn wait for it
    if (this.transitioning) {
      this._transT -= dt;
      if (this._transT <= 0) { this.transitioning = false; this.startNight(this._next, { reposition: false }); }
      return;
    }
    const def = NIGHTS[this.state.night];
    if (!def) return;

    // distant shrieks punctuate the night (more often as the nights deepen)
    this._shriekT = (this._shriekT == null ? 8 : this._shriekT) - dt;
    if (this._shriekT <= 0) {
      const n = this.state.night;
      this._shriekT = Math.max(5, 16 - n * 2) + Math.random() * 10;
      const room = ['kitchen', 'study', 'master', 'bath', 'nursery', 'parlor'][Math.floor(Math.random() * 6)];
      const p = this.world.randomPoint(room);
      this.audio && this.audio.shriek && this.audio.shriek(p.x, p.z, 0.4 + n * 0.05);
    }

    const facts = {
      notesRead: ctx.state.notesRead.size,
      items: ctx.state.items,
      room: ctx.world.roomAt(ctx.camera.position.x, ctx.camera.position.z),
      won: ctx.state.won,
    };
    if (nightDone(this.state.night, facts)) {
      if (this.state.night >= 5) return;          // night 5 done == won, handled by descend()
      // dawn: survived the night
      this.transitioning = true; this._transT = 5.0; this._next = this.state.night + 1;
      this.enemies.clearAll();
      this.state.phoneSabotage = 0;
      this.hud.showNightCard('DAWN', 'You hid until the light came. One night closer to out.', 4.6);
      this.cumbert.flush();
      this.cumbert.say('Morning. You made it. Rest while the light holds - it never holds long here.');
      this.audio && this.audio.cumbertChime && this.audio.cumbertChime();
    }
  }
}
