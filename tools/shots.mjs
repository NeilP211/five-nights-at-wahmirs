// tools/shots.mjs - dev screenshots of the title, the screens, every room, every
// creature and the phone, plus one contact sheet per group. Headless, muted
// Chromium on the real GPU. Views come from world.rooms, so they follow the
// floor plan if it changes.
//
//   node tools/shots.mjs --out <dir> [--only title,screens,rooms,creatures,phone]
//                        [--size 1280x720] [--query "extra=1"]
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
  console.error('shots: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const outDir = resolve(arg('out', 'shots-out'));
const only = (arg('only', 'title,screens,rooms,creatures,phone')).split(',');
const [W, H] = arg('size', '1280x720').split('x').map(Number);
const extraQuery = arg('query', '');
mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let code = 1;
const groups = {};   // group name -> [file names] for the contact sheets
const errors = [];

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
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/?dev=1${extraQuery ? '&' + extraQuery : ''}`);
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 5, null, { timeout: 60000 });
  // the dev panel is not part of what a player sees
  await page.evaluate(() => {
    const g = window.__ashgrove;
    if (g.dev) g.dev.enabled = false;
    const p = document.getElementById('devPanel');
    if (p) p.style.display = 'none';
  });

  const frames = async (n) => {
    const target = await page.evaluate((k) => window.__ashgrove.frame + k, n);
    await page.waitForFunction((f) => window.__ashgrove.frame >= f, target, { timeout: 30000 });
  };
  const shot = async (group, name) => {
    const file = name + '.png';
    await page.screenshot({ path: join(outDir, file) });
    (groups[group] = groups[group] || []).push(file);
  };

  if (only.includes('title')) {
    await sleep(2500);   // let textures and the environment map arrive
    await shot('screens', 'title');
  }

  // start the game without pointer lock, then catch the first card and frame
  await page.evaluate(() => { const g = window.__ashgrove; g.startDev(); g.player.godMode = true; });
  await frames(20);
  if (only.includes('screens')) await shot('screens', 'nightcard');
  await page.waitForFunction(() => !window.__ashgrove.hud.nightCardUp(), null, { timeout: 30000 });
  await frames(30);
  if (only.includes('screens')) await shot('screens', 'spawn');

  // freeze the night so nothing respawns or ends while shots are taken
  await page.evaluate(() => { const g = window.__ashgrove; g.night.active = false; g.enemies.clearAll(); });

  if (only.includes('rooms')) {
    const views = await page.evaluate(() => {
      const g = window.__ashgrove, out = [];
      for (const name of Object.keys(g.world.rooms)) {
        const r = g.world.rooms[name];
        const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, m = 0.9;
        const corners = [[r.x0 + m, r.z1 - m, 'a'], [r.x1 - m, r.z0 + m, 'b']];
        for (const [x, z, tag] of corners) {
          out.push({ name, tag, x, z, yaw: Math.atan2(-(cx - x), -(cz - z)) });
        }
      }
      return out;
    });
    for (const v of views) {
      for (const light of ['on', 'off']) {
        await page.evaluate(({ v, light }) => {
          const g = window.__ashgrove;
          g.state.flashlightOn = light === 'on'; g.state.battery = 100;
          g.tp(v.x, v.z, v.yaw, -0.08);
        }, { v, light });
        await frames(24);
        await shot('rooms-' + light, `room-${v.name}-${v.tag}-${light}`);
      }
    }
  }

  if (only.includes('creatures')) {
    const types = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
    for (const type of types) {
      const ok = await page.evaluate((type) => {
        const g = window.__ashgrove;
        g.enemies.clearAll();
        g.state.flashlightOn = true; g.state.battery = 100;
        g.tp(0, -6, 0, 0);                       // in the hall, looking north
        const e = g.enemies.spawnType(type, 0, -10.2);
        if (!e) return false;
        e.behave = function (dt) {               // hold still, facing the camera, walking in place
          if (this.walkAnim && this.parts && this.parts.legL) this.walkAnim(dt, 0.6, 0.3);
          this.group.rotation.y = 0;
          this.group.visible = true;
          this.group.traverse((o) => { if (o.material && o.material.transparent && type === 'stalker') o.material.opacity = 1; });
        };
        return true;
      }, type);
      if (!ok) continue;
      await frames(30);
      await shot('creatures', `creature-${type}`);
    }
    await page.evaluate(() => window.__ashgrove.enemies.clearAll());
  }

  if (only.includes('phone')) {
    await page.evaluate(() => {
      const g = window.__ashgrove;
      g.state.flashlightOn = true;
      g.tp(0, -6, 0, 0);
      g.enemies.spawnType('shambler', 3, -12);
      g.enemies.spawnType('peal', -4, -14);
      g.phone.raise();
    });
    await frames(40);
    await shot('screens', 'phone-up');
    await page.evaluate(() => { const g = window.__ashgrove; g.phone.lower(); g.enemies.clearAll(); });
    await frames(20);
  }

  if (only.includes('screens')) {
    await page.evaluate(() => { const g = window.__ashgrove; g.tp(0, 4, 0, 0); g.story.showNote('intro'); });
    await frames(10);
    await shot('screens', 'note');
    await page.evaluate(() => { const g = window.__ashgrove; g.story.hide(); g.hud.showPause(); });
    await frames(10);
    await shot('screens', 'pause');
    await page.evaluate(() => { const g = window.__ashgrove; g.hud.hidePause(); g.hud.showDeath(); });
    await frames(10);
    await shot('screens', 'death');
    await page.evaluate(() => { const g = window.__ashgrove; g.hud.hideDeath(); g.hud.showEscape(); });
    await frames(10);
    await shot('screens', 'escape');
  }

  // one contact sheet per group, so a whole set can be judged at a glance
  for (const [group, files] of Object.entries(groups)) {
    const cols = files.length > 12 ? 4 : files.length > 4 ? 3 : 2;
    const cellW = Math.floor(1920 / cols);
    const html = `<html><body style="margin:0;background:#111;font:12px monospace;color:#ccc">
      <div style="display:grid;grid-template-columns:repeat(${cols},${cellW}px)">
      ${files.map((f) => `<div><img src="file://${join(outDir, f)}" style="width:${cellW}px;display:block"><div style="padding:2px 6px 6px">${f}</div></div>`).join('')}
      </div></body></html>`;
    const sheetHtml = join(outDir, `sheet-${group}.html`);
    writeFileSync(sheetHtml, html);
    const sp = await browser.newPage({ viewport: { width: cols * cellW, height: 800 } });
    await sp.goto('file://' + sheetHtml);
    await sp.waitForLoadState('networkidle');
    await sp.screenshot({ path: join(outDir, `sheet-${group}.jpg`), fullPage: true, type: 'jpeg', quality: 82 });
    await sp.close();
  }

  const n = Object.values(groups).reduce((a, f) => a + f.length, 0);
  console.log(`shots: ${n} screenshots and ${Object.keys(groups).length} contact sheets in ${outDir}`);
  if (errors.length) { console.log(`shots: ${errors.length} console error(s)`); for (const e of errors.slice(0, 8)) console.log('  ' + e); }
  code = 0;
} catch (e) {
  console.error('shots: FAIL (' + String(e.message || e).split('\n')[0] + ')');
  for (const er of errors.slice(0, 8)) console.error('  ' + er);
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
