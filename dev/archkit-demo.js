import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import * as kit from '../src/world/archkit.js';

const pi = Math.PI;
const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth/innerHeight, .025, 50);
const report = { ok:false, triangles:{ bySlot:{}, total:0 }, problems:[] };
const parts = [];

function validate(label, slots, count = false) {
  for (const [slot,g] of Object.entries(slots)) {
    const fail = message => report.problems.push(label + '/' + slot + ' ' + message);
    if (!kit.SLOT_NAMES.includes(slot)) fail('unknown slot');
    const { position, normal, uv } = g.attributes;
    if (!position || !normal || !uv) {
      fail('missing required attribute');
      continue;
    }
    if (position.itemSize !== 3 || normal.itemSize !== 3 || uv.itemSize !== 2) fail('incorrect attribute size');
    for (const [key,attr] of Object.entries(g.attributes)) {
      if (attr.count !== position.count || !attr.array.every(Number.isFinite)) fail('invalid ' + key);
    }
    if (g.index?.array.some(i => i >= position.count)) fail('index out of range');
    const v = new THREE.Vector3();
    for (let i=0; i<normal.count; i++) {
      if (Math.abs(v.fromBufferAttribute(normal,i).length()-1) > .01) {
        fail('non-unit normal at vertex ' + i);
        break;
      }
    }
    g.computeBoundingBox();
    if (g.boundingBox.isEmpty() || g.boundingBox.min.length() > 30 || g.boundingBox.max.length() > 30) {
      fail('implausible bounds');
    }
    const n = (g.index?.count ?? position.count)/3;
    if (!Number.isInteger(n) || n < 1) fail('invalid triangle count');
    if (count) {
      report.triangles.bySlot[slot] = n;
      report.triangles.total += n;
    }
  }
}

function add(label, slots, x=0, y=0, z=0, yaw=0, reflect=false) {
  validate(label, slots);
  const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);
  if (reflect) matrix.scale(new THREE.Vector3(-1,1,1));
  const transformed = kit.place(slots,matrix);
  validate(label + ' placed',transformed);
  parts.push(transformed);
}

function mesh(g, material, x=0, y=0, z=0, casts=true) {
  const obj = new THREE.Mesh(g, material);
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
    trimWood:finish(wood,0xd2b59c,.73,.61),
    doorWood:finish(wood,0xe8c8b3,.72,.53),
    paintWood:finish(wood,0xffedca,.91,.44),
    plaster:finish(plaster,0xe1d8bc,.94,.43),
    wall:finish({...plaster,map:paper(plaster.map)},0x819c91,1,.57),
    floor:finish(floor,0xa7a8ab,.69,.84),
    brick:finish(plaster,0x59352c,1,.95),
    stone:finish(plaster,0x716b63,.86,.65),
    metal:pbr(0xc2924e,.36,.63),
    fabric:pbr(0x712434,.84),
    books:new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.71 }),
    glass:new THREE.MeshStandardMaterial({color:0x121c27,emissive:0x7597ba,emissiveIntensity:1.64,
      emissiveMap:plaster.map,roughness:.64}),
    canvas:finish(plaster,0x273038,.72,.4),
  };
  // Include the outer surfaces at the seams between wall, floor and ceiling.
  for (const surface of [mat.wall,mat.floor,mat.plaster,mat.stone]) surface.shadowSide = THREE.DoubleSide;
  mat.paintWood.map = null;
  mat.fabric.side = mat.glass.side = THREE.DoubleSide;
  return mat;
}

