// core/ai.js - how dangerous each creature is, by night and hour, and what that
// level means in numbers the creature code reads. No three.js, no DOM.

export const MAX_LEVEL = 20;

// Level at 12 AM. 0 means the creature is absent tonight.
export const AI_LEVELS = {
  1: { peal: 2,  sickle: 0, jeyan: 0,  cumshas: 0 },
  2: { peal: 5,  sickle: 3, jeyan: 0,  cumshas: 0 },
  3: { peal: 6,  sickle: 5, jeyan: 4,  cumshas: 0 },
  4: { peal: 8,  sickle: 7, jeyan: 7,  cumshas: 3 },
  5: { peal: 10, sickle: 9, jeyan: 10, cumshas: 10 },
};

export const BUMP_HOURS = [2, 3, 4];          // +1 for every active creature
export const WAKE_HOUR = { 4: { cumshas: 1 } };   // asleep (level 0) before this
export const FRENZY = { night: 5, hour: 5 };  // the gate unlocks, all go to the cap

// The creature's level right now. hour is the clock's 0 to 6.
export function levelAt(n, creature, hour = 0) {
  const base = AI_LEVELS[n]?.[creature] || 0;
  if (!base || hour < (WAKE_HOUR[n]?.[creature] || 0)) return 0;
  if (n === FRENZY.night && hour >= FRENZY.hour) return MAX_LEVEL;
  return Math.min(MAX_LEVEL, base + BUMP_HOURS.filter((h) => hour >= h).length);
}

// Each parameter as [level 1, level 20], straight line between. Speeds are m/s;
// the player walks at 2.7, sprints at 4.7 and crouches at 1.45.
export const PARAMS = {
  // Drifts straight at the player through walls; a ward throws it out.
  peal: {
    driftSpeed: [0.9, 2.0],     // always slower than a walk
    awaySecs: [26, 10],         // gone after a ward (the ward bar refills in 5 s)
    strikeSecs: [2.4, 1.2],     // in reach before it hits: time to raise and ward
  },
  // Lives in the phone and never touches the player.
  sickle: {
    gapSecs: [45, 14],          // from a reboot (or 12 AM) to the next burst
    rampPerSec: [0.2, 0.5],     // how fast phoneSabotage climbs in a burst
  },
  // Charges in a straight line. Its aim must lock when the windup starts (the
  // stomp) and not follow the player after that: the sidestep depends on it.
  jeyan: {
    walkSpeed: [1.2, 2.2],
    windupSecs: [1.3, 0.75],    // stomp to charge, never under 0.7
    chargeSpeed: [6.5, 8.5],
    restSecs: [5, 2.5],         // after a charge, before it can wind up again
  },
  // Hunts by sight and sound.
  cumshas: {
    patrolSpeed: [1.5, 2.3],
    huntSpeed: [2.5, 4.2],      // about a walk on the night it wakes, never quite a sprint
    sightRange: [11, 18],       // meters
    sightConeDeg: [80, 120],    // the full cone, not the half angle
    confirmSecs: [1.2, 0.6],    // in the cone before it commits to a hunt
    searchSecs: [8, 18],        // looks around the last known spot
  },
};

// The numbers for a creature at a level, or null when it is absent or asleep.
export function paramsFor(creature, level) {
  const table = PARAMS[creature];
  if (!table || !(level > 0)) return null;
  const t = (Math.min(MAX_LEVEL, Math.max(1, level)) - 1) / (MAX_LEVEL - 1);
  const out = {};
  for (const [key, [low, high]] of Object.entries(table)) out[key] = low * (1 - t) + high * t;
  return out;
}

// While Cumshas patrols it rolls a d20 every ROAM_ROLL_SECS. At or under its
// level, it walks to a room next to the player's (never the player's own room).
export const ROAM_ROLL_SECS = 15;
export function roamsToPlayer(level, d20) {
  return d20 <= level;
}

// Nobody sits out a night in one hiding place. After LONG_HIDE seconds in it one of
// those who walk may come and stand about in that room, and from FOUND_HIDE on, once a
// night, this likely at every roll, one of them looks inside. told: the player is
// warned of it in words, on the nights that teach it.
export const LONG_HIDE = 75, FOUND_HIDE = 95;
export const LOOKS_INSIDE = { 2: { odds: 0.3, told: true }, 3: { odds: 0.3, told: true }, 5: { odds: 0.1, told: false } };

// The lesser haunts of a night. `after` waits for a moment of the night: 'errand'
// is tonight's errand done, 'key' the key it is about, a number that hour, and a
// list all of them. `room` fixes where they stand; without it they get any room out of
// the player's way. `power` scales their blows: Night 1 is for learning, so nobody
// but Peal comes before the player has read the note beside the pistol ('errand').
const HAUNTS = {
  1: [
    { type: 'shambler', count: 1, after: 'errand', power: 0.6 },
    { type: 'shambler', count: 1, after: ['errand', 3], power: 0.6 },
  ],
  2: [
    { type: 'stalker', count: 1 },
    { type: 'shambler', count: 2, after: 'key', room: 'kitchen' },
  ],
  3: [
    { type: 'shambler', count: 1 },
    { type: 'screamer', count: 1, room: 'parlor' },   // in the wardrobe
    { type: 'shambler', count: 1, after: 'key' },
  ],
};

export function hauntsFor(n) {
  return (HAUNTS[n] || []).map((h) => ({ ...h }));
}
