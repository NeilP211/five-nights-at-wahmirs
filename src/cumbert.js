// cumbert.js - CUMBERT, the ally. The one wahmirian who refused the gummies. He
// survived sane but could not save the others or leave, and now helps anyone who
// stumbles in. He guides the player through the phone (text messages) and, rarely,
// as a faint WARM apparition - the only warm color in the sickly palette, a
// deliberate cue that he is safe. He never harms the player. His messages slowly
// reveal his guilt and the truth of what happened.

import * as THREE from 'three';

export class Cumbert {
  constructor(scene, camera, deps = {}) {
    this.scene = scene;
    this.camera = camera;
    this.phone = deps.phone;
    this.audio = deps.audio;
    this.state = deps.state;
    this.world = deps.world;

    // warm apparition (amber, glowing, non-threatening)
    this.group = new THREE.Group();
    const warm = new THREE.MeshStandardMaterial({ color: 0x1a0f04, emissive: 0xffb258, emissiveIntensity: 1.8, transparent: true, opacity: 0, roughness: 1 });
    this.mat = warm;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.7, 4, 8), warm); torso.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), warm); head.position.y = 1.6;
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), warm); armL.position.set(-0.26, 1.25, 0);
    const armR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.6, 0.09), warm); armR.position.set(0.26, 1.3, 0.05); armR.rotation.x = -0.5; // a gentle gesture
    this.group.add(torso, head, armL, armR);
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
    this._tmp = new THREE.Vector3();
  }

  // queue a message; it shows on the phone with a warm chime when it surfaces
  say(text, opts = {}) { this._queue.push({ text, force: !!opts.force, manifestAt: opts.manifestAt || null }); }

  _deliver(item) {
    const sab = this.state.phoneSabotage || 0;
    // Sickle spoofs/garbles his words when it is in the signal
    const corrupt = sab > 0.5 && Math.random() < sab;
    this.phone && this.phone.setMessage(item.text, corrupt);
    this.audio && this.audio.cumbertChime && this.audio.cumbertChime();
    if (item.manifestAt) this.manifest(item.manifestAt.x, item.manifestAt.z);
  }

  // appear as a warm apparition at a spot, facing the player, then fade
  manifest(x, z, hold = 4.5) {
    this.group.position.set(x, 0, z);
    const p = this.camera.position;
    this.group.lookAt(p.x, 0, p.z);
    this.targetOpacity = 0.85;
    this.holdT = hold;
    this.group.visible = true;
    this.audio && this.audio.cumbertChime && this.audio.cumbertChime();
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
    this.light.intensity = this.opacity * 2.2;
    this.group.visible = this.opacity > 0.02;
    if (this.group.visible) {
      // gentle bob + always face the player
      this.group.position.y = Math.sin((ctx.time || 0) * 1.5) * 0.04;
      const p = this.camera.position; this.group.lookAt(p.x, this.group.position.y, p.z);
    }

    if (this.state.reading) return;   // his messages wait until the note is put down

    // tutorial pacing
    if (this._started && this._tut && this._tutStep < this._tut.length) {
      this._tutT -= dt;
      if (this._tutT <= 0) {
        const first = this._tutStep === 0;
        this.say(this._tut[this._tutStep], first ? { manifestAt: this._manifestSpot(ctx) } : {});
        this._tutStep++;
        this._tutT = 8.5;
      }
    }

    // contextual warnings (sparing)
    this._warnT -= dt;
    if (this._warnT <= 0 && ctx.enemies) {
      const near = ctx.enemies.enemies.find(e => e.alive && (e.type === 'cumshas' || e.type === 'entity') && e.distToPlayerXZ && e.distToPlayerXZ(ctx) < 9);
      if (near && this.state.entityNear > 0.4) {
        this.say('Cumshas has your scent. Light off. Find a place to hide, now.');
        this._warnT = 22;
      }
    }

    // drain the queue with a cooldown so messages do not stack
    this._cooldown -= dt;
    if (this._cooldown <= 0 && this._queue.length) {
      this._deliver(this._queue.shift());
      this._cooldown = 4.0;
    }
  }

  // a spot a few meters in front of the player to first appear (down the hall)
  _manifestSpot(ctx) {
    const c = this.camera; c.getWorldDirection(this._tmp); this._tmp.y = 0; this._tmp.normalize();
    return { x: c.position.x + this._tmp.x * 5, z: c.position.z + this._tmp.z * 5 };
  }
}
