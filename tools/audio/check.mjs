// tools/audio/check.mjs - behaviour checks for the audio engine in the real
// game page, in headless, muted Chromium. Exits non-zero if one fails.
//
//   NODE_PATH=<folder with playwright> node tools/audio/check.mjs
//
// It covers what the level table cannot: the samples load, a blocked or
// corrupt file falls back to the synth, the ambient duck comes back, the
// listener's up vector follows the camera, Cumbert's chime and Sickle's
// screech fire once, Jeyan's synth roar ends without a click, and the end
// screen stops every loop. Its last part renders a few moments of a night
// offline (harness.html, the mix_ specs) and holds the mix to its rules:
// nothing clips, the limiter rests, the bed sits under the creatures, the storm
// never covers a warning, a wall sounds like a wall, a tiled room rings.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const watchdog = setTimeout(() => {
  console.error('check: FAIL (timed out)');
  server.kill();
  Promise.resolve(browser && browser.close()).finally(() => process.exit(1));
}, 1800000);   // a few minutes on a quiet machine, many on a busy one

// runs in the page: call every public method once, return what threw
const exercise = () => {
  const a = window.__ashgrove.audio;
  const names = [];
  const run = (name, fn) => { try { fn(); } catch (e) { names.push(name + ': ' + e.message); } };
  run('footstep', () => { a.footstep('wood', 0.8); a.footstep('concrete', 0.8); a.footstep('wood', 0.4); a.footstep('water', 1); });
  run('door', () => { a.door(true); a.door(false); a.door(true, 'gate'); a.door(true, 'locked'); });
  run('doorAt', () => { for (const k of ['open', 'close', 'creak', 'slam', 'locked', 'gate', 'unlock', 'crash']) a.doorAt(3, 3, k); });
  run('pickup', () => { a.pickup(); a.pickup('key'); a.pickup('paper'); a.note(); });
  run('weapons', () => { a.gunshot(); a.shotgunBlast(); a.melee(); a.meleeHit(); a.reload(); a.reload('shotgun', 1.5); a.dryFire(); a.click(); });
  run('phone', () => { a.phoneRaise(); a.phoneLower(); a.phonePing(); a.wardPulse(); a.phoneReboot(); a.phoneRebootDone(); });
  run('cast', () => { a.pealChime(2, 1.4, 2, 0.5); a.jeyanStep(2, 2, 1); a.jeyanRoar(2, 2); a.shriek(4, 4, 0.5); a.shriek(4, 4, 0.7); a.shriek(4, 4, 0.85); });
  run('new', () => { a.spotted(2, 2); a.lostYou(2, 2); a.catchSting('jeyan'); a.clockStrike(2); a.clockStrike(1, 0, 3); a.dawn(); a.ambientPunctuation(5, 5); a.thunder(0.5); a.thunder(2.5); a.lostYou(2, 2, 'shambler'); for (const f of ['tile', 'carpet', 'stone']) a.footstep(f, 0.8); a.sickleGlitch(); a.setStatic(0.5); a.setStatic(0); });
  run('stingers', () => { for (const n of ['jump', 'screamer', 'reveal', 'sting', 'drone']) a.stinger(n); a.heartSpike(); });
  run('mix', () => { a.setBusVolume('ui', 0.5); a.setBusVolume('ui', 1); a.muffle(1); a.muffle(0); for (const k of ['soft', 'hall', 'tile', 'stone', 'room']) a.setRoom(k); a.setStorm(0.3, 0.8, { x: 1, z: 1, sill: 1, height: 1 }); a.setStorm(0.1, 0, null); a.setOutput('speakers'); a.setOutput('headphones'); a.setOcclusionTest(() => true); a.setOcclusionTest(null); });
  run('positional', () => {
    for (const n of ['entityBreath', 'entityDrag', 'shamblerGroan', 'whisper', 'jeyanGrowl', 'clockTick', 'scuttle']) { const h = a.loopAt(n, 3, 1.5, 3, { volume: 0.5 }); h.setPosition(4, 1.5, 4); h.setVolume(0.3); h.stop(); }
    for (const n of ['screamerShriek', 'wetStep', 'scuttle', 'cumshasStep', 'shamblerHit', 'shamblerDeath', 'bodyFall']) a.playAt(n, 3, 1, 3, { volume: 0.5 });
  });
  return names;
};

