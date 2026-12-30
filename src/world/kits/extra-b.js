// world/kits/extra-b.js - extra dressing pieces for one group of rooms.
// Whatever this file exports is merged into KITS (world/dresskit.js), so a room
// table can place it with { kit: '<name>', ... } like any other kit piece.
//
// A piece is a function of its table item:
//   (item) => ({ slots, use, cast })
//     slots  { slotName: BufferGeometry } in meters, origin on the floor at the
//            piece's middle, +Z its front. The slot name picks the material
//            (the names and their materials are in dresskit.js).
//     use    optional { slotName: materialKey } to pick another material for a slot
//     cast   optional, true if it should cast a shadow
// Build geometry from three and the kits (softkit.js, fittings.js, archkit.js).
// Do not import ../dresskit.js here: it imports this file.

export default {
};