function build(mat) {
  const H = 3.3, north = -2.5, south = 2.5, west = -3.5, east = 3.5;
  const gap = (center,width,top,bottom=0) => ({from:center-width/2,to:center+width/2,top,bottom});
  // Face coordinates track the actual rough opening. Wall solids are cut at
  // the same spans as the trim so only the sash and muntins block the moon.
  function wall(a,b,normal,openings=[],wainscot=false,solid=true,surface=mat.wall) {
    add('wallTrim',kit.wallTrim({a,b,normal,openings,height:H},{wainscot,pictureRail:{y:2.875}}));
    if (!solid) return;
    const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const dx = (b[0]-a[0])/length, dz = (b[1]-a[1])/length;
    function section(l,r,low,high) {
      if (r<=l || high<=low) return;
      const u = (l+r)/2;
      const obj = block(surface,a[0]+dx*u-normal[0]*.15,(low+high)/2,a[1]+dz*u-normal[1]*.15,
        dx ? r-l : .3,high-low,dz ? r-l : .3);
      const uv = obj.geometry.attributes.uv;
      for (let i=0; i<uv.count; i++) {
        const forward = dx ? normal[1] : -normal[0];
        uv.setXY(i,uv.getX(i)+(forward > 0 ? l : -r),uv.getY(i)+low);
      }
    }
    let start = 0;
    for (const opening of openings) {
      section(start,opening.from,0,H);
      section(opening.from,opening.to,0,opening.bottom);
      section(opening.from,opening.to,opening.top,H);
      start = opening.to;
    }
    section(start,length,0,H);
  }
  wall([west,north],[east,north],[0,1],[gap(1.4,1.1,2.55,.85),gap(5.6,1.1,2.55,.85)]);
  wall([west,south],[east,south],[0,-1],[gap(3.12,2.4,2.6)],{});
  wall([east,north],[east,south],[-1,0],[gap(2.48,1.5,2.45)]);
  wall([west,north],[west,south],[1,0],[gap(2.5,1.8,2.45)]);
  block(mat.floor,0,-.09,0,7,.18,5);
  block(mat.plaster,0,H+.08,0,7.6,.16,5.6);

  const single = kit.panelDoor();
  add('doorCasing',kit.doorCasing(),3.65,0,-.02,-pi/2);
  add('panelDoor',single,3.65,.016,.69,-pi/2+.89,true);
  // Dark return behind the open leaf.
  block(mat.floor,4.96,-.09,0,2.32,.18,2.12);
  block(mat.wall,6.12,1.65,0,.2,3.3,2.12);
  for (const side of [-1,1]) block(mat.wall,4.96,1.65,side*1.06,2.32,3.3,.2);
  block(mat.plaster,4.96,3.38,0,2.32,.16,2.12);
  for (const s of [-1,1]) {
    add('return trim',kit.wallTrim({a:[3.8,s*.96],b:[6.02,s*.96],normal:[0,-s]}));
  }
  add('return trim',kit.wallTrim({a:[6.02,-.96],b:[6.02,.96],normal:[-1,0]}));
  const entry = kit.doubleDoor();
  add('doubleDoor frame',entry.frame,-.38,0,2.65,pi);
  add('doubleDoor left',entry.left,-.38+1.168,.018,2.65,pi);
  add('doubleDoor right',entry.right,-.38-1.168,.018,2.65,pi,true);

  const sash = kit.sashWindow({curtains:'open'});
  add('sashWindow',sash.slots,-2.1,0,-2.65);
  add('sashWindow boarded',kit.sashWindow({boarded:true,seed:23}).slots,2.1,0,-2.65);
  add('fireplace',kit.fireplace(),0,0,north);
  const overmantel = kit.wallPanel({width:1.08,height:1.32});
  add('overmantel',overmantel,0,2.13,north+.325);
  const mirror = new Reflector(overmantel.canvas.clone().translate(0,0,-.022),{
    textureWidth:768,textureHeight:512,color:0x827b71,clipBias:.002,multisample:0,
  });
  mirror.position.set(0,2.13,north+.348);
  scene.add(mirror);
  add('ceilingRose',kit.ceilingRose(),0,H,0);
  add('bookcase',kit.bookcase({seed:124}),2.12,0,south,pi);
  add('wallPanel',kit.wallPanel(),-2.55,1.85,south,pi);

  add('archway',kit.archway(),-3.65,0,0,pi/2);
  wall([-3.8,-1.5],[-3.8,1.5],[-1,0],[gap(1.5,1.8,2.45)],false,false);
  wall([-6.8,-1.5],[-6.8,1.5],[1,0]);
  for (const s of [-1,1]) wall([-6.8,s*1.5],[-3.8,s*1.5],[0,-s]);
  block(mat.plaster,-5.3,H+.08,0,3,.16,3);
  add('ceilingBeams',kit.ceilingBeams({x0:-6.8,x1:-3.8,z0:-1.5,z1:1.5,y:H},{spacing:.98,along:'z'}));
  block(mat.floor,-3.65,-.09,0,.3,.18,1.8);
  block(mat.floor,-4.07,-.09,0,.54,.18,3);
  block(mat.floor,-5.57,-.09,-1.25,2.46,.18,.5);
  block(mat.floor,-5.57,-.09,.94,2.46,.18,1.12);
  for (const z of [-1.08,.46]) block(mat.stone,-5.57,-1.16,z,2.46,2,.16);
  block(mat.stone,-7.98,-1.25,-.31,.1,2.5,1.39);
  block(mat.stone,-7.4,-1.85,-.31,1.2,.1,1.39);
  block(mat.stone,-7.4,-.082,-.31,1.2,.16,1.39);
  for (const z of [-1.08,.46]) block(mat.stone,-7.4,-1.16,z,1.2,2,.16);
  add('stairFlight',kit.stairFlight({steps:10,run:.238}),-4.34,0,-.31,-pi/2);

  const slots = kit.mergeSlots(parts);
  validate('merged',slots,true);
  for (const name of kit.SLOT_NAMES) {
    if (!slots[name]) report.problems.push('Missing demo slot ' + name);
  }
  if (report.triangles.total > 90000) report.problems.push('Demo exceeds the whole house budget');
  for (const [name,g] of Object.entries(slots)) mesh(g,mat[name],0,0,0,name !== 'glass');
  lights(mat,sash.glassRect);
}

