// tools/perf.mjs - milliseconds per frame in the heaviest views of the house,
// on the real GPU, with one of every creature in front of the camera and the
// flashlight on, once every model is in. A frame here is one tick of the game
// plus one draw. Chromium's gl.finish() does not wait for the GPU, so the clock
// runs over a whole batch of frames and stops only after a one pixel read
// behind the last one, which cannot return until every frame is drawn: the
// figure is that total divided by the frame count, the real cost of a frame.
// (Reading a pixel back after every frame instead stalls the pipeline and adds
// 5 to 8 ms that no player ever pays.) Measured at 1470x956 with pixel ratio
// 1.5, 120 frames a batch after 40 frames of warm up, one batch a view in each
// of five rounds over all the views; the median round is reported with the
// spread. The budget is 12 ms in the heaviest view; exits non-zero over it.
//
//   node tools/perf.mjs [--budget 12] [--frames 120] [--rounds 5] [--size 1470x956]
//                       [--query "extra=1"] [--out <dir>] [--against <dir>] [--views dining,hall]
//
// The GPU is shared with whatever else is running, and the same build can read
// 7 ms or 15 ms. --against names a second checkout of the game: both are opened
// and their batches alternate, so the two columns ran under the same load and
// their difference can be trusted when the figures themselves cannot. "js" is
// the part of a frame the main thread spends. "gpu" is what the GPU's own timer
// says one drawn frame took it (the 20th percentile of 12 a round): it barely
// notices a busy CPU, so on a loaded machine it is the figure to compare builds
// by. It counts passes that overlap twice, so it can exceed the whole frame.
// --out saves the picture each view was measured on.
//
// The views are a fixed list of the long sight lines and the fullest rooms; the
// report sorts them and the three heaviest are the ones that count.
//
// Needs python3 and Playwright with its Chromium, installed once:
//   npm i --no-save playwright && npx playwright install chromium

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('perf: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const BUDGET = Number(arg('budget', 12));
const FRAMES = Number(arg('frames', 120));
const [W, H] = arg('size', '1470x956').split('x').map(Number);
const extraQuery = arg('query', '');
const ROUNDS = Number(arg('rounds', 5));
const outDir = arg('out', null) && resolve(arg('out', null));
if (outDir) mkdirSync(outDir, { recursive: true });
const builds = [{ label: 'this build', dir: root }];
if (arg('against', null)) builds.push({ label: 'against', dir: resolve(arg('against', null)) });

// where the camera stands and looks (yaw 0 faces north), and how far ahead the
// creatures stand
const onlyViews = arg('views', '').split(',').filter(Boolean);
const VIEWS = [
  { name: 'foyer, north through the arch', x: 0, z: 7.2, yaw: 0, ahead: 4 },
  { name: 'foyer, from the west corner', x: -6, z: 7.2, yaw: -0.9, ahead: 4.5 },
  { name: 'hall, north from the arch', x: 0, z: -0.5, yaw: 0, ahead: 5 },
  { name: 'hall, south from the back', x: 0, z: -25, yaw: Math.PI, ahead: 5 },
  { name: 'dining, from the hall door', x: -2.8, z: -5.25, yaw: Math.PI / 2, ahead: 4.5 },
  { name: 'dining, from the south east corner', x: -3, z: -2, yaw: 0.95, ahead: 4.5 },
  { name: 'kitchen, from the dining door', x: -8, z: -10.4, yaw: 0, ahead: 3.5 },
  { name: 'parlor, from the hall door', x: 2.8, z: -5.25, yaw: -Math.PI / 2, ahead: 4.5 },
  { name: 'master, from the south east corner', x: -3, z: -18, yaw: 0.95, ahead: 4.5 },
  { name: 'bath, from the door', x: 6, z: -10.4, yaw: 0, ahead: 3 },
  { name: 'study, from the door', x: 4.5, z: -25, yaw: -2.3, ahead: 4 },
].filter((v) => !onlyViews.length || onlyViews.some((n) => v.name.startsWith(n)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const median = (list) => { const s = [...list].sort((a, b) => a - b); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
const low = (list) => [...list].sort((a, b) => a - b)[Math.floor(0.2 * (list.length - 1))] ?? NaN;   // NaN: no reading
const fig = (v) => (Number.isFinite(v) ? v.toFixed(1) : 'not measured');
const errors = [];
let browser = null;
let code = 1;

// a build served and opened, with the night stopped and its own frame loop
// halted, so nothing draws but the batches
async function open(build) {
  const port = await freePort();
  build.server = spawn('python3', ['serve.py', String(port)], { cwd: build.dir, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    const up = await new Promise((res) => {
      const c = connect(port, '127.0.0.1', () => { c.end(); res(true); });
      c.on('error', () => res(false));
    });
    if (up) break;
    await sleep(100);
  }
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const page = build.page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`http://127.0.0.1:${port}/?dev=1${extraQuery ? '&' + extraQuery : ''}`, { timeout: 120000 });
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 5, null, { timeout: 120000 });
  build.setup = await page.evaluate(async () => {
    const g = window.__ashgrove;
    await g.loaded;
    if (g.world.dressing) await g.world.dressing.ready;
    if (g.dev) { g.dev.enabled = false; g.dev.panel.style.display = 'none'; }
    g.sim.paused = true;
    g.startDev();
    g.hud.hideNightCard();
    g.player.godMode = true;
    g.night.active = false;
    g.enemies.clearAll();
    const f = g.frame;
    while (g.frame < f + 5) await new Promise((r) => setTimeout(r, 30));
    window.requestAnimationFrame = () => 0;
    const size = g.renderer.getDrawingBufferSize(new g.THREE.Vector2());
    const dbg = g.renderer.getContext().getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? g.renderer.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const t = g.postfx.sceneTarget;
    return { w: size.x, h: size.y, pr: g.renderer.getPixelRatio(), gpu, scene: t ? `${t.width}x${t.height} x${t.samples} MSAA` : 'canvas size' };
  });
}

// one batch of one view: runs in the page
async function batch({ view, frames, picture }) {
  const g = window.__ashgrove, gl = g.renderer.getContext();
  g.enemies.clearAll();
  g.state.flashlightOn = true; g.state.battery = 100;
  g.tp(view.x, view.z, view.yaw, -0.05);
  // one of every creature in a fan ahead, held in place and walking on the spot
  const types = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
  const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw);
  const made = [];
  types.forEach((type, i) => {
    const side = (i - 3) * 0.55, d = view.ahead + (i % 2) * 1.2;
    const e = g.enemies.spawnType(type, view.x + fx * d - fz * side, view.z + fz * d + fx * side);
    if (!e) return;
    made.push(e);
    e.behave = function (dt) {
      if (this.walkAnim && this.parts && this.parts.legL) this.walkAnim(dt, 0.6, 0.3);
      this.group.rotation.y = view.yaw;
      this.group.visible = true;
      // the stalker and the two ghosts start out invisible
      if (this.mat) this.mat.opacity = 1;
      if (type === 'peal' || type === 'sickle') this.parts.core.material.opacity = 0.17;
    };
  });
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const frame = () => {
    g.state.battery = 100; g.state.flashlightOn = true;
    g.sim.step(1 / 60);
    g.postfx.update(1 / 60, { ca: 0, vignette: 0.85, grain: 0, damage: 0 });
    g.postfx.render(1 / 60);
    gl.flush();
  };
  for (let i = 0; i < 40; i++) frame();
  sync();
  const info = g.renderer.info;
  info.autoReset = false;
  info.reset();
  let js = 0;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) { const a = performance.now(); frame(); js += performance.now() - a; }
  sync();
  const ms = (performance.now() - t0) / frames;
  const spawned = made.filter((e) => e.group.visible && (!e.actor || e.actor.root.visible)).length;   // those really on screen
  const calls = Math.round(info.render.calls / frames), tris = Math.round(info.render.triangles / frames);
  info.autoReset = true;
  const gpu = [], timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  for (let k = 0; timer && k < 12; k++) {
    g.sim.step(1 / 60);
    const q = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
    g.postfx.render(1 / 60);
    gl.endQuery(timer.TIME_ELAPSED_EXT);
    gl.flush();
    let done = false;
    for (let i = 0; i < 400 && !(done = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)); i++) await new Promise((r) => setTimeout(r, 4));
    // a reading that never came, or that the GPU was interrupted in, says nothing
    const disjoint = gl.getParameter(timer.GPU_DISJOINT_EXT);
    if (done && !disjoint) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    gl.deleteQuery(q);
  }
  let shot = null;
  if (picture) { frame(); shot = g.renderer.domElement.toDataURL('image/jpeg', 0.9); }
  return { ms, js: js / frames, gpu, calls, tris, spawned, programs: info.programs.length, shot };
}

