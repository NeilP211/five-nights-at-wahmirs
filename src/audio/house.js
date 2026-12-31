// audio/house.js - the house as the player's ears know it: which room they
// stand in, how near the storm is, what is behind a wall, what the floor is
// made of. main.js calls wireSound(audio, world) once; audio.update() then runs
// house.update() a few times a second. Nothing here makes a sound itself.

import { TABLES } from '../world/dressing.js';
import { rugsOf, floorSound } from './floors.js';

const TICK = 0.2;               // seconds between looks around
const CLOCK = { x: -2.5, y: 1.5, z: 0.9 };    // the grandfather clock in the foyer
const ROUND_A_CORNER = 0.4;     // how muffled a sound is that comes through an open doorway but not straight

// How each room rings (the reverbs are in audio.js). Hard floors and bare walls
// ring, a long or high room carries, rugs and drapes and books swallow.
const ROOM_KIND = {
  foyer: 'hall', hall: 'hall', backhall: 'hall',
  dining: 'room', nursery: 'room',
  kitchen: 'tile', bath: 'tile',
  parlor: 'soft', master: 'soft', study: 'soft',
  stair: 'stone',
};

// how much of the storm gets into each room when no window is near
const SHELTER = { stair: 0.03, hall: 0.1, nursery: 0.12 };
const INDOORS = 0.16;
const PANE_REACH = 7;           // m: from here in a window is heard as a window

export function wireSound(audio, world) {
  const house = new House(audio, world);
  audio.house = house;
  audio.setOcclusionTest((x, z) => house.muffled(x, z));
  return house;
}

class House {
  constructor(audio, world) {
    this.audio = audio;
    this.world = world;
    this.rugs = rugsOf(TABLES);
    this.t = 0;
    this.tick = null;           // the grandfather clock's loop
    this._x = this._z = 0;      // the point muffled() is asking about
    // Furniture hides things from the eye, not from the ear, and a sound made on
    // a door or against a wall is not behind it. The gate is bars.
    this._opts = { ignore: (c) => c.h != null || (c.door && c.door.isGate)
      || (this._x >= c.minX - 0.05 && this._x <= c.maxX + 0.05 && this._z >= c.minZ - 0.05 && this._z <= c.maxZ + 0.05) };
  }

  surfaceAt(x, z) { return floorSound(this.world.roomAt(x, z), x, z, this.rugs); }

  _clear(ax, az, bx, bz) { return this.world.los(ax, az, bx, bz, this._opts); }

  // 0: nothing between the player and (x, z), 1: a wall or a shut door, in
  // between: it comes round the corner of an open doorway
  muffled(x, z) {
    const ear = this.audio.ear;
    this._x = x; this._z = z;
    if (this._clear(ear.x, ear.z, x, z)) return 0;
    for (const d of this.world.doors) {
      if (d.closed && !d.isGate) continue;
      const dx = d.isH ? d.c : d.fixed, dz = d.isH ? d.fixed : d.c;
      if (this._clear(ear.x, ear.z, dx, dz) && this._clear(dx, dz, x, z)) return ROUND_A_CORNER;
    }
    return 1;
  }

  update(dt) {
    if ((this.t -= dt) > 0) return;
    this.t = TICK;
    const { audio, world } = this, { x, z } = audio.ear, room = world.roomAt(x, z);
    if (room) audio.setRoom(ROOM_KIND[room]);
    if (!audio.ended && (!this.tick || !this.tick.playing())) this.tick = audio.loopAt('clockTick', CLOCK.x, CLOCK.y, CLOCK.z, { volume: 1 });

    // the storm: the nearest window, and how much of it reaches the ear
    let near = 0, pane = null;
    for (const w of world.windows) {
      const wx = w.x + w.normal[0] * 0.4, wz = w.z + w.normal[1] * 0.4;
      const d = Math.hypot(wx - x, wz - z);
      if (d > PANE_REACH) continue;
      const k = (1 - d / PANE_REACH) * (w.boarded ? 0.6 : w.drapes === 'drawn' ? 0.75 : 1) * (1 - 0.85 * this.muffled(wx, wz));
      if (k > near) { near = k; pane = w; }
    }
    const base = SHELTER[room] != null ? SHELTER[room] : INDOORS + 0.14;
    audio.setStorm(base, near, pane);
  }
}
