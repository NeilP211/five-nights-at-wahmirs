// tools/assets/creatures/lib.mjs - shared helpers for the creature asset
// scripts: serve the repo with serve.py on a free port, open headless muted
// Chromium on the real GPU, and map extra folders into the page as /__x/<name>/.
//
// The scripts need Playwright plus @gltf-transform/core, @gltf-transform/functions,
// @gltf-transform/extensions and sharp. They are not repo dependencies: install
// them in any folder and point NODE_PATH at its node_modules.

import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';

export const require = createRequire(import.meta.url);   // also searches NODE_PATH
export const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const args = (() => {
  const argv = process.argv.slice(2);
  return (name, dflt) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : dflt; };
})();

// Runs fn(page, baseUrl) in a fresh page. mounts: { name: absoluteFolder } is
// served read-only at /__x/<name>/... so raw sources never enter the repo.
export async function withPage(mounts, fn, viewport = { width: 1280, height: 720 }) {
  const { chromium } = require('playwright');
  const port = await new Promise((res) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const server = spawn('python3', ['serve.py', String(port)], { cwd: repoRoot, stdio: 'ignore' });
  let browser = null;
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
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route((url) => url.pathname.startsWith('/__x/'), (route) => {
      const rest = decodeURIComponent(new URL(route.request().url()).pathname.split('/__x/')[1] || '');
      const [name, ...tail] = rest.split('/');
      const dir = mounts[name];
      const file = dir ? normalize(join(dir, ...tail)) : '';
      if (!dir || !file.startsWith(normalize(dir)) || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({ path: file });
    });
    try {
      return await fn(page, `http://127.0.0.1:${port}`, errors);
    } catch (e) {
      if (errors.length) console.error('page errors:\n  ' + [...new Set(errors)].join('\n  '));
      throw e;
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}
