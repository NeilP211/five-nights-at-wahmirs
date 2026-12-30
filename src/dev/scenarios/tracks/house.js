// dev/scenarios/tracks/house.js - scenarios for the house track.
// See ../index.js for how to register one and ../harness.js for the helpers.

import { scenario } from '../index.js';

// ---------------------------------------------------------------- LIGHT track

// frames drawn since the call, so a change in what is lit has reached the renderer
async function drawn(g, n = 2) {
  const f = g.frame, t0 = performance.now();
  while (g.frame < f + n && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 16));
}

// the lights the renderer counts (a light under anything hidden does not), and
// the shader programs built so far
function lightCensus(g) {
  const n = { point: 0, spot: 0, other: 0 };
  const walk = (o) => {
    if (!o.visible) return;
    if (o.isPointLight) n.point++; else if (o.isSpotLight) n.spot++; else if (o.isLight) n.other++;
    for (const c of o.children) walk(c);
  };
  walk(g.scene);
  return `${n.point} point, ${n.spot} spot, ${n.other} other, ${g.renderer.info.programs.length} programs`;
}

// B65: the light count and the shader program count stay flat through 20
// flashlight toggles, a raised phone and a teleport tour of every room, so
// nothing recompiles (the freeze on the first flashlight-off, the hitches
// between rooms).
scenario('light-pool-flat', async (t) => {
  const g = t.start({ seed: 3, god: true });
  t.freezeNight();
  t.clearEnemies();
  // everything that changes the shaders on arrival: the environment map and,
  // when the asset loader exists, the models
  for (let t0 = performance.now(); !g.scene.environment && performance.now() - t0 < 20000;) await new Promise((r) => setTimeout(r, 50));
  const loading = await import('../../../loading.js').catch(() => null);
  const ready = loading && (loading.ready || (loading.loading && loading.loading.ready) || (loading.default && loading.default.ready));
  if (ready) await ready;
  t.step(2);
  g.postfx.warm();   // the game does this itself on a GPU; the software renderer of the test run waits to be asked
  await drawn(g, 3);

  const base = lightCensus(g);
  t.info('lights', base);
  const torch = g.player.flashlight;
  for (let i = 0; i < 20; i++) {
    g.state.battery = 100;
    g.player.toggleFlashlight();
    t.step(0.4);
    await drawn(g);
    t.expect(lightCensus(g), `lights and programs after flashlight toggle ${i + 1}`).toBe(base);
    t.expect(torch.visible, 'the flashlight is never hidden').toBe(true);
    if (g.state.flashlightOn) t.expect(torch.intensity, 'the flashlight, on').toBeGreaterThan(1);
    else t.expect(torch.intensity, 'the flashlight, off').toBeLessThan(0.01);
  }
  for (const name of Object.keys(g.world.rooms)) {
    const p = t.freeSpotIn(name);
    if (!t.expect(p, `a free spot in the ${name}`).toBeTruthy()) continue;
    t.place(p.x, p.z, 0);
    t.step(0.6);
    await drawn(g);
    t.expect(lightCensus(g), `lights and programs in the ${name}`).toBe(base);
    const s = g.world.lightStats();
    t.expect(s.assignedPoints, `pool lights handed out in the ${name}`).toBeGreaterThan(0);
  }
  g.phone.raise();
  t.step(1);
  await drawn(g);
  t.expect(lightCensus(g), 'lights and programs with the phone up').toBe(base);
  g.phone.lower();
  t.step(1);
});

// B46 and the battery: about three minutes a cell, a beam that sags and
// gutters under 20 percent, and a beam that drops to a low level while the
// phone is up and comes back when it is lowered.
scenario('flashlight-battery-and-phone', (t) => {
  const g = t.start({ seed: 4, god: true });
  t.freezeNight();
  t.clearEnemies();
  const torch = g.player.flashlight;
  const s = g.world.playerStart.pos;
  t.place(s.x, s.z, 0);
  g.state.flashlightOn = true;
  g.state.battery = 100;
  t.step(60);
  t.expect(g.state.battery, 'battery after a minute of light').toBeCloseTo(100 - 100 / 3, 1);
  const full = torch.intensity;
  t.expect(full, 'the beam on a good cell').toBeGreaterThan(10);

  g.phone.raise();
  t.step(1.5);
  t.expect(g.state.phoneUp, 'the phone is up').toBe(true);
  t.expect(torch.intensity, 'the beam with the phone up').toBeLessThan(full * 0.2);
  t.expect(torch.intensity, 'the beam with the phone up is not out').toBeGreaterThan(0);
  g.phone.lower();
  t.step(1.5);
  t.expect(torch.intensity, 'the beam with the phone down again').toBeGreaterThan(full * 0.9);

  // a dying cell: dimmer than a good one at every moment, and never steady
  g.state.battery = 12;
  t.step(0.5);
  let lo = Infinity, hi = 0;
  for (let i = 0; i < 180; i++) {
    g.state.battery = 12;
    t.step(1 / 60);
    lo = Math.min(lo, torch.intensity); hi = Math.max(hi, torch.intensity);
  }
  t.expect(hi, 'the brightest a dying beam gets').toBeLessThan(full * 0.85);
  t.expect(hi - lo, 'how much a dying beam flickers').toBeGreaterThan(full * 0.1);
  t.info('beam', { full: +full.toFixed(1), dyingLow: +lo.toFixed(1), dyingHigh: +hi.toFixed(1) });
});

// B69 and B70: the scene is drawn with 4x MSAA, and after a window resize (the
// fullscreen change) the bloom is still sized from device pixels, not CSS ones.
scenario('image-msaa-and-resize', async (t) => {
  const g = t.start({ seed: 5, god: true });
  t.freezeNight();
  const fx = g.postfx;
  // a software renderer (the headless test run) is given none; tools/perf.mjs prints the real GPU's
  t.expect(fx.sceneTarget.samples, 'MSAA samples on the scene target').toBe(fx.image.software ? 0 : 4);
  const check = (when) => {
    // device pixels times the scene scale (never below half: that would be CSS pixels at ratio 2)
    const device = window.innerWidth * g.renderer.getPixelRatio();
    t.expect(fx.sceneTarget.width / device, `scene target width over device pixels ${when}`).toBeGreaterThan(0.5);
    t.expect(fx.sceneTarget.width / device, `scene target width over device pixels ${when}`).toBeLessThan(1.01);
    t.expect(fx.bloom.renderTargetBright.width, `bloom width ${when}`).toBe(Math.round(fx.sceneTarget.width / 2));
    t.expect(fx.bloom.renderTargetBright.height, `bloom height ${when}`).toBe(Math.round(fx.sceneTarget.height / 2));
  };
  check('at load');
  window.dispatchEvent(new Event('resize'));
  await drawn(g);
  check('after a resize');
  t.info('targets', { scene: `${fx.sceneTarget.width}x${fx.sceneTarget.height}`, bloom: `${fx.bloom.renderTargetBright.width}x${fx.bloom.renderTargetBright.height}`, pixelRatio: g.renderer.getPixelRatio() });
});
