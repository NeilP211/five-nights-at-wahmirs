// night.js - the 5-night escape structure. Each night has a Cumbert-given
// objective that advances the escape; completing it earns the dawn and the next
// night. The named cast escalates each night (Night 1 is a near-tutorial; by
// Night 5 all five are in play and Cumshas hunts hard). Being caught costs a
// life and restarts the current night (progress kept), so a 5-night run stays
// winnable but tense. Reaching the way out on Night 5 is the win.

import * as THREE from 'three';

const NIGHTS = {
  1: {
    sub: 'Survive. Learn the phone.',
    intro: 'Night one. Stay near the light. Pick up one of the notes the others left - I will teach you the phone as you go.',
    objective: 'Read a note. Follow Cumbert on the phone.',
    done: (c) => c.state.notesRead.size >= 1,
    cast: ['peal'],
  },
  2: {
    sub: 'Find the study key.',
    intro: 'Night two. Sickle is in the signal now - when your screen turns to static, reboot it. The study key is in the old bedroom, deep in.',
    objective: 'Find the study key (the master bedroom, deep north-west).',
    done: (c) => c.state.items.studyKey,
    cast: ['peal', 'sickle'],
  },
  3: {
    sub: 'Open the study. Take the cellar key.',
    intro: 'Night three. Jeyan wakes - do not freeze when it rears back, step aside and it overshoots. The cellar key and a shotgun are behind the study door.',
    objective: 'Unlock the study and take the cellar key.',
    done: (c) => c.state.items.cellarKey,
    cast: ['peal', 'sickle', 'jeyan'],
  },
  4: {
    sub: 'Carry the key back to the foyer.',
    intro: 'Night four. Cumshas walks now. When the cold comes and your heart is in your ears, kill the light and hide. Bring the cellar key to the foyer.',
    objective: 'Get the cellar key to the foyer, alive.',
    done: (c) => c.world.roomAt(c.camera.position.x, c.camera.position.z) === 'foyer' && c.state.items.cellarKey,
    cast: ['peal', 'sickle', 'jeyan', 'cumshas'],
  },
  5: {
    sub: 'Open the gate. Go down.',
    intro: 'Night five. All of them are awake. Open the gate with the cellar key and go down into the cellar. I will hold them as long as I can. Go.',
    objective: 'Unlock the foyer gate and descend.',
    done: (c) => c.state.won,
    cast: ['peal', 'sickle', 'jeyan', 'cumshas'],
  },
};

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
      const s = this.world.playerStart;
      this.camera.position.set(s.pos.x, 1.7, s.pos.z);
      this.player.vel.set(0, 0, 0);
    }
    this.state.health = this.state.maxHealth;
    this.state.battery = 100; this.state.phoneBattery = 100; this.state.stamina = 100;

    this.hud.showNightCard('NIGHT ' + n, def.sub);
    this.state.objective = def.objective;
    this.hud.showObjective(def.objective);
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

    if (def.done(ctx)) {
      if (this.state.night >= 5) return;          // night 5 done == won, handled by descend()
      // dawn: survived the night
      this.transitioning = true; this._transT = 5.0; this._next = this.state.night + 1;
      this.enemies.clearAll();
      this.state.phoneSabotage = 0;
      this.hud.showNightCard('DAWN', 'You hid until the light came. One night closer to out.', 4.6);
      this.cumbert.say('Morning. You made it. Rest while the light holds - it never holds long here.');
      this.audio && this.audio.cumbertChime && this.audio.cumbertChime();
    }
  }
}
