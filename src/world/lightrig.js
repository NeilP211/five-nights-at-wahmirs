// Meters, Y up, +Z forward. Add the player camera to the scene and enable
// renderer.shadowMap. Light counts and the number of spot maps stay fixed.
import * as THREE from 'three';
import { place, mergeSlots } from './archkit.js';
import { candle } from './kits/wax.js';

const { clamp, smoothstep } = THREE.MathUtils;
const tau = Math.PI * 2;

function randomSource(seed) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(state,1664525) + 1013904223) >>> 0) / 4294967296);
}

function spot(size, map) {
  const light = new THREE.SpotLight(0xffffff,0,9,1,.38);
  light.castShadow = true;
  light.map = map;
  light.shadow.mapSize.set(size,size);
  light.shadow.camera.near = .055;
  light.shadow.normalBias = .006;
  light.shadow.bias = -.00008;
  light.target.position.y = -1;
  return light;
}

function flicker(mode, t) {
  const wave = Math.sin(12.3*t) + .55*Math.sin(23.8*t) + .32*Math.sin(39*t);
  switch (mode) {
    case 'candle': return .93 + .08*wave + .055*Math.sin(4*t);
    case 'fire': return .92 + .12*wave + .17*Math.sin(5.7*t);
    case 'dying': return Math.sin(1.7*t)+Math.sin(4.9*t) > 1.18
      ? .05 + .5*Math.max(0,Math.sin(47*t)) : .91 + .045*wave;
    case 'fluorescent': return .96 + .035*Math.sin(109*t) - (Math.sin(2*t) > .992 ? .48 : 0);
    default: return 1;
  }
}

// How bright a lightning strike is t seconds after it, 0 to 1: a hard first
// flash, a second one on its heels, and an afterglow that dies away.
export function strikeLevel(t) {
  if (t < 0 || t > 1.1) return 0;
  const pulse = (s,hold,fall) => s < 0 ? 0 : Math.exp(-fall*Math.max(0,s-hold));
  return Math.max(pulse(t,.05,34),.75*pulse(t-.17,.06,9))*(1-smoothstep(t,.8,1.1));
}

// Keep incumbents in place even when their rank changes. A full pool has
// 150 ms to fade out the old owner and 150 ms to bring up its replacement.
function assign(pool, best, dt, white) {
  const waiting = best.filter(f => !pool.some(s => s.owner === f));
  for (const slot of pool) {
    const light = slot.light;
    let step = dt/.15;
    if (slot.owner && !best.includes(slot.owner)) {
      const fade = Math.min(step,slot.gain);
      slot.gain -= fade;
      step -= fade;
      if (slot.gain === 0) slot.owner = null;
    }
    if (!slot.owner) slot.owner = waiting.shift();
    const f = slot.owner;
    if (!f) {
      light.intensity = 0;
      if (light.isSpotLight) light.map = white;
      continue;
    }
    if (best.includes(f)) slot.gain = Math.min(1,slot.gain+step);
    const d = f.def;
    light.position.copy(f.position);
    light.color.set(d.color ?? 0xffb46a);
    light.distance = d.range ?? 9;
    let power = f.power;
    if (light.isSpotLight) {
      light.map = d.cookie ?? white;
      light.angle = d.angle ?? 1;
      if (d.aim) light.target.position.fromArray(d.aim);
      else light.target.position.copy(f.position).y -= 1;
    } else if (d.shadow) {
      // Diffuse spill. The projected beam carries the direct component.
      power *= d.kind === 'moon' ? .014 : .32;
    }
    light.intensity = power * smoothstep(slot.gain,0,1);
  }
}

