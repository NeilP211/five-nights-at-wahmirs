// audio/floors.js - what a footstep lands on at (x, z): the floor finish of the
// room (world/finishes.js), or a rug from the room tables. Plain numbers, no
// three.js, so node tests can read it.

import { FINISH } from '../world/finishes.js';
import { DEG } from '../world/placement.js';

// floor finish -> step sound: 'wood', 'tile' or 'stone' ('carpet' is a rug)
export const SURFACE_OF = {
  floorEncaustic: 'tile', floorChecker: 'tile', floorTile: 'tile',
  floorBoards: 'wood', floorParquet: 'wood',
  concrete: 'stone', cellar: 'stone',
};

// every rug of the room tables as { x, z, cos, sin, w, l } (half sizes)
export function rugsOf(tables) {
  const rugs = [];
  for (const { items } of tables) {
    for (const it of items) {
      if (it.kit !== 'rug' || it.wall || it.on) continue;
      const a = (it.rot || 0) * DEG, { width = 2, length = 3 } = it.opts || {};
      rugs.push({ x: it.at[0], z: it.at[1], cos: Math.cos(a), sin: Math.sin(a), w: width / 2, l: length / 2 });
    }
  }
  return rugs;
}

export function floorSound(room, x, z, rugs) {
  for (const r of rugs) {
    const dx = x - r.x, dz = z - r.z;
    if (Math.abs(dx * r.cos - dz * r.sin) <= r.w && Math.abs(dx * r.sin + dz * r.cos) <= r.l) return 'carpet';
  }
  return (room && SURFACE_OF[FINISH[room].floor]) || 'wood';
}
