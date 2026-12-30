// tools/shots.mjs - dev screenshots of the title, the screens, every room, every
// creature and the phone, plus one contact sheet per group. Headless, muted
// Chromium on the real GPU. Views come from world.rooms and the free floor in
// them, so they follow the floor plan and the furniture if those change.
//
//   node tools/shots.mjs --out <dir> [--only title,screens,rooms,creatures,phone]
//                        [--rooms foyer,hall] [--size 1280x720] [--fov 74]
//                        [--seed 1] [--compare <dir>] [--query "extra=1"]
//
// Two runs with the same seed give the same pictures: Math.random is seeded and
// the game advances in fixed steps on a fake clock. --compare adds the sheet
// rooms-compare: each room shot of an earlier run on the left, this one's on the
// right.
//
// Needs python3 and Playwright with its Chromium, installed once:
//   npm i --no-save playwright && npx playwright install chromium

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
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
const onlyRooms = arg('rooms', '').split(',').filter(Boolean);
const fov = Number(arg('fov', 0));
const seed = Number(arg('seed', 1));
const compareDir = arg('compare', null) && resolve(arg('compare', null));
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
  // Seed Math.random, and let window.__shots reseed it and hold the clock still.
  await page.addInitScript((seed) => {
    let a = seed >>> 0;
    Math.random = () => {   // mulberry32
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const realNow = performance.now.bind(performance);
    let held = null;
    performance.now = () => (held === null ? realNow() : held);
    let ticks = 0;
    window.__shots = {
      reseed() { a = (seed + Math.imul(++ticks, 0x9E3779B1)) >>> 0; },
      holdClock(ms) { held = ms; },
    };
  }, seed);
  await page.goto(`http://127.0.0.1:${port}/?dev=1${extraQuery ? '&' + extraQuery : ''}`);
  await page.waitForFunction(() => window.__ashgrove && window.__ashgrove.frame > 5, null, { timeout: 60000 });
  // the dev panel is not part of what a player sees
  await page.evaluate(() => {
    const g = window.__ashgrove;
    if (g.dev) g.dev.enabled = false;
    const p = document.getElementById('devPanel');
    if (p) p.style.display = 'none';
  });

  // Take the game off the wall clock. From here only frames() advances it, n
  // ticks of 1/60 s, each with its own random stream (audio timers draw random
  // numbers in between, at moments that differ from run to run).
  await page.waitForLoadState('networkidle');
  await page.evaluate((fov) => {
    const g = window.__ashgrove;
    g.sim.paused = true;
    g.sim.time = 0;
    window.__shots.holdClock(0);
    window.__shots.reseed();
    if (fov) { g.camera.fov = fov; g.camera.updateProjectionMatrix(); }
  }, fov);
  const frames = async (n) => {
    const target = await page.evaluate((k) => {
      const g = window.__ashgrove;
      for (let i = 0; i < k; i++) {
        window.__shots.reseed();
        window.__shots.holdClock(g.sim.time * 1000);
        g.sim.step(1 / 60);
      }
      return g.frame + 2;   // drawn at least once in the new state
    }, n);
    await page.waitForFunction((f) => window.__ashgrove.frame >= f, target, { timeout: 30000 });
  };
  const shot = async (group, name) => {
    const file = name + '.png';
    await page.screenshot({ path: join(outDir, file), animations: 'disabled' });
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
  for (let i = 0; await page.evaluate(() => window.__ashgrove.hud.nightCardUp()); i++) {
    if (i > 60) throw new Error('the night card stays up');
    await frames(30);
  }
  await page.waitForLoadState('networkidle');
  await frames(30);
  if (only.includes('screens')) await shot('screens', 'spawn');

  // freeze the night so nothing respawns or ends while shots are taken
  await page.evaluate(() => { const g = window.__ashgrove; g.night.active = false; g.enemies.clearAll(); });

  if (only.includes('rooms')) {
    const views = await page.evaluate(async (onlyRooms) => {
      const { freeSpotIn } = await import('/src/dev/scenarios/harness.js');
      const { rooms } = window.__ashgrove.world, out = [];
      const unknown = onlyRooms.filter((n) => !rooms[n]);
      if (unknown.length) throw new Error(`no room named ${unknown.join(', ')} (rooms: ${Object.keys(rooms).join(', ')})`);
      for (const name of onlyRooms.length ? onlyRooms : Object.keys(rooms)) {
        const r = rooms[name];
        const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, m = 0.9;
        const look = (tag, p, tx, tz) => { if (p) out.push({ name, tag, x: p.x, z: p.z, yaw: Math.atan2(p.x - tx, p.z - tz) }); };
        look('a', freeSpotIn(name, r.x0 + m, r.z1 - m), cx, cz);
        look('b', freeSpotIn(name, r.x1 - m, r.z0 + m), cx, cz);
        // from the middle, square on to the farther of the two longest walls
        const c = freeSpotIn(name);
        if (!c) continue;
        if (r.x1 - r.x0 >= r.z1 - r.z0) look('centre', c, c.x, c.z - r.z0 >= r.z1 - c.z ? r.z0 : r.z1);
        else look('centre', c, c.x - r.x0 >= r.x1 - c.x ? r.x0 : r.x1, c.z);
      }
      return out;
    }, onlyRooms);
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

  const hallSpot = () => page.evaluate(async () => {
    const { freeSpotIn } = await import('/src/dev/scenarios/harness.js');
    const r = window.__ashgrove.world.rooms.hall;
    return freeSpotIn('hall', (r.x0 + r.x1) / 2, r.z1 - 6.5);
  });

  if (only.includes('creatures')) {
    // in the hall, near its south end, looking north at the creature
    const cam = await hallSpot();
    const types = ['shambler', 'screamer', 'stalker', 'jeyan', 'cumshas', 'peal', 'sickle'];
    for (const type of types) {
      const ok = await page.evaluate(({ type, cam }) => {
        const g = window.__ashgrove;
        g.enemies.clearAll();
        g.state.flashlightOn = true; g.state.battery = 100;
        g.tp(cam.x, cam.z, 0, 0);
        const e = g.enemies.spawnType(type, cam.x, cam.z - 4.2);
        if (!e) return false;
        e.behave = function (dt) {               // hold still, facing the camera, walking in place
          if (this.walkAnim && this.parts && this.parts.legL) this.walkAnim(dt, 0.6, 0.3);
          this.group.rotation.y = 0;
          this.group.visible = true;
          this.group.traverse((o) => { if (o.material && o.material.transparent && type === 'stalker') o.material.opacity = 1; });
        };
        return true;
      }, { type, cam });
      if (!ok) continue;
      await frames(30);
      await shot('creatures', `creature-${type}`);
    }
    await page.evaluate(() => window.__ashgrove.enemies.clearAll());
  }

  if (only.includes('phone')) {
    await page.evaluate((cam) => {
      const g = window.__ashgrove;
      g.state.flashlightOn = true;
      g.tp(cam.x, cam.z, 0, 0);
      g.enemies.spawnType('shambler', cam.x + 3, cam.z - 6);
      g.enemies.spawnType('peal', cam.x - 4, cam.z - 8);
      g.phone.raise();
    }, await hallSpot());
    await frames(40);
    await shot('screens', 'phone-up');
    await page.evaluate(() => { const g = window.__ashgrove; g.phone.lower(); g.enemies.clearAll(); });
    await frames(20);
  }

  if (only.includes('screens')) {
    await page.evaluate(() => { const g = window.__ashgrove; const s = g.world.playerStart; g.tp(s.pos.x, s.pos.z, 0, 0); g.story.showNote('intro'); });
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
  const sheet = async (name, cols, tiles) => {   // tiles: { label, imgs: [path or null] }
    const cellW = Math.floor(1920 / cols);
    const pic = (path, n) => (path
      ? `<img src="${pathToFileURL(path)}" style="width:${cellW / n}px;display:block">`
      : `<div style="width:${cellW / n}px;padding:20px;box-sizing:border-box">no such shot</div>`);
    const html = `<html><body style="margin:0;background:#111;font:12px monospace;color:#ccc">
      <div style="display:grid;grid-template-columns:repeat(${cols},${cellW}px)">
      ${tiles.map((t) => `<div><div style="display:flex">${t.imgs.map((p) => pic(p, t.imgs.length)).join('')}</div><div style="padding:2px 6px 6px">${t.label}</div></div>`).join('')}
      </div></body></html>`;
    const sheetHtml = join(outDir, `sheet-${name}.html`);
    writeFileSync(sheetHtml, html);
    const sp = await browser.newPage({ viewport: { width: cols * cellW, height: 800 } });
    await sp.goto(pathToFileURL(sheetHtml).href);
    await sp.waitForLoadState('networkidle');
    await sp.screenshot({ path: join(outDir, `sheet-${name}.jpg`), fullPage: true, type: 'jpeg', quality: 82 });
    await sp.close();
  };
  let sheets = 0;
  for (const [group, files] of Object.entries(groups)) {
    const cols = files.length > 12 ? 4 : files.length > 4 ? 3 : 2;
    await sheet(group, cols, files.map((f) => ({ label: f, imgs: [join(outDir, f)] })));
    sheets++;
  }
  if (compareDir) {
    const files = [...(groups['rooms-on'] || []), ...(groups['rooms-off'] || [])];
    const old = (f) => (existsSync(join(compareDir, f)) ? join(compareDir, f) : null);
    await sheet('rooms-compare', 2, files.map((f) => ({ label: `${f}: before | after`, imgs: [old(f), join(outDir, f)] })));
    sheets++;
  }

  const n = Object.values(groups).reduce((a, f) => a + f.length, 0);
  console.log(`shots: ${n} screenshots and ${sheets} contact sheets in ${outDir}`);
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
