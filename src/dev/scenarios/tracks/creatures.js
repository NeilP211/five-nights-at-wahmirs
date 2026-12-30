// dev/scenarios/tracks/creatures.js - scenarios for the creatures track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

// the example: start the game, let 20 simulated seconds pass, expect a clean run
scenario('boot-idle', (t) => {
  const g = t.start({ seed: 1 });
  t.step(20);
  t.expect(g.sim.time, 'game time after 20 simulated seconds').toBeCloseTo(20, 0.01);
  t.expect(t.errors.length, 'console errors').toBe(0);
  t.info('night', g.state.night);
  t.info('creatures', g.enemies.enemies.length);
});
