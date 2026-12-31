import * as THREE from 'three';
import * as kit from '../src/world/archkit.js';
import * as lighting from '../src/world/lightrig.js';

const pi = Math.PI;
const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64,innerWidth/innerHeight,.025,50);
scene.add(camera);
scene.background = new THREE.Color(0x101621);
scene.fog = new THREE.FogExp2(0x182031,.068);
const report = {
  ok:false, programSamples:[], maxPointLights:0, maxSpotLights:0,
  lightCountStable:true, problems:[],
};
function fail(message) {
  if (!report.problems.includes(message)) report.problems.push(message);
}

function validate(label,slots) {
  for (const [slot,g] of Object.entries(slots)) {
    const { position, normal, uv } = g.attributes;
    if (position?.itemSize !== 3 || normal?.itemSize !== 3 || uv?.itemSize !== 2 ||
        !position.count || g.index?.array.some(i => i >= position.count)) {
      fail(label+'/'+slot+' invalid geometry');
      continue;
    }
    for (const [name,a] of Object.entries(g.attributes)) {
      if (a.count !== position.count || !a.array.every(Number.isFinite)) fail(label+'/'+slot+' invalid '+name);
    }
  }
}

const parts = [];
function add(slots,x=0,y=0,z=0,yaw=0) {
  parts.push(kit.place(slots,new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z)));
}

function mesh(g,material,x=0,y=0,z=0,casts=true) {
  const obj = new THREE.Mesh(g,material);
  obj.position.set(x,y,z);
  obj.castShadow = casts;
  obj.receiveShadow = true;
  scene.add(obj);
  return obj;
}

function block(mat,x,y,z,w,h,d) {
  const g = new THREE.BoxGeometry(w,h,d);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) {
    const axis = Math.floor(i/8);
    uv.setXY(i,uv.getX(i)*(axis === 0 ? d : w),uv.getY(i)*(axis === 1 ? d : h));
  }
  return mesh(g,mat,x,y,z);
}

const pbr = (color, roughness=.82, metalness=0) => new THREE.MeshStandardMaterial({color,roughness,metalness});
const loader = new THREE.TextureLoader();
async function maps(category,name,repeat) {
  const textures = await Promise.all(['diff','nor_gl','arm'].map(async type => {
    const t = await loader.loadAsync('../textures/' + category + '/' + name + '/' + name + '_' + type + '_1k.jpg');
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(repeat);
    t.anisotropy = 8;
    return t;
  }));
  const [map,normalMap,roughnessMap] = textures;
  map.colorSpace = THREE.SRGBColorSpace;
  return {map,normalMap,roughnessMap};
}

// A faded two-color stencil over the photographed plaster, with the cracks
// and variations in the original surface showing through both inks.
function paper(map) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(map.image,0,0);
  // Increase the local contrast of the real plaster chips and discoloration.
  const surface = ctx.getImageData(0,0,1024,1024);
  for (let i=0; i<surface.data.length; i+=4) {
    const stain = (surface.data[i+1]-152)*1.17;
    for (let j=0; j<3; j++) surface.data[i+j] += stain;
  }
  ctx.putImageData(surface,0,0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = ctx.fillStyle = 'rgba(76,66,51,.2)';
  ctx.lineWidth = 1.8;
  for (let row=-1; row<=9; row++) for (let col=-1; col<=8; col++) {
    ctx.save();
    ctx.translate(col*128+(row%2)*64,row*128);
    for (const sign of [-1,1]) {
      ctx.save();
      ctx.scale(sign,1);
      ctx.beginPath();
      ctx.moveTo(0,52);
      ctx.bezierCurveTo(2,20,46,17,38,-14);
      ctx.bezierCurveTo(28,-48,6,-16,23,-12);
      ctx.bezierCurveTo(18,-26,35,-24,30,-6);
      ctx.bezierCurveTo(25,8,9,6,0,42);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0,-64);
      ctx.bezierCurveTo(90,-24,66,15,0,64);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(5,-23,5,24,.17,0,pi*2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  const texture = map.clone();
  texture.source = new THREE.Source(canvas);
  texture.needsUpdate = true;
  return texture;
}

async function materials() {
  const [wood,plaster,floor] = await Promise.all([
    maps('wood','dark_wood',.65), maps('wall','painted_plaster_wall',.47),
    maps('floor','wood_floor_worn',.54),
  ]);
  const finish = (maps,color,roughness,scale) => new THREE.MeshStandardMaterial({
    ...maps,color,roughness,normalScale:new THREE.Vector2(scale,scale),
  });
  const mat = {
    trimWood:finish(wood,0xadaba2,.73,.61),
    doorWood:finish(wood,0xbebdb7,.72,.53),
    paintWood:finish(wood,0xffedca,.91,.44),
    plaster:finish(plaster,0xe1d8bc,.94,.43),
    wall:finish({...plaster,map:paper(plaster.map)},0x92a4ad,1,.57),
    floor:finish(floor,0x8d9bad,.69,.84),
    brick:finish(plaster,0x59352c,1,.95),
    stone:finish(plaster,0x716b63,.86,.65),
    metal:pbr(0xd19c55,.3,.58),
    fabric:pbr(0x512634,.84),
    books:new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.71 }),
    glass:new THREE.MeshStandardMaterial({color:0x121c27,emissive:0x719bd0,emissiveIntensity:1.9,
      emissiveMap:plaster.map,roughness:.64}),
    canvas:finish(plaster,0x273038,.72,.4),
  };
  // Include the outer surfaces at the seams between wall, floor and ceiling.
  for (const surface of [mat.wall,mat.floor,mat.plaster,mat.stone]) surface.shadowSide = THREE.DoubleSide;
  mat.paintWood.map = null;
  mat.fabric.side = mat.glass.side = THREE.DoubleSide;
  return mat;
}

