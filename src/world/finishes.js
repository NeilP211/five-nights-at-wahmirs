// world/finishes.js - what every surface of the house is made of, as plain data
// (no three.js here, so node tests can read it). FINISH is the per-room scheme
// from rooms/<room>/finish.js; SURFACES are the recipes the shell turns into
// materials. All shell geometry has UVs in meters, so a recipe only needs the
// size of one repeat (tile) to sit true to scale on any wall.
//
// A room's finish: { wall, dado: { surface, top }, floor, ceiling, trim, rose:
// [x, z], beams: { spacing, along }, drapes: colour }. trim holds the kit's
// wallTrim options (baseboard, chairRail, pictureRail, crown, wainscot, slot)
// plus upper: { top } for a second tier of panelling; null leaves walls bare.

import foyer from './rooms/foyer/finish.js';
import hall from './rooms/hall/finish.js';
import dining from './rooms/dining/finish.js';
import kitchen from './rooms/kitchen/finish.js';
import master from './rooms/master/finish.js';
import parlor from './rooms/parlor/finish.js';
import bath from './rooms/bath/finish.js';
import study from './rooms/study/finish.js';
import backhall from './rooms/backhall/finish.js';
import nursery from './rooms/nursery/finish.js';
import stair from './rooms/stair/finish.js';

export const FINISH = { foyer, hall, dining, kitchen, master, parlor, bath, study, backhall, nursery, stair };

// scan: [folder, slug] under textures/. pattern: a generator in patterns.js with
// its options. flat: no texture. tile: meters per repeat.
export const SURFACES = {
  // walls
  paperOchre:   { pattern: 'damaskWallpaper', opts: { preset: 'ochre', decay: 0.75, seed: 11 }, tile: 1.24, color: 0x9c958a },
  paperGreen:   { pattern: 'damaskWallpaper', opts: { preset: 'green', decay: 0.6, seed: 23 }, tile: 1.24, color: 0xb9b4a8 },
  paperRed:     { pattern: 'damaskWallpaper', opts: { preset: 'red', decay: 0.6, seed: 37 }, tile: 1.24, color: 0xa69a92 },
  paperBlue:    { pattern: 'damaskWallpaper', opts: { preset: 'blue', decay: 0.85, seed: 41 }, tile: 1.24, color: 0x8d8f8e },
  paperNursery: { pattern: 'damaskWallpaper', opts: { preset: 'nursery', decay: 0.8, seed: 53 }, tile: 1.1, color: 0x8f8a80 },
  paintPeeling: { scan: ['wall', 'peeling_painted_wall'], tile: 1.8, color: 0x7f8c82, normalScale: 1.2 },
  tileWhite:    { pattern: 'subwayTile', opts: { decay: 0.55, seed: 19 }, tile: 0.88, color: 0xa9aca2, roughness: 0.9, env: 0.5 },
  brick:        { scan: ['brick', 'castle_brick_02_red'], tile: 1.5, color: 0x8a7f78, normalScale: 1.3 },
  // floors
  floorEncaustic: { pattern: 'encausticTile', opts: { decay: 0.6, seed: 43 }, tile: 1.28, color: 0x8f8a82, env: 0.4 },
  floorBoards:    { scan: ['floor', 'wood_floor_worn'], tile: 3.2, env: 0.3 },
  floorParquet:   { scan: ['floor', 'herringbone_parquet'], tile: 3.4, color: 0x7d6a58, env: 0.35 },
  floorChecker:   { scan: ['tile', 'floor_tiles_06'], tile: 3, color: 0x9a968c, env: 0.4 },
  floorTile:      { scan: ['tile', 'dirty_tiles'], tile: 2.4, env: 0.6 },
  concrete:       { scan: ['concrete', 'concrete_floor_worn_001'], tile: 3.2, normalScale: 1.1, env: 0.2 },
  cellar:         { scan: ['concrete', 'concrete_floor_worn_001'], tile: 2.4, color: 0x4e4b46, normalScale: 1.2, env: 0.1 },
  // ceilings
  ceilPlaster:  { scan: ['wall', 'white_rough_plaster'], tile: 2, color: 0x6f6c64, normalScale: 0.8, env: 0.15 },
  ceilCoffer:   { scan: ['wood', 'dark_paneled_wood'], tile: 2.1, env: 0.3 },
  // joinery and fittings (the slots of archkit.js and fittings.js)
  // The scan of the dark wood is polished (its roughness is 0.63), and roughness multiplies it. At 0.8 a door
  // facing the flashlight across a room threw the lamp straight back and turned from mahogany to pale pink.
  trimWood:  { scan: ['wood', 'dark_wood'], tile: 1.54, color: 0xa08874, roughness: 1.45, normalScale: 0.6, env: 0.3 },
  doorWood:  { scan: ['wood', 'dark_wood'], tile: 1.54, color: 0xb89c88, roughness: 1.45, normalScale: 0.55, env: 0.3 },
  paintWood: { flat: 0x524f46, roughness: 0.95 },
  plaster:   { scan: ['wall', 'painted_plaster_wall'], tile: 2.1, color: 0x858176, normalScale: 0.5, env: 0.15 },
  stone:     { scan: ['concrete', 'concrete_floor_worn_001'], tile: 1.6, color: 0x77726a, env: 0.2 },
  metal:     { flat: 0x9c7440, roughness: 0.42, metalness: 0.7, env: 0.6 },
  iron:      { scan: ['metal', 'rusty_metal_02'], tile: 0.8, color: 0x6a6662, metalness: 0.75, env: 0.5 },
  fabric:    { scan: ['fabric', 'velour_velvet'], tile: [0.57, 0.55], color: 0xffffff, noMap: true, roughness: 0.95, env: 0.1 },
  books:     { flat: 0x8a847b, roughness: 0.8 },
  // the wall core: brick wherever a wall faces the weather, and what casts the walls' shadows
  core:      { scan: ['brick', 'castle_brick_02_red'], tile: 1.5, color: 0x5a5450, normalScale: 1.2, env: 0.1 },
};