export class LightRig {
  // Pass renderer for program stats. The optional seed drives storm timing
  // and the phase offsets of the independent fixture oscillators.
  constructor(scene, { points=8, shadowSpots=2, shadowMapSize=1024, ambient={},
    hemi={}, renderer, seed=1 } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.random = randomSource(seed);
    this.phase = randomSource(seed);
    this.fixtures = [];
    this.eye = new THREE.Vector3();
    this.level = 1;
    this.flashAge = Infinity;
    this.flashStrength = 0;
    this.flash = 0;        // the strike's level this frame
    this.baseAmbient = ambient.intensity ?? .16;
    this.baseHemi = hemi.intensity ?? .46;
    this.ambient = new THREE.AmbientLight(ambient.color ?? 0xb6c7ef,this.baseAmbient);
    this.hemi = new THREE.HemisphereLight(hemi.sky ?? 0x9ebfff,hemi.ground ?? 0x876957,this.baseHemi);
    scene.add(this.ambient,this.hemi);
    this.white = new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);
    this.white.needsUpdate = true;
    const add = light => {
      scene.add(light);
      if (light.isSpotLight) scene.add(light.target);
      return { light, owner:null, gain:0 };
    };
    this.points = Array.from({length:points},() => add(new THREE.PointLight(0xffffff,0)));
    this.spots = Array.from({length:shadowSpots},() => add(spot(shadowMapSize,this.white)));
  }

  // The group is a movable anchor at the emitter. Attach fitting geometry
  // offset by minus its local light position. Aim is an absolute world point.
  addFixture(def) {
    const group = new THREE.Group();
    group.position.fromArray(def.pos);
    this.scene.add(group);
    const handle = {
      def, group, on:true,
      setOn(on) { handle.on = Boolean(on); },
      setStrength(n) { def.strength = Math.max(0,n); },
    };
    this.fixtures.push({
      def, handle, position:new THREE.Vector3(), phase:this.phase()*100,
      glow:(def.glow ?? []).map(material => [material,material.emissiveIntensity ?? 1]),
      lit:1, power:0,
    });
    return handle;
  }

  lightning(strength=1) {
    this.flashAge = 0;
    this.flashStrength = strength;
  }

  setAutoLightning({ min=40, max=90, onStrike } = {}) {
    const interval = () => min + (max-min)*this.random();
    this.storm = { interval, onStrike, remaining:interval() };
  }

  setLevel(k) { this.level = Math.max(0,k); }

  update(dt, time, camera, { room } = {}) {
    this.flashAge += dt;
    const storm = this.storm;
    if (storm && (storm.remaining -= dt) <= 0) {
      this.lightning();
      storm.remaining = storm.interval();
      storm.onStrike?.(.4 + this.random()*3);
    }
    const flash = this.flash = this.flashStrength*strikeLevel(this.flashAge);
    this.ambient.intensity = this.level*(this.baseAmbient+flash*1.25);
    this.hemi.intensity = this.level*(this.baseHemi+flash*3.6);

    camera.getWorldPosition(this.eye);
    const active = [];
    for (const f of this.fixtures) {
      const d = f.def;
      f.handle.group.getWorldPosition(f.position);
      const strength = d.strength ?? 30;
      const factor = this.level*flicker(d.flicker,time+f.phase)*(d.kind === 'moon' ? 1+5*flash : 1);
      f.power = strength*factor;
      const on = f.handle.on && strength > 0;
      f.lit = clamp(f.lit+(on ? dt : -dt)/.15,0,1);
      for (const [mat,base] of f.glow) mat.emissiveIntensity = base*factor*f.lit;
      if (!on) continue;
      f.local = room != null && d.room === room;
      f.score = f.position.distanceToSquared(this.eye)/Math.max(.001,d.priority ?? 1);
      active.push(f);
    }
    active.sort((a,b) => b.local-a.local || a.score-b.score);
    // A fixture with spill:0 is all beam (moonlight) and takes no point light.
    assign(this.points,active.filter(f => f.def.spill !== 0).slice(0,this.points.length),dt,this.white);
    assign(this.spots,active.filter(f => f.def.shadow).slice(0,this.spots.length),dt,this.white);
  }

  stats() {
    const count = pool => pool.filter(s => s.owner).length;
    return { fixtures:this.fixtures.length, assignedPoints:count(this.points),
      assignedSpots:count(this.spots), programs:this.renderer?.info.programs?.length };
  }
}