// Unwrap a copy of the glowing skin by angle for a periodic transmission
// pattern. The kit geometry keeps its metric UVs for reuse with real fabrics.
function diffuser(g,fabric) {
  const { position:p, uv } = g.attributes;
  g.computeBoundingBox();
  const {min,max} = g.boundingBox;
  const rings = fabric ? 80 : 40;
  for (let i=0; i<p.count; i++) {
    const u = Math.floor(i*(rings+1)/p.count)/rings;
    uv.setXY(i,u,(p.getY(i)-min.y)/(max.y-min.y));
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(512,128);
  for (let y=0; y<128; y++) for (let x=0; x<512; x++) {
    const v = y/128, angle = x/512*2*pi;
    const fold = Math.cos(angle*rings/2);
    const weave = fabric ? .043*Math.sin(2.7*x)*Math.cos(y*2) : 0;
    const light = .14+.72*Math.sin(pi*v)**1.6;
    const transmission = light*(.91 + .13*fold + weave + .06*Math.cos(angle*3));
    const i = (y*512+x)*4;
    image.data[i] = image.data[i+1] = image.data[i+2] = transmission*255;
    image.data[i+3] = 255;
  }
  ctx.putImageData(image,0,0);
  return new THREE.CanvasTexture(canvas);
}

function hazeMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64,64,0,64,64,64);
  for (const [t,a] of [[0,1],[.13,.5],[.32,.18],[.66,.035],[1,0]]) {
    grad.addColorStop(t,'rgba(255,255,255,'+a+')');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,128,128);
  return new THREE.CanvasTexture(canvas);
}

const rooms = ['library','parlor','bath'];
const spacing = 7.3;
const height = 3.3;

