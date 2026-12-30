// tools/audio/measure.mjs - render the game's sounds offline in headless,
// muted Chromium and save them as WAV files for tools/audio/analyze.py.
//
//   NODE_PATH=<folder with playwright> node tools/audio/measure.mjs <out_dir> [name ...] [--block=file.mp3]
//
// It serves the repo with serve.py, opens tools/audio/harness.html (which
// builds a fresh AudioEngine on an OfflineAudioContext per sound, places the
// listener at ear height facing the source, and plays the sound through the
// engine's real buses, panner, reverb and master chain) and writes
// <out_dir>/<name>.wav plus meta.json. --block makes one sample file fail to
// load, to show the synthesizer takes over.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--'));
if (!outDir) { console.error('usage: measure.mjs <out_dir> [name ...] [--block=file.mp3]'); process.exit(2); }
const block = args.filter((a) => a.startsWith('--block=')).map((a) => a.slice(8));
const wanted = args.filter((a) => !a.startsWith('--')).slice(1);
mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let code = 1;
// a headless browser that never comes up must not hang the run for ever
const watchdog = setTimeout(() => {
  console.error('measure: FAIL (timed out)');
  server.kill();
  Promise.resolve(browser && browser.close()).finally(() => process.exit(1));
}, 300000);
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
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  for (const f of block) await page.route('**/assets/audio/' + f, (r) => r.abort());
  await page.goto(`http://127.0.0.1:${port}/tools/audio/harness.html`);
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
  const names = wanted.length ? wanted : await page.evaluate(() => window.__measure.names);
  const meta = {};
  for (const name of names) {
    const r = await page.evaluate((n) => window.__measure.run(n), name);
    if (r.error) { console.error(r.error); continue; }
    writeFileSync(join(outDir, name + '.wav'), Buffer.from(r.wav, 'base64'));
    meta[name] = { dur: r.dur, loop: r.loop, skip: r.skip, peak: r.peak, stats: r.stats };
    const how = Object.keys(r.stats.sample).length ? 'sample' : 'synth';
    console.log(`${name.padEnd(40)} peak ${r.peak.toFixed(3)}  ${how}${Object.keys(r.stats.synth).length ? ' (synth: ' + Object.keys(r.stats.synth).join(',') + ')' : ''}`);
  }
  writeFileSync(join(outDir, 'meta.json'), JSON.stringify(meta, null, 1));
  if (errors.length) { for (const e of errors) console.error('page error: ' + e); } else code = 0;
} catch (e) {
  console.error('measure: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  clearTimeout(watchdog);
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