try {
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  for (const b of builds) await open(b);
  const s = builds[0].setup;
  console.log(`perf: ${W}x${H} at pixel ratio ${s.pr} (canvas ${s.w}x${s.h}, scene ${s.scene}), ${ROUNDS} rounds of ${FRAMES} frames a view, on ${s.gpu}`);

  for (const b of builds) b.results = VIEWS.map((v) => ({ name: v.name, runs: [], js: [], gpu: [] }));
  for (let round = 0; round < ROUNDS; round++) {
    for (let v = 0; v < VIEWS.length; v++) {
      const order = round % 2 ? [...builds].reverse() : builds;   // neither build always goes first
      for (const b of order) {
        const r = await b.page.evaluate(batch, { view: VIEWS[v], frames: FRAMES, picture: !!outDir && round === 0 });
        const to = b.results[v];
        to.runs.push(r.ms); to.js.push(r.js); to.gpu.push(...r.gpu);
        Object.assign(to, { calls: r.calls, tris: r.tris, spawned: r.spawned, programs: r.programs });
        if (r.shot) writeFileSync(join(outDir, `perf-${b.label.replace(/ /g, '-')}-${v}.jpg`), Buffer.from(r.shot.split(',')[1], 'base64'));
      }
    }
  }

  for (const b of builds) {
    const rows = b.results.map((r) => ({ ...r, ms: median(r.runs), low: Math.min(...r.runs), high: Math.max(...r.runs), js: median(r.js), gpu: low(r.gpu) }));
    rows.sort((x, y) => y.ms - x.ms);
    if (builds.length > 1) console.log(`  ${b.label}: ${b.dir}`);
    rows.forEach((r, i) => {
      console.log(`  ${i < 3 ? '*' : ' '} ${r.ms.toFixed(2).padStart(6)} ms a frame  (${r.low.toFixed(2)} to ${r.high.toFixed(2)}, js ${r.js.toFixed(1)}, gpu ${fig(r.gpu)})   ${String(r.calls).padStart(4)} draws ${String(Math.round(r.tris / 1000)).padStart(5)}k tris  ${r.spawned} creatures   ${r.name}`);
    });
    b.worst = rows[0];
    b.mean = rows.reduce((sum, r) => sum + r.ms, 0) / rows.length;
    b.gpu = rows.reduce((sum, r) => sum + r.gpu, 0) / rows.length;
    b.gpuTop = Math.max(...rows.map((r) => r.gpu));
    const means = Array.from({ length: ROUNDS }, (_, k) => b.results.reduce((sum, r) => sum + r.runs[k], 0) / VIEWS.length);
    const tops = Array.from({ length: ROUNDS }, (_, k) => Math.max(...b.results.map((r) => r.runs[k])));
    const span = (l) => `${Math.min(...l).toFixed(2)} to ${Math.max(...l).toFixed(2)}`;
    console.log(`    mean of all views ${b.mean.toFixed(2)} ms (rounds ${span(means)}), heaviest ${b.worst.ms.toFixed(2)} ms (heaviest view of each round ${span(tops)}), ${b.worst.programs} programs; gpu mean ${fig(b.gpu)}, heaviest ${fig(b.gpuTop)} ms`);
  }
  if (builds.length > 1) console.log(`  this build takes ${(100 * builds[0].mean / builds[1].mean).toFixed(0)}% of the time of the other on the mean, ${(100 * builds[0].worst.ms / builds[1].worst.ms).toFixed(0)}% in the heaviest view; gpu ${fig(100 * builds[0].gpu / builds[1].gpu)}% and ${fig(100 * builds[0].gpuTop / builds[1].gpuTop)}%`);
  const worst = builds[0].worst;
  for (const e of errors.slice(0, 8)) console.log('  page error: ' + e);
  const ok = worst.ms <= BUDGET && !errors.length;
  console.log(ok ? `perf: PASS (heaviest view ${worst.ms.toFixed(2)} ms, budget ${BUDGET} ms; * marks the three heaviest)`
    : `perf: FAIL (heaviest view ${worst.ms.toFixed(2)} ms, budget ${BUDGET} ms)`);
  code = ok ? 0 : 1;
} catch (e) {
  console.error('perf: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  for (const b of builds) if (b.server) b.server.kill();
}
process.exit(code);
