// tools/assets/hero/sheet.mjs - load every staged hero model in the three.js the
// game uses (r160 from the CDN, GLTFLoader plus the meshopt decoder), measure it,
// and draw a contact sheet with a 1.7 m person for scale and a close-up inset.
//
//   node sheet.mjs <models dir> <sheet.jpg> <report.json>
//
// Needs Playwright (NODE_PATH or npm i --no-save playwright), sharp and python3.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const { chromium } = createRequire(import.meta.url)('playwright');
const [dir, sheet, report] = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => /^hero_.*\.glb$/.test(f)).sort();
const W = 620, H = 380, INSET = 200, COLS = 4;

const page0 = `<!doctype html><body style="margin:0"><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment()).texture;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const grey = new THREE.MeshStandardMaterial({ color: 0x3d6fa5, roughness: 0.9 });
function person() {
  const g = new THREE.Group(), add = (geo, x, y) => { const m = new THREE.Mesh(geo, grey); m.position.set(x, y, 0); m.castShadow = true; g.add(m); };
  add(new THREE.SphereGeometry(0.115, 24, 16), 0, 1.585); add(new THREE.CapsuleGeometry(0.17, 0.36, 6, 20), 0, 1.13);
  add(new THREE.CapsuleGeometry(0.075, 0.72, 6, 14), -0.095, 0.435); add(new THREE.CapsuleGeometry(0.075, 0.72, 6, 14), 0.095, 0.435);
  add(new THREE.CapsuleGeometry(0.05, 0.55, 6, 12), -0.24, 1.03); add(new THREE.CapsuleGeometry(0.05, 0.55, 6, 12), 0.24, 1.03);
  return g;
}
window.test = async (file, w, h) => {
  const { scene: model } = await loader.loadAsync('/m/' + file);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x6a6d70); scene.environment = env;
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 5, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x55585b, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  scene.add(model);
  const info = { tris: 0, draws: 0, materials: new Set(), textures: 0, nodes: [], bones: 0, badNormals: 0 };
  model.traverse((o) => {
    if (/door|lid/.test(o.name) && !o.isMesh) info.nodes.push(o.name);
    if (o.isBone) info.bones++;
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    info.tris += o.geometry.index.count / 3; info.draws++; info.materials.add(o.material);
    const n = o.geometry.attributes.normal; for (let i = 0; i < n.count; i++) if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 0.5)) info.badNormals++;
  });
  for (const m of info.materials) for (const k of ['map', 'normalMap', 'roughnessMap']) if (m[k]) { info.textures++; if (!m[k].image?.width) throw new Error('texture did not decode'); }
  info.materials = info.materials.size;
  const box = new THREE.Box3().setFromObject(model, true), size = box.getSize(new THREE.Vector3());
  Object.assign(info, { size: size.toArray(), min: box.min.toArray(), max: box.max.toArray() });
  const shoot = (target, reach, dir, sw, sh) => {
    r.setSize(sw, sh, false);
    const cam = new THREE.PerspectiveCamera(28, sw / sh, 0.01, 60);
    cam.position.copy(target).addScaledVector(new THREE.Vector3(...dir).normalize(), reach); cam.lookAt(target);
    r.render(scene, cam); return r.domElement.toDataURL('image/png').split(',')[1];
  };
  const shots = [];
  const man = person(); man.position.set(-size.x / 2 - 0.45, 0, 0); scene.add(man);
  const all = new THREE.Box3().setFromObject(scene.children.includes(man) ? man : model).union(box), s2 = all.getBoundingSphere(new THREE.Sphere());
  shots.push(shoot(s2.center, s2.radius * 4.1, [0.55, 0.3, 1], w, h));
  scene.remove(man);
  const s1 = box.getBoundingSphere(new THREE.Sphere());
  shots.push(shoot(s1.center, s1.radius * 4.2, [0.55, 0.3, 1], 190, 170));
  if (info.nodes.length) {
    model.getObjectByName('door_left').rotation.y = -1.9; model.getObjectByName('door_right').rotation.y = 1.2;
    shots.push(shoot(s1.center, s1.radius * 4.2, [0.1, 0.2, 1], 190, 170));
  }
  return { info, shots };
};
window.ready = true;
</script>`;

const server = createServer((q, s) => {
  if (q.url === '/') { s.setHeader('content-type', 'text/html'); return s.end(page0); }
  try { s.end(readFileSync(join(dir, q.url.replace('/m/', '')))); } catch { s.statusCode = 404; s.end(); }
}).listen(0, '127.0.0.1');
await new Promise((res) => server.once('listening', res));
const browser = await chromium.launch({ headless: true, args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results = {}, layers = [], problems = [];
let current = '';
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/favicon|ReadPixels/.test(m.text() + m.location().url)) problems.push(current + ': ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => problems.push(current + ': ' + e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  for (const [i, f] of files.entries()) {
    current = f;
    const { info, shots } = await page.evaluate(([a, w, h]) => window.test(a, w, h), [f, W - INSET, H - 24]);
    results[f] = info;
    const x = (i % COLS) * (W + 4), y = Math.floor(i / COLS) * (H + 4);
    layers.push({ input: Buffer.from(shots[0], 'base64'), left: x, top: y + 24 });
    shots.slice(1).forEach((s, k) => layers.push({ input: Buffer.from(s, 'base64'), left: x + W - INSET + 6, top: k ? y + H - 172 : y + 24 }));
    const kb = Math.round(readFileSync(join(dir, f)).length / 1000);
    layers.push({ input: Buffer.from(`<svg width="${W}" height="24"><text x="4" y="17" font-family="Arial" font-size="14" fill="#fd6">${f}  ${kb} KB  ${info.tris} tris  ${info.size.map((v) => v.toFixed(2)).join(' x ')} m</text></svg>`), left: x, top: y });
  }
} finally {
  await browser.close(); server.close();
}
await sharp({ create: { width: COLS * (W + 4), height: Math.ceil(files.length / COLS) * (H + 4), channels: 3, background: '#151515' } }).composite(layers).jpeg({ quality: 86 }).toFile(sheet);
writeFileSync(report, JSON.stringify({ three: 'r160', loaded: Object.keys(results).length, of: files.length, problems, results }, null, 1));
console.log(`loaded ${Object.keys(results).length} of ${files.length} in three r160, ${problems.length} console problems`);
for (const p of problems) console.log('  ' + p);
