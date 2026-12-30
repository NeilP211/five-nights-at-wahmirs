// tools/smoke.mjs - play Nights 1 to 5 in headless, muted Chromium and exit
// non-zero on any failure. Serves the repo on a free port with serve.py, opens
// ?dev=1&smoke=1 (src/smoke.js drives the run) at 320x180 so software WebGL
// stays fast, and prints the steps when the run finishes.
//
//   npm run smoke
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
  ({ chromium } = createRequire(import.meta.url)('playwright'));   // also found through NODE_PATH
} catch {
  console.error('smoke: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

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
  // The real GPU where there is one, so the run draws what ships (on macOS that
  // is ANGLE on Metal). --software forces the software renderer.
  const gpu = process.argv.includes('--software') ? []
    : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--enable-gpu', '--ignore-gpu-blocklist'];
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', ...gpu] });
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`http://127.0.0.1:${port}/?dev=1&smoke=1`);
  await page.waitForFunction(() => window.__smoke && window.__smoke.done, null, { timeout: 360000, polling: 500 });
  const s = await page.evaluate(() => window.__smoke);
  for (const step of s.log) console.log('  ' + step);
  if (!s.ok) {
    console.error('  failure: ' + s.failure);
    for (const e of s.errors.slice(0, 5)) console.error('  error: ' + e);
  }
  console.log(s.ok ? 'smoke: PASS' : 'smoke: FAIL');
  code = s.ok ? 0 : 1;
} catch (e) {
  console.error('smoke: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
