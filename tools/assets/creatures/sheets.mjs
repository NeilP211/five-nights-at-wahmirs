// tools/assets/creatures/sheets.mjs - contact sheets of the creatures, rendered
// by creature-viewer.html in headless Chromium on the real GPU.
//
//   NODE_PATH=<deps>/node_modules node tools/assets/creatures/sheets.mjs \
//     --stage <folder with the .glb files> --out <folder for creature-*.jpg> [--only clips,cast,lineup,skin]
//     [--cast jeyan,stalker] [--clips idle,walk] [--light flash|studio] [--per 5]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { withPage, require, args } from './lib.mjs';
const sharp = require('sharp');

const stage = resolve(args('stage'));
const out = resolve(args('out'));
const only = args('only', 'clips,cast,lineup,skin').split(',');
const castFilter = args('cast', '');
mkdirSync(out, { recursive: true });

const CELL_W = 384, CELL_H = 480, LABEL_H = 22;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (text, w, h = LABEL_H) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#111"/>` +
  `<text x="6" y="${h - 6}" font-family="Menlo, monospace" font-size="13" fill="#d8d8d0">${esc(text)}</text></svg>`);

// rows: [{ label, cells: [jpegBuffer] }] -> one jpeg
async function sheet(file, rows, cellW = CELL_W, cellH = CELL_H) {
  const cols = Math.max(...rows.map((r) => r.cells.length));
  const W = cols * cellW, H = rows.length * (cellH + LABEL_H);
  const layers = [];
  rows.forEach((row, r) => {
    const top = r * (cellH + LABEL_H);
    layers.push({ input: label(row.label, W), top, left: 0 });
    row.cells.forEach((buf, c) => layers.push({ input: buf, top: top + LABEL_H, left: c * cellW }));
  });
  await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite(layers).jpeg({ quality: 88 }).toFile(join(out, file));
  console.log('sheet', join(out, file), `${W}x${H}`);
}

