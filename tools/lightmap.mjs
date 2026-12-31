// tools/lightmap.mjs - how much of each room can be read with the flashlight
// off. Renders every room from straight above (through the real post stack,
// vignette off, ceiling behind the camera) with the player standing in it, and
// reports the share of the picture brighter than luma 12 of 255. The target is
// pools of light with darkness between: every room between 25% and 60%.
// Exits non-zero when a room is outside that band.
//
//   node tools/lightmap.mjs [--out <dir outside the repo>] [--rooms foyer,hall]
//                           [--min 25] [--max 60] [--luma 12]
//
// Each room is sampled eight times over three seconds and the median is
// reported, so a lamp caught mid-flicker does not decide the result. The study
// is measured as the player finds it: entered, with its lamp lit. The flicker
// starts from the same moment every run, so two builds compare. --out saves
// one top-down picture per room and a sheet of them all.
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
  console.error('lightmap: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const outDir = arg('out', null) && resolve(arg('out', null));
const onlyRooms = arg('rooms', '').split(',').filter(Boolean);
const MIN = Number(arg('min', 25)), MAX = Number(arg('max', 60)), LUMA = Number(arg('luma', 12));
if (outDir) mkdirSync(outDir, { recursive: true });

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
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`http://127.0.0.1:${port}/?dev=1`, { timeout: 120000 });
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 5, null, { timeout: 120000 });
  await page.evaluate(async () => { const g = window.__ashgrove; await g.loaded; if (g.world.dressing) await g.world.dressing.ready; });

  const rooms = await page.evaluate(async ({ onlyRooms, LUMA }) => {
    const { freeSpotIn } = await import('/src/dev/scenarios/harness.js');
    const g = window.__ashgrove, T = g.THREE;
    if (g.dev) { g.dev.enabled = false; g.dev.panel.style.display = 'none'; }
    g.sim.paused = true;
    g.sim.time = 0;      // the flicker runs on it: every run sees the same one
    g.startDev();
    g.hud.hideNightCard();
    g.player.godMode = true;
    g.night.active = false;
    g.enemies.clearAll();
    g.state.flashlightOn = false;

    const out = [];
    const names = onlyRooms.length ? onlyRooms : Object.keys(g.world.rooms);
    const gl = g.renderer.domElement;
    const small = document.createElement('canvas');
    small.width = 240; small.height = 180;
    const ctx = small.getContext('2d', { willReadFrequently: true });
    for (const name of names) {
      const r = g.world.rooms[name];
      if (!r) throw new Error('no room named ' + name);
      if (name === 'study' && g.world.enterStudy) g.world.enterStudy();
      const spot = freeSpotIn(name) || { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
      g.tp(spot.x, spot.z, 0);
      g.state.flashlightOn = false;
      g.sim.step(1 / 60, 90);

      // straight down on the room, north up, from just under the hanging lights
      const w = r.x1 - r.x0, d = r.z1 - r.z0;
      const cam = new T.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0.01, 6);
      cam.position.set((r.x0 + r.x1) / 2, 2.05, (r.z0 + r.z1) / 2);
      cam.up.set(0, 0, -1);
      cam.lookAt(cam.position.x, 0, cam.position.z);
      cam.updateMatrixWorld();

      const shares = [];
      let picture = null;
      for (let k = 0; k < 8; k++) {
        g.sim.step(1 / 60, 23);
        g.postfx.update(0, { vignette: 0, ca: 0, damage: 0, grain: 0 });
        g.postfx.render(0, { camera: cam });
        ctx.drawImage(gl, 0, 0, small.width, small.height);   // same task: the canvas still holds the frame
        const px = ctx.getImageData(0, 0, small.width, small.height).data;
        let lit = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2] > LUMA) lit++;
        }
        shares.push((lit / (px.length / 4)) * 100);
        if (k === 4) {   // one picture a room, at its true proportions
          const pic = document.createElement('canvas');
          pic.width = Math.round(w * 36); pic.height = Math.round(d * 36);
          pic.getContext('2d').drawImage(gl, 0, 0, pic.width, pic.height);
          picture = pic.toDataURL('image/png');
        }
      }
      shares.sort((a, b) => a - b);
      out.push({ name, share: (shares[3] + shares[4]) / 2, low: shares[0], high: shares[7], picture });
    }
    return out;
  }, { onlyRooms, LUMA });

  let bad = 0;
  console.log(`lightmap: share of each room above luma ${LUMA} with the flashlight off (target ${MIN}% to ${MAX}%)`);
  for (const r of rooms) {
    const ok = r.share >= MIN && r.share <= MAX;
    if (!ok) bad++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${r.name.padEnd(9)} ${r.share.toFixed(1).padStart(5)}%   (flicker range ${r.low.toFixed(0)} to ${r.high.toFixed(0)}%)`);
    if (outDir) writeFileSync(join(outDir, `lightmap-${r.name}.png`), Buffer.from(r.picture.split(',')[1], 'base64'));
  }
  if (outDir) {
    const html = `<html><body style="margin:0;background:#222;font:13px monospace;color:#ccc;display:flex;flex-wrap:wrap;gap:10px;padding:10px">
      ${rooms.map((r) => `<div><img src="lightmap-${r.name}.png" style="display:block;border:1px solid #555"><div>${r.name} ${r.share.toFixed(1)}%</div></div>`).join('')}
      </body></html>`;
    writeFileSync(join(outDir, 'lightmap.html'), html);
    const sp = await browser.newPage({ viewport: { width: 1500, height: 800 } });
    await sp.goto('file://' + join(outDir, 'lightmap.html'));
    await sp.waitForLoadState('networkidle');
    await sp.screenshot({ path: join(outDir, 'lightmap.png'), fullPage: true });
    await sp.close();
    console.log(`lightmap: pictures in ${outDir}`);
  }
  for (const e of errors.slice(0, 8)) console.log('  page error: ' + e);
  console.log(bad || errors.length ? `lightmap: FAIL (${bad} of ${rooms.length} rooms outside the band)` : `lightmap: PASS (${rooms.length} rooms)`);
  code = bad || errors.length ? 1 : 0;
} catch (e) {
  console.error('lightmap: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
