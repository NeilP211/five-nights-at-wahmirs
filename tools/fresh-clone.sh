#!/usr/bin/env bash
# tools/fresh-clone.sh - prove that a fresh copy of the repo works. Clones the
# current HEAD into a temporary folder (so only committed files travel), then
# in the clone runs the unit tests, serves the game, and plays its first
# seconds as a stranger would: load, NEW GAME, walk. Fails on a console error,
# a missing file, a file whose name differs from the committed one in upper or
# lower case, or a request to any host but the two CDNs index.html names.
#
#   bash tools/fresh-clone.sh          # --keep leaves the clone for a look
#
# Installs nothing: it uses the Playwright this repo already finds (see
# tools/smoke.mjs), or the one on NODE_PATH.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
head="$(git -C "$root" rev-parse HEAD)"
modules="$(cd "$root/tools" && node -p "require('path').dirname(require('path').dirname(require.resolve('playwright/package.json')))" 2>/dev/null)" \
  || { echo 'fresh-clone: needs Playwright: npm i --no-save playwright && npx playwright install chromium' >&2; exit 2; }

tmp="$(mktemp -d "${TMPDIR:-/tmp}/wahmirs-clone.XXXXXX")"
server=''
cleanup() {
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  if [ "${1:-}" = keep ]; then echo "fresh-clone: left in $tmp"; else rm -rf "$tmp"; fi
}
if [ "${1:-}" = --keep ]; then trap 'cleanup keep' EXIT; else trap cleanup EXIT; fi

if [ -n "$(git -C "$root" status --porcelain)" ]; then echo 'note: uncommitted changes are not in the clone'; fi
git clone --quiet --no-local "$root" "$tmp/game"
cd "$tmp/game"
git -c advice.detachedHead=false checkout --quiet "$head"
echo "clone of ${head:0:7}: $(git ls-files | wc -l | tr -d " ") files, $(du -sk -I .git . 2>/dev/null || du -sk --exclude=.git .) $(du -sk .git)" | awk '{ printf "%s %s %s %s %s %.0f MB of files, %.0f MB of history\n", $1, $2, $3, $4, $5, $6 / 1024, $8 / 1024 }'

failed=0
if npm test >"$tmp/test.log" 2>&1; then echo "PASS  unit tests ($(grep -E '^(#|ℹ) pass' "$tmp/test.log" | grep -oE '[0-9]+') passed)"
else echo 'FAIL  unit tests'; grep -E '^not ok|✖' "$tmp/test.log" | head -10; failed=1; fi

port="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
python3 serve.py "$port" >"$tmp/server.log" 2>&1 &
server=$!
git ls-files >"$tmp/files.txt"

cat >"$tmp/visit.cjs" <<'JS'
const { chromium } = require('playwright');
const { readFileSync } = require('fs');
const [, , port, list] = process.argv;
const home = `http://127.0.0.1:${port}`;
const committed = new Set(readFileSync(list, 'utf8').split('\n'));
const CDNS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const problems = [];
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) problems.push(what); };

(async () => {
  for (let i = 0; i < 50; i++) {
    if (await fetch(home).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : [];
  // the full browser: the headless shell has no Pointer Lock, and never asks for a tab icon
  const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', ...gpu] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [], missing = [], hosts = {}, unlisted = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} ${m.location().url || ''}`); });
    // Chromium calls some fetches aborted that had already handed over the whole file; the game's own count, below, decides those
    page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') missing.push(`${r.url()} (${r.failure()?.errorText})`); });
    page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.url()} (${r.status()})`); });
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (!u.protocol.startsWith('http')) return;
      hosts[u.host] = (hosts[u.host] || 0) + 1;
      const file = decodeURIComponent(u.pathname).slice(1) || 'index.html';
      if (u.origin === home && !committed.has(file)) unlisted.push(file);
    });

    const t0 = Date.now();
    await page.goto(home + '/', { waitUntil: 'commit', timeout: 60000 });
    await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('hidden'), null, { timeout: 180000 });
    check(true, `the loading screen finishes (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    const count = () => page.evaluate(() => import('/src/loading.js').then((m) => ({ pending: m.loading.pending, failed: m.loading.failed })));
    let files = await count();
    if (files.pending) console.log(`note: the title came up with ${files.pending} files still to come (it waits 25 s at most)`);
    for (let i = 0; i < 180 && files.pending; i++) { await page.waitForTimeout(1000); files = await count(); }
    check(!files.failed.length && !files.pending, 'every model, texture and sound arrived' + (files.failed.length ? ': not ' + files.failed.join(', ') : ''));

    await page.click('#btnNew');
    const playing = await page.waitForFunction(() => window.__wahmirs.flow.mode() === 'playing', null, { timeout: 60000 }).then(() => true, () => false);
    check(playing, 'NEW GAME starts Night 1 with the mouse captured');
    const at = () => page.evaluate(() => { const g = window.__wahmirs; return { x: g.camera.position.x, z: g.camera.position.z, frame: g.frame, night: g.state.night, lock: !!document.pointerLockElement }; });
    const a = await at();
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(5000);
    const b = await at();
    check(b.lock && Math.hypot(b.x - a.x, b.z - a.z) > 0.5, `W walks (${Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)} m)`);
    check(b.frame - a.frame > 30, `the picture keeps moving (${b.frame - a.frame} frames)`);

    const others = Object.keys(hosts).filter((h) => h !== `127.0.0.1:${port}` && !CDNS.includes(h));
    check(!missing.length, 'no missing file' + missing.map((m) => '\n        ' + m).join(''));
    check(!unlisted.length, 'every local file asked for is committed under that exact name' + [...new Set(unlisted)].map((m) => '\n        ' + m).join(''));
    check(!others.length, 'nothing is loaded from any other host' + others.map((m) => '\n        ' + m).join(''));
    check(!errors.length, 'no console error' + errors.map((m) => '\n        ' + m).join(''));
    console.log('requests: ' + Object.entries(hosts).map(([h, n]) => `${h} ${n}`).join(', '));
  } finally { await browser.close(); }
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.log('FAIL  the visit: ' + String(e.message || e).split('\n')[0]); process.exit(1); });
JS
NODE_PATH="$modules" node "$tmp/visit.cjs" "$port" "$tmp/files.txt" || failed=1

if [ "$failed" = 0 ]; then echo 'fresh-clone: PASS'; else echo 'fresh-clone: FAIL'; fi
exit "$failed"
