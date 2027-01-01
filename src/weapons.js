// weapons.js - pistol (start), fire axe (melee unlock), shotgun (found behind
// the locked study), and how they sit and move in the hand (the models and their
// animations are viewmodels.js). Weighty: a muzzle flash that briefly lights the
// room (itself a scare tool), recoil, impact sounds. Melee is silent (good
// against the Entity's hearing); firearms are loud and draw the Entity.

import * as THREE from 'three';
import * as VM from './viewmodels.js';
import { NOISE } from './core/perception.js';

// What each item in the hand does: [animation, seconds]. reach is how far it
// sticks out from the eye, in meters; ready is the pose it is pulled back to
// when a wall is closer than that.
const pose = (position, rotation) => ({ position, rotation });
const GEAR = {
  pistol: { draw: [VM.pistolDraw, 0.36], fire: [VM.pistolFire, 0.42], reload: [VM.pistolReload, 1.5],
    reach: 0.5, ready: pose([0, 0.005, 0.07], [-0.3, 0.2, 0]) },
  shotgun: { draw: [VM.shotgunDraw, 0.46], fire: [VM.shotgunFire, 0.6], reload: [VM.shotgunReload, 2.1],
    reach: 1.05, ready: pose([0.05, 0.02, 0.06], [-0.3, 0.3, 0.05]) },
  axe: { draw: [VM.axeDraw, 0.42], fire: [VM.axeSwing, 0.78],
    reach: 0.6, ready: pose([0.05, -0.05, 0.08], [0.15, 0, -0.1]) },
};
const KICK = { pistol: 0.02, shotgun: 0.06 };        // radians the view jumps with a shot
const FLASH = { pistol: 26, shotgun: 38 };           // candela of the light at the muzzle
const PELLETS = 8;
const SPREAD = 0.085;                                // how far off the aim a pellet can go, in meters per meter
const RANGE = 45;                                    // meters a bullet or a pellet flies
const STOW = 0.13;                                   // seconds to drop what is in the hand
const DRAWN = 0.22;                                 // where in its draw the next one starts: just out of the picture
const UP = 0.4;                                      // less far out of the picture than this, it can fire
const AWAY = pose([0.05, -0.42, 0.06], [-0.55, 0.1, -0.25]);
const RUN = pose([0.01, -0.045, 0.03], [-0.2, 0.3, 0.06]);
const TORCH_AWAY = pose([-0.04, -0.3, 0.06], [-0.5, 0, 0.2]);
const PAIR = 0.95;            // seconds to break the shotgun open and swap two shells between pairs
const SWING_HIT = 0.21;       // seconds into the axe swing at which it lands
const SWING_LOW = 0.55;       // and where in its animation the blade is then

const { clamp, damp } = THREE.MathUtils;
const smooth = (k) => k * k * (3 - 2 * k);
const part = (d, k) => ({ position: d.position.map((v) => v * k), rotation: d.rotation.map((v) => v * k) });
const modelKey = (w) => (w === 'melee' ? 'axe' : w);

export class Weapons {
  constructor(deps) {
    this.camera = deps.camera;
    this.state = deps.state;
    this.audio = deps.audio;
    this.hud = deps.hud;
    this.world = deps.world;
    this.enemies = deps.enemies;
    this.player = deps.player;

    this._dir = new THREE.Vector3();
    this.time = 0;
    this.shots = 0;
    this.away = 0;             // 0 in the hand, 1 out of the picture
    this.near = 0;             // 0 in the open, 1 pulled back from a wall
    this.stride = 0;           // 0 standing, 1 walking, more when running
    this.run = 0;
    this.lag = { yaw: 0, pitch: 0 };   // how far it trails the view
    this._look = null;

    this.models = {};
    this._items = {};
    for (const k in GEAR) {
      this._items[k] = VM.mount(k);
      this.models[k] = this._items[k].root;
      this.camera.add(this.models[k]);
    }
    this.torch = VM.mount('flashlight');      // in the left hand while it is lit and that hand is free
    this.models.torch = this.torch.root;
    this.torchAway = 1;
    this.camera.add(this.torch.root);
    this._buildMuzzle();
    this.sync();
  }

  _buildMuzzle() {
    // always on the camera and always counted, at zero: it adds no light and
    // builds no shader when a gun goes off
    this.muzzle = new THREE.PointLight(0xffe6b0, 0, 14, 2);
    this.muzzle.position.set(0.28, -0.18, -0.9);
    this.camera.add(this.muzzle);
    this.burst = VM.muzzleFlash();
    this.burst.visible = false;
    this.camera.add(this.burst);
    this.brass = VM.spentCase();
    this.brass.visible = false;
    this.camera.add(this.brass);
    this._brassV = new THREE.Vector3();
  }