function build(mat,rig) {
  Object.assign(mat,{
    binding:pbr(0x5c3421), wax:pbr(0xecd8ad), socket:pbr(0x221b18),
    char:pbr(0x251b18), chimney:new THREE.MeshStandardMaterial({
      color:0xa9b5bf,roughness:.16,transparent:true,opacity:.17,side:THREE.DoubleSide,depthWrite:false,
    }),
    shaft:new THREE.MeshBasicMaterial({color:0x75afff,vertexColors:true,transparent:true,
      opacity:.035,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,depthWrite:false}),
  });
  const cookie = lighting.windowCookie({panes:[2,4],soften:.018});
  const haze = hazeMap();
  const brass = pbr(0xab7a46,.41,.62);
  // Approximate the finite radius of the ring of candles on its own
  // metalwork. An inverse square point at the hub overexposes the arms.
  const chandelierBrass = brass.clone();
  chandelierBrass.emissive.setHex(0x22160c);
  chandelierBrass.onBeforeCompile = shader => {
    const lights = THREE.ShaderChunk.lights_pars_begin.replace(
      'pow( lightDistance, decayExponent )','pow( lightDistance, decayExponent ) + 0.45');
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>',lights);
  };
  const glow = {
    flame:[0xffb657,5], opal:[0xffb56a,2.6], fabric:[0xff9e54,1.95], ember:[0xff4308,2], taper:[0xff9a4a,.5],
  };

  function fixture(room,kind,model,x,y,z,yaw,options) {
    validate(kind,model.slots);
    validate(kind,model.glowSlots);
    const transform = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);
    const world = p => new THREE.Vector3(...p).applyMatrix4(transform).toArray();
    const materials = [];
    const fitting = new THREE.Group();
    fitting.rotation.y = yaw;
    fitting.position.fromArray(model.light).negate().applyQuaternion(fitting.quaternion);
    for (const [slot,g] of Object.entries(model.slots)) {
      const metal = kind === 'chandelier' ? chandelierBrass : brass;
      const obj = new THREE.Mesh(g,slot === 'glass' ? mat.chimney : slot === 'metal' ? metal : mat[slot]);
      obj.receiveShadow = true;
      fitting.add(obj);
    }
    for (const [slot,g] of Object.entries(model.glowSlots)) {
      const [color,power] = glow[slot];
      const material = new THREE.MeshStandardMaterial({color:0x291b12,roughness:.87,
        side:THREE.DoubleSide,emissive:kind === 'fluorescent' ? 0xb8ffd5 : color,emissiveIntensity:power});
      if (slot === 'fabric' || (slot === 'opal' && kind === 'sconce')) {
        material.emissiveMap = diffuser(g,slot === 'fabric');
      }
      if (slot === 'flame' || slot === 'ember') {
        const halo = new THREE.SpriteMaterial({map:haze,color:slot === 'flame' ? 0xffa340 : 0xff4708,
          opacity:.57,blending:THREE.AdditiveBlending,depthWrite:false});
        // Disjoint flames have their own centers even on a multi-arm fitting.
        const count = kind === 'chandelier' ? 6 : kind === 'candle' && room === 'parlor' ? 3 : 1;
        const p = g.attributes.position;
        for (let i=0; i<count; i++) {
          const sprite = new THREE.Sprite(halo);
          const bounds = new THREE.Box3();
          for (let j=i*p.count/count; j<(i+1)*p.count/count; j++) {
            bounds.expandByPoint(new THREE.Vector3().fromBufferAttribute(p,j));
          }
          bounds.getCenter(sprite.position);
          sprite.scale.setScalar(slot === 'ember' ? .85 : kind === 'tableLamp' ? .74 : .38);
          fitting.add(sprite);
        }
      }
      materials.push(material);
      fitting.add(new THREE.Mesh(g,material));
    }
    const handle = rig.addFixture({room,kind,pos:world(model.light),aim:world(model.aim),
      glow:materials,...options});
    handle.group.add(fitting);
  }

  const gap = (center,width,top,bottom=0) => ({from:center-width/2,to:center+width/2,top,bottom});
  function wall(a,b,normal,openings=[],solid=true) {
    add(kit.wallTrim({a,b,normal,openings,height},{wainscot:{},pictureRail:{y:2.875}}));
    if (!solid) return;
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const dx = (b[0]-a[0])/length, dz = (b[1]-a[1])/length;
    function section(l,r,low,high) {
      if (r<=l || high<=low) return;
      const u = (l+r)/2;
      const obj = block(mat.wall,a[0]+dx*u-normal[0]*.15,(low+high)/2,a[1]+dz*u-normal[1]*.15,
        dx ? r-l : .3,high-low,dz ? r-l : .3);
      const uv = obj.geometry.attributes.uv;
      for (let i=0; i<uv.count; i++) {
        uv.setXY(i,uv.getX(i)+l,uv.getY(i)+low);
      }
    }
    let start = 0;
    for (const o of openings) {
      section(start,o.from,0,height);
      section(o.from,o.to,0,o.bottom);
      section(o.from,o.to,o.top,height);
      start = o.to;
    }
    section(start,length,0,height);
  }

  function table(x,z,w,d) {
    block(mat.doorWood,x,.775,z,w,.07,d);
    block(mat.trimWood,x,.694,z,w-.084,.096,d-.084);
    for (const i of [-1,1]) for (const j of [-1,1]) {
      const X=x+i*(w/2-.085), Z=z+j*(d/2-.085);
      block(mat.trimWood,X,.35,Z,.078,.7,.078);
      block(mat.doorWood,X,.105,Z,.096,.086,.096);
    }
  }

  for (const [i,room] of rooms.entries()) {
    const x = (i-1)*spacing, west=x-3.5, east=x+3.5;
    const windows = [[-1.45],[-2.1,2.1],[1.43]][i];
    wall([west,-2.5],[east,-2.5],[0,1],windows.map(u => gap(u+3.5,1.1,2.55,.85)));
    wall([west,2.5],[east,2.5],[0,-1],i===1 ? [gap(3.12,2.4,2.6)] : []);
    wall([west,-2.5],[west,2.5],[1,0],i ? [gap(2.5,i===1 ? 1.8 : 1.5,2.45)] : [],i===0);
    wall([east,-2.5],[east,2.5],[-1,0],i<2 ? [gap(2.5,i===0 ? 1.8 : 1.5,2.45)] : []);
    block(mat.floor,x,-.09,0,7,.18,5);
    block(mat.plaster,x,height+.08,0,7.3,.16,5.6);
    add(kit.ceilingRose(),x,height);
    fixture(room,'chandelier',lighting.chandelierFixture(),x,height,0,0,{
      strength:[15,16,11][i],color:0xffc183,shadow:true,angle:1.09,flicker:'candle',
    });
    for (const u of windows) {
      const X = x+u;
      const sash = kit.sashWindow({curtains:i===2 ? 'torn' : 'open',seed:27});
      add(sash.slots,X,0,-2.65);
      add(lighting.moonShaft({width:.92,height:1.45,length:3.08}),X,1.7,-2.41);
      rig.addFixture({room,kind:'moon',pos:[X+Math.sign(u)*1.66,4.48,-6.25],aim:[X,1.7,-2.65],
        color:0x70aaff,strength:1050,range:12,angle:.181,cookie,shadow:true,priority:2});
    }
    for (const s of [-1,1]) {
      fixture(room,'sconce',lighting.sconceFixture(),x+s*2.79,1.73,2.5,pi,
        {strength:1.35,range:4.1,flicker:'steady'});
    }
  }

  add(kit.archway(),-3.65,0,0,pi/2);
  add(kit.doorCasing(),3.65,0,0,-pi/2);
  for (const s of [-1,1]) block(mat.floor,s*3.65,-.09,0,.3,.18,1.8);
  const entry = kit.doubleDoor();
  add(entry.frame,-.38,0,2.65,pi);
  add(entry.left,.788,.018,2.65,pi);
  parts.push(kit.place(entry.right,new THREE.Matrix4().makeRotationY(pi)
    .scale(new THREE.Vector3(-1,1,1)).setPosition(-1.548,.018,2.65)));

  add(kit.fireplace(),0,0,-2.5);
  add(kit.wallPanel({width:1.08,height:1.32}),0,2.13,-2.175);
  fixture('parlor','candle',lighting.candleFixture({count:3}),.78,1.3,-2.159,.16,
    {strength:.62,range:2.7,color:0xff9e48,flicker:'candle'});
  fixture('parlor','fire',lighting.fireGlow(),0,.179,-2.323,0,
    {strength:1.7,range:3.1,color:0xff681c,flicker:'fire'});
  table(2.45,1.95,1.42,.79);
  fixture('parlor','tableLamp',lighting.tableLampFixture(),2.19,.81,1.95,0,
    {strength:1.56,range:4.5,color:0xffad65});
  block(mat.trimWood,-1.6,.27,1.19,1.13,.54,.54);
  block(mat.doorWood,-1.6,.556,1.19,1.16,.05,.58);

  add(kit.bookcase({width:2.55,seed:142}),-6.08,0,-2.5);
  add(kit.bookcase({width:2.3,seed:42}),-10.8,0,-.4,pi/2);
  add(kit.bookcase({width:2.8,seed:521}),-7.2,0,2.5,pi);
  table(-7.95,-1.27,1.75,.84);
  fixture('library','oilLamp',lighting.oilLampFixture(),-7.4,.81,-1.3,0,
    {strength:2.18,range:3.7,color:0xff9e51,flicker:'candle'});
  fixture('library','candle',lighting.candleFixture(),-8.54,.81,-1.3,0,
    {strength:.42,range:1.5,color:0xff9949,flicker:'candle'});
  fixture('library','sconce',lighting.sconceFixture({candle:true}),-9.97,1.72,-2.5,0,
    {strength:1.7,range:3,flicker:'candle'});

  fixture('bath','fluorescent',lighting.fluorescentFixture(),5.53,height,-1.64,0,
    {strength:6,range:5.5,color:0x9dffcb,flicker:'fluorescent'});
  fixture('bath','bulb',lighting.bulbFixture({drop:1.03}),9.96,height,1.51,0,
    {strength:3.2,range:4.2,color:0xffbc78,flicker:'dying'});
  add(kit.wallPanel({width:1.36,height:1.47}),5.62,1.82,-2.5);
  block(mat.trimWood,5.62,.46,-2.054,1.67,.92,.74);
  block(mat.stone,5.62,.93,-2.054,1.73,.085,.79);
  block(mat.trimWood,7.08,.42,1.84,2.18,.84,.94);
  for (let i=0; i<3; i++) {
    block(mat.doorWood,6.39+i*.69,.451,1.36,.642,.704,.035);
    block(mat.metal,6.39+i*.69,.665,1.319,.16,.024,.048);
  }
  block(mat.stone,7.08,.849,1.84,2.24,.062,1);
  mesh(new THREE.CapsuleGeometry(.235,1.275,8,16),pbr(0x2b2526,.72),6.52,.872,-.91);

  for (const [slot,g] of Object.entries(kit.mergeSlots(parts))) {
    mesh(g,mat[slot],0,0,0,slot !== 'glass' && slot !== 'shaft');
  }
}