// open the game, start it without pointer lock, wait for the samples to settle
async function game(routes) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  if (routes) await routes(page);
  await page.goto(`http://127.0.0.1:${port}/?dev=1`, { timeout: 120000 });
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 2, null, { timeout: 120000 });
  await page.evaluate(async () => { const g = window.__ashgrove; g.startDev(); g.player.godMode = true; await g.audio.whenLoaded(); });
  return { page, errors };
}

try {
  for (let i = 0; i < 50; i++) {
    const up = await new Promise((res) => {
      const c = connect(port, '127.0.0.1', () => { c.end(); res(true); });
      c.on('error', () => res(false));
    });
    if (up) break;
    await sleep(100);
  }
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

  // ---- 1. the normal game: everything loads, the engine behaves
  {
    const { page, errors } = await game();
    const st = await page.evaluate(() => window.__ashgrove.audio.sampleStatus());
    const synth = Object.keys(st.sounds).filter((k) => st.sounds[k] !== 'sample');
    check('every sample file loads and decodes', st.done && st.failed.length === 0 && synth.length === 0, `${st.loaded} files, ${Object.keys(st.sounds).length} sounds`);

    const beds = await page.evaluate(async () => {
      const a = window.__ashgrove.audio;
      await new Promise((r) => setTimeout(r, 500));
      return { roomTone: !!a._beds.roomTone, wind: !!a._beds.wind };
    });
    check('the recorded room tone and wind are playing', beds.roomTone && beds.wind);

    const calls = await page.evaluate(exercise);
    check('every public method runs without throwing', calls.length === 0, calls.join('; '));

    // B18: the duck is a request that lapses
    const duck = await page.evaluate(async () => {
      const a = window.__ashgrove.audio;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      a.releaseDuck(0.05); await wait(800);
      const open = a.ambientGain.gain.value;
      for (let i = 0; i < 20; i++) { a.duckAmbient(0.05, 0.2); await wait(50); }
      const ducked = a.ambientGain.gain.value;
      await wait(7000);
      return { open, ducked, after: a.ambientGain.gain.value };
    });
    check('the ambient duck restores after the creature leaves', duck.ducked < 0.15 && duck.after > 0.45 * 0.95, `open ${duck.open.toFixed(2)}, ducked ${duck.ducked.toFixed(2)}, 7 s later ${duck.after.toFixed(2)}`);

    // B88: listener up follows the camera
    const up = await page.evaluate(async () => {
      const g = window.__ashgrove, L = g.audio.ctx.listener;
      g.tp(0, 6, 0.4, -Math.PI / 2 + 0.001);          // looking straight down
      await new Promise((r) => setTimeout(r, 500));
      const f = [L.forwardX.value, L.forwardY.value, L.forwardZ.value], u = [L.upX.value, L.upY.value, L.upZ.value];
      g.tp(0, 6, 0, 0);
      return { dot: f[0] * u[0] + f[1] * u[1] + f[2] * u[2], fy: f[1], uy: u[1] };
    });
    check('the listener up vector stays square to the view looking straight down', Math.abs(up.dot) < 0.02 && up.fy < -0.99 && Math.abs(up.uy) < 0.05, `forward.y ${up.fy.toFixed(3)}, up.y ${up.uy.toFixed(3)}, dot ${up.dot.toFixed(4)}`);

    // B90 and the doubled screech: once per message
    const once = await page.evaluate(async () => {
      const a = window.__ashgrove.audio;
      a._last.cumbert = a._last.sickle = -10;      // the running night may have just used either
      const c0 = a.stats.sample.cumbertChime || 0, s0 = a.stats.sample.sickleScreech || 0;
      a.cumbertChime(); a.cumbertChime(); a.sickleScreech(); a.sickleScreech();
      return { chime: (a.stats.sample.cumbertChime || 0) - c0, screech: (a.stats.sample.sickleScreech || 0) - s0 };
    });
    check('two chime calls for one message play one chime, two screech calls one screech', once.chime === 1 && once.screech === 1, `chime ${once.chime}, screech ${once.screech}`);

    // the end screen: loops stop, body settles, the bed fades
    const end = await page.evaluate(async () => {
      const a = window.__ashgrove.audio;
      a.releaseDuck(0.05);
      const hs = [a.loopAt('entityBreath', 3, 1.6, 3), a.loopAt('entityDrag', 3, 0.2, 3), a.loopAt('shamblerGroan', 5, 1.3, 5), a.loopAt('jeyanGrowl', 6, 1.7, 6)];
      a.setHeartbeat(1); a.setBreathing(1);
      const before = a._loops.size;
      a.endScreen();
      const after = a._loops.size;            // read at once: the running night may start new voices
      for (const h of hs) { h.setVolume(1); h.setPosition(1, 1, 1); }     // a stopped handle stays stopped
      const heart = a._heart.intensity, breath = a._breath.intensity;
      await new Promise((r) => setTimeout(r, 3500));
      const out = { before, after, heart, breath, bed: a.ambientGain.gain.value };
      a.startAmbient();
      await new Promise((r) => setTimeout(r, 4000));
      out.back = a.ambientGain.gain.value;
      return out;
    });
    check('endScreen stops every creature loop, settles the body and fades the bed', end.before >= 4 && end.after === 0 && end.heart === 0 && end.breath === 0 && end.bed < 0.01, `${end.before} loops -> ${end.after}, bed ${end.bed.toFixed(3)}`);
    check('startAmbient brings the bed back after an end screen', end.back > 0.45, `bed ${end.back.toFixed(2)}`);
    check('no console errors in the normal game', errors.length === 0, errors.slice(0, 3).join(' | '));
    await page.close();
  }

  // ---- 2. one file blocked, one corrupt: those sounds fall back to the synth
  {
    const { page, errors } = await game(async (page) => {
      await page.route('**/assets/audio/shotgun_blast.mp3', (r) => r.abort());
      await page.route('**/assets/audio/door_slam.mp3', (r) => r.fulfill({ status: 200, contentType: 'audio/mpeg', body: Buffer.from('this is not an mp3 file at all') }));
      await page.route('**/assets/audio/step_wood_2.mp3', (r) => r.fulfill({ status: 404, body: '' }));
    });
    const r = await page.evaluate(() => {
      const a = window.__ashgrove.audio;
      const st = a.sampleStatus();
      const s0 = Object.assign({}, a.stats.synth), p0 = Object.assign({}, a.stats.sample);
      a.shotgunBlast(); a.door(false, 'slam'); a.gunshot(); for (let i = 0; i < 6; i++) a.footstep('wood', 0.8);
      const d = (o, o0, k) => (o[k] || 0) - (o0[k] || 0);
      return {
        failed: st.failed.sort(), shotgun: st.sounds.shotgunBlast, slam: st.sounds.doorSlam, steps: st.sounds.stepWood, pistol: st.sounds.pistolShot,
        shotgunSynth: d(a.stats.synth, s0, 'shotgunBlast'), slamSynth: d(a.stats.synth, s0, 'doorSlam'),
        pistolSample: d(a.stats.sample, p0, 'pistolShot'), stepSample: d(a.stats.sample, p0, 'stepWood'),
      };
    });
    check('a blocked file is reported and its sound plays on the synth', r.shotgun === 'synth' && r.shotgunSynth === 1, `failed: ${r.failed.join(', ')}`);
    check('a file that does not decode falls back the same way', r.slam === 'synth' && r.slamSynth === 1);
    check('a sound that lost one of five variations keeps playing its recordings', r.steps === 'partial' && r.stepSample === 6);
    check('every other sound still plays its recording', r.pistol === 'sample' && r.pistolSample === 1);
    check('no console errors with files missing', errors.length === 0, errors.slice(0, 3).join(' | '));
    await page.close();
  }

  // ---- 3. no files at all: the whole game on the synthesizer
  {
    const { page, errors } = await game(async (page) => {
      await page.route('**/assets/audio/index.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"files":{}}' }));
    });
    const calls = await page.evaluate(exercise);
    const st = await page.evaluate(() => { const a = window.__ashgrove.audio; return { loaded: a.sampleStatus().loaded, synth: Object.keys(a.stats.synth).length, sample: Object.keys(a.stats.sample).length }; });
    check('with no files every public method runs on the synth without throwing', calls.length === 0 && st.loaded === 0 && st.sample === 0 && st.synth > 40, calls.join('; ') || `${st.synth} sounds synthesized`);
    check('no console errors on the synth alone', errors.length === 0, errors.slice(0, 3).join(' | '));
    await page.close();
  }

  // An offline render now and then stalls for good in Chrome when the machine
  // is busy, so each one has a page of its own and is asked for again, with more
  // patience each time.
  const inHarness = async (fn, arg) => {
    for (const patience of [25, 50, 90, 90, 90]) {
      const page = await browser.newPage();
      const job = page.goto(`http://127.0.0.1:${port}/tools/audio/harness.html`, { timeout: 120000 })
        .then(() => page.waitForFunction(() => document.title === 'ready', null, { timeout: 120000 }))
        .then(() => page.evaluate(fn, arg)).catch(() => null);   // the page was closed on it, or never loaded: try again
      const r = await Promise.race([job, sleep(patience * 1000)]);
      await page.close();
      if (r) return r;
    }
    throw new Error(`${arg || 'the harness'} did not render in five tries`);
  };

  // ---- 4. B89: Jeyan's synth roar goes through its envelope and ends clean
  {
    const r = await inHarness(async () => {
      const m = await window.__measure.run('synth_jeyan_roar_3m');
      const bin = atob(m.wav), n = (bin.length - 44) / 8;
      const dv = new DataView(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer);
      const x = new Float32Array(n);
      for (let i = 0; i < n; i++) x[i] = dv.getFloat32(44 + i * 8, true);
      // biggest sample-to-sample jump around the note's end (the old code cut dead at 1.1 s)
      let peak = 0, jump = 0, last = 0;
      for (let i = 0; i < n; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
      for (let i = Math.floor(1.0 * 48000); i < Math.floor(1.6 * 48000); i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
      for (let i = Math.floor(1.45 * 48000); i < Math.floor(1.5 * 48000); i++) last = Math.max(last, Math.abs(x[i]));
      return { peak, jump, last };
    });
    check("Jeyan's synth roar ends in a release, not a cut", r.jump < r.peak * 0.08 && r.peak > 0.02, `peak ${r.peak.toFixed(3)}, largest step near the end ${r.jump.toFixed(4)}`);
  }

  // ---- 5. the mix, in dB: levels are A-weighted after a laptop-speaker high-pass
  {
    const m = {};
    for (const name of await inHarness(() => window.__measure.names.filter((n) => n.startsWith('mix_')))) {
      const r = m[name.slice(4)] = await inHarness((n) => window.__measure.levels(n), name);
      console.log(`      ${name.padEnd(24)} peak ${r.peak.toFixed(3)}  loudest ${r.loudest.toFixed(1)}  median ${r.median.toFixed(1)}  limiter ${r.limited.toFixed(1)} dB, over 6 dB ${(100 * r.limitedShare).toFixed(0)}% of the time`);
    }
    const all = Object.entries(m), f = (v) => v.toFixed(1);
    const clipped = all.filter(([, r]) => r.peak >= 0.98).map(([n]) => n);
    check('nothing clips', clipped.length === 0, clipped.join(', ') || `highest peak ${Math.max(...all.map(([, r]) => r.peak)).toFixed(3)}`);
    const pinned = all.filter(([, r]) => r.limitedShare > 0.05).map(([n]) => n);
    check('the limiter is never pinned', pinned.length === 0, pinned.join(', ') || `most time over 6 dB: ${(100 * Math.max(...all.map(([, r]) => r.limitedShare))).toFixed(0)}%`);
    check('the quiet foyer sits well under a chase and a catch', m.quiet_foyer.median < m.chase_hall.median - 10 && m.quiet_foyer.loudest < m.catch.loudest - 15, `foyer ${f(m.quiet_foyer.median)}, chase ${f(m.chase_hall.median)}, catch ${f(m.catch.loudest)}`);
    check('rain is plain at a window and nearly gone in the hall', m.rain_window.median > m.no_storm.median + 3 && m.rain_hall.median < m.no_storm.median + 1.5, `window ${f(m.rain_window.median)}, hall ${f(m.rain_hall.median)}, no storm ${f(m.no_storm.median)}`);
    check('thunder stands over the rain', m.thunder_window.loudest > m.rain_window.loudest + 2, `${f(m.thunder_window.loudest)} over ${f(m.rain_window.loudest)}`);
    // heard as soon as one third-octave band clears what else is there
    const over = (a, b) => Math.max(...a.bands.map((v, i) => v - b.bands[i]));
    // the dice pick the recordings and where a loop starts, so every way they can fall is tried
    const every = async (name) => {
      const n = await inHarness((s) => window.__measure.takes(s).length, 'mix_' + name), out = [];
      for (let i = 0; i < n; i++) out.push(await inHarness(([s, k]) => window.__measure.levelsOfTake(s, k), ['mix_' + name, i]));
      return out;
    };
    const rains = await every('rain_window'), claps = await every('storm_worst');
    const worst = (warns, storms) => {
      let low = { by: Infinity };
      for (const w of warns) for (const s of storms) { const by = over(w, s); if (by < low.by) low = { by, take: `${w.take} against ${s.take}` }; }
      return low;
    };
    for (const n of Object.keys(m).filter((k) => k.startsWith('warning_'))) {
      const warns = await every(n), rain = worst(warns, rains), clap = worst(warns, claps);
      check(`${n.slice(8)}, 6 m off behind a wall, is heard over rain at the window and a near clap, whatever plays`, rain.by >= 6 && clap.by >= 3,
        `at worst ${f(rain.by)} dB over the rain, ${f(clap.by)} dB over the clap (${clap.take}); ${warns.length} by ${rains.length + claps.length} takes`);
    }
    check('the next room sounds like the next room', m.growl_clear.loudest - m.warning_jeyan_growl.loudest > 4, `growl ${f(m.growl_clear.loudest)} here, ${f(m.warning_jeyan_growl.loudest)} there`);
    const ring = (k) => m['step_' + k].after[3] - m['step_' + k].after[0];
    check('a step rings on in the bathroom and on the stairs and dies in the parlor', ring('tile') > ring('soft') + 15 && ring('stone') > ring('soft') + 15 && ring('hall') > ring('soft') + 8, ['soft', 'room', 'hall', 'tile', 'stone'].map((k) => `${k} ${f(ring(k))}`).join(', ') + ' dB after 0.4 s');
    check('the hour is heard across the house', over(m.clock_far, m.rain_window) > 10, `${f(over(m.clock_far, m.rain_window))} dB over the rain`);
    check('a far creak is heard in a quiet house', over(m.creak_far, m.no_storm) > 3, `${f(over(m.creak_far, m.no_storm))} dB over the bed`);
  }
} catch (e) {
  check('the checks ran to the end', false, String(e.message || e).split('\n')[0]);
} finally {
  clearTimeout(watchdog);
  if (browser) await browser.close();
  server.kill();
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `check: FAIL (${failed} of ${results.length})` : `check: PASS (${results.length})`);
process.exit(failed ? 1 : 0);