function cookie(size, sample) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(size,size);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i = 4*(x+y*size);
    const value = 255*sample((x+.5)/size,(y+.5)/size);
    pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = value;
    pixels.data[i+3] = 255;
  }
  ctx.putImageData(pixels,0,0);
  return new THREE.CanvasTexture(canvas);
}

export function windowCookie({ panes=[2,2], size=256, soften=.04 } = {}) {
  function pane(t,n) {
    const u = (t-.12)/.76*n;
    if (u <= 0 || u >= n) return 0;
    return smoothstep(Math.abs(u-Math.round(u))/n,.012,.012+soften);
  }
  return cookie(size,(u,v) => pane(u,panes[0])*pane(v,panes[1]));
}

export function flashlightCookie({ size=256 } = {}) {
  return cookie(size,(u,v) => {
    const x = 2*u-1, y = 2*v-1, r = Math.hypot(x,y);
    const angle = Math.atan2(y,x);
    const edge = r+.008*Math.sin(7*angle)+.006*Math.cos(3*angle);
    const core = .74*Math.exp(-9*((x-.025)**2+(y+.02)**2));
    const ring = .065*Math.exp(-(((edge-.69)/.046)**2));
    return (core+ring+.23)*(1-smoothstep(edge,.52,.98));
  });
}

export class Flashlight {
  constructor(camera, { strength=60, angle=.62, range=26 } = {}) {
    this.strength = strength;
    this.level = 1;
    this.on = true;
    const light = this._light = spot(1024,flashlightCookie());
    light.color.setHex(0xfff0d9);
    light.position.set(-.11,-.105,-.08);   // on the left, as the flashlight is held (viewmodels.js)
    light.target.position.set(0,-.12,-5);
    light.angle = angle;
    light.distance = range;
    camera.add(light,light.target);
  }

  get light() { return this._light; }
  setOn(on) { this.on = Boolean(on); }
  setLevel(k) { this.level = clamp(k,0,1); }

  update(dt,time,{ moving=false, distanceAhead=Infinity } = {}) {
    const light = this.light;
    const sway = moving ? .075 : .018;
    light.target.position.set(sway*Math.sin(5*time),-.12+sway*Math.sin(10*time),-5);
    const wall = clamp((Math.max(0,distanceAhead-.08)/3.6)**2,0,1);
    const target = this.on ? this.level*this.strength*wall : 0;
    light.intensity = THREE.MathUtils.damp(light.intensity,target,target < light.intensity ? 25 : 13,dt);
    if (light.intensity < .0001) light.intensity = 0;
  }
}

// Turn profiles from foot to head. Track the meridian and circumference
// in meters, and omit the collapsed triangle at the center of each cap.
function turned(profile,n=12) {
  const g = new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(...p)),n);
  const m = profile.length, indices = [];
  let v = 0;
  for (let j=0; j<m; j++) {
    const [r,y] = profile[j];
    if (j) v += Math.hypot(r-profile[j-1][0],y-profile[j-1][1]);
    for (let i=0; i<=n; i++) {
      const a = i*m+j, b = a+m;
      g.attributes.uv.setXY(a,tau*r*i/n,v);
      if (i === n || j === m-1) continue;
      if (r) indices.push(a,b,a+1);
      if (profile[j+1][0]) indices.push(b+1,a+1,b);
    }
  }
  g.setIndex(indices);
  g.normalizeNormals();
  return g;
}

function scaleUV(g,u,v) {
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i,u*uv.getX(i),v*uv.getY(i));
  return g;
}

function arm(points,r=.011,steps=10,sides=5) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return scaleUV(new THREE.TubeGeometry(path,steps,r,sides),path.getLength(),tau*r);
}

function box(w,h,d) {
  const g = new THREE.BoxGeometry(w,h,d);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) {
    const axis = Math.floor(i/8);
    uv.setXY(i,uv.getX(i)*(axis === 0 ? d : w),uv.getY(i)*(axis === 1 ? d : h));
  }
  return g;
}

