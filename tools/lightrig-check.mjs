// NODE_PATH set to the directory containing Playwright, then run
// node tools/lightrig-check.mjs /absolute/path/to/scratch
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
const output = resolve(process.argv[2] || tmpdir() + '/lightrig-check');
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
const url = 'http://127.0.0.1:' + port + '/dev/lightrig-demo.html';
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
  if (!ready) throw new Error('Timed out serving the light rig demo');
  const args = ['--mute-audio','--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'];
  let page;
  for (const options of [
    {headless:true,args},
    {headless:true,chromiumSandbox:false,args:[...args,'--no-sandbox']},
    {headless:true,chromiumSandbox:false,args:['--mute-audio','--no-sandbox','--enable-unsafe-swiftshader']},
  ]) {
    try {
      browser = await chromium.launch(options);
      page = await browser.newPage({viewport:{width:1440,height:900}});
      if (!await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))) {
        throw new Error('WebGL unavailable');
      }
      break;
    } catch (error) {
      const lines = error.message.split('\n');
      console.warn(lines.find(line => line.includes('FATAL:')) || lines[0]);
      await browser?.close();
      browser = null;
    }
  }
  if (!browser) throw new Error('Chromium could not start with WebGL');
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('requestfailed',r => errors.push(r.url() + ' ' + r.failure().errorText));
  page.on('console',msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  for (let shot=1; shot<=8; shot++) {
    await page.goto(url+'?shot='+shot);
    if (errors.length) throw new Error(errors.join('\n'));
    await page.waitForFunction(() => window.__rigReport,null,{timeout:30000});
    const report = await page.evaluate(() => window.__rigReport);
    if (shot === 1 || !report.ok) console.log(JSON.stringify(report,null,2));
    if (!report.ok || errors.length) throw new Error(['Validation failed',...errors].join('\n'));
    const path = resolve(output,'lightrig-'+shot+'.png');
    await page.screenshot({path});
    console.log(path);
  }
  await page.goto(url+'?walk=1');
  await page.waitForFunction(() => window.__rigReport,null,{timeout:60000});
  const report = await page.evaluate(() => window.__rigReport);
  console.log(JSON.stringify(report,null,2));
  const samples = report.programSamples;
  if (!report.ok || !report.lightCountStable || report.maxPointLights !== 8 ||
      report.maxSpotLights !== 3 || samples.length !== 20 || !samples[0] ||
      new Set(samples).size !== 1 || errors.length) {
    throw new Error(['Walk validation failed',...errors].join('\n'));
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