const views = [
  [[-10.03,1.6,1.63],[-6.86,1.34,-.74],67],
  [[3.15,1.6,1.32],[-.52,1.13,-1.26],70],
  [[10.36,1.6,1.24],[6.2,1.19,-.74],68],
  [[8.32,1.6,.96],[4.43,1.45,-1.83],58],
  [[3.15,1.6,1.32],[-.52,1.13,-1.26],70],
  [[1.22,1.6,1.21],[0,2.56,0],40],
  [[.86,1.6,.6],[2.44,1.41,2.1],46],
  [[-1.18,1.6,-.9],[.07,1.05,-2.35],54],
];

function inspect(renderer,t) {
  let points = 0, spots = 0, total = 0;
  scene.traverse(obj => {
    if (!obj.isLight) return;
    total++;
    if (!obj.visible) fail('Invisible light');
    if (!Number.isFinite(obj.intensity)) fail('Invalid intensity');
    if (obj.isPointLight) points++;
    if (obj.isSpotLight) {
      spots++;
      if (!obj.castShadow || !obj.map) fail('Spot lost shadows or cookie');
    }
  });
  report.maxPointLights = Math.max(points,report.maxPointLights);
  report.maxSpotLights = Math.max(spots,report.maxSpotLights);
  if (points !== 8 || spots !== 3 || total !== 13) {
    report.lightCountStable = false;
    fail('Pool size changed');
  }
  const programs = renderer.info.programs.length;
  if (t >= 1 && report.programSamples.length && programs !== report.programSamples[0]) {
    fail('Program count changed at '+t.toFixed(3)+' s');
  }
  while (report.programSamples.length < Math.floor(t)) report.programSamples.push(programs);
}

