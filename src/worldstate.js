// worldstate.js - puts the house back the way a night-start snapshot says it
// was: which pickups are still lying there and which doors are unlocked. A
// retry, a continue and a new game all go through restoreWorld(), after
// applySnapshot() (core/nights2.js) has put the inventory back.

import { canTake } from './core/nights2.js';

// The id a pickup is remembered by. Keys use their item names (the snapshot
// rules in core/nights2.js rely on that); everything else is its item plus
// where it lies, unless the world gave it an id of its own.
export function pickupId(it) {
  if (it.item === 'studyKey' || it.item === 'cellarKey') return it.item;
  return it.id || `${it.item}@${it.pos.x.toFixed(1)},${it.pos.z.toFixed(1)}`;
}

// Call once, before anything is taken or opened: remembers every interactable
// and how each door starts.
export function indexWorld(world) {
  for (const it of world.interactables) {
    if (it.type !== 'pickup') continue;
    it.id = pickupId(it);
    it._glowBase = it.glow ? it.glow.intensity : 0;
  }
  world._all = world.interactables.slice();
  world._doorStart = world.doors.map((door) => ({ door, locked: door.locked, sealed: door.sealed }));
  world._studyLightBase = world.studyLight ? world.studyLight.base : null;
}

export function restoreWorld(world, state) {
  const taken = state.pickupsTaken, unlocked = state.doorsUnlocked;

  // pickups: back on their surfaces unless the snapshot says they were taken
  for (const it of world._all) {
    if (it.type !== 'pickup') continue;
    it.taken = taken.has(it.id);
    const there = !it.taken && canTake(it.item, state.night);   // a key is not in the room before its night
    if (it.object) it.object.visible = there;
    if (it.glow) it.glow.intensity = there ? it._glowBase : 0;
  }
  world.interactables = world._all.filter((it) => !(it.type === 'pickup' && it.taken));

  // doors: shut, and locked as the house starts, unless the snapshot unlocked them
  const idOf = new Map(world._all.filter((it) => it.door).map((it) => [it.door, it.id]));
  for (const { door, locked, sealed } of world._doorStart) {
    const id = idOf.get(door);
    if (unlocked.has(id)) { world.unlock(id); continue; }
    door.locked = locked; door.sealed = sealed;
    door.closed = true; door.target = 0; door.angle = 0;
    door.pivot.rotation.y = door.baseRot;
  }
  if (world.studyLight) {
    if (unlocked.has('study')) world.enterStudy();
    else world.studyLight.base = world._studyLightBase;
  }
}