function fitting() {
  const body = [], lit = [];
  function add(slot,g,x=0,y=0,z=0,glows=false) {
    (glows ? lit : body).push({[slot]:g.translate(x,y,z)});
  }
  function turn(slot,p,n,x,y,z,glows) {
    add(slot,turned(p,n),x,y,z,glows);
  }
  function finish(light,aim=[light[0],light[1]-1,light[2]]) {
    return { slots:mergeSlots(body), glowSlots:mergeSlots(lit), light, aim };
  }
  return { add, turn, finish };
}

function taper(m,x,y,z,h,n=7) {
  // The same wax as the stubs about the house (kits/wax.js): a hollow top, a wick up into the flame, a run
  // or two. It is one of the glowing parts, since the wax under a flame glows and stops when the flame does.
  m.add('taper',candle({ height:h, radius:.0175, seed:Math.round(1e3*(x+y+z+h)), lit:true, tint:0xc9bb98 }),x,y,z,true);
  m.turn('flame',[[0,0],[.013,.013],[.01,.031],[0,.066]],n,x,y+h,z,true);
}

// Ceiling mount at the origin. Drop measures to the center of the bulbs.
export function chandelierFixture({ arms=6, radius=.45, drop=.9 } = {}) {
  const m = fitting(), y = -drop, r = radius;
  m.turn('metal',[[.012,-.125],[.048,-.104],[.041,-.083],[.109,-.048],[.13,-.039],[.13,0]],12);
  const span = drop-.392;
  const links = clamp(Math.round(span/.073),1,8);
  for (let i=0; i<links; i++) {
    const link = scaleUV(new THREE.TorusGeometry(.023,.005,4,8),.21,.031);
    link.scale(1,span/links/.038,1).rotateY(i*Math.PI/2);
    m.add('metal',link,0,-.116-span*(i+.5)/links);
  }
  m.turn('metal',[[0,-.333],[.032,-.297],[.022,-.27],[.083,-.242],[.09,-.212],
    [.055,-.194],[.023,-.117],[.049,.003],[.083,.082],[.082,.115],[.031,.143],
    [.019,.245],[.039,.27],[0,.303]],24,0,y);     // round enough to be turned brass from right underneath
  // A bent branch and a shorter returning scroll support each drip pan.
  const branch = fitting();
  branch.add('metal',arm([[0,-.216,0],[r*.31,-.177,0],[r*.56,-.224,0],
    [r*.83,-.294,0],[r,-.261,0],[r,-.17,0]],.014,18,8));
  branch.add('metal',arm([[r*.83,-.29,0],[r*.69,-.163,0],[r*.56,-.145,0],
    [r*.59,-.093,0],[r*.65,-.125,0]],.008,12,6));
  branch.turn('metal',[[.014,-.198],[.036,-.175],[.069,-.163],[.072,-.15],
    [.024,-.156],[.024,-.115]],14,r);
  taper(branch,r,-.124,0,.097);
  const part = branch.finish([0,0,0]);
  const slots = [], glow = [];
  for (let i=0; i<arms; i++) {
    const matrix = new THREE.Matrix4().makeRotationY(tau*i/arms).setPosition(0,y,0);
    slots.push(place(part.slots,matrix));
    glow.push(place(part.glowSlots,matrix));
  }
  const center = m.finish([0,y,0]);
  return { ...center, slots:mergeSlots([center.slots,...slots]), glowSlots:mergeSlots(glow) };
}