async function main() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(innerWidth,innerHeight);
  document.body.append(renderer.domElement);
  const rig = new lighting.LightRig(scene,{renderer,seed:42,hemi:{intensity:.54}});
  const torch = new lighting.Flashlight(camera);
  build(await materials(),rig);
  const shot = Number(params.get('shot')) || 1;
  const walk = params.get('walk') === '1';
  const [eye,target,fov] = views[shot-1] ?? views[0];
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.fov = walk ? 66 : fov;
  camera.updateProjectionMatrix();
  renderer.compile(scene,camera);
  function render(dt,t) {
    if (walk) {
      const x = -9.62*Math.cos(t*pi/10);
      const yaw = pi*THREE.MathUtils.smoothstep(t,8.95,11.05)+.24+.14*Math.sin(t*1.5);
      camera.position.set(x,1.6+.019*Math.sin(t*10),.11*Math.sin(t*3));
      camera.lookAt(x+Math.cos(yaw),1.53,camera.position.z-Math.sin(yaw));
    }
    const room = rooms[THREE.MathUtils.clamp(Math.round(camera.position.x/spacing)+1,0,2)];
    torch.setOn(walk ? Math.floor(t/2)%2 === 1 : shot === 4);
    torch.update(dt,t,{moving:walk,distanceAhead:walk ? Math.min(4,10.8-Math.abs(camera.position.x)) : 4.7});
    rig.update(dt,t,camera,{room});
    renderer.render(scene,camera);
    inspect(renderer,t);
  }
  function finish() {
    if (walk && (report.programSamples.length !== 20 || !report.programSamples[0])) {
      fail('Incomplete program samples');
    }
    report.ok = !report.problems.length;
    window.__rigReport = report;
  }
  window.addEventListener('resize',() => {
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    renderer.render(scene,camera);
  });
  render(1,0);
  if (!walk) {
    if (shot === 5) {
      rig.lightning();
      render(.024,.024);
    }
    finish();
    return;
  }
  let previous = 0;
  const start = performance.now();
  function frame() {
    const t = Math.min(20,(performance.now()-start)/1000);
    render(t-previous,t);
    previous = t;
    if (t < 20) requestAnimationFrame(frame);
    else finish();
  }
  requestAnimationFrame(frame);
}

main().catch(error => {
  fail(error.stack || String(error));
  window.__rigReport = report;
});
