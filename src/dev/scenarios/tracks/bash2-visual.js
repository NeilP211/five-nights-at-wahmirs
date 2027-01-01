// dev/scenarios/tracks/bash2-visual.js - scenarios for things the second visual inspection measured.
// See ../index.js for how to register one and ../harness.js for the helpers.
//
// Each of these fails on the build the inspector looked at (978158a) and says
// what it measured. The two that read pixels need the GPU: on the software
// renderer they say so and stop.

import { scenario } from '../index.js';
import { loading } from '../../../loading.js';
import { ROOMS, WINDOWS, WT } from '../../../world/layout.js';
import { faceOf } from '../../../enemies/body.js';
import { rig } from '../../../enemies/rig.js';

const W = 320, H = 180;
const BRASS = 0x9a7444;   // the metal of the light fittings (world/lights.js)
const CROWN = 0.25;  // meters from the middle of a face to the top of the head (the stalker's crown, measured, is at 2.29)

// the house with everything in it and nobody else about
async function dressedHouse(t, seed) {
  const g = t.start({ seed, god: true });
  t.freezeNight();
  t.clearEnemies();
  await g.loaded;
  await loading.ready;
  await g.world.dressing.ready;
  t.step(0.5);
  return g;
}

// draw a frame now and read it back, W by H: luma(x, y) of a pixel
function picture(g) {
  g.postfx.update(0, { ca: 0, vignette: 0, grain: 0, damage: 0 });
  g.postfx.render(0, {});
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(g.renderer.domElement, 0, 0, W, H);   // same task: the canvas still holds the frame
  const px = ctx.getImageData(0, 0, W, H).data;
  return { luma: (x, y) => { const o = 4 * (y * W + x); return 0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]; } };
}

// mean brightness of the picture at the world points given (those in view)
function lumaAt(g, p, points) {
  const v = new g.THREE.Vector3();
  let sum = 0, n = 0;
  g.camera.updateMatrixWorld();
  for (const [x, y, z] of points) {
    v.set(x, y, z).project(g.camera);
    const px = Math.round((v.x + 1) / 2 * W), py = Math.round((1 - v.y) / 2 * H);
    if (v.z > 1 || px < 0 || px >= W || py < 0 || py >= H) continue;
    sum += p.luma(px, py); n++;
  }
  return { mean: n ? sum / n : 0, n };
}

// A window is solid wall to a bullet, so a shot at the pane leaves the plaster
// hole of a wall hanging in the air of the opening, in front of the glass, with
// the storm showing all round it. Every glazed window, one shot through the
// middle of it from half a meter inside.
scenario('visual2-no-bullet-hole-on-the-glass', async (t) => {
  const g = await dressedHouse(t, 51), T = g.THREE;
  const hung = [];
  let tried = 0;
  for (const w of WINDOWS) {
    if (w.boarded) continue;
    const r = ROOMS[w.room], y = w.sill + w.h / 2, d = WT / 2 + 0.5;
    const [x, z, dx, dz] = w.side === 'W' ? [r.x0 + d, w.c, -1, 0] : w.side === 'E' ? [r.x1 - d, w.c, 1, 0] : w.side === 'N' ? [w.c, r.z0 + d, 0, -1] : [w.c, r.z1 - d, 0, 1];
    g.world.tidy();
    g.enemies.shoot(new T.Vector3(x, y, z), new T.Vector3(dx, 0, dz), 26, 60, g.weapons._ctx());
    tried++;
    for (const m of g.world._gore.marks) {
      if (!m.visible) continue;
      const along = dx ? m.position.z : m.position.x;
      if (Math.abs(along - w.c) < w.w / 2 && m.position.y > w.sill && m.position.y < w.sill + w.h) hung.push(`${w.id}: a hole at ${m.position.x.toFixed(2)}, ${m.position.y.toFixed(2)}, ${m.position.z.toFixed(2)}, inside the opening`);
    }
  }
  g.world.tidy();
  t.info('windows shot at', tried);
  t.info('holes left hanging in a window opening', hung);
  t.expect(tried, 'glazed windows shot at').toBeGreaterThan(8);
  t.expect(hung.length, 'bullet holes drawn in the air of a window opening (a wall hole has no wall there to be in)').toBe(0);
});