// Center of the oval wall plate. The tulip faces up and opens toward the rim.
export function sconceFixture({ candle=false } = {}) {
  const m = fitting();
  m.add('metal',turned([[.082,0],[.092,.014],[.081,.024],[.073,.019],[.056,.038],
    [.049,.052],[0,.064]],18).rotateX(Math.PI/2).scale(1,1.9,1));
  m.add('metal',arm([[0,-.04,.044],[0,-.065,.118],[0,-.134,.212],
    [0,-.105,.293],[0,.015,.3]],.015,16,8));
  m.add('metal',arm([[0,-.122,.248],[0,-.04,.16],[0,.023,.167],
    [0,.03,.216],[0,-.005,.205]],.009,12));
  for (const s of [-1,1]) {
    m.add('metal',turned([[.012,0],[.013,.012],[0,.021]],8).rotateX(Math.PI/2),0,s*.108,.031);
  }
  m.turn('metal',[[.016,-.045],[.035,-.024],[.028,-.008],[.071,.016],
    [.076,.028],[.061,.035],[.059,.049],[0,.049]],16,0,0,.3);
  if (candle) taper(m,0,.049,.3,.131,10);
  else {
    // blown glass: round in profile and fluted all round, with a frilled lip
    const profile = new THREE.SplineCurve([[.052,.046],[.102,.098],[.11,.149],[.091,.212],
      [.084,.244],[.103,.277],[.109,.284]].map(p => new THREE.Vector2(...p))).getPoints(18).map(p => [p.x,p.y]);
    const shade = turned(profile,80), p = shade.attributes.position;
    for (let i=0; i<p.count; i++) {
      const a = tau*Math.floor(i/19)/80, k = (i%19)/18;
      const flute = .5+.5*Math.cos(16*a), frill = k**4;
      const r = 1+flute*(.035+.05*frill);
      p.setXYZ(i,p.getX(i)*r,p.getY(i)+flute*.007*frill,p.getZ(i)*r);
    }
    shade.computeVertexNormals();
    m.add('opal',shade,0,0,.3,true);
    m.turn('flame',[[.02,.05],[.045,.117],[.039,.166],[0,.189]],12,0,0,.3,true);
  }
  return m.finish([0,candle ? .21 : .158,.3],[0,1,.56]);
}

// Tabletop origin. Pleated silk with rolled binding and a brass finial.
export function tableLampFixture() {
  const m = fitting();
  m.turn('metal',[[.117,0],[.12,.015],[.108,.029],[.093,.03],[.081,.054],
    [.05,.067],[.039,.092],[.044,.106],[.069,.152],[.074,.193],[.056,.242],
    [.025,.287],[.022,.317],[.044,.328],[.045,.348],[.023,.356],[.021,.432],
    [0,.438]],20);
  const shade = turned([[.236,.33],[.145,.519],[.123,.606]],80);
  const p = shade.attributes.position;
  for (let i=0; i<p.count; i++) {
    const k = Math.floor(i/3)%2 ? .952 : 1;
    p.setXYZ(i,k*p.getX(i),p.getY(i),k*p.getZ(i));
  }
  shade.computeVertexNormals();
  m.add('fabric',shade,0,0,0,true);
  for (const [r,y] of [[.236,.33],[.123,.599]]) {
    m.turn('binding',[[r-.015,y],[r,y],[r,y+.012],[r-.015,y+.012]],40);
  }
  m.turn('flame',[[.02,.407],[.062,.468],[.055,.516],[0,.543]],12,0,0,0,true);
  for (const x of [-1,1]) m.add('metal',arm([[.023*x,.358,0],[.082*x,.47,0],
    [.069*x,.569,0],[0,.6,0]],.004,8));
  m.turn('metal',[[.009,.591],[.011,.612],[.022,.632],[0,.66]],12);
  return m.finish([0,.47,0]);
}

// Base centered on the table. Use clear double-sided glass on the chimney.
export function oilLampFixture() {
  const m = fitting();
  m.turn('metal',[[.095,0],[.103,.012],[.04,.041],[.027,.082],[.093,.117],
    [.113,.162],[.085,.218],[.046,.232],[.044,.259],[.064,.284],[0,.284]],8);
  m.turn('glass',[[.05,.28],[.079,.323],[.077,.37],[.043,.439],
    [.036,.552],[.045,.575]],8);
  m.add('metal',turned([[.018,0],[.018,.013],[0,.014]],6).rotateZ(-Math.PI/2),.079,.254);
  m.add('metal',box(.055,.006,.006),.055,.254);
  m.turn('flame',[[.009,.284],[.026,.314],[.014,.358],[0,.401]],7,0,0,0,true);
  return m.finish([0,.333,0]);
}