await withPage({ stage }, async (page, base, errors) => {
  await page.goto(base + '/tools/assets/creature-viewer.html?auto=0&base=/__x/stage/');
  await page.waitForFunction(() => window.viewer && window.viewer.ready && window.viewer.envReady, null, { timeout: 60000 });
  const shot = async () => {
    await page.evaluate(() => { window.viewer.render(); window.viewer.render(); });
    return page.screenshot({ type: 'jpeg', quality: 92 });
  };
  const cam = (pos, target, fov) => page.evaluate(([p, t, f]) => window.viewer.camera_(p, t, f), [pos, target, fov]);
  const light = (mode) => page.evaluate((m) => window.viewer.light(m), mode);
  const settle = () => page.waitForTimeout(350);   // textures decode off the main thread

  // ---- every clip of every file, five frames each ----
  if (only.includes('clips')) {
    for (const [kind, tag] of [['raw_cumshas', 'cumshas'], ['raw_m', 'humanoid'], ['raw_f', 'humanoid_f']]) {
      if (castFilter && !castFilter.split(',').includes(kind)) continue;
      await page.evaluate(() => window.viewer.clear());
      let info;
      try { info = await page.evaluate((k) => window.viewer.add({ id: 'a', cast: k }), kind); } catch (e) { console.log('skip', kind, String(e.message).split('\n')[0]); continue; }
      await light(args('light', 'flash'));
      await cam([1.5, 1.5, 2.9], [0, 1.05, 0], 50);
      await settle();
      const rows = [];
      const wanted = args('clips', '') ? args('clips').split(',') : null;
      for (const c of info.clips) {
        if (wanted && !wanted.includes(c.name)) continue;
        const cells = [];
        let hi = 0, lo = 0;
        for (let i = 0; i < 5; i++) {
          const t = c.duration * i / 4;
          await page.evaluate(([n, tt]) => window.viewer.pose('a', n, tt), [c.name, t]);
          const m = await page.evaluate(() => window.viewer.measure('a'));
          hi = Math.max(hi, m.max[1]); lo = Math.min(lo, m.min[1]);
          cells.push(await shot());
        }
        rows.push({ label: `${tag}: ${c.name}  ${c.duration.toFixed(2)} s  frames at 0, 25, 50, 75, 100%  top ${hi.toFixed(2)} m  lowest ${lo.toFixed(2)} m`, cells });
      }
      const per = Number(args('per', '5'));
      for (let i = 0; i < rows.length; i += per) {
        const n = rows.length > per ? `-${1 + i / per}` : '';
        await sheet(`creature-clips-${tag}${n}.jpg`, rows.slice(i, i + per));
      }
    }
  }
  const add = (opts) => page.evaluate((o) => window.viewer.add(o), opts);
  const pose = (id, clip, frac) => page.evaluate(([i, c, f]) => { const d = window.viewer.pose(i, c, 0); window.viewer.pose(i, c, d * f); }, [id, clip, frac]);
  const frameOn = (id, mode, yaw = 0) => page.evaluate(([i, m, y]) => window.viewer.frame(i, m, y), [id, mode, yaw]);
  const height = async (id) => { const m = await page.evaluate((i) => window.viewer.measure(i), id); return m.max[1] - Math.min(0, m.min[1]); };
  const MEMBERS = ['cumshas', 'jeyan', 'stalker', 'shambler', 'shambler_b', 'shambler_c', 'screamer', 'cumbert'].filter((k) => !castFilter || castFilter.split(',').includes(k));

  // ---- each cast member dressed: flashlight, close, mid stride, and as a backlit outline ----
  if (only.includes('cast')) {
    const rows = [];
    for (const kind of MEMBERS) {
      await page.evaluate(() => window.viewer.clear());
      await add({ id: 'a', cast: kind });
      const moving = kind === 'cumbert' ? 'walk' : 'hunt';
      const cells = [];
      await pose('a', 'idle', 0.3); const h = await height('a');
      await light('flash'); await frameOn('a', 'full'); await settle(); cells.push(await shot());
      await frameOn('a', 'bust'); cells.push(await shot());
      await pose('a', moving, 0.2); await frameOn('a', 'full', 0.5); cells.push(await shot());
      await pose('a', 'idle', 0.3); await light('back'); await frameOn('a', 'full'); cells.push(await shot());
      await pose('a', moving, 0.2); cells.push(await shot());
      rows.push({ label: `${kind}: ${h.toFixed(2)} m standing.  flashlight at 3 m | zoomed on the head | ${moving}, three quarter | backlit idle | backlit ${moving}`, cells });
    }
    for (let i = 0; i < rows.length; i += 4) await sheet(`creature-cast-${1 + i / 4}.jpg`, rows.slice(i, i + 4));
  }

  // ---- everyone side by side: outlines only, then under even light ----
  if (only.includes('lineup')) {
    await page.setViewportSize({ width: 1920, height: 760 });
    await page.evaluate(() => window.viewer.clear());
    const xs = MEMBERS.map((_, i) => (i - (MEMBERS.length - 1) / 2) * 1.45);
    for (let i = 0; i < MEMBERS.length; i++) await add({ id: MEMBERS[i], cast: MEMBERS[i], x: xs[i], z: 0.5 });
    const strips = [];
    for (const [mode, state, frac] of [['wall', 'idle', 0.3], ['wall', 'walk', 0.2], ['dark', 'idle', 0.3]]) {
      for (const k of MEMBERS) await pose(k, state, frac);
      await light(mode);
      await cam([0, 1.5, 9.5], [0, 1.2, 0], 34);
      await settle();
      strips.push({ label: `${MEMBERS.join(' | ')}   (${state}, ${mode === 'wall' ? 'lit wall behind' : 'lamp and moon only, no flashlight'})`, cells: [await shot()] });
    }
    await sheet('creature-lineup.jpg', strips, 1920, 760);
    await page.setViewportSize({ width: CELL_W, height: CELL_H });
  }

  // ---- the skin treatment, before and after ----
  if (only.includes('skin')) {
    const rows = [];
    for (const [kind, label] of [['shambler', 'humanoid.glb as the shambler'], ['screamer', 'humanoid_f.glb as the screamer'], ['jeyan', 'humanoid.glb as Jeyan'], ['cumshas', 'cumshas.glb']]) {
      const cells = [];
      for (const [skin, reshape] of [[false, false], [true, true]]) {
        await page.evaluate(() => window.viewer.clear());
        await add({ id: 'a', cast: kind, skin, reshape });
        await pose('a', kind === 'cumshas' ? 'idle' : 'talk', 0.3);
        await light('flash'); await frameOn('a', 'full'); await settle(); cells.push(await shot());
        await frameOn('a', 'bust'); cells.push(await shot());
      }
      rows.push({ label: `${label}:  source body and source material (full, zoomed) | reshaped and skinned (full, zoomed)`, cells });
    }
    await sheet('creature-skin-before-after.jpg', rows);
  }

  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
}, { width: CELL_W, height: CELL_H });