// Blood is laid at the height of the upper floor wherever the creature stands.
// On the cellar stair the treads are up to 2.5 m lower, so the pool and the
// spatters of a creature hit there hang in the air over the flight.
scenario('visual2-blood-lies-on-the-stairs', async (t) => {
  const g = await dressedHouse(t, 52), w = g.world;
  w.unlock('gate');
  t.step(2);
  const x = 10.2, z = 3.5;
  const e = t.spawn('shambler', x, z);
  e.sleepT = 99;
  e.takeDamage(1, g.weapons._ctx());        // a spatter
  e.takeDamage(99999, g.weapons._ctx());    // the pool and four more
  t.step(0.2);
  const gore = w._gore, shown = [...gore.pools, ...gore.spatters].filter((m) => m.visible);
  const above = shown.map((m) => m.position.y - w.floorY(m.position.x, m.position.z));
  t.info('floor under the creature', w.floorY(e.pos.x, e.pos.z));
  t.info('blood drawn', shown.length);
  t.info('highest blood above the tread under it, m', shown.length ? +Math.max(...above).toFixed(2) : 0);
  t.expect(w.floorY(x, z), 'the floor on the flight, below the upper floor').toBeLessThan(-0.5);
  if (shown.length) t.expect(Math.max(...above), 'meters between a blood stain and the tread under it (it should lie on the tread, or not be drawn)').toBeLessThan(0.15);
});

// In a wardrobe the room is seen through one gap between the doors, about a
// ninth of the screen wide, and the [E] Step out prompt is drawn in the middle
// of it at chest height: over the face of whatever stands outside.
scenario('visual2-step-out-prompt-off-the-gap', async (t) => {
  const g = await dressedHouse(t, 53), T = g.THREE;
  const el = document.getElementById('interactPrompt');
  const a = new T.Vector3(), fwd = new T.Vector3(), right = new T.Vector3();
  const over = [];
  let tried = 0;
  for (const spot of g.world.hidingSpots) {
    if (spot.type !== 'wardrobe') continue;
    t.place(spot.enter.x, spot.enter.z, 0);
    t.step(0.2);
    g.player._enterHide(spot);
    t.step(2.5);
    const place = g.player.hiding.place;
    if (!place || g.player.hiding.phase !== 'held') { t.fail('did not get into the wardrobe at ' + spot.pos.x + ', ' + spot.pos.z); continue; }
    tried++;
    // the gap as drawn: 13 cm wide at the doors, `reach` in front of the eyes
    g.camera.updateMatrixWorld();
    g.camera.getWorldDirection(fwd);
    right.crossVectors(fwd, g.camera.up).normalize();
    const edge = (s) => { a.copy(g.camera.position).addScaledVector(fwd, place.reach).addScaledVector(right, s * 0.065).project(g.camera); return (a.x + 1) / 2 * innerWidth; };
    const x0 = edge(-1), x1 = edge(1), r = el.getBoundingClientRect();
    const shown = el.classList.contains('show');   // (its fade runs on the wall clock: the opacity now is still that of the start)
    t.expect(shown, 'the prompt is shown in the wardrobe').toBe(true);
    const inGap = Math.min(r.right, x1) - Math.max(r.left, x0), mid = (r.top + r.bottom) / 2 / innerHeight;
    if (shown && inGap > 2 && mid > 0.2 && mid < 0.8) over.push(`${g.world.roomAt(spot.enter.x, spot.enter.z)}: "${el.textContent.trim()}" covers ${Math.round(inGap)} of the gap's ${Math.round(x1 - x0)} px, ${Math.round(mid * 100)} percent of the way down the screen`);
    g.player._exitHide();
    t.step(1);
  }
  t.info('wardrobes tried', tried);
  t.info('prompt in the gap', over);
  t.expect(tried, 'wardrobes hidden in').toBeGreaterThan(5);
  t.expect(over.length, 'wardrobes where the prompt lies over the gap the player looks out through').toBe(0);
});

