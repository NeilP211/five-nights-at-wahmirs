// flashlight.js - the player's flashlight: the kit's spot on the camera with
// its own beam cookie and near field, the dust in it, the battery drain, the
// dying flicker, the dim while the phone is up, and the toggle. Owned by the Player.
//
// The light is never hidden: off is intensity zero, so the number of lights the
// shaders are built for never changes and toggling it never recompiles one.

import * as THREE from 'three';
import { Flashlight as Torch } from './world/lightrig.js';
import { patched } from './world/lightshader.js';
import { createDust } from './world/atmosphere.js';
import { image } from './gfx.js';

const BATTERY_DRAIN = 100 / 180;   // percent per second with the light on (3 minutes a cell)
const LOW = 20;                    // percent below which the beam dims and flickers
const PHONE_LEVEL = 0.1;           // how much of the beam is left while the phone is raised
const STRENGTH = 2200;             // candela on the axis, far away
const RANGE = 42;                  // meters: the far end of the hall is 26 away
// The beam's near field, in square meters (lightshader.js): it puts I / (d*d + NEAR)
// on a surface, eased off again within a few meters. That is close to even light
// from about 3 to 8 meters, half of it on a wall at arm's length (or the gun
// in the player's hand) and still a readable patch at the far end of the hall.
const NEAR = 200;

// The beam: a hot core, a broad even spill around it, a faint ring where the
// reflector ends, and past the rim a dim halo that dies away to nothing, all a
// little off round like a real lens. r is 1 at the rim, CONE at the cookie's edge.
const ANGLE = 0.72;                // half the whole cone, halo included
const RIM = 0.6;                   // half the bright part of it
const CONE = Math.tan(ANGLE) / Math.tan(RIM);
function beamCookie(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const { smoothstep } = THREE.MathUtils;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = CONE * ((2 * (i + 0.5)) / size - 1), y = CONE * ((2 * (j + 0.5)) / size - 1);
    const a = Math.atan2(y, x);
    const r = Math.hypot(x, y) + 0.01 * Math.sin(7 * a) + 0.007 * Math.cos(3 * a);
    const core = 0.7 * Math.exp(-5.2 * ((x - 0.03) ** 2 + (y + 0.02) ** 2));
    const spill = 0.32 * (1 - smoothstep(r, 0.4, 1));
    const ring = 0.05 * Math.exp(-(((r - 0.72) / 0.05) ** 2));
    const halo = 0.07 * (1 - smoothstep(r, 0.7, CONE * 0.98));
    const v = 255 * Math.min(1, (core + spill + ring) * (1 - smoothstep(r, 0.76, 1.02)) + halo);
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

    // without the shader edit the beam is a bare point source: keep it weak
    this.torch = new Torch(camera, { strength: patched.beam ? STRENGTH : 60, angle: ANGLE, range: RANGE });
    // player.flashlight is this THREE.SpotLight
    this.light = this.torch.light;
    if (patched.beam) this.light.decay = 2 + NEAR;
    this.light.shadow.radius = 1.6;
    this.light.penumbra = 0.15;
    this.light.map.dispose();
    this.light.map = beamCookie();
    this.target = this.light.target;
    this.baseIntensity = this.torch.strength;

    if (!image.software) {
      this.dust = createDust(this.light);   // the motes that hang in the beam
      camera.add(this.dust.points);
    }

    this.time = 0;
    this._last = new THREE.Vector3().copy(camera.position);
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

  // battery, the level of the beam, and the kit's sway and fade
  update(dt) {
    const st = this.state;
    this.time += dt;
    const t = this.time;

    const waiting = st.mode === 'card' || st.mode === 'reading';   // a note or a card is up, and the clock waits too
    if (st.flashlightOn && st.battery > 0 && !waiting) {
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

    this.torch.setOn(st.flashlightOn);
    this.torch.setLevel(level);
    this.torch.update(dt, t, { moving });
    // no shadow map is drawn for a light that is out
    this.light.shadow.autoUpdate = this.light.intensity > 0;
    if (this.dust) this.dust.update(t, this.light.intensity / this.baseIntensity);
  }
}
