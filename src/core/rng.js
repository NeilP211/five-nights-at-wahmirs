// core/rng.js - a seeded random source (mulberry32), so tests and randomized
// item spots repeat exactly for the same seed. No three.js, no DOM.

export function makeRng(seed = 1) {
  let a = seed >>> 0;

  // 0 <= value < 1
  function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  const range = (min, max) => min + (max - min) * next();
  // whole number, both ends included: int(1, 20) is a d20
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const chance = (p) => next() < p;
  // a shuffled copy; the list passed in is left alone
  function shuffle(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  return { next, range, int, pick, shuffle, chance };
}
