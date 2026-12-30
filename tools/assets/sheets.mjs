// tools/assets/sheets.mjs - load every .glb in a folder through
// tools/assets/viewer.html (three r160, GLTFLoader + MeshoptDecoder) in
// headless, muted Chromium, write what was measured, and lay the renders out
// as labelled contact sheets of 12.
//
//   node tools/assets/sheets.mjs --dir models --out <sheetDir> [--prefix furniture]
//        [--view quarter|front|side|top] [--list tools/assets/furniture-library.json]
//        [--measure <file.json>] [--shots <dir>]
//
// With --finishes tools/assets/finishes-library.json it renders surface sets
// instead: --dir then holds one folder per slug (diff, nor_gl and arm JPEGs)
// and each is shown on a 3 m wall panel at its real tile size.
//
// --dir is relative to the repo root (serve.py serves the repo), so link or
// copy staged models into the worktree first (untracked). --list picks the
// models and their order (without it: every .glb, alphabetical). Exits non-zero
// if any model fails to load or logs a console error.
//
// Needs python3 and Playwright with its Chromium (see tools/smoke.mjs).

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const args = process.argv.slice(2);
const opt = { dir: 'models', prefix: 'furniture', view: 'quarter' };
for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, '')] = args[i + 1];
if (!opt.out) {
  console.error('usage: sheets.mjs --dir models --out <sheetDir> [--prefix p] [--view v] [--list json] [--measure file] [--shots dir]');
  process.exit(2);
}

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));   // also found through NODE_PATH
} catch {
  console.error('sheets: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

let files = readdirSync(join(root, opt.dir)).filter((f) => f.endsWith('.glb')).sort();
const finishes = opt.finishes ? JSON.parse(readFileSync(opt.finishes, 'utf8')) : null;
if (finishes) {
  files = finishes.map((f) => f.slug);
} else if (opt.list) {
  const order = JSON.parse(readFileSync(opt.list, 'utf8')).map((e) => e.slug.toLowerCase() + '.glb');
  files = order.filter((f) => files.includes(f));   // the folder may hold other agents' models too
}

const CELL = { w: 480, h: 400 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let bad = 0;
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
  const page = await browser.newPage({ viewport: { width: CELL.w, height: CELL.h } });
  let errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  mkdirSync(opt.out, { recursive: true });
  if (opt.shots) mkdirSync(opt.shots, { recursive: true });
  const measured = [];
  const cells = [];
  for (const file of files) {
    errors = [];
    const finish = finishes && finishes.find((f) => f.slug === file);
    const what = finish
      ? `finish=/${opt.dir}/${file}/${file}&tile=${[].concat(finish.tileMeters).join(',')}`
      : `model=/${opt.dir}/${file}`;
    await page.goto(`http://127.0.0.1:${port}/tools/assets/viewer.html?view=${opt.view}&${what}`);
    await page.waitForFunction(() => window.__viewer && window.__viewer.done, null, { timeout: 60000 });
    const v = await page.evaluate(() => window.__viewer);
    if (v.error) errors.push(v.error);
    const shot = await page.screenshot({ type: 'jpeg', quality: 90 });
    if (opt.shots) writeFileSync(join(opt.shots, file.replace(/\.glb$/, '.jpg')), shot);
    const bytes = finish
      ? ['diff', 'nor_gl', 'arm'].reduce((n, m) => n + statSync(join(root, opt.dir, file, `${file}_${m}_1k.jpg`)).size, 0)
      : statSync(join(root, opt.dir, file)).size;
    measured.push({ file, bytes, loaded: !v.error, errors: [...errors], ...(v.info || {}) });
    if (errors.length) { bad++; console.error('FAIL', file, errors[0]); }
    const b = v.info && v.info.bbox;
    const dims = b ? b.max.map((n, k) => (n - b.min[k]).toFixed(2)) : ['?', '?', '?'];
    cells.push({
      img: 'data:image/jpeg;base64,' + shot.toString('base64'),
      name: file,
      line: finish
        ? `${(bytes / 1024).toFixed(0)} KB | one repeat = ${[].concat(finish.tileMeters).join(' x ')} m | panel is 3 x 3 m`
        : `${v.info ? Math.round(v.info.triangles).toLocaleString('en-US') : '?'} tris | ${(bytes / 1024).toFixed(0)} KB | ` +
          `${dims[0]} w x ${dims[1]} h x ${dims[2]} d m`,
      bad: errors.length > 0,
    });
  }
  if (opt.measure) writeFileSync(opt.measure, JSON.stringify(measured, null, 1));

  // Contact sheets: 4 x 3 cells, each with the file name and its numbers.
  await page.setViewportSize({ width: CELL.w * 4, height: (CELL.h + 54) * 3 });
  const sheets = Math.ceil(cells.length / 12);
  for (let s = 0; s < sheets; s++) {
    const html = `<body style="margin:0;background:#16181a;font:15px Helvetica,Arial,sans-serif;color:#e9e6dc">
      <div style="display:grid;grid-template-columns:repeat(4,${CELL.w}px)">` +
      cells.slice(s * 12, s * 12 + 12).map((c) => `<div style="height:${CELL.h + 54}px">
        <img src="${c.img}" width="${CELL.w}" height="${CELL.h}" style="display:block">
        <div style="padding:5px 8px 0;font-weight:bold;font-size:17px;color:${c.bad ? '#ff6b5e' : '#ffd98a'}">${c.name}</div>
        <div style="padding:1px 8px">${c.line}</div></div>`).join('') + '</div></body>';
    await page.setContent(html);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    const path = join(opt.out, `${opt.prefix}-${s + 1}.jpg`);
    await page.screenshot({ path, type: 'jpeg', quality: 86 });
    console.log(path);
  }
  console.log(`${files.length} ${finishes ? 'surface sets' : 'models'}, ${files.length - bad} loaded clean in three r160, ${bad} with errors`);
} catch (e) {
  bad++;
  console.error('sheets: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(bad ? 1 : 0);
