// tools/perf.mjs - milliseconds per frame in the heaviest views of the house,
// on the real GPU, with one of every creature in front of the camera and the
// flashlight on. A frame here is one tick of the game plus one draw, each
// followed by gl.finish(). Chromium's gl.finish() does not wait for the GPU, so
// the clock runs over the whole batch of frames and stops only after a one
// pixel read behind the last one, which cannot return until every frame is
// drawn: the figure is that total divided by the frame count, the real cost of
// a frame. (Reading a pixel back after every frame instead stalls the pipeline
// and adds 5 to 8 ms that no player ever pays.) Measured at 1470x956 with
// pixel ratio 1.5 over 120 frames a view, three batches, after 40 frames of
// warm up; the median batch is reported. The budget is 12 ms in the heaviest
// view; exits non-zero over it.
//
//   node tools/perf.mjs [--budget 12] [--frames 120] [--size 1470x956] [--query "extra=1"]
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

// where the camera stands and looks (yaw 0 faces north), and how far ahead the
// creatures stand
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
  { name: 'study, from the door', x: 4.5, z: -25, yaw: -0.9, ahead: 4 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let code = 1;

try {
  for (let i = 0; i < 50; i++) {
    const up = await new Promise((res) => {
      const c = connect(port, '127.0.0.1', () => { c.end(); res(true); });
      c.on('error', () => res(false));
    });
    if (up) break;
    await sleep(100);
  }
  browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`http://127.0.0.1:${port}/?dev=1${extraQuery ? '&' + extraQuery : ''}`);
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 5, null, { timeout: 60000 });
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !!window.__ashgrove.scene.environment, null, { timeout: 30000 }).catch(() => {});

  const setup = await page.evaluate(() => {
    const g = window.__ashgrove;
    if (g.dev) { g.dev.enabled = false; g.dev.panel.style.display = 'none'; }
    g.sim.paused = true;
    g.startDev();
    g.hud.hideNightCard();
    g.player.godMode = true;
    g.night.active = false;
    g.enemies.clearAll();
    const size = g.renderer.getDrawingBufferSize(new g.THREE.Vector2());
    const dbg = g.renderer.getContext().getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? g.renderer.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const t = g.postfx.sceneTarget;
    return { w: size.x, h: size.y, pr: g.renderer.getPixelRatio(), gpu, scene: t ? `${t.width}x${t.height} x${t.samples} MSAA` : 'canvas size' };
  });
  console.log(`perf: ${W}x${H} at pixel ratio ${setup.pr} (canvas ${setup.w}x${setup.h}, scene ${setup.scene}), ${FRAMES} frames a view, on ${setup.gpu}`);

  const results = [];
  for (const view of VIEWS) {
    const r = await page.evaluate(({ view, FRAMES }) => {
      const g = window.__ashgrove, gl = g.renderer.getContext();
      g.enemies.clearAll();
      g.state.flashlightOn = true; g.state.battery = 100;
      g.tp(view.x, view.z, view.yaw, -0.05);
      // one of every creature in a fan ahead, held in place and walking on the spot
      const types = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
      const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw);
      let spawned = 0;
      types.forEach((type, i) => {
        const side = (i - 3) * 0.55, d = view.ahead + (i % 2) * 1.2;
        const e = g.enemies.spawnType(type, view.x + fx * d - fz * side, view.z + fz * d + fx * side);
        if (!e) return;
        spawned++;
        e.behave = function (dt) {
          if (this.walkAnim && this.parts && this.parts.legL) this.walkAnim(dt, 0.6, 0.3);
          this.group.rotation.y = view.yaw + Math.PI;
          this.group.visible = true;
        };
      });
      const px = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const frame = () => {
        g.state.battery = 100; g.state.flashlightOn = true;
        g.sim.step(1 / 60);
        g.postfx.update(1 / 60, { ca: 0, vignette: 0.85, grain: 0, damage: 0 });
        g.postfx.render(1 / 60);
        gl.finish();
      };
      for (let i = 0; i < 40; i++) frame();
      sync();
      g.renderer.info.autoReset = false;
      g.renderer.info.reset();
      const batches = [];
      for (let b = 0; b < 3; b++) {
        const t0 = performance.now();
        for (let i = 0; i < FRAMES; i++) frame();
        sync();
        batches.push((performance.now() - t0) / FRAMES);
      }
      const calls = g.renderer.info.render.calls / (FRAMES * 3), tris = g.renderer.info.render.triangles / (FRAMES * 3);
      g.renderer.info.autoReset = true;
      batches.sort((a, b) => a - b);
      return {
        ms: batches[1], best: batches[0], worst: batches[2],
        calls: Math.round(calls), tris: Math.round(tris), spawned, programs: g.renderer.info.programs.length,
      };
    }, { view, FRAMES });
    results.push({ name: view.name, ...r });
  }
  await page.evaluate(() => window.__ashgrove.enemies.clearAll());

  results.sort((a, b) => b.ms - a.ms);
  results.forEach((r, i) => {
    console.log(`  ${i < 3 ? '*' : ' '} ${r.ms.toFixed(2).padStart(6)} ms a frame  (batches ${r.best.toFixed(2)} to ${r.worst.toFixed(2)})   ${String(r.calls).padStart(4)} draws ${String(Math.round(r.tris / 1000)).padStart(5)}k tris  ${r.spawned} creatures   ${r.name}`);
  });
  const worst = results[0];
  for (const e of errors.slice(0, 8)) console.log('  page error: ' + e);
  const ok = worst.ms <= BUDGET && !errors.length;
  console.log(ok ? `perf: PASS (heaviest view ${worst.ms.toFixed(2)} ms, budget ${BUDGET} ms; * marks the three heaviest)`
    : `perf: FAIL (heaviest view ${worst.ms.toFixed(2)} ms, budget ${BUDGET} ms)`);
  code = ok ? 0 : 1;
} catch (e) {
  console.error('perf: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
