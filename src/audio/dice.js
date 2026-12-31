// audio/dice.js - the sound's own dice. How often the sound rolls depends on the
// real audio clock, so sharing Math.random with the creatures made two runs of
// the same seed drift apart within half a minute. Nothing in the game depends
// on these numbers: they only pick which recording plays and how it varies.

let seed = 0x9e3779b9;

export function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