function lights(mat,glass) {
  scene.background = new THREE.Color(0x0d141e);
  scene.fog = new THREE.FogExp2(0x242a35,.069);
  scene.add(new THREE.HemisphereLight(0xc5d6ff,0xbb9476,.69));
  const point = (hex,power,reach,x,y,z) => {
    const light = new THREE.PointLight(hex,power,reach);
    light.position.set(x,y,z);
    scene.add(light);
    return light;
  };
  const bulb = point(0xffc182,15,8,0,2.34,0);
  bulb.castShadow = true;
  bulb.shadow.mapSize.set(1024,1024);
  bulb.shadow.normalBias = .009;
  bulb.shadow.camera.near = .08;
  bulb.shadow.camera.far = 10;
  mesh(new THREE.CylinderGeometry(.008,.008,.66,10),mat.metal,0,2.91,0,false);
  mesh(new THREE.CylinderGeometry(.127,.063,.085,16),mat.metal,0,3.205,0,false);
  mesh(new THREE.CylinderGeometry(.04,.079,.136,16),mat.metal,0,2.58,0,false);
  const shade = new THREE.LatheGeometry([[.047,.138],[.097,.114],[.163,.055],
    [.169,.018],[.204,-.012],[.215,-.024],[.215,-.036]].map(p=>new THREE.Vector2(...p)),32);
  const milk = pbr(0xf6deb3);
  milk.side = THREE.DoubleSide;
  milk.emissive.setHex(0xffb55c).multiplyScalar(1.9);
  mesh(shade,milk,0,2.39,0,false);
  mesh(new THREE.SphereGeometry(.069,24,16),new THREE.MeshBasicMaterial({color:0xffefc1,toneMapped:false}),0,2.335,0,false);
  mesh(new THREE.TorusGeometry(.214,.007,6,36),mat.metal,0,2.356,0,false).rotation.x = pi/2;

  const moon = new THREE.DirectionalLight(0x91c1ff,12.2);
  moon.position.set(-3.87,glass.y+3.68,-7.85);
  moon.target.position.set(-2.1,glass.y,-2.65);
  moon.castShadow = true;
  Object.assign(moon.shadow.camera,{left:-8,right:8,top:7,bottom:-4,near:.25,far:20});
  moon.shadow.mapSize.set(3072,3072);
  moon.shadow.normalBias = .008;
  moon.shadow.bias = -.00008;
  scene.add(moon,moon.target);
  point(0x99cdff,3.95,4.2,-2.1,glass.y,-1.78);
  point(0x739bc7,1.65,3.8,2.34,glass.y,-1.48);
  point(0x9dbbee,6,5,-5.66,2.19,.43);
  point(0xffad6d,2.05,3.4,-6.82,-.62,-.5);
  point(0x7189a8,2.38,3.8,4.84,1.72,-.13);
}

const views = [
  [[1.82,1.6,1.96],[-.43,1.5,-1.68],69],
  [[-2.68,1.6,1.75],[.43,1.38,-2.15],66],
  [[-1.59,1.6,-1.89],[.44,1.4,2.31],61],
  [[-.24,1.6,-.82],[3.38,1.23,.12],55],
  [[-1.7,1.6,.3],[-3.84,1.43,-.02],80],
  [[-3.9,1.6,.13],[-5.79,.11,-.26],74],
];

async function main() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(innerWidth,innerHeight);
  document.body.append(renderer.domElement);
  build(await materials());

  const render = () => renderer.render(scene,camera);
  const [eye,target,fov] = views[Number(params.get('shot'))-1] ?? views[0];
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  if (params.get('orbit') === '1') {
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.target.set(...target);
    controls.addEventListener('change',render);
    controls.update();
  }
  window.addEventListener('resize', () => {
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    render();
  });
  render();
  report.ok = report.problems.length === 0;
  window.__kitReport = report;
}

main().catch(error => {
  report.problems.push(error.stack || String(error));
  window.__kitReport = report;
});
