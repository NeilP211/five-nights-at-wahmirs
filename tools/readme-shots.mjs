// tools/readme-shots.mjs - take the pictures the README shows and write them to
// docs/ as JPEGs. Headless, muted Chromium on the real GPU, 1280x720. Rerun it
// after anything that changes how the game looks:
//
//   node tools/readme-shots.mjs [--out docs] [--only title,hall] [--seed 7]
//
// Two runs of the same build on the same machine give the same pictures, nearly
// always to the byte: Math.random is seeded, performance.now is held, and from
// the title on the game only moves in fixed steps. What can still differ is a
// small patch or two by a shade (5 of 255 at most), most likely from the order
// the furniture arrives in. Every view is the game as a player sees it, HUD
// included; only who is standing where is arranged.
//
// Fails if a picture is over 250 KB, if the set is over 1.5 MB, or if the page
// logs an error.
//
// Needs python3 and Playwright with its Chromium, installed once:
//   npm i --no-save playwright && npx playwright install chromium

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));   // also found through NODE_PATH
} catch {
  console.error('readme-shots: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const outDir = resolve(arg('out', join(root, 'docs')));
const only = arg('only', '').split(',').filter(Boolean);
const seed = Number(arg('seed', 7));
const QUALITY = 82, MAX_EACH = 250e3, MAX_ALL = 1.5e6;
mkdirSync(outDir, { recursive: true });

// What each picture shows. night and hour: what the clock and the objective on
// the HUD say. at: where the player stands and looks (x, z, yaw and pitch in
// degrees; yaw 0 is down the hall from the front door). light: the flashlight.
// creature: who is there, where, and what it is doing. spot: the hiding place the
// player is in, as its kind and its room. then: what happens before
// the picture is taken, and secs how long the game runs first. lightning: the
// storm outside strikes, this many seconds before the picture.
const SHOTS = {
  title: { title: true },
  foyer: { night: 1, first: true },
  hall: { night: 2, hour: 1, at: [0.25, -1.2, 0, -3], light: true },
  dining: { night: 1, hour: 2, warded: true, at: [-5, -3.2, 52, -9], light: false },
  creature: { night: 5, hour: 2, at: [0, -9.2, 0, -5], light: true, creature: { type: 'jeyan', at: [0.1, -12.2], animState: 'walk', speed: 1.4 }, secs: 0.8 },
  phone: { night: 2, hour: 2, at: [-4, -4, 60, -2], light: true, creature: { type: 'peal', at: [-9, -7] }, then: 'phone', secs: 1.5 },
  catch: { night: 4, hour: 2, at: [0, 5.2, 0, 0], light: true, creature: { type: 'cumshas', at: [0, 3.4], mind: 'hunt' }, then: 'catch', secs: 1.8 },
  hiding: { night: 3, hour: 2, at: [-0.4, -18.55, 90, 0], light: false, spot: ['wardrobe', 'hall'], creature: { type: 'shambler', at: [0.55, -18.5] }, then: 'hide', secs: 9 },
};
const names = only.length ? only : Object.keys(SHOTS);
for (const n of names) if (!SHOTS[n]) { console.error(`readme-shots: no picture named ${n} (${Object.keys(SHOTS).join(', ')})`); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let code = 1;
const errors = [];

// Google Fonts answers the same request with one of two builds of the fonts, at
// random, and their letters differ by a shade. Ask until it is the plain one.
let fontCss = null;
async function plainFonts(route) {
  for (let i = 0; i < 30 && !fontCss; i++) {
    const css = await (await route.fetch()).text();
    if (!css.includes('/l/font?')) fontCss = css;
  }
  if (!fontCss) throw new Error('Google Fonts never sent the plain build of the fonts');
  await route.fulfill({ contentType: 'text/css; charset=utf-8', body: fontCss, headers: { 'access-control-allow-origin': '*' } });
}

// One fresh page per picture, so none depends on the ones before it.
async function take(name) {
  const s = SHOTS[name];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(180000);   // a busy machine is slow, not broken
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message || e}`));
  page.on('console', (m) => {
    const url = m.location().url || '';
    if (m.type() === 'error' && !url.endsWith('/favicon.ico')) errors.push(`${name}: ${m.text()} ${url}`);   // a tab icon is not in the picture
  });
  await page.route('https://fonts.googleapis.com/**', plainFonts);
  await page.addInitScript((seed) => {
    let a = seed >>> 0;
    Math.random = () => {   // mulberry32
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const realNow = performance.now.bind(performance);
    let held = null, ticks = 0;
    performance.now = () => (held === null ? realNow() : held);
    window.__shots = {
      reseed() { a = (seed + Math.imul(++ticks, 0x9E3779B1)) >>> 0; },   // audio timers draw numbers in between
      hold(ms) { held = ms; },
    };
  }, seed);
  await page.goto(`http://127.0.0.1:${port}/?dev=1`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__wahmirs, null);
  await page.evaluate(() => window.__wahmirs.loaded);
  await page.waitForLoadState('networkidle');
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });   // these run on the wall clock
  await page.evaluate(() => {
    const g = window.__wahmirs;
    g.sim.paused = true; g.sim.time = 0;
    window.__shots.hold(0);
    window.__shots.reseed();
    g.dev.enabled = false; g.dev.panel.style.display = 'none';   // not part of what a player sees
    document.getElementById('loading').style.display = 'none';   // it fades on the wall clock
    // Of two surfaces that touch, the one drawn last shows. three.js draws in the
    // order the models arrived over the network, so sort by what they are instead.
    const facts = ({ geometry, object }) => [geometry.attributes.position.count, geometry.index ? geometry.index.count : 0, object.matrixWorld.elements[12], object.matrixWorld.elements[14]];
    const same = (a, b) => { const p = facts(a), q = facts(b), i = p.findIndex((v, k) => v !== q[k]); return i < 0 ? a.object.name.localeCompare(b.object.name) : p[i] - q[i]; };
    g.renderer.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || a.z - b.z || same(a, b));
    g.renderer.setTransparentSort((a, b) => a.renderOrder - b.renderOrder || b.z - a.z || same(a, b));
  });

  const run = async (secs) => {   // the game moves on, then is drawn
    const target = await page.evaluate((n) => {
      const g = window.__wahmirs;
      for (let i = 0; i < n; i++) {
        window.__shots.reseed();
        g.sim.step(1 / 60);
        window.__shots.hold(g.sim.time * 1000);
      }
      return g.frame + 3;
    }, Math.round(secs * 60));
    await page.waitForFunction((f) => window.__wahmirs.frame >= f, target);
  };

  if (s.title) {
    await run(0.5);                // the drift of the camera is held too: draw it where it stopped
  } else {
    await page.evaluate((s) => {
      const g = window.__wahmirs;
      g.startDev();
      if (s.night > 1) g.night.startNight(s.night);
      g.night.clock.elapsed = (s.hour || 0) * g.night.clock.hourSecs;
      g.night.clock._fired = s.hour || 0;
      if (s.warded) { g.night.tonight.phoneRaised = true; g.enemies.wards++; }   // Night 1's first two lessons are behind the player
      g.player.godMode = true;
      g.hud.hideNightCard();
      if (!s.at) return;
      const rad = Math.PI / 180, [x, z, yaw, pitch] = s.at;
      g.tp(x, z, yaw * rad, pitch * rad);
      g.player.vel.set(0, 0, 0);
    }, s);
    if (s.first) {
      await run(0.5);
    } else {
      await run(0.1);              // the HUD and the phone take in the night, the hour and the room
      await page.evaluate((s) => {
        const g = window.__wahmirs;
        g.night.active = false;    // and from here nothing comes, goes or ends by itself
        g.enemies.clearAll();
        g.cumbert.flush();
        g.hud.clearNotices();
        g.state.flashlightOn = s.light;
      }, s);
      await run(1.5);              // the lamps of this room come up, the light settles
      await page.evaluate((s) => {
        const g = window.__wahmirs, c = s.creature;
        window.__shots.reseed();
        if (s.then === 'hide') {
          const [type, room] = s.spot;
          g.player._enterHide(g.world.hidingSpots.find((h) => h.type === type && g.world.roomAt(h.enter.x, h.enter.z) === room));
        }
        if (c) {
          const e = g.enemies.spawnType(c.type, c.at[0], c.at[1]);
          const yaw = c.yaw != null ? c.yaw * Math.PI / 180 : Math.atan2(g.camera.position.x - c.at[0], g.camera.position.z - c.at[1]);
          if (c.animState) e.animState = c.animState;
          e.behave = function (dt) {   // on its spot, doing what it was told
            if (this.brain) { this.brain.mode = c.mind || 'patrol'; this.brain.sees = c.mind === 'hunt'; }
            this.pos.set(c.at[0], 0, c.at[1]);
            this.group.rotation.y = this.facing = yaw;
            this.group.visible = true;
            this._v = c.speed || 0; this._at = null;
            this.walkAnim(dt, c.speed ? 1 : 0, 0.3);
          };
          if (s.then === 'catch') { g.sim.step(1 / 60, 30); g.player.godMode = false; g.player.invuln = 0; g.player.takeDamage(1000, e.pos); }
        }
        if (s.then === 'phone') g.phone.raise();
      }, s);
      await run(s.secs || 0.5);
      if (s.lightning) {
        await page.evaluate(() => { window.__shots.reseed(); window.__wahmirs.world.lightning(1); });
        await run(s.lightning);
      }
    }
  }
  const file = join(outDir, name + '.jpg');
  await page.screenshot({ path: file, type: 'jpeg', quality: QUALITY, animations: 'disabled' });
  await page.close();
  return statSync(file).size;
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
  browser = await chromium.launch({
    headless: true, channel: 'chromium',
    args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  let total = 0;
  const heavy = [];
  for (const name of names) {
    const bytes = await take(name);
    total += bytes;
    if (bytes > MAX_EACH) heavy.push(`${name}.jpg is ${(bytes / 1000).toFixed(0)} KB, over ${MAX_EACH / 1000}`);
    console.log(`  ${name}.jpg  ${(bytes / 1000).toFixed(0)} KB`);
  }
  if (total > MAX_ALL) heavy.push(`the set is ${(total / 1e6).toFixed(2)} MB, over ${MAX_ALL / 1e6}`);
  for (const p of [...heavy, ...errors]) console.log('  problem: ' + p);
  code = heavy.length || errors.length ? 1 : 0;
  console.log(`readme-shots: ${code ? 'FAIL' : 'PASS'} (${names.length} pictures, ${(total / 1e6).toFixed(2)} MB, in ${outDir})`);
} catch (e) {
  console.error('readme-shots: FAIL (' + String(e.message || e).split('\n')[0] + ')');
  for (const er of errors.slice(0, 8)) console.error('  ' + er);
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
