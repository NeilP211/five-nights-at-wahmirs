// player.js - first person controls, stamina, audible breathing, crouch,
// collision, interaction, hiding, and damage response. Owns the Flashlight
// (flashlight.js) and the way in and out of a hiding place (hide.js). It binds
// no keys of its own: flow.js turns key presses into actions (core/input.js)
// and calls setHeld(), tryInteract() and toggleFlashlight().

import { FINAL_NIGHT } from './core/nights2.js';
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { canTake, gateOpens } from './core/nights.js';
import { Flashlight } from './flashlight.js';
import { Hiding } from './hide.js';
import { inDoorway, leafFaced } from './world/doors.js';

const EYE_STAND = 1.7;
const EYE_CROUCH = 1.05;
const RADIUS = 0.34;
const WALK = 2.7, SPRINT = 4.7, CROUCH_SPD = 1.45;
const SPAWN_YAW = 0;         // from the front door, looking down the hall
const FOUND_SECS = 8;        // this long after a blow in a hiding place the death card still blames the hiding
const HIDE_REACH = 1.6;      // meters from a hiding spot's way in
const DOUBLE_PRESS = 0.3;    // seconds after taking something in which E does not open a note
const AIMED = 0.3;           // meters off the line of sight within which an item counts as aimed at
const FACING = 0.3;          // how squarely E's target must be faced (1 is dead ahead)
const LOW_LIGHT = 20;        // percent of a cell left when the HUD warns (the beam starts to sag there)

export const GATE_HOLDS = 'The key turns, but the gate holds. It gives at five.';   // night.js takes it back at five

