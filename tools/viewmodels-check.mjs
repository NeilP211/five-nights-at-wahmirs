// NODE_PATH set to the directory containing Playwright, then run
// node tools/viewmodels-check.mjs /absolute/path/to/scratch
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
const output = resolve(process.argv[2] || tmpdir() + '/viewmodels-check');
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
const url = 'http://127.0.0.1:' + port + '/dev/viewmodels-demo.html';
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
  if (!ready) throw new Error('Timed out serving the viewmodels demo');
  const args = ['--mute-audio','--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'];
  browser = await chromium.launch({headless:true,args});
  const page = await browser.newPage({viewport:{width:1440,height:810}});
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) throw new Error('WebGL2 unavailable');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  console.log('WebGL renderer',gpu);
  if (/swiftshader|llvmpipe/i.test(gpu)) throw new Error('Hardware rendering unavailable');
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('requestfailed',r => errors.push(r.url() + ' ' + r.failure().errorText));
  page.on('console',msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  for (let shot=1; shot<=10; shot++) {
    await page.goto(url+'?shot='+shot);
    if (errors.length) throw new Error(errors.join('\n'));
    await page.waitForFunction(() => window.__vmReport,null,{timeout:30000});
    const report = await page.evaluate(() => window.__vmReport);
    if (shot === 1 || !report.ok) console.log(JSON.stringify(report,null,2));
    const totals = report.triangles.byItem;
    for (const name of ['pistol','shotgun','fireAxe','phone','flashlight']) {
      if (!(totals[name]>0 && totals[name]<=3500)) errors.push(name+' outside triangle budget');
    }
    if (!report.ok || errors.length) throw new Error(['Validation failed',...errors].join('\n'));
    const path = resolve(output,'viewmodels-'+shot+'.png');
    await page.screenshot({path});
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(path);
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
