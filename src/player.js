// player.js - first person controls, flashlight + battery, stamina, audible
// breathing, crouch, collision, interaction, hiding, and damage response.

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { canTake, gateOpens } from './core/nights.js';

const EYE_STAND = 1.7;
const EYE_CROUCH = 1.05;
const RADIUS = 0.34;
const WALK = 2.7, SPRINT = 4.7, CROUCH_SPD = 1.45;
const BATTERY_DRAIN = 1.05;    // percent per second with flashlight on (~95s per cell)

export class Player {
  constructor(camera, world, domElement, deps = {}) {
    this.camera = camera;
    this.world = world;
    this.state = deps.state;
    this.audio = deps.audio;
    this.hud = deps.hud || null;
    this.story = deps.story || null;
    this.dom = domElement;

    this.controls = new PointerLockControls(camera, domElement);
    this.locked = false;
    this.controls.addEventListener('lock', () => { this.locked = true; });
    this.controls.addEventListener('unlock', () => { this.locked = false; });

    const s = world.playerStart;
    camera.position.set(s.pos.x, EYE_STAND, s.pos.z);
    // PointerLockControls drives camera rotation; set initial yaw by looking
    camera.rotation.set(0, s.yaw, 0, 'YXZ');

    this.vel = new THREE.Vector3();
    this.eyeY = EYE_STAND;
    this.bob = 0;
    this.keys = Object.create(null);
    this.crouching = false;
    this.sprinting = false;
    this.moving = false;
    this.stepTimer = 0;
    this.damageFlash = 0;
    this.hidden = false;
    this.hideSpot = null;
    this.nearInteract = null;
    this.lastInteractHeld = false;
    this.invuln = 0;
    this.hurtSlow = 0;

    this._dir = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._ray = new THREE.Raycaster();

    // flashlight (owned here, parented to camera)
    this.flashlight = new THREE.SpotLight(0xf3ead2, 62, 26, Math.PI * 0.20, 0.62, 1.4);
    this.flashlight.position.set(0.18, -0.12, 0.1);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(512, 512);   // small map: in heavy fog the quality loss is invisible, quarters shadow fill cost
    this.flashlight.shadow.camera.near = 0.2;
    this.flashlight.shadow.camera.far = 20;
    this.flashlight.shadow.bias = -0.0004;
    this.flashTarget = new THREE.Object3D();
    this.flashTarget.position.set(0.05, -0.05, -1);
    camera.add(this.flashlight);
    camera.add(this.flashTarget);
    this.flashlight.target = this.flashTarget;
    this.flashBaseIntensity = 62;

    this._bindInput();
  }

