// flashlight.js - the player's flashlight: the spot light and its target on the
// camera, the battery drain, the flicker, and the toggle. Owned by the Player.

import * as THREE from 'three';

const BATTERY_DRAIN = 1.05;    // percent per second with flashlight on (~95s per cell)

export class Flashlight {
  constructor(camera, deps = {}) {
    this.state = deps.state;
    this.audio = deps.audio;

    // parented to the camera
    this.light = new THREE.SpotLight(0xf3ead2, 62, 26, Math.PI * 0.20, 0.62, 1.4);
    this.light.position.set(0.18, -0.12, 0.1);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(512, 512);   // small map: in heavy fog the quality loss is invisible, quarters shadow fill cost
    this.light.shadow.camera.near = 0.2;
    this.light.shadow.camera.far = 20;
    this.light.shadow.bias = -0.0004;
    this.target = new THREE.Object3D();
    this.target.position.set(0.05, -0.05, -1);
    camera.add(this.light);
    camera.add(this.target);
    this.light.target = this.target;
    this.baseIntensity = 62;
  }

  toggle() {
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

  // battery + flicker
  update(dt) {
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
      this.light.visible = true;
      this.light.intensity = this.baseIntensity * flick * low;
    } else {
      this.light.visible = false;
    }
  }
}
