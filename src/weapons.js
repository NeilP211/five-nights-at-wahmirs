// weapons.js - pistol (start), fire axe (melee unlock), shotgun (found behind
// the locked study). Weighty: a real muzzle flash that briefly lights the room
// (itself a scare tool), recoil, screen shake, impact sounds. Melee is silent
// (good against the Entity's hearing); firearms are loud and draw the Entity.

import * as THREE from 'three';
import * as MAT from './materials.js';
import { NOISE } from './core/perception.js';

export class Weapons {
  constructor(deps) {
    this.camera = deps.camera;
    this.state = deps.state;
    this.audio = deps.audio;
    this.hud = deps.hud;
    this.world = deps.world;
    this.enemies = deps.enemies;
    this.player = deps.player;

    this.cd = 0;
    this.reloadT = 0;
    this.recoil = 0;
    this.swing = 0;
    this.shake = 0;
    this._dir = new THREE.Vector3();

    this._buildViewmodels();
    this._buildMuzzle();
    if (this.state.currentWeapon && this.state.currentWeapon !== 'none') this.select(this.state.currentWeapon);
  }

  _buildViewmodels() {
    const metal = MAT.makeMetalMaterial({ repeat: [1, 1] });
    const wood = MAT.makeWoodMaterial({ repeat: [1, 1] });
    this.models = {};

    // pistol
    const pistol = new THREE.Group();
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.32), metal); slide.position.z = -0.05;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.1), metal); grip.position.set(0, -0.13, 0.07); grip.rotation.x = 0.3;
    pistol.add(slide, grip);
    this.models.pistol = pistol;

    // shotgun
    const shotgun = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.7, 8), metal); barrel.rotation.x = Math.PI / 2; barrel.position.z = -0.2;
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.18), wood); pump.position.z = -0.12;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 0.26), wood); stock.position.set(0, -0.05, 0.18);
    shotgun.add(barrel, pump, stock);
    this.models.shotgun = shotgun;

    // axe
    const axe = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.6, 8), wood); handle.rotation.x = Math.PI / 2.4; handle.position.set(0, -0.05, -0.05);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.05), metal); head.position.set(0, 0.16, -0.28);
    axe.add(handle, head);
    this.models.axe = axe;

    this.restPos = new THREE.Vector3(0.26, -0.24, -0.5);
    for (const k in this.models) {
      const m = this.models[k];
      m.position.copy(this.restPos);
      m.visible = false;
      this.camera.add(m);
    }
  }

  _buildMuzzle() {
    this.muzzle = new THREE.PointLight(0xffe6b0, 0, 14, 2);
    this.muzzle.position.set(0.28, -0.18, -0.9);
    this.camera.add(this.muzzle);
  }

  _modelKey() {
    const w = this.state.currentWeapon;
    return w === 'melee' ? 'axe' : w;
  }

  select(w) {
    if (!this.state.hasWeapon(w)) {
      const hint = w === 'melee' ? 'No melee yet. The fire axe is in the kitchen.'
        : w === 'shotgun' ? 'No shotgun yet. It is behind the study door.'
        : 'No pistol yet. Find one in the house.';
      this.hud && this.hud.message(hint, 2.5);
      return;
    }
    this.state.currentWeapon = w;
    const key = this._modelKey();
    for (const k in this.models) this.models[k].visible = (k === key);
    this.audio && this.audio.click();
  }

  reload() {
    const w = this.state.currentWeapon;
    if (w === 'melee') return;
    if (this.reloadT > 0) return;
    const mag = this.state.magSize[w], have = this.state.ammo[w], reserve = this.state.reserve[w];
    if (have >= mag || reserve <= 0) return;
    this.reloadT = w === 'shotgun' ? 1.5 : 1.15;
    this.reloadDur = this.reloadT;
    this.audio && this.audio.reload();
  }

  _ctx() {
    return { state: this.state, audio: this.audio, hud: this.hud, world: this.world, camera: this.camera, player: this.player, playerPos: this.camera.position };
  }

  fire() {
    if (this.cd > 0 || this.reloadT > 0) return;
    const w = this.state.currentWeapon;
    if (w === 'none' || !this.state.hasWeapon(w)) { this.hud && this.hud.message('Empty hands. Find a weapon.', 1.6); this.cd = 0.3; return; }
    this.camera.getWorldDirection(this._dir);
    if (w === 'melee') return this._melee();

    if ((this.state.ammo[w] || 0) <= 0) { this.audio && this.audio.dryFire(); this.cd = 0.25; return; }
    this.state.ammo[w]--;
    this.state.noise = 1.0;                 // gunfire is loud: it draws the Entity
    this.enemies.noise(this.camera.position.x, this.camera.position.z, NOISE.gunshot, 'gunshot');
    this.recoil = 1; this.shake = 1;
    this._flash(w === 'shotgun' ? 38 : 26);

    const ctx = this._ctx();
    if (w === 'shotgun') {
      this.audio && this.audio.shotgunBlast();
      for (let i = 0; i < 8; i++) {
        const d = this._spread(this._dir, 0.09);
        this.enemies.shoot(this.camera.position, d, 9, 16, ctx);
      }
      this.cd = 0.8;
    } else {
      this.audio && this.audio.gunshot();
      this.enemies.shoot(this.camera.position, this._dir.clone(), 26, 45, ctx);
      this.cd = 0.3;
    }
    // auto-reload feel when empty
    if ((this.state.ammo[w] || 0) <= 0 && (this.state.reserve[w] || 0) > 0) this.reload();
  }

  _melee() {
    this.cd = 0.62; this.swing = 1;
    this.audio && this.audio.melee();
    this.state.noise = Math.max(this.state.noise, 0.25); // a swing is quiet
    // hit slightly after the swing starts (at the arc apex), handled in update
    this._pendingMeleeHit = 0.16;
  }

  _spread(dir, amt) {
    const d = dir.clone();
    d.x += (Math.random() - 0.5) * amt; d.y += (Math.random() - 0.5) * amt; d.z += (Math.random() - 0.5) * amt;
    return d.normalize();
  }

  _flash(intensity) {
    this.muzzle.intensity = intensity;
  }

  update(dt) {
    if (this.cd > 0) this.cd -= dt;
    if (this.muzzle.intensity > 0) this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 400);

    // reload completion
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const w = this.state.currentWeapon;
        const mag = this.state.magSize[w], need = mag - this.state.ammo[w];
        const take = Math.min(need, this.state.reserve[w]);
        this.state.ammo[w] += take; this.state.reserve[w] -= take;
      }
    }

    // pending melee hit at swing apex
    if (this._pendingMeleeHit != null) {
      this._pendingMeleeHit -= dt;
      if (this._pendingMeleeHit <= 0) {
        this._pendingMeleeHit = null;
        this.camera.getWorldDirection(this._dir); this._dir.y = 0; this._dir.normalize();
        this.enemies.melee(this.camera.position, this._dir, 40, 2.1, this._ctx());
      }
    }

    // recoil + swing recovery on the viewmodel
    const key = this._modelKey();
    const m = this.models[key];
    if (m) {
      m.visible = !this.state.phoneUp && !(this.player && this.player.hiding.phase);   // both hands on the phone while it is up; nothing held while hiding
      this.recoil = Math.max(0, this.recoil - dt * 6);
      this.swing = Math.max(0, this.swing - dt * 4);
      const t = performance.now() * 0.001;
      const bob = this.player && this.player.moving ? Math.sin(t * 9) * 0.006 : Math.sin(t * 1.5) * 0.002;
      m.position.set(
        this.restPos.x + Math.sin(t * 1.3) * 0.003,
        this.restPos.y + bob - this.recoil * 0.02,
        this.restPos.z + this.recoil * 0.06,
      );
      m.rotation.set(-this.recoil * 0.5 + this.swing * -1.2, this.swing * 0.5, 0);

      // reload animation: drop the weapon out of view, tilt it in (mag/shell
      // swap), a jolt at the seat, then bring it back up with a rack
      if (this.reloadT > 0 && this.reloadDur > 0) {
        const rp = Math.min(1, 1 - this.reloadT / this.reloadDur);  // 0..1
        const dip = Math.sin(rp * Math.PI);                          // 0 at ends, 1 mid
        const jolt = (rp > 0.5 && rp < 0.62) ? -0.04 : 0;            // mag seats
        const rack = (rp > 0.82) ? Math.sin((rp - 0.82) / 0.18 * Math.PI) : 0; // slide rack on the way up
        m.position.x += -dip * 0.07;            // pull toward center
        m.position.y += -dip * 0.12 + jolt;     // dip down (stays on screen)
        m.position.z += dip * 0.05 + rack * 0.05;
        m.rotation.x += dip * 1.15 + jolt * 7;  // tilt the weapon over to work the action
        m.rotation.z += dip * 0.85;
        m.rotation.y += dip * 0.5;
      }
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 5);
  }
}