// The three tall ones stand 2.2 to 2.3 m to the top of the head, and the
// chandeliers of the foyer, the dining room, the study and the bedroom came down
// to about 2 m over floor they walk on: a head goes through the arms. The foyer's hangs
// over the straight line from the hall to the front door.
scenario('visual2-tall-heads-clear-the-chandeliers', async (t) => {
  const g = await dressedHouse(t, 54), T = g.THREE;
  await rig.ready;
  const heads = {};
  for (const type of ['stalker', 'jeyan', 'cumshas']) {
    t.clearEnemies();
    const e = t.spawn(type, 0, -10);
    e.behave = function (dt) { this.walkAnim(dt, 0, 0.3); };   // standing, at ease
    t.step(0.7);
    const f = faceOf(e, new T.Vector3());
    if (f) heads[type] = +(f.y + CROWN).toFixed(2);
  }
  t.clearEnemies();
  const tallest = Math.max(...Object.values(heads));
  t.info('top of the head, m', heads);
  // A fixture's brass is merged with the others of its room, so its lowest point
  // is looked for in everything drawn within reach of the plaster roses, over head height.
  const low = {}, v = new T.Vector3(), drawn = [];
  g.scene.updateMatrixWorld(true);
  g.world.group.traverse((o) => { if (o.isMesh && !o.userData.shell && o.material.color && o.material.color.getHex() === BRASS) drawn.push(o); });
  for (const [room, [x, z]] of Object.entries({ foyer: [0, 4.25], dining: [-8, -5.35], study: [8.4, -22], master: [-8, -21.5] })) {
    low[room] = Infinity;
    for (const o of drawn) {
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.y > 1.5 && Math.hypot(v.x - x, v.z - z) < 0.6) low[room] = Math.min(low[room], +v.y.toFixed(3));
      }
    }
    t.expect(low[room], `the ${room} chandelier was found`).toBeLessThan(3);
    t.expect(low[room], `lowest point of the ${room} chandelier, m (the tallest head is at ${tallest})`).toBeGreaterThan(tallest + 0.03);
  }
  t.info('lowest point of each chandelier, m', low);
  t.expect(Object.keys(heads).length, 'tall creatures measured').toBe(3);
});

// The hall armoire, added as a hiding place, stands on a heap of rubble that
// was already lying there: boards and plaster stick out through its foot.
scenario('visual2-armoires-stand-clear-of-rubble', async (t) => {
  const g = await dressedHouse(t, 55);
  const under = [];
  let armoires = 0;
  for (const [room, R] of Object.entries(g.world.dressing.rooms)) {
    for (const a of R.records) {
      if (a.item.model !== 'hero_armoire' || !a.collider) continue;
      armoires++;
      const c = a.collider;
      for (const r of R.records) {
        if (!/^(debris|fallenPlaster)$/.test(r.item.kit || '') || (r.item.on && r.item.on !== 'floor') || r.item.wall) continue;
        const radius = (r.item.opts && r.item.opts.radius) || 0.3;
        const gap = Math.hypot(Math.max(c.minX - r.x, 0, r.x - c.maxX), Math.max(c.minZ - r.z, 0, r.z - c.maxZ)) - radius;
        if (gap < -0.05) under.push(`${room}: ${r.item.kit} at ${r.x.toFixed(2)}, ${r.z.toFixed(2)} reaches ${(-100 * gap).toFixed(0)} cm under the armoire`);
      }
    }
  }
  t.info('armoires', armoires);
  t.info('rubble under an armoire', under);
  t.expect(armoires, 'armoires in the house').toBeGreaterThan(5);
  t.expect(under.length, 'heaps of rubble an armoire stands in').toBe(0);
});