  // Put what state.currentWeapon says in the hand, now, with nothing of the
  // last moments left over (a new night, a retry).
  sync() {
    this.held = this.want = modelKey(this.state.currentWeapon);
    this.drawT = 0;            // seconds since it came up; below zero the last one is still going down
    this.cd = 0;
    this.reloadT = 0;
    this.reloadDur = 1;
    this.audio && this.audio.stopReload();
    this._owed = false;        // a reload the phone cut short
    this.fireT = Infinity;     // seconds since the last shot or swing
    this.pairT = 0;            // seconds left of swapping two shells
    this.burstT = 0;
    this.brassT = 0;
    this.kick = this._kickTo = 0;
    this._pendingMeleeHit = null;
    this._readyAt = {};        // when a gun that was put away right after a shot may fire again
    this._upAt = 0;            // when the gun last switched to is up
    this._clicked = false;     // the trigger was pulled before the gun was back up and ready
    this.muzzle.intensity = 0;
    this._show();
  }

  // the game stops: a click that waits for the gun is not a click for later
  letGo() { this._clicked = false; }

  _show() {
    const out = this.away < 1 && !this.state.hidden;
    for (const k in this.models) this.models[k].visible = out && k === this.held;
    this.models.torch.visible = !this.state.hidden && this.torchAway < 1;
    this.burst.visible = out && this.burstT > 0;
    this.brass.visible = out && this.brassT > 0;
  }

  select(w) {
    if (!this.state.hasWeapon(w)) {
      const hint = w === 'melee' ? 'No melee yet. The fire axe is in the kitchen.'
        : w === 'shotgun' ? 'No shotgun yet. It is behind the study door.'
        : 'No pistol yet. Find one in the house.';
      this.hud && this.hud.message(hint, 2.5, { answer: true });
      return;
    }
    this.state.currentWeapon = w;
    const key = modelKey(w);
    if (key === this.want) return;
    this._readyAt[this.want] = this.time + this.cd;
    this.want = key;
    this.drawT = this.models[this.held] ? -STOW : 0;
    if (this.drawT === 0) this.held = key;
    // whatever the last one was in the middle of is dropped
    this.reloadT = this.pairT = 0;
    this.audio && this.audio.stopReload();
    this._owed = this._clicked = false;
    this._pendingMeleeHit = null;
    this._upAt = this.time + STOW + 0.2;
    this.cd = Math.max(STOW + 0.2, (this._readyAt[key] || 0) - this.time);   // changing hands and back does not skip the gap after a shot
    this.audio && this.audio.click();
  }

  reload() {
    const w = this.state.currentWeapon;
    if (!GEAR[w] || !GEAR[w].reload) return;
    if (this.reloadT > 0 || this.state.phoneUp) return;
    const mag = this.state.magSize[w], have = this.state.ammo[w], reserve = this.state.reserve[w];
    if (have >= mag || reserve <= 0) return;
    this.pairT = 0;
    this.reloadT = this.reloadDur = GEAR[w].reload[1];
    this.audio && this.audio.reload(w, this.reloadDur);
  }

  _ctx() {
    return { state: this.state, audio: this.audio, hud: this.hud, world: this.world, camera: this.camera, player: this.player, playerPos: this.camera.position };
  }

  fire() {
    if (this.reloadT > 0) return;
    if (this.away > UP) { this._clicked = !this.state.phoneUp; return; }   // not up yet: update() fires it when it is, and ready
    if (this.cd > 0) { this._clicked = this.time < this._upAt; return; }   // changing hands
    const w = this.state.currentWeapon;
    if (w === 'none' || !this.state.hasWeapon(w)) { this.hud && this.hud.message('Empty hands. Find a weapon.', 1.6, { answer: true }); this.cd = 0.3; return; }
    this.camera.getWorldDirection(this._dir);
    if (w === 'melee') return this._melee();

    if ((this.state.ammo[w] || 0) <= 0) {
      if (this.state.reserve[w] > 0) this.reload();   // the last reload was dropped
      else { this.audio && this.audio.dryFire(); this.cd = 0.25; }
      return;
    }
    this.state.ammo[w]--;
    this.state.noise = 1.0;                 // gunfire is loud: it draws the Entity
    this.enemies.noise(this.camera.position.x, this.camera.position.z, NOISE.gunshot, 'gunshot');
    this.fireT = 0; this.shots++;
    this._kickTo += KICK[w];
    this._flash(w);

    const ctx = this._ctx();
    if (w === 'shotgun') {
      this.audio && this.audio.shotgunBlast();
      this.enemies.volley(this.camera.position, this._pattern(this._dir), 9, RANGE, ctx, 0.065);
      this.cd = 0.8;
      // two barrels: after each pair it breaks open for the next two shells
      if (this.state.ammo.shotgun > 0 && this.state.ammo.shotgun % 2 === 0) { this.cd = 0.3 + PAIR; this.pairT = this.cd; }
    } else {
      this.audio && this.audio.gunshot();
      this.enemies.shoot(this.camera.position, this._dir.clone(), 26, RANGE, ctx);
      this.cd = 0.3;
    }
    // auto-reload feel when empty
    if ((this.state.ammo[w] || 0) <= 0 && (this.state.reserve[w] || 0) > 0) this.reload();
  }