  _bindInput() {
    const down = (e) => {
      if (this.story && this.story.isOpen()) { return; }
      this.keys[e.code] = true;
      if (e.code === 'KeyF') this.toggleFlashlight();
      if (e.code === 'KeyE') this.tryInteract();
    };
    const up = (e) => { this.keys[e.code] = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
  }

  lock() { this.controls.lock(); }
  unlock() { this.controls.unlock(); }

  toggleFlashlight() {
    const st = this.state;
    if (!st.flashlightOn) {
      if (st.battery <= 0) {
        if (st.spareBatteries > 0) { st.spareBatteries--; st.battery = st.maxBattery; this.audio && this.audio.click(); }
        else { this.audio && this.audio.dryFire(); return; }
      }
      st.flashlightOn = true;
    } else {
      st.flashlightOn = false;
    }
    this.audio && this.audio.click();
  }

  takeDamage(amount, fromPos) {
    const st = this.state;
    if (st.dead || this.invuln > 0 || this.godMode) return;
    st.damage(amount);
    this.damageFlash = Math.min(1, this.damageFlash + amount / 35);
    this.invuln = 0.55;
    this.hurtSlow = 0.5;
    this.audio && this.audio.heartSpike();
  }

  // ------------------------------------------------------------- interaction
  _scanInteract() {
    const cam = this.camera;
    const camPos = cam.position;
    cam.getWorldDirection(this._fwd);
    let best = null, bestScore = -Infinity;
    // pickups / notes / doors / gate
    for (const it of this.world.interactables) {
      if (it.object && it.object.visible === false) continue;
      if (it.locked) continue; // not yet available (e.g. axe before clear)
      if (it.type === 'pickup' && !canTake(it.item, this.state.night)) continue; // a key is inert before its night
      if ((it.type === 'door' || it.type === 'gate') && it.door && !it.door.closed) continue; // already open, no prompt
      const dx = it.pos.x - camPos.x, dz = it.pos.z - camPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > it.range) continue;
      const dot = (dx / dist) * this._fwd.x + (dz / dist) * this._fwd.z;
      if (dot < 0.1 && dist > 0.9) continue; // must roughly face it (unless right on top)
      const score = dot + (it.range - dist);
      if (score > bestScore) { bestScore = score; best = it; }
    }
    // hiding spots
    for (const hs of this.world.hidingSpots) {
      const dx = hs.enter.x - camPos.x, dz = hs.enter.z - camPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.6) continue;
      const score = 2 + (1.6 - dist);
      if (score > bestScore) { bestScore = score; best = { type: 'hide', spot: hs, pos: hs.enter }; }
    }
    return best;
  }

  tryInteract() {
    if (this.hidden) { this._exitHide(); return; }
    const it = this.nearInteract;
    if (!it) return;
    const st = this.state;
    if (it.type === 'note') {
      this.story && this.story.showNote(it.noteId);
      this.audio && this.audio.note();
      st.notesRead.add(it.noteId);
    } else if (it.type === 'pickup') {
      this._pickup(it);
    } else if (it.type === 'door') {
      const d = it.door;
      if (d.locked) {
        if (d.lockedBy && st.items[d.lockedBy]) {
          this.world.unlock(it.id);
          this.audio && this.audio.door(true);
          this.hud && this.hud.message(it.id === 'study' ? 'The study key turns. The door gives.' : 'Unlocked.');
          if (it.id === 'study') this.world.enterStudy();
        } else {
          this.audio && this.audio.click();
          this.hud && this.hud.message(d.lockedBy ? 'Locked. You need a key.' : 'It will not open.');
        }
      } else if (d.closed) {
        this.world.openDoor(d);
        this.audio && this.audio.door(true);
      }
    } else if (it.type === 'gate') {
      const d = it.door;
      if (gateOpens(st.night, st.items)) {
        this.world.unlock('gate');
        this.audio && this.audio.door(true);
        this.hud && this.hud.message('The gate swings wide. The stairs fall away into the dark.');
        st.objective = 'Descend.';
      } else if (st.items.cellarKey) {
        this.audio && this.audio.click();
        this.hud && this.hud.message('The cellar key turns, but the gate will not give. Not tonight.');
      } else {
        this.audio && this.audio.click();
        this.hud && this.hud.message('The gate is chained. A heavy lock. You need the cellar key.');
      }
    } else if (it.type === 'hide') {
      this._enterHide(it.spot);
    }
  }

  _pickup(it) {
    const st = this.state;
    const item = it.item, amt = it.amount || 1;
    let msg = '';
    switch (item) {
      case 'battery': st.spareBatteries += amt; msg = 'Battery.'; break;
      case 'ammo': st.reserve.pistol += amt; msg = `${amt} rounds.`; break;
      case 'shells': st.reserve.shotgun += amt; msg = `${amt} shells.`; break;
      case 'pills': st.pills += amt; msg = 'A handful of pills.'; break;
      case 'studyKey': st.items.studyKey = true; msg = 'A small brass key. STUDY, scratched into it.'; st.objective = 'The study, off the back hall. Behind a locked door.'; break;
      case 'cellarKey': st.items.cellarKey = true; msg = 'The cellar key. Cold and heavy.'; st.objective = 'Back to the foyer. The gate to the stairs down.'; break;
      case 'pistol': st.giveWeapon('pistol'); st.ammo.pistol = st.magSize.pistol; st.reserve.pistol += 14; st.currentWeapon = 'pistol'; msg = 'A pistol. One mag loaded, a few more rounds in your pocket. [1] to hold it.'; break;
      case 'shotgun': st.giveWeapon('shotgun'); st.ammo.shotgun = st.magSize.shotgun; st.currentWeapon = 'shotgun'; msg = 'A shotgun. The tube is full. [3] to hold it.'; break;
      case 'axe': st.giveWeapon('melee'); st.currentWeapon = 'melee'; msg = 'A fire axe. Silent work. [2] to hold it.'; break;
      default: msg = item;
    }
    this.audio && this.audio.pickup();
    this.hud && this.hud.message(msg);
    if (it.object) { it.object.visible = false; if (it.glow) it.glow.intensity = 0; }
    it.taken = true;
    this.world.interactables = this.world.interactables.filter(x => x !== it);
    if (this.onPickup) this.onPickup(item, it);
  }

  _enterHide(spot) {
    this.hidden = true; this.hideSpot = spot;
    this.state.hidden = true;
    this._savedPos = this.camera.position.clone();
    this.camera.position.set(spot.pos.x, spot.pos.y, spot.pos.z);
    this.hud && this.hud.message(spot.type === 'bed' ? 'You slide beneath the bed. Hold your breath.' : 'You pull the door shut. Slats of dark.');
    this.audio && this.audio.door(false);
  }

  // a night (re)start: out of any hiding spot, standing still, facing yaw
  respawn(x, z, yaw) {
    this.hidden = false; this.hideSpot = null; this.state.hidden = false;
    this.eyeY = EYE_STAND;
    this.camera.position.set(x, EYE_STAND, z);
    this.camera.rotation.set(0, yaw, 0, 'YXZ');
    this.vel.set(0, 0, 0);
  }

  _exitHide() {
    if (!this.hidden) return;
    const spot = this.hideSpot;
    this.hidden = false; this.state.hidden = false; this.hideSpot = null;
    this.camera.position.set(spot.enter.x, EYE_STAND, spot.enter.z);
    this.audio && this.audio.door(true);
  }

  // ------------------------------------------------------------- update
  update(dt) {
    const st = this.state;
    if (st.dead) return;

    if (this.invuln > 0) this.invuln -= dt;
    if (this.hurtSlow > 0) this.hurtSlow -= dt;
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);

    if (this.hidden) {
      // breathing rises while hidden if threatened, but you cannot move
      this.nearInteract = { type: 'hide' };
      this.hud && this.hud.setPrompt('Leave hiding', true);
      this._updateBio(dt, false);
      this._updateFlashlight(dt);
      return;
    }

    const blockMove = (this.story && this.story.isOpen()) || st.paused;
    let speed = 0, inputX = 0, inputZ = 0;
    if (!blockMove && this.locked) {
      const k = this.keys;
      this.crouching = !!(k['ControlLeft'] || k['ControlRight'] || k['KeyC']);
      const wantFwd = (k['KeyW'] ? 1 : 0) - (k['KeyS'] ? 1 : 0);
      const wantRight = (k['KeyD'] ? 1 : 0) - (k['KeyA'] ? 1 : 0);
      inputZ = wantFwd; inputX = wantRight;
      this.moving = (wantFwd !== 0 || wantRight !== 0);
      const wantSprint = (k['ShiftLeft'] || k['ShiftRight']) && wantFwd > 0 && !this.crouching && st.stamina > 1 && !st.phoneUp;
      this.sprinting = !!wantSprint;
      speed = this.crouching ? CROUCH_SPD : this.sprinting ? SPRINT : WALK;
      if (st.phoneUp) speed *= 0.4;     // reading the phone leaves you slow and exposed
      if (this.hurtSlow > 0) speed *= 0.55;
    } else {
      this.moving = false; this.sprinting = false;
    }

    // movement vector from camera yaw (flatten to XZ)
    this.camera.getWorldDirection(this._fwd);
    this._fwd.y = 0; this._fwd.normalize();
    this._right.set(-this._fwd.z, 0, this._fwd.x); // camera right vector (A=left, D=right)
    this._dir.set(0, 0, 0)
      .addScaledVector(this._fwd, inputZ)
      .addScaledVector(this._right, inputX);
    if (this._dir.lengthSq() > 0) this._dir.normalize();

    // accelerate / damp
    const target = this._dir.multiplyScalar(speed);
    this.vel.x += (target.x - this.vel.x) * Math.min(1, dt * 12);
    this.vel.z += (target.z - this.vel.z) * Math.min(1, dt * 12);

    let nx = this.camera.position.x + this.vel.x * dt;
    let nz = this.camera.position.z + this.vel.z * dt;
    const res = this.world.collide(nx, nz, RADIUS);
    this.camera.position.x = res.x;
    this.camera.position.z = res.z;

    // crouch height + head bob
    const baseEye = this.crouching ? EYE_CROUCH : EYE_STAND;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.moving && sp > 0.2) {
      this.bob += dt * (this.sprinting ? 13 : 9);
    }
    const bobAmt = Math.sin(this.bob) * (this.sprinting ? 0.07 : 0.04) * Math.min(1, sp / WALK);
    this.eyeY += (baseEye - this.eyeY) * Math.min(1, dt * 8);
    this.camera.position.y = this.eyeY + bobAmt;

    // footsteps + noise
    this._footsteps(dt, sp);

    // stamina + noise + breathing/heart bio
    this._updateStamina(dt);
    this._updateBio(dt, this.sprinting);

    // flashlight battery + flicker
    this._updateFlashlight(dt);

    // interaction scan + prompt
    this.nearInteract = this._scanInteract();
    if (this.hud) {
      if (this.nearInteract) {
        const labels = { note: 'Read', pickup: 'Take', door: 'Open', gate: 'Open gate', hide: 'Hide' };
        let lbl = labels[this.nearInteract.type] || 'Use';
        if (this.nearInteract.type === 'pickup') lbl = 'Take ' + this._itemLabel(this.nearInteract.item);
        this.hud.setPrompt(lbl, true);
      } else {
        this.hud.setPrompt('', false);
      }
    }
  }

  _itemLabel(item) {
    return ({ battery: 'battery', ammo: 'rounds', shells: 'shells', pills: 'pills', studyKey: 'key', cellarKey: 'cellar key', shotgun: 'shotgun', axe: 'fire axe' })[item] || item;
  }

  _footsteps(dt, sp) {
    if (sp < 0.4) { this.stepTimer = 0; return; }
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      const interval = this.sprinting ? 0.32 : this.crouching ? 0.7 : 0.5;
      this.stepTimer = interval;
      const room = this.world.roomAt(this.camera.position.x, this.camera.position.z);
      const r = room && this.world.rooms[room];
      const surf = r && r.floor === 'tile' ? 'concrete' : r && r.floor === 'concrete' ? 'concrete' : 'wood';
      const intensity = this.crouching ? 0.4 : this.sprinting ? 1.2 : 0.8;
      this.audio && this.audio.footstep(surf, intensity);
    }
  }

  _updateStamina(dt) {
    const st = this.state;
    if (this.sprinting) st.stamina = Math.max(0, st.stamina - dt * 22);
    else st.stamina = Math.min(st.maxStamina, st.stamina + dt * (this.crouching ? 16 : 11));
    st.crouching = this.crouching; st.sprinting = this.sprinting;
    // noise 0..1: sprint loud, walk medium, crouch quiet, idle near zero
    let noise = 0.04;
    if (this.moving) noise = this.crouching ? 0.12 : this.sprinting ? 0.95 : 0.45;
    if (st.flashlightOn) noise = Math.max(noise, 0.18); // light draws some attention
    st.noise += (noise - st.noise) * Math.min(1, dt * 5);
  }

  _updateBio(dt, sprinting) {
    const st = this.state;
    // fear from entity proximity + low stamina + low health
    const fearTarget = Math.max(
      st.entityNear,
      st.threatNear * 0.6,
      (1 - st.stamina / st.maxStamina) * 0.5,
      (1 - st.healthFrac()) * 0.6,
    );
    st.fear += (fearTarget - st.fear) * Math.min(1, dt * 2);
    const breath = Math.min(1, (sprinting ? 0.6 : 0.12) + (1 - st.stamina / st.maxStamina) * 0.5 + st.fear * 0.7);
    this.audio && this.audio.setBreathing(breath);
    this.audio && this.audio.setHeartbeat(Math.min(1, st.fear * 0.9 + (1 - st.healthFrac()) * 0.5));
  }

  _updateFlashlight(dt) {
    const st = this.state;
    if (st.flashlightOn && st.battery > 0) {
      st.battery = Math.max(0, st.battery - dt * BATTERY_DRAIN);
      if (st.battery <= 0) {
        st.flashlightOn = false;
        if (st.spareBatteries > 0) { /* needs manual swap via F */ }
      }
    }
    const t = performance.now() * 0.001;
    if (st.flashlightOn) {
      const low = st.battery < 20 ? (0.4 + Math.random() * 0.6) : 1;
      const flick = 0.93 + Math.sin(t * 30) * 0.02 + (Math.random() - 0.5) * 0.05;
      this.flashlight.visible = true;
      this.flashlight.intensity = this.flashBaseIntensity * flick * low;
    } else {
      this.flashlight.visible = false;
    }
  }
}
