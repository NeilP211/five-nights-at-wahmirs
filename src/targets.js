// targets.js - room names for the screen, and where an objective's target is.
// A target is written the way core/nights2.js writes them: a room name,
// 'note:<id>', 'pickup:<item>', 'door:<id>', 'gate', or null.

// one name per room, used by the HUD, the phone header and the copy
export const ROOM_NAMES = {
  foyer: 'Foyer',
  hall: 'Hall',
  dining: 'Dining room',
  kitchen: 'Kitchen',
  master: 'Master bedroom',
  parlor: 'Parlor',
  bath: 'Bathroom',
  study: 'Study',
  backhall: 'Back hall',
  nursery: 'Nursery',
  stair: 'Cellar stairs',
};

export function roomName(id) { return ROOM_NAMES[id] || ''; }

// Where the HUD should point for a target: { target: { x, z } or null, room }.
// A pickup that is already taken, or a name nothing matches, points nowhere.
export function resolveTarget(world, spec) {
  const none = { target: null, room: '' };
  if (!spec) return none;
  if (typeof spec === 'object') return { target: { x: spec.x, z: spec.z }, room: roomName(world.roomAt(spec.x, spec.z)) };
  const [kind, id] = String(spec).split(':');
  const find = (fn) => world.interactables.find(fn);
  let it = null, room = '';
  if (kind === 'note') it = find((i) => i.type === 'note' && i.noteId === id);
  else if (kind === 'pickup') it = find((i) => i.type === 'pickup' && i.item === id);
  else if (kind === 'door') { it = find((i) => i.type === 'door' && i.id === id); room = roomName(id) ? roomName(id) + ' door' : 'Door'; }
  else if (kind === 'gate') { it = find((i) => i.type === 'gate'); room = 'Cellar gate'; }
  else if (world.rooms[kind]) {
    // the cellar stairs are won on the way down, not in the middle of the landing
    const down = kind === 'stair' && world.triggers.find((t) => t.kind === 'descend');
    const c = down ? { x: (down.aabb.minX + down.aabb.maxX) / 2, z: (down.aabb.minZ + down.aabb.maxZ) / 2 } : world.roomCenter(kind);
    return { target: { x: c.x, z: c.z }, room: roomName(kind) };
  }
  if (!it) return none;
  return { target: { x: it.pos.x, z: it.pos.z }, room: room || roomName(world.roomAt(it.pos.x, it.pos.z)) };
}
