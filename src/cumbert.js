// cumbert.js - CUMBERT, the ally. The one wahmirian who refused the gummies. He
// survived sane but could not save the others or leave, and now helps anyone who
// stumbles in. He guides the player through the phone (text messages) and, rarely,
// as a faint WARM apparition - the only warm color in the sickly palette, a
// deliberate cue that he is safe. He never harms the player. His messages slowly
// reveal his guilt and the truth of what happened.

import * as THREE from 'three';
import { losClear } from './core/geom.js';
import { Teacher } from './core/lessons.js';
import { isAfterPlayer } from './enemies/director.js';
import { rig } from './enemies/rig.js';

const APPEARS_AFTER = 2.5;   // seconds into Night 1 before he first shows himself
const HUNTED_NEAR = 14;      // meters: something after the player counts as near

// where he may first appear, best first: meters ahead, radians off the view
const SPOTS = [];
for (const angle of [0, 0.15, -0.15, 0.3, -0.3, 0.42, -0.42]) for (const d of [5, 5.8, 4.2]) SPOTS.push({ d, angle });

export class Cumbert {
  constructor(scene, camera, deps = {}) {
    this.scene = scene;
    this.camera = camera;
    this.phone = deps.phone;
    this.audio = deps.audio;
    this.state = deps.state;
    this.world = deps.world;

    // warm apparition (amber, glowing, non-threatening): simple shapes until his
    // model is loaded, then the model alone
    this.group = new THREE.Group();
    const warm = new THREE.MeshStandardMaterial({ color: 0x1a0f04, emissive: 0xffb258, emissiveIntensity: 1.8, transparent: true, opacity: 0, roughness: 1 });
    this.mat = warm;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.7, 4, 8), warm); torso.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), warm); head.position.y = 1.6;
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), warm); armL.position.set(-0.26, 1.25, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), warm); armR.position.set(0.26, 1.3, 0.05); armR.rotation.x = -0.5; // a gentle gesture
    this.group.add(torso, head, armL, armR);
    this.actor = null;
    rig.ready.then(() => {
      this.actor = rig.acquire('cumbert');
      if (!this.actor) return;
      this.group.remove(torso, head, armL, armR);
      this.group.add(this.actor.root);
      this.actor.play('idle');
    });
    this.light = new THREE.PointLight(0xffb869, 0, 6, 2); this.light.position.y = 1.4;
    this.group.add(this.light);
    this.group.visible = false;
    this.opacity = 0; this.targetOpacity = 0; this.holdT = 0;
    scene.add(this.group);

    // message queue (so beats do not stomp each other)
    this._queue = [];
    this._cooldown = 0;
    this.teacher = new Teacher();
    this._nightT = 0;         // seconds of this night the player has been free to act
    this._staticT = 0;        // seconds Sickle has been in the phone without a break
    this._hiddenT = 0;        // and the player in a hiding spot
    this._appearT = 0;
    this._warnT = 0;
    this._appear = false;     // his first apparition is due, waiting for a spot in view
    this._unseen = false;     // a line came while the phone was down
    this._tmp = new THREE.Vector3();
  }

  // queue a message; it shows on the phone with a warm chime when it surfaces
  say(text) { this._queue.push(text); }

  // drop everything not said yet and fade out (a night begins, ends or restarts)
  flush() {
    this._queue.length = 0;
    this._cooldown = 0;
    this._warnT = 0;
    this._onPhone = null;     // the line being read on the phone
    this._appearT = 0; this._appear = false;
    this.holdT = 0; this.targetOpacity = 0;
  }

  // urgent: over whatever is on screen. clear: Sickle leaves it alone.
  _deliver(text, ctx, { urgent = false, clear = false } = {}) {
    const sab = clear ? 0 : this.state.phoneSabotage || 0;
    // Sickle spoofs his words when it is in the signal
    const corrupt = sab > 0.5 && Math.random() < sab;
    this.phone.setMessage(text, corrupt);
    if (this.audio) corrupt ? this.audio.sickleGlitch() : this.audio.cumbertChime();
    // long enough to read; the next line waits for this one
    const secs = Math.max(4, 1.5 + text.length * 0.045);
    this._cooldown = secs + 0.3;
    // with the phone down the line is a subtitle, and the hud points at the phone;
    // a phone that is up but dark (no power, or a reboot when it cannot wait) gets it beside it
    const dark = this.state.phoneBattery <= 0 || (urgent && this.phone.rebooting);
    this._onPhone = this.phone.up && !dark ? { text, secs, left: secs, urgent } : null;
    if (!this.phone.up || dark) ctx.hud.message(text, secs, { voice: true, urgent });
    if (!this.phone.up) {
      this._unseen = true;
      if (ctx.hud.phonePip) ctx.hud.phonePip(true);
    }
  }

  // appear as a warm apparition at a spot, facing the player, then fade
  manifest(x, z, hold = 4.5) {
    this.group.position.set(x, 0, z);
    const p = this.camera.position;
    this.group.lookAt(p.x, 0, p.z);
    this.targetOpacity = 0.85;
    this.holdT = hold;
    this.group.visible = true;
  }

  // a new game, a continue or PLAY AGAIN: he teaches everything again
  newRun() {
    this.teacher.reset();
    this._newRun = true;
  }

  // 12 AM, also of a night played again (core/lessons.js says what is repeated)
  startNight(n) {
    this.flush();
    this.phone.messages.length = 0;   // what he said last night, or on the last try, is not true at 12 AM
    this.teacher.beginNight();
    this._nightT = this._staticT = this._hiddenT = 0;
    if (n === 1 && this._newRun) this.startTutorial();
    this._newRun = false;
  }

  // he shows himself once, a moment into the first night
  startTutorial() { this._appearT = APPEARS_AFTER; }

  // the night as the lessons in core/lessons.js want to know it
  _facts(ctx) {
    const { state, world } = this, p = this.camera.position, night = ctx.night.facts(), near = ctx.player.nearInteract;
    let peal = Infinity, jeyan = Infinity, tall = Infinity, hunted = false;
    for (const e of ctx.enemies.enemies) {
      if (!e.alive || e.sleepT > 0) continue;
      const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
      if (e.type === 'peal') peal = Math.min(peal, d);
      else if (e.type === 'stalker' && e.aggro) tall = Math.min(tall, d);
      else if (e.type === 'jeyan' && world.los(e.pos.x, e.pos.z, p.x, p.z)) jeyan = Math.min(jeyan, d);
      if (d < HUNTED_NEAR && isAfterPlayer(e)) hunted = true;
    }
    return {
      t: this._nightT, hour: night.hour, phoneRaised: night.phoneRaised, wards: night.pealWards,
      peal, jeyan, tall, hunted, hidden: !!state.hidden, hiddenFor: this._hiddenT,
      power: state.phoneBattery, sabotage: state.phoneSabotage || 0, staticFor: this._staticT,
      door: !!near && near.type === 'door' && near.door.closed && !near.door.locked && !near.door.sealed,
      light: state.flashlightOn ? state.battery : 0, errandDone: ctx.night.errandDone(), key: ctx.night.keyInHand(),
    };
  }

  update(dt, ctx) {
    // apparition fade + hold
    if (this.holdT > 0) { this.holdT -= dt; if (this.holdT <= 0) this.targetOpacity = 0; }
    this.opacity += (this.targetOpacity - this.opacity) * Math.min(1, dt * 3);
    this.mat.opacity = this.opacity;
    if (this.actor) { this.actor.fade(this.opacity); this.actor.update(dt); }
    this.light.intensity = this.opacity * 2.2;
    this.group.visible = this.opacity > 0.02;
    if (this.group.visible) {
      // gentle bob + always face the player
      this.group.position.y = Math.sin((ctx.time || 0) * 1.5) * 0.04;
      const p = this.camera.position; this.group.lookAt(p.x, this.group.position.y, p.z);
    }

    if (this._unseen && this.phone.up) {
      this._unseen = false;
      if (ctx.hud.phonePip) ctx.hud.phonePip(false);
    }

    // his messages wait while a note or a card is up
    if (this.state.reading || ctx.hud.cardUp()) return;
    this._nightT += dt;
    this._staticT = (this.state.phoneSabotage || 0) > 0.5 ? this._staticT + dt : 0;
    this._hiddenT = this.state.hidden ? this._hiddenT + dt : 0;

    if (this._appearT > 0) { this._appearT -= dt; if (this._appearT <= 0) this._appear = true; }

    if (this._appear && !this.phone.up && !this.state.hidden) {
      const spot = this._manifestSpot();
      if (spot) { this._appear = false; this.manifest(spot.x, spot.z); }
    }

    this._cooldown -= dt;

    // the phone went down, or out of power, with more than half of his line still to read: the
    // rest of it is a subtitle (beside the phone, if that is up and dark)
    const line = this._onPhone;
    if (line) {
      line.left -= dt;
      if (line.left <= 0) this._onPhone = null;
      else if (this.phone.up && this.state.phoneBattery > 0) line.down = 0;
      else if (this.phone.up || (line.down = (line.down || 0) + dt) > 0.3) {   // once it is out of the picture
        this._onPhone = null;
        if (line.left > line.secs / 2) { ctx.hud.message(line.text, line.left, { voice: true, urgent: line.urgent }); this._cooldown = line.left + 0.3; }
      }
    }

    // Cumshas after the player and close: this cannot wait its turn (unless his line is
    // dead). To somebody hidden there is nothing to say.
    this._warnT -= dt;
    if (this._warnT <= 0 && ctx.enemies && !this.state.hidden && !this.teacher.cut) {
      const near = ctx.enemies.enemies.find(e => e.alive && e.type === 'cumshas' && e.hunting && e.distToPlayerXZ(ctx) < HUNTED_NEAR);
      if (near) {
        this._deliver('Cumshas has your scent. Light off. Get out of its sight, then hide.', ctx, { urgent: true, clear: true });
        this._warnT = 22;
      }
    }

    // a lesson about danger cannot wait either; the others come when he is not
    // speaking, nothing else is on screen and nothing is waiting to be said
    const teach = ctx.night.active && !ctx.night.transitioning, free = () => this._cooldown <= 0 && !ctx.hud.speaking();
    if (teach) this._teach(ctx, true);
    if (free() && this._queue.length) this._deliver(this._queue.shift(), ctx);
    if (teach && free() && !this._queue.length) this._teach(ctx, false);
  }

  _teach(ctx, dangerOnly) {
    const lesson = this.teacher.next(this.state.night, this._facts(ctx), dangerOnly);
    if (lesson) this._deliver(lesson.text, ctx, { urgent: lesson.danger, clear: lesson.clear });
  }

  // a free spot 4 to 6 m ahead, inside the house and in plain view, or null
  _manifestSpot() {
    const c = this.camera, { x, z } = c.position;
    c.getWorldDirection(this._tmp);
    const yaw = Math.atan2(this._tmp.x, this._tmp.z);
    for (const { d, angle } of SPOTS) {
      const sx = x + Math.sin(yaw + angle) * d, sz = z + Math.cos(yaw + angle) * d;
      if (!this.world.roomAt(sx, sz)) continue;
      const free = this.world.collide(sx, sz, 0.35);
      if (Math.hypot(free.x - sx, free.z - sz) > 0.01) continue;
      if (losClear(x, z, sx, sz, this.world.colliders)) return { x: sx, z: sz };
    }
    return null;
  }
}