// The glass over the master bedroom dresser no longer burns out white, but with
// the flashlight off it is still a teal pane many times brighter than the wall
// it hangs on: it reads as a lit screen. It is in the first frame of Night 4.
scenario('visual2-mirror-no-brighter-than-its-wall', async (t) => {
  const g = await dressedHouse(t, 56);
  if (g.postfx.image.software) { t.info('note', 'software renderer: the pixels were not read'); return; }
  const glass = g.world.dressing.rooms.master.records.find((r) => r.item.kit === 'mirror');
  t.expect(!!glass, 'the master bedroom has its mirror').toBe(true);
  if (!glass) return;
  const pane = [], wall = [];
  for (let i = 0; i < 7; i++) for (let k = 0; k < 9; k++) {
    pane.push([glass.x - 0.21 + 0.07 * i, glass.y + 0.2 + 0.06 * k, glass.z]);
    wall.push([glass.x + 0.75 + 0.07 * i, glass.y + 0.2 + 0.06 * k, glass.z]);   // bare wallpaper beside the frame
  }
  const views = { 'where Night 4 begins': [-7.25, -21.5, Math.PI], 'from the bed side': [-9.2, -19.8, Math.PI * 0.72] };
  for (const [name, [x, z, yaw]] of Object.entries(views)) {
    t.place(x, z, yaw);
    g.state.flashlightOn = false;
    t.step(1);
    const p = picture(g), a = lumaAt(g, p, pane), b = lumaAt(g, p, wall);
    const ratio = a.mean / Math.max(b.mean, 2);
    t.info(name, { 'pane brightness': +a.mean.toFixed(1), 'wall brightness': +b.mean.toFixed(1), 'pane over wall': +ratio.toFixed(1) });
    t.expect(a.n, `${name}: points of the pane in the picture`).toBeGreaterThan(20);
    t.expect(ratio, `${name}, flashlight off: how many times brighter the mirror's pane is than the wall beside it`).toBeLessThan(3);
  }
});

// A puddle on the bathroom floor throws the ceiling tube back over its whole
// face: from the east side of the room it is a hard-edged mint green shape, the
// brightest thing in the room after the lamp, and reads as glowing slime.
scenario('visual2-bath-puddle-is-not-a-lamp', async (t) => {
  const g = await dressedHouse(t, 57);
  if (g.postfx.image.software) { t.info('note', 'software renderer: the pixels were not read'); return; }
  const pools = g.world.dressing.rooms.bath.records.filter((r) => r.item.kit === 'floorPool');
  t.expect(pools.length, 'puddles on the bathroom floor').toBeGreaterThan(0);
  t.place(8.6, -11.4, Math.atan2(8.6 - 7.2, -11.4 + 12.8));
  g.camera.rotation.x = -0.6;
  g.state.flashlightOn = false;
  t.step(1);
  const p = picture(g);
  let most = 0;
  for (const r of pools) {
    const on = [], off = [];
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
      on.push([r.x + i * 0.1, 0.02, r.z + k * 0.1]);
      off.push([r.x + i * 0.1 + 1.6, 0.02, r.z + k * 0.1 + 1.2]);      // bare floor to the south-east
    }
    const a = lumaAt(g, p, on), b = lumaAt(g, p, off);
    if (a.n < 10) continue;
    t.info(`puddle at ${r.x.toFixed(1)}, ${r.z.toFixed(1)}`, { brightness: +a.mean.toFixed(1), 'bare floor': +b.mean.toFixed(1) });
    most = Math.max(most, a.mean);
  }
  t.expect(most, 'brightness of the brightest puddle with the flashlight off, of 255 (wet floor glints; it does not glow)').toBeLessThan(90);
});
