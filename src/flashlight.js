// flashlight.js - the player's flashlight: the kit's cookie spot on the camera,
// the battery drain, the dying flicker, the dim while the phone is up, and the
// toggle. Owned by the Player.
//
// The light is never hidden: off is intensity zero, so the number of lights the
// shaders are built for never changes and toggling it never recompiles one.

import * as THREE from 'three';
import { Flashlight as Torch } from './world/lightrig.js';

const BATTERY_DRAIN = 100 / 180;   // percent per second with the light on (3 minutes a cell)
const LOW = 20;                    // percent below which the beam dims and flickers
const PHONE_LEVEL = 0.1;           // how much of the beam is left while the phone is raised
const STRENGTH = 170;              // candela on the axis, in the open
const EASE = 6.2;                  // meters: nearer than this the beam eases off, so a close wall does not blow out
const KIT_EASE = 3.6;              // the distance the kit's own easing is built around
const REACH = 7;                   // meters ahead the wall probe looks
const CEILING = 3.3;

// the world the beam probes for the wall ahead; world/lights.js sets it
let probeWorld = null;
export function setFlashlightWorld(world) { probeWorld = world; }

// The beam: a hot core, a broad even spill around it, a faint ring where the
// reflector ends and a soft rim, all a little off round like a real lens.
function beamCookie(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const { smoothstep } = THREE.MathUtils;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (2 * (i + 0.5)) / size - 1, y = (2 * (j + 0.5)) / size - 1;
    const a = Math.atan2(y, x);
    const r = Math.hypot(x, y) + 0.01 * Math.sin(7 * a) + 0.007 * Math.cos(3 * a);
    const core = 0.74 * Math.exp(-4.6 * ((x - 0.03) ** 2 + (y + 0.02) ** 2));
    const spill = 0.24 * (1 - smoothstep(r, 0.4, 0.95));
    const ring = 0.05 * Math.exp(-(((r - 0.72) / 0.05) ** 2));
    const v = 255 * Math.min(1, (core + spill + ring) * (1 - smoothstep(r, 0.88, 1)));
    const o = 4 * (i + j * size);
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;   // sampled like every other spot cookie
  texture.generateMipmaps = false;
  return texture;
}

export class Flashlight {
  constructor(camera, deps = {}) {
    this.state = deps.state;
    this.audio = deps.audio;
    this.camera = camera;

    this.torch = new Torch(camera, { strength: STRENGTH, angle: 0.6, range: 28 });
    // player.flashlight is this THREE.SpotLight
    this.light = this.torch.light;
    this.light.shadow.radius = 1.6;
    this.light.penumbra = 0.25;
    this.light.map.dispose();
    this.light.map = beamCookie();
    this.target = this.light.target;
    this.baseIntensity = this.torch.strength;

    this.time = 0;
    this._last = new THREE.Vector3().copy(camera.position);
    this._dir = new THREE.Vector3();
    this._ahead = REACH;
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

  // meters from the eye to what the middle of the beam lands on: a wall or a
  // closed door (the world's colliders), the floor or the ceiling
  _distanceAhead() {
    const cam = this.camera, d = this._dir;
    cam.getWorldDirection(d);
    let dist = REACH;
    if (d.y < -0.01) dist = Math.min(dist, cam.position.y / -d.y);
    else if (d.y > 0.01) dist = Math.min(dist, (CEILING - cam.position.y) / d.y);
    const flat = Math.hypot(d.x, d.z);
    if (probeWorld && flat > 0.05) {
      const x = cam.position.x, z = cam.position.z;
      const t = probeWorld.firstHit(x, z, x + (d.x / flat) * REACH, z + (d.z / flat) * REACH);
      if (t < 1) dist = Math.min(dist, (t * REACH) / flat);
    }
    return dist;
  }

  // battery, the level of the beam, and the kit's sway and easing
  update(dt) {
    const st = this.state;
    this.time += dt;
    const t = this.time;

    if (st.flashlightOn && st.battery > 0) {
      st.battery = Math.max(0, st.battery - dt * BATTERY_DRAIN);
      if (st.battery <= 0) st.flashlightOn = false;   // a spare is swapped in by hand with F
    }

    // a healthy cell holds steady; a dying one sags, gutters and drops out
    let level = 1;
    if (st.battery < LOW) {
      const left = st.battery / LOW;
      const gutter = 0.5 + 0.5 * Math.sin(t * 31) * Math.sin(t * 12.7 + 1.3);
      const drop = Math.sin(t * 2.3) + Math.sin(t * 5.9 + 0.7) > 1.25 + left * 0.6 ? 0.12 : 1;
      level = (0.3 + 0.7 * left) * (0.72 + 0.28 * gutter) * drop;
    }
    if (st.phoneUp) level *= PHONE_LEVEL;   // no glare across the phone screen

    const cam = this.camera;
    const moving = dt > 0 && this._last.distanceTo(cam.position) / dt > 0.6;
    this._last.copy(cam.position);
    this._ahead += (this._distanceAhead() - this._ahead) * Math.min(1, dt * 10);

    this.torch.setOn(st.flashlightOn);
    this.torch.setLevel(level);
    this.torch.update(dt, t, { moving, distanceAhead: this._ahead * (KIT_EASE / EASE) });
    // no shadow map is drawn for a light that is out
    this.light.shadow.autoUpdate = this.light.intensity > 0;
  }
}
