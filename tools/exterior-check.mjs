// NODE_PATH set to the directory containing Playwright, then run
// node tools/exterior-check.mjs /absolute/path/to/scratch
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('..',import.meta.url));
const output = resolve(process.argv[2] || tmpdir() + '/exterior-check');
const inRepo = path => (path + sep).startsWith(root);
if (inRepo(output)) throw new Error('Choose a screenshot directory outside the repository');
await mkdir(output,{recursive:true});
if (inRepo(await realpath(output))) throw new Error('Screenshot directory points into the repository');

const port = await new Promise((res,rej) => {
  const probe = createServer();
  probe.once('error',rej);
  probe.listen(0,'127.0.0.1',() => {
    const {port} = probe.address();
    probe.close(() => res(port));
  });
});
const url = 'http://127.0.0.1:' + port + '/dev/exterior-demo.html';
const server = spawn('python3',['serve.py',String(port)],{cwd:root,stdio:'ignore'});
let browser;
try {
  let ready = false;
  for (let i=0; i<60; i++) {
    if (server.exitCode !== null) throw new Error('serve.py exited before startup');
    ready = (await fetch(url,{method:'HEAD'}).catch(()=>null))?.ok;
    if (ready) break;
    await sleep(100);
  }
  if (!ready) throw new Error('Timed out serving the exterior demo');
  const args = ['--mute-audio','--enable-gpu','--ignore-gpu-blocklist'];
  if (process.platform === 'darwin') args.push('--use-angle=metal');
  browser = await chromium.launch({headless:true,args});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const night = [];
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('requestfailed',r => errors.push(r.url() + ' ' + r.failure().errorText));
  page.on('console',msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  for (let shot=1; shot<=6; shot++) {
    await page.goto(url+'?shot='+shot);
    if (errors.length) throw new Error(errors.join('\n'));
    await page.waitForFunction(() => window.__extReport,null,{timeout:30000});
    const report = await page.evaluate(() => window.__extReport);
    if (shot === 1 || !report.ok) console.log(JSON.stringify(report,null,2));
    if (!report.ok || errors.length) throw new Error(['Validation failed',...errors].join('\n'));
    if (report.triangles<=0 || report.triangles>25000 || report.drawCalls<=0 || report.drawCalls>12) {
      throw new Error('Invalid exterior budget');
    }
    // Force a synchronous frame before sampling the non-preserved drawing buffer.
    const light = await page.evaluate(() => {
      window.dispatchEvent(new Event('resize'));
      const gl = document.querySelector('canvas').getContext('webgl2');
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const rgba = new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL readback failed');
      let sum = 0;
      for (let i=0; i<rgba.length; i+=4) sum += rgba[i+1];
      return sum/(w*h);
    });
    if (shot<=3) night.push(light);
    else if (light<night[shot-4]+5) throw new Error('Missing lightning in shot '+shot);
    const path = resolve(output,'exterior-'+shot+'.png');
    await page.screenshot({path});
    console.log(path);
    if (errors.length) throw new Error(errors.join('\n'));
  }
} finally {
  try {
    await browser?.close();
  } finally {
    if (server.exitCode === null && server.signalCode === null) {
      await new Promise(done => {
        server.once('close',done);
        server.kill();
      });
    }
  }
}
