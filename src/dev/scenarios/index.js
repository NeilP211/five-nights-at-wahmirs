// dev/scenarios/index.js - the scenario registry and its runner. main.js loads
// this only with ?dev=1&scenario=<name>; tools/scenarios.mjs (npm run scenarios)
// opens one fresh page per scenario and reads the verdict from
// window.__scenario = { done, name, ok, failures: [], info: {} }.
//
// Each work track registers its scenarios in its own file under tracks/:
//
//   import { scenario } from '../index.js';
//   scenario('my-repro', (t) => { t.start({ seed: 1 }); t.step(5); t.expect(...).toBe(...); });
//
// The function gets the harness (harness.js) and may be async. A scenario fails
// on any recorded failure, a thrown error, a console error or an unhandled
// rejection.

import * as harness from './harness.js';

const registry = new Map();

export function scenario(name, fn) {
  if (registry.has(name)) throw new Error(`scenario "${name}" is registered twice`);
  registry.set(name, fn);
}

// one file per work track. They load on demand (not as static imports) because
// each one imports scenario() from this file.
const TRACKS = [
  ['creatures', () => import('./tracks/creatures.js')],
  ['cast', () => import('./tracks/cast.js')],
  ['screens', () => import('./tracks/screens.js')],
  ['house', () => import('./tracks/house.js')],
  ['nights', () => import('./tracks/nights.js')],
  ['rigs', () => import('./tracks/rigs.js')],
  ['rooms-a', () => import('./tracks/rooms-a.js')],
  ['rooms-b', () => import('./tracks/rooms-b.js')],
  ['rooms-c', () => import('./tracks/rooms-c.js')],
  ['picture', () => import('./tracks/picture.js')],
  ['catch', () => import('./tracks/catch.js')],
  ['hide', () => import('./tracks/hide.js')],
  ['hands', () => import('./tracks/hands.js')],
  ['sound', () => import('./tracks/sound.js')],
  ['tune', () => import('./tracks/tune.js')],
  ['bash-careful', () => import('./tracks/bash-careful.js')],
  ['bash-reckless', () => import('./tracks/bash-reckless.js')],
  ['bash-hider', () => import('./tracks/bash-hider.js')],
  ['bash-shooter', () => import('./tracks/bash-shooter.js')],
  ['bash-visual', () => import('./tracks/bash-visual.js')],
  ['fix-a', () => import('./tracks/fix-a.js')],
  ['fix-b', () => import('./tracks/fix-b.js')],
  ['fix-c', () => import('./tracks/fix-c.js')],
  ['replay', () => import('./tracks/replay.js')],
  ['collect', () => import('./tracks/collect.js')],
  ['polish', () => import('./tracks/polish.js')],
  ['bash2-careful', () => import('./tracks/bash2-careful.js')],
  ['bash2-regress', () => import('./tracks/bash2-regress.js')],
  ['bash2-visual', () => import('./tracks/bash2-visual.js')],
];

export const LIST = '__list';   // the reserved name that lists scenarios instead of running one

export async function run(name) {
  const { result, errors, fail } = harness;
  result.name = name;
  window.__scenario = result;
  harness.watchErrors();

  for (const [track, load] of TRACKS) {
    try { await load(); } catch (e) { fail(`track ${track} did not load: ${(e && e.message) || e}`); }
  }

  if (name === LIST) {
    result.names = [...registry.keys()];
  } else if (!registry.has(name)) {
    fail(`no scenario named "${name}"`);
  } else {
    try {
      await registry.get(name)(harness);
    } catch (e) {
      fail('threw: ' + ((e && e.stack) || e));
    }
    // let two frames draw, so an error in rendering the end state is caught too
    // (the software renderer can need many seconds for the first one: it compiles every shader in view)
    const g = harness.game(), f = g.frame, t0 = performance.now();
    while (g.frame < f + 2 && performance.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 20));
    if (g.frame < f + 2) fail('the frame loop stopped');
  }

  for (const e of errors) fail('console error: ' + e);
  result.ok = result.failures.length === 0;
  result.done = true;
  document.title = result.ok ? 'SCENARIO PASS' : 'SCENARIO FAIL';
}
