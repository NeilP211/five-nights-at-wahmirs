// tools/scenarios.mjs - run the scripted scenarios in headless, muted Chromium
// and exit non-zero if any fails. Serves the repo on a free port with serve.py
// and opens ?dev=1&scenario=<name> at 320x180, one fresh page load per scenario
// (src/dev/scenarios/ holds the registry, the harness and the scenarios).
//
//   npm run scenarios
//   node tools/scenarios.mjs [--only a,b] [--list]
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
  console.error('scenarios: needs Playwright: npm i --no-save playwright && npx playwright install chromium');
  process.exit(2);
}

const argv = process.argv.slice(2);
const listOnly = argv.includes('--list');
const onlyAt = argv.indexOf('--only');
const only = onlyAt >= 0 ? (argv[onlyAt + 1] || '').split(',').filter(Boolean) : null;
const TIMEOUT = 120000;   // real milliseconds one scenario may take

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = await new Promise((res) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
});
const server = spawn('python3', ['serve.py', String(port)], { cwd: root, stdio: 'ignore' });
let browser = null;
let code = 1;

// load one scenario in a fresh page and return its verdict
async function load(name) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
  let s;
  try {
    await page.goto(`http://127.0.0.1:${port}/?dev=1&scenario=${encodeURIComponent(name)}`, { timeout: TIMEOUT });   // a busy machine can take longer than the default 30 s to load the page
    await page.waitForFunction(() => window.__scenario && window.__scenario.done, null, { timeout: TIMEOUT, polling: 100 });
    s = await page.evaluate(() => window.__scenario);
  } catch (e) {
    s = (await page.evaluate(() => window.__scenario).catch(() => null)) || { failures: [], info: {} };
    s.failures.push('did not finish: ' + String(e.message || e).split('\n')[0]);
  }
  // errors from before the in-page runner was listening (a module that failed to load)
  for (const e of pageErrors) if (!s.failures.some((f) => f.includes(e))) s.failures.push('page error: ' + e);
  s.ok = s.failures.length === 0;
  await page.close();
  return s;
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
  // The real GPU where there is one, so the run draws what ships (on macOS that
  // is ANGLE on Metal). --software forces the software renderer.
  const gpu = process.argv.includes('--software') ? []
    : process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--enable-gpu', '--ignore-gpu-blocklist'];
  browser = await chromium.launch({ headless: true, args: ['--mute-audio', ...gpu] });

  const listing = await load('__list');
  for (const f of listing.failures) console.error('  ' + f);
  const names = listing.names || [];
  if (listOnly) {
    for (const n of names) console.log(n);
    code = listing.ok ? 0 : 1;
  } else {
    let failed = listing.ok ? 0 : 1;
    const todo = only || names;
    for (const name of todo) {
      const t0 = Date.now();
      const s = await load(name);
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`${s.ok ? 'PASS' : 'FAIL'}  ${name}  (${secs}s)`);
      for (const f of s.failures) console.log('      ' + f.split('\n').join('\n      '));
      if (Object.keys(s.info || {}).length) console.log('      info: ' + JSON.stringify(s.info));
      if (!s.ok) failed++;
    }
    console.log(failed ? `scenarios: FAIL (${failed} of ${todo.length} failed)` : `scenarios: PASS (${todo.length})`);
    code = failed ? 1 : 0;
  }
} catch (e) {
  console.error('scenarios: FAIL (' + String(e.message || e).split('\n')[0] + ')');
} finally {
  if (browser) await browser.close();
  server.kill();
}
process.exit(code);