// Dish or foot centered on the supporting surface.
export function candleFixture({ count=1 } = {}) {
  const m = fitting();
  if (count === 1) {
    m.turn('metal',[[.061,0],[.093,.021],[.093,.03],[.034,.013],[.023,.044],[0,.044]],12);
    taper(m,0,.044,0,.144);
    return m.finish([0,.215,0]);
  }
  m.turn('metal',[[.106,0],[.103,.017],[.063,.031],[.024,.066],[.04,.091],
    [.015,.133],[.014,.214],[.034,.235],[.016,.258],[.014,.328]],12);
  for (const s of [-1,0,1]) {
    if (s) m.add('metal',arm([[0,.226,0],[s*.081,.208,0],[s*.143,.154,0],
      [s*.182,.18,0],[s*.182,.243,0]],.009));
    const y = s ? .24 : .32;
    m.turn('metal',[[.012,0],[.05,.02],[.052,.027],[.022,.025],[.022,.054]],10,s*.182,y);
    taper(m,s*.182,y+.044,0,.122);
  }
  return m.finish([0,.46,0]);
}

// Ceiling center to bulb center.
export function bulbFixture({ drop=.65 } = {}) {
  const m = fitting();
  m.turn('metal',[[.006,-drop+.106],[.006,-.052],[.064,-.029],[.067,0]],8);
  m.turn('socket',[[.024,.043],[.035,.056],[.032,.107],[.015,.124],[.011,.143]],10,0,-drop);
  m.turn('opal',[[0,-.062],[.039,-.046],[.052,-.013],[.047,.019],
    [.024,.051]],12,0,-drop,0,true);
  return m.finish([0,-drop,0]);
}

// Ceiling center, twin tubes running along X.
export function fluorescentFixture({ length=1.23 } = {}) {
  const m = fitting(), l = length/2;
  m.add('paintWood',box(length,.047,.185),0,-.024);
  for (const s of [-1,1]) {
    m.add('metal',box(length,.024,.009),0,-.054,.089*s);
    m.add('socket',box(.036,.058,.156),s*(l-.018),-.074);
    m.add('opal',turned([[.018,-l+.035],[.018,l-.035]],12).rotateZ(Math.PI/2),0,-.078,.047*s,true);
  }
  return m.finish([0,-.084,0]);
}

// Firebox floor. Offset the two banks of coals between the split logs.
export function fireGlow({ seed=1 } = {}) {
  const m = fitting(), random = randomSource(seed);
  for (let i=0; i<3; i++) {
    const log = turned([[0,-.28],[.044,-.28],[.052,.245],[0,.245]],7);
    log.rotateZ(Math.PI/2).rotateY((i-1)*.19);
    m.add('char',log,0,i === 1 ? .128 : .053,(i-1)*.064);
  }
  for (let i=0; i<20; i++) {
    const coal = scaleUV(new THREE.OctahedronGeometry(1),.18,.09);
    coal.scale(.036+random()*.03,.018+random()*.018,.033).rotateY(random()*tau);
    m.add('ember',coal,(i%10-4.5)*.054,.082+random()*.033,i<10 ? .106 : -.099,true);
  }
  return m.finish([0,.22,.045],[0,.38,.85]);
}

// Window center, projecting down along +Z. Use vertexColors, DoubleSide,
// AdditiveBlending, transparent, depthWrite:false and opacity around .045.
// Interior sheets feather out at the far end and at both side edges.
export function moonShaft({ width=1, height=1.5, length=3 } = {}) {
  const parts = [];
  for (let j=0; j<6; j++) {
    const sheet = new THREE.PlaneGeometry(width,length,8,4);
    const p = sheet.attributes.position, uv = sheet.attributes.uv;
    const colors = [];
    for (let i=0; i<p.count; i++) {
      const u = uv.getX(i), t = 1-uv.getY(i);
      const fade = Math.sin(Math.PI*u)*(1-t)**2;
      colors.push(fade,fade,fade);
      p.setXYZ(i,p.getX(i)*(1+.4*t),height*((j+.5)/6-.5)-.7*length*t,length*t);
    }
    sheet.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    sheet.computeVertexNormals();
    parts.push({shaft:scaleUV(sheet,width,length*Math.hypot(1,.7))});
  }
  return mergeSlots(parts);
}
