// cumbert.js - CUMBERT, the ally. The one wahmirian who refused the gummies. He
// survived sane but could not save the others or leave, and now helps anyone who
// stumbles in. He guides the player through the phone (text messages) and, rarely,
// as a faint WARM apparition - the only warm color in the sickly palette, a
// deliberate cue that he is safe. He never harms the player. His messages slowly
// reveal his guilt and the truth of what happened.

import * as THREE from 'three';
import { losClear } from './core/geom.js';
import { rig } from './enemies/rig.js';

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
    this._tutStep = 0;
    this._tutT = 0;
    this._started = false;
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
    this.holdT = 0; this.targetOpacity = 0;
  }

  _deliver(text, ctx) {
    const sab = this.state.phoneSabotage || 0;
    // Sickle spoofs his words when it is in the signal
    const corrupt = sab > 0.5 && Math.random() < sab;
    this.phone.setMessage(text, corrupt);
    if (this.audio) corrupt ? this.audio.sickleGlitch() : this.audio.cumbertChime();
    // long enough to read; the next line waits for this one
    const secs = Math.max(4, 1.5 + text.length * 0.045);
    this._cooldown = secs + 0.3;
    // with the phone down the line is a subtitle, and the hud points at the phone
    if (!this.phone.up) {
      ctx.hud.message(text, secs);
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

  // Night 1 tutorial: teach the phone, paced out
  startTutorial() {
    if (this._started) return;
    this._started = true;
    this._tut = [
      'You should not have come in here. I am Cumbert. I will help you get out, if I can.',
      'Raise your phone. TAB, or the right mouse. It is how you see them coming when the dark will not.',
      'The pale blip on the line is Peal. You cannot kill it. When it closes, ward it: left mouse, phone up.',
      'If the screen turns to static, that is Sickle, in the signal. Reboot it. Press R with the phone up.',
      'Your light draws Cumshas, the eldest. When you feel the cold and your heart in your ears, put the light away and hide.',
    ];
    this._tutStep = 0; this._tutT = 2.5;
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

    // his messages wait while a note or a night card is up (only the dawn line
    // speaks under its card)
    if (this.state.reading) return;
    const dawn = !!(ctx.night && ctx.night.transitioning);
    if (ctx.hud.nightCardUp() && !dawn) return;

    if (this._appear && !this.phone.up && !this.state.hidden) {
      const spot = this._manifestSpot();
      if (spot) { this._appear = false; this.manifest(spot.x, spot.z); }
    }

    this._cooldown -= dt;

    // Cumshas close by: this cannot wait its turn
    this._warnT -= dt;
    if (this._warnT <= 0 && ctx.enemies) {
      const near = ctx.enemies.enemies.find(e => e.alive && (e.type === 'cumshas' || e.type === 'entity') && e.distToPlayerXZ && e.distToPlayerXZ(ctx) < 9);
      if (near && this.state.entityNear > 0.4) {
        this._deliver('Cumshas has your scent. Light off. Find a place to hide, now.', ctx);
        this._warnT = 22;
      }
    }

    if (this._cooldown <= 0 && this._queue.length) this._deliver(this._queue.shift(), ctx);

    // the tutorial speaks only when nothing else is waiting
    if (this._started && !dawn && this._tutStep < this._tut.length) {
      this._tutT -= dt;
      if (this._tutT <= 0 && this._cooldown <= 0 && !this._queue.length) {
        if (this._tutStep === 0) this._appear = true;
        this._deliver(this._tut[this._tutStep++], ctx);
        this._tutT = 8.5;
      }
    }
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