  _melee() {
    this.cd = 0.68; this.fireT = 0;
    this.audio && this.audio.melee();
    this.state.noise = Math.max(this.state.noise, 0.25); // a swing is quiet
    // hit slightly after the swing starts (at the arc apex), handled in update
    this._pendingMeleeHit = SWING_HIT;
  }

  // where the pellets of a blast go: one dead straight, the rest in a disc around it
  _pattern(dir) {
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().crossVectors(right, dir);
    return Array.from({ length: PELLETS }, (_, i) => {
      const a = Math.random() * Math.PI * 2, r = i ? SPREAD * Math.sqrt(Math.random()) : 0;
      return dir.clone().addScaledVector(right, r * Math.cos(a)).addScaledVector(up, r * Math.sin(a)).normalize();
    });
  }

  _flash(w) {
    // the light stays on this side of a wall the barrel is up against
    this.muzzle.position.z = -clamp(this._ahead(1.05) - 0.15, 0.25, 0.9);
    this.muzzle.intensity = FLASH[w];
    this.burstT = 0.05;
    this.burst.rotation.z = this.shots * 2.4;      // never the same twice running
    this.burst.scale.setScalar((w === 'shotgun' ? 1.9 : 1) * (0.9 + 0.2 * Math.abs(Math.sin(this.shots * 1.7))));
    if (w !== 'pistol') return;
    this.brassT = 0.6;
    this.brass.position.set(0.17, -0.1, -0.32);
    this._brassV.set(0.75 + 0.2 * Math.sin(this.shots * 3.1), 0.85 + 0.15 * Math.sin(this.shots * 5.3), 0.25);
  }

  // meters of open space straight ahead, up to `most`
  _ahead(most) {
    const d = this.camera.getWorldDirection(this._dir), p = this.camera.position;
    let t = 1;
    for (const a of [0, 0.22]) {   // ahead, and a little to the right, where the gun is
      const c = Math.cos(a), s = Math.sin(a);
      t = Math.min(t, this.world.firstHit(p.x, p.z, p.x + (d.x * c - d.z * s) * most, p.z + (d.z * c + d.x * s) * most));
    }
    return t * most;
  }

  update(dt) {
    const st = this.state;
    if (st.mode !== 'playing') this._clicked = false;         // the phone is going up, a note is open, a card came
    if (st.reading) return;                                   // the note is in the player's hands
    if (modelKey(st.currentWeapon) !== this.want) this.sync();   // changed behind our back (a restored night)
    this.time += dt;
    if (this.cd > 0) this.cd -= dt;
    if (this.muzzle.intensity > 0) this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 400);

    // both hands are on the phone: a reload is cut short, and starts over after
    if (st.phoneUp) {
      if (this.audio && (this.reloadT > 0 || this.pairT > 0)) this.audio.stopReload();
      if (this.reloadT > 0) { this.reloadT = 0; this._owed = true; }
      this.pairT = 0;
    } else if (this._owed && this.away < 0.3) { this._owed = false; this.reload(); }

