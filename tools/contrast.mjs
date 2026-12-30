// tools/contrast.mjs - measure the WCAG contrast of every HUD text element over
// a dark frame and a bright frame, in headless, muted Chromium. For each
// element the text colour is read from the page and the background is read
// from a screenshot taken with the text hidden, over the box the glyphs sit in;
// the ratio printed is against
// the lightest part of that background (its 95th percentile), so it is the
// worst case. Exits non-zero if any text measures under 4.5:1.
//
//   node tools/contrast.mjs [--size 1280x720] [--out <dir for the two frames>]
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
  console.error('contrast: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const arg = (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
const [W, H] = arg('size', '1280x720').split('x').map(Number);
const outDir = arg('out', null) && resolve(arg('out', null));
const NEED = 4.5;

// every piece of HUD text, by selector (all matches are measured)
const TEXT = [
  ['night', '#nightText'], ['clock', '#clockText'],
  ['objective label', '#objective .obj-label'], ['objective', '#objectiveText'],
  ['toast', '#toasts .toast'],
  ['objective arrow', '#objPointerText'], ['objective mark', '#objMarkerText'],
  ['readout label', '.readout .lab:not(.row-off)'], ['readout value', '.readout .val:not(.row-off)'],
  ['readout key', '.readout .key'],
  ['subtitle', '#subtitle'],
  ['weapon name', '.wslot.owned .wn'], ['weapon key', '.wslot.owned .key'],
  ['phone pip', '#phonePip > span'], ['phone pip key', '#phonePip .key'],
  ['prompt', '#promptText'], ['prompt key', '#interactPrompt .key'],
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
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto(`http://127.0.0.1:${port}/?dev=1`);
  await page.waitForFunction(() => window.__wahmirs && window.__wahmirs.frame > 5, null, { timeout: 60000 });
  await page.evaluate(() => window.__wahmirs.loaded);
  await page.waitForLoadState('networkidle');

  // the game, started, with every HUD element on screen at once
  await page.evaluate(() => {
    const g = window.__wahmirs, st = g.state;
    g.sim.paused = true;
    g.startDev();
    g.hud.hideNightCard();
    g.night.active = false; g.enemies.clearAll(); g.cumbert.update = () => {};
    g.player.godMode = true;
    st.weapons.pistol = st.weapons.melee = st.weapons.shotgun = true;
    st.currentWeapon = 'pistol'; st.ammo.pistol = 9; st.reserve.pistol = 14;
    const style = document.createElement('style');
    style.textContent = '* { transition: none !important; animation: none !important; }';
    document.head.append(style);
  });

  // one frame: where to stand, how bright, and where the objective is (behind
  // the player for the edge arrow, ahead for the mark)
  const frame = async (name, bright, ahead) => {
    await page.evaluate(({ bright, ahead }) => {
      const g = window.__wahmirs, st = g.state;
      const note = g.world.interactables.find((i) => i.type === 'note' && i.noteId === 'intro');
      // the bright frame faces the lit foyer wall from close up, flashlight on, all the lights up
      if (bright) g.tp(note.pos.x - 1.1, note.pos.z + 0.2, -Math.PI / 2 + 0.2, -0.2); else g.tp(0, -12, 0, 0);
      st.flashlightOn = bright; st.battery = 60;
      g.scene.traverse((o) => { if (o.isAmbientLight) o.intensity = bright ? 2.4 : 0.16; if (o.isHemisphereLight) o.intensity = bright ? 1.6 : 0.08; });
      const p = g.camera.position, f = new g.THREE.Vector3();
      g.camera.getWorldDirection(f);
      const d = ahead ? 9 : -9;
      g.hud.setObjective({ text: 'Take the study key from the master bedroom dresser', target: { x: p.x + f.x * d, z: p.z + f.z * d }, room: 'Master bedroom' });
      g.hud.setClock('2 AM');
      g.hud.toast('Flashlight dead. F loads a spare (1 left)', 99);
      g.hud.message('Night two. Sickle is in the signal now. When your screen turns to static, reboot it with R.', 99);
      g.hud.phonePip(true);
      g.sim.step(1 / 60, 4);
      if (!bright) g.hud.setPrompt('Read the note', true);   // nothing to use in the dark hall: show the prompt anyway
    }, { bright, ahead });
    await sleep(400);

    const texts = await page.evaluate((TEXT) => {
      const out = [];
      for (const [label, sel] of TEXT) {
        for (const node of document.querySelectorAll(sel)) {
          const s = getComputedStyle(node);
          if (s.visibility === 'hidden') continue;
          // the element's own text (not a key cap inside it), measured where the glyphs are
          for (const child of node.childNodes) {
            if (child.nodeType !== Node.TEXT_NODE || !child.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(child);
            const r = range.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            out.push({ label, text: child.textContent.trim().replace(/\s+/g, ' ').slice(0, 28), color: s.color, rect: [r.left, r.top, r.width, r.height] });
          }
        }
      }
      return out;
    }, TEXT);

    if (outDir) { mkdirSync(outDir, { recursive: true }); await page.screenshot({ path: join(outDir, `contrast-${name}.png`) }); }
    // the same frame with the text hidden: what is left is each element's background
    await page.addStyleTag({ content: '#hud, #hud *, #interactPrompt, #interactPrompt * { color: transparent !important; } /*contrast-probe*/' });
    const shot = await page.screenshot();
    await page.evaluate(() => { for (const s of document.querySelectorAll('style')) if (s.textContent.includes('contrast-probe')) s.remove(); });

    return page.evaluate(async ({ b64, texts }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      return texts.map((t) => {
        const [x, y, w, h] = t.rect.map(Math.round);
        const d = ctx.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data;
        const px = [];
        for (let i = 0; i < d.length; i += 4) px.push([lum(d[i], d[i + 1], d[i + 2]), d[i], d[i + 1], d[i + 2]]);
        px.sort((a, b) => a[0] - b[0]);
        const bg = px[Math.min(px.length - 1, Math.floor(px.length * 0.95))];
        const m = t.color.match(/[\d.]+/g).map(Number), a = m[3] == null ? 1 : m[3];
        const fg = lum(m[0] * a + bg[1] * (1 - a), m[1] * a + bg[2] * (1 - a), m[2] * a + bg[3] * (1 - a));
        const hi = Math.max(fg, bg[0]), lo = Math.min(fg, bg[0]);
        return { ...t, ratio: (hi + 0.05) / (lo + 0.05), bg: bg.slice(1) };
      });
    }, { b64: shot.toString('base64'), texts });
  };

  const rows = [];
  for (const [name, bright, ahead] of [['dark', false, false], ['dark-mark', false, true], ['bright', true, false], ['bright-mark', true, true]]) {
    for (const r of await frame(name, bright, ahead)) rows.push({ frame: name.split('-')[0], ...r });
  }

  // one line per element and frame: the lowest ratio over its matches
  const worst = new Map();
  for (const r of rows) {
    const key = r.frame + '|' + r.label;
    if (!worst.has(key) || worst.get(key).ratio > r.ratio) worst.set(key, r);
  }
  const labels = [...new Set(rows.map((r) => r.label))];
  let low = 0, least = Infinity;
  console.log(`contrast: HUD text at ${W}x${H}, worst case per element (needs ${NEED}:1)`);
  console.log('  element              dark      bright    sample');
  for (const label of labels) {
    const d = worst.get('dark|' + label), b = worst.get('bright|' + label);
    const show = (r) => (r ? (r.ratio.toFixed(2) + ':1').padEnd(10) : 'not shown ');
    for (const r of [d, b]) if (r) { least = Math.min(least, r.ratio); if (r.ratio < NEED) low++; }
    console.log('  ' + label.padEnd(21) + show(d) + show(b) + ((d || b).text));
  }
  const missing = TEXT.map(([l]) => l).filter((l) => !labels.includes(l));
  if (missing.length) console.log('  never on screen: ' + missing.join(', '));
  if (outDir) writeFileSync(join(outDir, 'contrast.json'), JSON.stringify(rows, null, 1));
  const ok = !low && !missing.length;
  console.log(ok ? `contrast: PASS (${labels.length} elements, lowest ${least.toFixed(2)}:1)` : `contrast: FAIL (${low} under ${NEED}:1, ${missing.length} never shown)`);
  code = ok ? 0 : 1;
} catch (e) {
  console.error('contrast: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
