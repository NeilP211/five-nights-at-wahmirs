// core/nights.js - tonight's rules for the callers that only know the night and
// what the player carries (player.js at a pickup and at the gate, main.js on the
// stairs). The nights themselves are in core/nights2.js and night.js runs them.

import { KEY_NIGHT, FINAL_NIGHT, canTake } from './nights2.js';

export { KEY_NIGHT, canTake };

// The gate gives at 5 AM of the final night. night.js holds it until then, so
// nobody else has to know the time.
let held = false;
export function holdGate(on) { held = !!on; }

// Does the cellar gate open for this player right now?
export function gateOpens(night, items) {
  return canDescend(night) && !!items?.cellarKey;
}

// Does a walk down the cellar stairs end the game right now?
export function canDescend(night) {
  return night >= FINAL_NIGHT && !held;
}