    // reload completion
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const w = st.currentWeapon;
        const mag = st.magSize[w], need = mag - st.ammo[w];
        const take = Math.min(need, st.reserve[w]);
        st.ammo[w] += take; st.reserve[w] -= take;
      }
    }
    if (this.pairT > 0) {
      const was = this.pairT;
      this.pairT -= dt;
      if (was > PAIR && this.pairT <= PAIR && this.audio) this.audio.reload('shotgun', PAIR);
    }

    // pending melee hit at swing apex
    if (this._pendingMeleeHit != null) {
      this._pendingMeleeHit -= dt;
      if (this._pendingMeleeHit <= 0) {
        this._pendingMeleeHit = null;
        this._kickTo -= 0.018;   // the weight of it pulls the view down
        this.camera.getWorldDirection(this._dir); this._dir.y = 0; this._dir.normalize();
        this.enemies.melee(this.camera.position, this._dir, 40, 2.1, this._ctx());
      }
    }

    this._move(dt);
    if (this._clicked && this.away <= UP && this.cd <= 0) { this._clicked = false; this.fire(); }
    this._show();
    const torch = this.player && this.player.flash;
    if (torch) VM.spill(torch.light.intensity / torch.baseIntensity);
  }

  // ------------------------------------------------------------------- motion
  _move(dt) {
    const st = this.state, cam = this.camera, player = this.player;

    // the view jumps with a shot and settles where it was
    const kick = damp(this.kick, this._kickTo, 38, dt);
    this._kickTo = damp(this._kickTo, 0, 9, dt);
    cam.rotation.x += kick - this.kick;
    this.kick = kick;

    // out of the picture while the phone is up; hidden, at once
    const hiding = st.hidden || !!(player && player.hiding && player.hiding.phase);   // in a hiding place, or on the way in or out
    if (hiding) this._clicked = false;
    this.away = hiding ? 1 : clamp(this.away + (st.phoneUp ? dt : -dt) / 0.24, 0, 1);

    this.drawT += dt;
    if (this.drawT >= 0 && this.held !== this.want) this.held = this.want;
    const item = this._items[this.held], gear = GEAR[this.held];
    this.fireT += dt;
    const left = st.flashlightOn && !st.phoneUp && (this.want === 'pistol' || this.want === 'none') && !(this.reloadT > 0);
    this.torchAway = hiding ? 1 : clamp(this.torchAway + (left ? -dt : dt) / 0.24, 0, 1);

    // it trails a turn of the head and swings with the stride
    const look = { yaw: cam.rotation.y, pitch: cam.rotation.x - kick }, last = this._look || look;
    this._look = look;
    const turned = Math.atan2(Math.sin(look.yaw - last.yaw), Math.cos(look.yaw - last.yaw));
    const rate = (d) => (dt > 0 ? clamp(d / dt, -5, 5) : 0);
    this.lag.yaw = damp(this.lag.yaw, rate(turned), 9, dt);
    this.lag.pitch = damp(this.lag.pitch, rate(look.pitch - last.pitch), 9, dt);
    const speed = player && player.moving ? Math.hypot(player.vel.x, player.vel.z) / 2.7 : 0;
    this.stride = damp(this.stride, Math.min(1.5, speed), 8, dt);
    const busy = this.reloadT > 0 || this.pairT > 0 || this.fireT < 0.4;
    this.run = damp(this.run, player && player.sprinting && !busy ? 1 : 0, 9, dt);
    const trail = this._trail();
    this.torch.set(...trail, part(TORCH_AWAY, smooth(this.torchAway)));
    if (!item) return;

    const near = clamp((gear.reach + 0.14 - this._ahead(gear.reach + 0.14)) / 0.45, 0, 1);
    this.near = damp(this.near, busy ? near * 0.6 : near, 12, dt);

    const deltas = [
      ...trail,
      part(RUN, this.run), part(gear.ready, this.near),
      part(AWAY, smooth(Math.max(this.away, this.drawT < 0 ? 1 + this.drawT / STOW : 0))),
    ];
    if (this.drawT >= 0 && this.drawT < gear.draw[1]) deltas.push(gear.draw[0](DRAWN + (1 - DRAWN) * this.drawT / gear.draw[1]));
    if (this.fireT < gear.fire[1]) deltas.push(gear.fire[0](this._fireAt(gear.fire[1])));
    if (this.reloadT > 0 && gear.reload) deltas.push(gear.reload[0](1 - this.reloadT / this.reloadDur));
    else if (this.pairT > 0 && this.pairT < PAIR) deltas.push(VM.shotgunReload(1 - this.pairT / PAIR));
    item.set(...deltas);

    // the burst sits on the muzzle; the spent case flies off to the right
    if (this.burstT > 0) {
      this.burstT -= dt;
      this.burst.position.fromArray(item.muzzle).applyEuler(item.root.rotation).add(item.root.position);
    }
    if (this.brassT > 0) {
      this.brassT -= dt;
      this._brassV.y -= 5.5 * dt;
      this.brass.position.addScaledVector(this._brassV, dt);
      this.brass.rotation.set(this.brassT * 23, this.brassT * 9, 0);
    }
  }

  // the breath, the drag behind a turn of the head and the swing of the stride
  _trail() {
    const { yaw, pitch } = this.lag, k = this.stride, step = this.player ? this.player.bob / 2 : 0;
    return [
      VM.idleSway(this.time),
      pose([0.0065 * yaw + 0.008 * k * Math.cos(step), -0.0055 * pitch - 0.007 * k * Math.abs(Math.sin(step)), 0.004 * k * Math.sin(step * 2)],
        [-0.018 * pitch + 0.008 * k * Math.sin(step * 2), -0.022 * yaw, -0.012 * yaw - 0.016 * k * Math.cos(step)]),
    ];
  }

  // how far along its animation a shot or a swing is: the blade is at its lowest
  // the moment the blow lands
  _fireAt(secs) {
    const t = this.fireT;
    if (this.held !== 'axe') return t / secs;
    return t < SWING_HIT ? SWING_LOW * t / SWING_HIT : SWING_LOW + (1 - SWING_LOW) * (t - SWING_HIT) / (secs - SWING_HIT);
  }
}