const ITEM_NAMES = {
  battery: 'battery', ammo: 'pistol rounds', shells: 'shotgun shells', pills: 'pills',
  studyKey: 'study key', cellarKey: 'cellar key', pistol: 'pistol', shotgun: 'shotgun', axe: 'fire axe',
};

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
    camera.rotation.set(0, SPAWN_YAW, 0, 'YXZ');

    this.vel = new THREE.Vector3();
    this.eyeY = EYE_STAND;
    this.bob = 0;
    // the movement actions being held: forward, back, left, right, sprint, crouch
    this.held = Object.create(null);
    this.crouching = false;
    this.sprinting = false;
    this.moving = false;
    this.stepTimer = 0;
    this.damageFlash = 0;
    this.hiding = new Hiding(camera, world);
    this.hidden = false;
    this.hideSpot = null;
    this.foundT = 0; this.foundHow = '';   // seconds left of FOUND_SECS, and why they were found: 'seen' going in, or 'looked' for
    this.foundIn = new Map();    // the hiding spots that were, each with its own seconds left: no way back into one until they are over
    this.lookedIn = null;        // the hiding spot somebody has just looked inside (enemies/director.js)
    this.finder = null;          // the creature whose turn it is while they hide: whoever strikes them in there (enemies/base.js)
    this.closeBy = 0;            // 0 to 1: how near the nearest creature is to the hiding place (enemies/base.js)
    this._lightWas = null;       // the flashlight, on or off, before it was put out to hide
    this.nearInteract = null;
    this.lastInteractHeld = false;
    this.invuln = 0;
    this.hurtSlow = 0;

    this._dir = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._ray = new THREE.Raycaster();

    // flashlight (owned here, parented to camera). player.flashlight stays the
    // THREE.SpotLight for existing callers
    this.flash = new Flashlight(camera, { state: this.state, audio: this.audio });
    this.flashlight = this.flash.light;
    this.flashTarget = this.flash.target;

    // a door a creature opens is heard from where it is
    world.onDoorOpened = (door, x, z) => { this.audio && this.audio.doorAt(x, z, 'open'); };
  }

  // Out of sight in a hiding place. Setting it to false from outside (a catch
  // scene, a tool) gives the place up at once, with every mark of it, and
  // leaves the camera alone.
  get hidden() { return this._hidden; }
  set hidden(on) {
    this._hidden = !!on;
    if (on) return;
    this.state.hidden = false; this.hideSpot = null; this.nearInteract = null;
    this.hiding.drop();
    this._uncover();
    this.closeBy = 0;
  }

  // a movement action went down or came up
  setHeld(action, on) { this.held[action] = !!on; }

  // let go of everything (a pause, a card, a note, the window losing focus)
  releaseAll() { for (const k in this.held) this.held[k] = false; }

  lock() { this.controls.lock(); }
  unlock() { this.controls.unlock(); }

  toggleFlashlight() {
    if (this.hiding.phase) { this.hud && this.hud.toast('A light in here would give you away'); return; }
    const st = this.state, spares = st.spareBatteries, wasOn = st.flashlightOn;
    this.flash.toggle();
    if (!this.hud) return;
    if (!wasOn && !st.flashlightOn) this.hud.toast('Flashlight dead. No spare cells');
    else if (st.spareBatteries < spares) this.hud.toast(`Spare cell loaded (${st.spareBatteries} left)`);
  }

  takeDamage(amount, fromPos) {
    const st = this.state;
    if (st.dead || this.invuln > 0 || this.godMode) return;
    st.damage(amount);
    if (this.hidden) { if (!(this.foundT > 0)) this.foundIn.clear(); this.foundT = FOUND_SECS; this.foundIn.set(this.hideSpot, FOUND_SECS); this.foundHow = this.lookedIn === this.hideSpot ? 'looked' : 'seen'; this.lookedIn = null; }
    this.lastHurt = fromPos ? { x: fromPos.x, z: fromPos.z } : null;   // the death card names what stood there
    this.damageFlash = Math.min(1, this.damageFlash + amount / 35);
    this.invuln = 0.55;
    this.hurtSlow = 0.5;
    this.audio && this.audio.heartSpike();
    if (st.dead) {
      if (this.hiding.phase === 'out') { this.hiding.finish(); this._uncover(); }   // no longer in there: it ends on the floor in front
      else if (this.hiding.phase) this.audio && this.audio.muffle(0);
    } else if (this.hidden && this.hiding.phase) this._dragOut(this.finder && this.finder.pos === fromPos ? this.finder : null);
  }

  // ------------------------------------------------------------- interaction
  // What E would act on: the thing the player is facing. Everything in reach is
  // scored by how squarely it is faced first and how near it is second, so a
  // wardrobe behind the player never takes a door's prompt; an item or a note right
  // under the middle of the view beats its neighbours. An open door is the
  // last choice: E shuts the one in front of the player when nothing else is
  // there, but it only gets a prompt when its leaf is faced (_promptFor).
  _scanInteract() {
    const camPos = this.camera.position;
    this.camera.getWorldDirection(this._fwd);
    const fx = this._fwd.x, fz = this._fwd.z, fl = Math.hypot(fx, fz) || 1;
    const facing = (x, z) => {
      const dx = x - camPos.x, dz = z - camPos.z, d = Math.hypot(dx, dz);
      return d < 1e-3 ? 1 : (dx * fx + dz * fz) / (d * fl);
    };
    let best = null, bestScore = -Infinity;
    this._facesLeaf = null;
    // 0 to 2: how near the middle of the view, up and down as well, passes to a thing in plain sight
    const aimed = ({ x, y, z }) => {
      const dx = x - camPos.x, dy = y - camPos.y, dz = z - camPos.z, along = dx * fx + dy * this._fwd.y + dz * fz;
      const off = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
      return along > 0 && off < AIMED && this.world.los(camPos.x, camPos.z, x, z) ? 2 * (1 - off / AIMED) : 0;
    };
    const offer = (candidate, dist, range, face) => {
      if (dist > range) return;
      if (face < FACING && dist > 0.9) return;   // must be faced, unless the player stands on it
      const small = candidate.type === 'pickup' || candidate.type === 'note';
      const score = face * 2 - dist / range + (small ? aimed(candidate.pos) : 0);
      if (score > bestScore) { bestScore = score; best = candidate; }
    };
    // pickups / notes / doors / gate
    for (const it of this.world.interactables) {
      if (it.object && it.object.visible === false) continue;
      if (it.locked) continue; // not yet available (e.g. axe before clear)
      if (it.type === 'pickup' && !canTake(it.item, this.state.night)) continue; // a key is inert before its night
      if (it.type === 'gate' && it.door && !it.door.closed) continue; // already open, no prompt (an open door can be shut again)
      const dist = Math.hypot(it.pos.x - camPos.x, it.pos.z - camPos.z), face = facing(it.pos.x, it.pos.z);
      if (it.type === 'door' && !it.door.closed) {
        if (inDoorway(it.door, camPos.x, camPos.z)) continue;
        const d = leafFaced(it.door, camPos, this._fwd, it.range);
        if (d < Infinity && this.world.los(camPos.x, camPos.z, camPos.x + fx / fl * d * 0.95, camPos.z + fz / fl * d * 0.95)) {
          this._facesLeaf = it.door;
          offer(it, d, it.range, 1);
        } else if (!best && dist <= it.range && face >= FACING) best = it;
        continue;
      }
      offer(it, dist, it.range, face);
    }
    // hiding spots: reached from their way in, faced where they are
    for (const hs of this.world.hidingSpots) {
      if (this.foundT > 0 && this.foundIn.get(hs) > 0) continue;   // just dragged out of it
      const dist = Math.hypot(hs.enter.x - camPos.x, hs.enter.z - camPos.z);
      offer({ type: 'hide', spot: hs, pos: hs.enter }, dist, HIDE_REACH, facing(hs.pos.x, hs.pos.z));
    }
    return best;
  }

  // the words after [E] for what the player is facing
  _promptFor(it) {
    const st = this.state;
    switch (it.type) {
      case 'note': return 'Read the note';
      case 'pickup': return 'Take the ' + (ITEM_NAMES[it.item] || it.item);
      case 'door': {
        const d = it.door;
        if (!d.locked) return d.closed ? 'Open door' : this._facesLeaf === d ? 'Close door' : '';
        return d.lockedBy && st.items[d.lockedBy] ? 'Unlock the door' : 'Try the door';
      }
      case 'gate': return gateOpens(st.night, st.items) ? 'Open the cellar gate' : 'Try the cellar gate';
      case 'hide': return it.spot && it.spot.type === 'bed' ? 'Hide under the bed' : 'Hide in wardrobe';
      default: return 'Use';
    }
  }

  tryInteract() {
    if (this.hidden) { this._exitHide(); return; }
    if (this.hiding.phase) return;   // still climbing out
    const it = this.nearInteract;
    if (!it) return;
    const st = this.state;
    if (it.type === 'note') {
      if (this.tookT > 0) return;   // E twice on what lay beside it
      this.story && this.story.showNote(it.noteId);
      this.audio && this.audio.note();
      st.notesRead.add(it.noteId);
    } else if (it.type === 'pickup') {
      this._pickup(it);
      this.tookT = DOUBLE_PRESS;
    } else if (it.type === 'door') {
      const d = it.door;
      if (d.locked) {
        if (d.lockedBy && st.items[d.lockedBy]) {
          this.world.unlock(it.id);
          st.doorsUnlocked.add(it.id);
          this.onNoise && this.onNoise(this.camera.position.x, this.camera.position.z, 8, 'door');   // creatures within earshot hear a door
          this.audio && this.audio.door(true);
          this.hud && this.hud.message(it.id === 'study' ? 'The study key turns. The door gives.' : 'Unlocked.');
          if (it.id === 'study') this.world.enterStudy();
        } else {
          this.world.toggleDoor(d);   // a locked door only rattles in its frame
          this.audio && this.audio.door(false, 'locked');
          this.hud && this.hud.message(d.lockedLine || (d.lockedBy ? `Locked. It needs the ${ITEM_NAMES[d.lockedBy] || 'right key'}.` : d.sealed ? 'Nailed shut. It will not open.' : 'It will not open.'), undefined, { answer: true });
        }
      } else {
        const opening = d.closed;   // E shuts an open door again
        this.world.toggleDoor(d);
        this.onNoise && this.onNoise(this.camera.position.x, this.camera.position.z, 8, 'door');   // creatures within earshot hear a door
        this.audio && this.audio.door(opening);
      }
    } else if (it.type === 'gate') {
      const d = it.door;
      if (gateOpens(st.night, st.items)) {
        this.world.unlock('gate');
        st.doorsUnlocked.add('gate');
        this.onNoise && this.onNoise(this.camera.position.x, this.camera.position.z, 8, 'door');   // creatures within earshot hear a door
        this.audio && this.audio.door(true, 'gate');
        this.hud && this.hud.message('The gate swings wide. The stairs fall away into the dark.');
      } else {
        this.world.toggleDoor(d);   // the bars shake in their chain
        this.audio && this.audio.door(false, 'locked');
        this.hud && this.hud.message(st.items.cellarKey ? (st.night === FINAL_NIGHT ? GATE_HOLDS : 'The cellar key turns, but the gate will not give. Not tonight.') : 'The gate is chained and locked. It needs the cellar key.', undefined, { answer: true });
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
      case 'battery': st.spareBatteries += amt; msg = 'A spare cell for the flashlight. [F] loads it when the light dies.'; break;
      case 'ammo': st.reserve.pistol += amt; msg = `${amt} pistol rounds.` + (st.weapons.pistol ? ' [R] reloads.' : ''); break;
      case 'shells': st.reserve.shotgun += amt; msg = `${amt} shotgun shells.`; break;
      case 'pills': st.pills += amt; msg = 'Pills. [Q] swallows them when you are hurt.'; break;
      case 'studyKey': st.items.studyKey = true; msg = 'The study key. Small, brass, STUDY scratched into it.'; break;
      case 'cellarKey': st.items.cellarKey = true; msg = 'The cellar key. Cold and heavy.'; break;
      case 'pistol': st.giveWeapon('pistol'); st.ammo.pistol = st.magSize.pistol; st.reserve.pistol += 14; st.currentWeapon = 'pistol'; msg = 'A pistol, one magazine loaded. [1] holds it, left mouse fires, [R] reloads.'; break;
      case 'shotgun': st.giveWeapon('shotgun'); st.ammo.shotgun = st.magSize.shotgun; st.currentWeapon = 'shotgun'; msg = 'A shotgun, loaded. [3] holds it.'; break;
      case 'axe': st.giveWeapon('melee'); st.currentWeapon = 'melee'; msg = 'A fire axe. Quiet work. [2] holds it.'; break;
      default: msg = item;
    }
    this.audio && this.audio.pickup();
    this.hud && this.hud.message(msg);
    if (it.object) { it.object.visible = false; if (it.glow) it.glow.intensity = 0; }
    it.taken = true;
    if (it.id) st.pickupsTaken.add(it.id);
    this.world.interactables = this.world.interactables.filter(x => x !== it);
    if (this.onPickup) this.onPickup(item, it);
  }

  _enterHide(spot) {
    if (!this.hiding.enter(spot)) return;
    this.hidden = true; this.hideSpot = spot;
    this.state.hidden = true;
    this.vel.set(0, 0, 0);
    this.moving = this.sprinting = false;
    this._lightWas = this.state.flashlightOn;
    this.state.flashlightOn = false;
    const { low } = this.hiding.place;
    this.hud && this.hud.message(low ? 'You slide underneath. Hold your breath.' : 'You pull the doors to. A crack of the room is left.', undefined, { answer: true });
    if (!this.audio) return;
    if (low) this.audio.footstep('wood', 0.5); else this.audio.door(false);
    this.audio.muffle(low ? 0.55 : 1);
  }

  // a night (re)start: out of any hiding spot, standing still, facing yaw
  respawn(x, z, yaw) {
    this.foundT = 0; this.lookedIn = null;
    this.hidden = false;   // also gives up the hiding place
    this.eyeY = EYE_STAND;
    this.camera.position.set(x, EYE_STAND, z);
    this.camera.rotation.set(0, yaw, 0, 'YXZ');
    this.vel.set(0, 0, 0);
  }

  // Climb out: in plain view from the first moment. Safe to call at any time.
  // foe: the creature that drags them out, to face it.
  _exitHide(foe = null) {
    if (!this.hidden) return;
    const { place } = this.hiding;
    this._hidden = false; this.state.hidden = false; this.hideSpot = null;
    if (!this.hiding.phase) return;   // marked hidden with no spot to step out of
    this.hiding.leave(foe);
    if (!this.audio) return;
    this.audio.muffle(0);
    if (place.low) this.audio.footstep('wood', 0.5); else this.audio.door(true);
  }

  // whoever saw the player go in has got to them
  _dragOut(foe) {
    const { low } = this.hiding.place;
    this._exitHide(foe);
    this.audio && this.audio.door(true, 'slam');
    this.hud && this.hud.message(low ? 'It knows you are under there. It drags you out.' : 'It knows you are in there. The doors are torn open.');
  }

  // The light and the sound as they were before hiding. The light is out in
  // there, so if it is on now somebody else has just decided that (a retry).
  _uncover() {
    if (this._lightWas === null) return;
    this.state.flashlightOn = this.state.flashlightOn || this._lightWas;
    this._lightWas = null;
    this.audio && this.audio.muffle(0);
  }

  // One frame of hiding, or of the way in or out. False when not hiding.
  _updateHiding(dt) {
    const { hiding, state: st } = this;
    if (!hiding.phase && !this.hidden) return false;
    if (hiding.phase && st.flashlightOn) { this._lightWas = true; st.flashlightOn = false; }   // a night that starts in here turns it on
    if (hiding.update(dt, st.phoneUp)) this._uncover();
    this.nearInteract = this.hidden ? { type: 'hide' } : null;
    // the way out, but not across the gap while something stands in front of it
    const say = this.hidden && (this.closeBy <= 0 || hiding.t < 3);
    this.hud && this.hud.setPrompt(hiding.place && hiding.place.low ? 'Crawl out' : 'Step out', say);
    this._updateStamina(dt);
    this._updateBio(dt, false);
    this._updateFlashlight(dt);
    this.closeBy = 0;   // the creatures say again each frame
    return true;
  }

  // ------------------------------------------------------------- update
  update(dt) {
    const st = this.state;
    if (st.dead) return;

    if (!st.reading) {   // a note open in the half second after a blow spends neither the safety nor the slowness of it
      if (this.invuln > 0) this.invuln -= dt;
      if (this.hurtSlow > 0) this.hurtSlow -= dt;
    }
    if (this.tookT > 0) this.tookT -= dt;
    if (this.foundT > 0 && !st.reading) {   // the creatures wait while a note is open, and so does this
      this.foundT -= dt;
      for (const [spot, left] of this.foundIn) this.foundIn.set(spot, left - dt);
    }
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);

    if (this._updateHiding(dt)) return;

    const blockMove = (this.story && this.story.isOpen()) || st.paused;
    let speed = 0, inputX = 0, inputZ = 0;
    if (!blockMove && this.locked) {
      const k = this.held;
      this.crouching = !!k.crouch;
      const wantFwd = (k.forward ? 1 : 0) - (k.back ? 1 : 0);
      const wantRight = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      inputZ = wantFwd; inputX = wantRight;
      this.moving = (wantFwd !== 0 || wantRight !== 0);
      const wantSprint = k.sprint && wantFwd > 0 && !this.crouching && st.stamina > 1 && !st.phoneUp;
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
    const floor = this.world.floorY ? this.world.floorY(this.camera.position.x, this.camera.position.z) : 0;   // the cellar stair goes down
    this.eyeY += (floor + baseEye - this.eyeY) * Math.min(1, dt * 8);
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
    if (this.hud) this.hud.setPrompt(this.nearInteract ? this._promptFor(this.nearInteract) : '', !!this.nearInteract);
  }

  _footsteps(dt, sp) {
    if (sp < 0.4) { this.stepTimer = 0; return; }
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      const interval = this.sprinting ? 0.32 : this.crouching ? 0.7 : 0.5;
      this.stepTimer = interval;
      const intensity = this.crouching ? 0.4 : this.sprinting ? 1.2 : 0.8;
      this.audio && this.audio.footstep(this.audio.surfaceAt(this.camera.position.x, this.camera.position.z), intensity);   // SOUND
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
      this.closeBy * 0.9,
    );
    st.fear += (fearTarget - st.fear) * Math.min(1, dt * 2);
    const breath = Math.min(1, (sprinting ? 0.6 : 0.12) + (1 - st.stamina / st.maxStamina) * 0.5 + st.fear * 0.7);
    this.audio && this.audio.setBreathing(breath);
    this.audio && this.audio.setHeartbeat(Math.min(1, st.fear * 0.9 + (1 - st.healthFrac()) * 0.5));
  }

  // the flashlight's own update, plus the HUD notices when the cell runs low and dies
  _updateFlashlight(dt) {
    const st = this.state, wasOn = st.flashlightOn;
    this.flash.update(dt);
    if (!this.hud) return;
    if (wasOn && !st.flashlightOn && st.battery <= 0) {
      const n = st.spareBatteries;
      this.hud.toast(n > 0 ? `Flashlight dead. F loads a spare (${n} left)` : 'Flashlight dead. No spare cells', 7);
    }
    if (st.battery > LOW_LIGHT) this._lowWarned = false;
    else if (st.flashlightOn && !this._lowWarned) { this._lowWarned = true; this.hud.toast('Flashlight low'); }
  }
}
