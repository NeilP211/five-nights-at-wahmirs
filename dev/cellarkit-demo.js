import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeSlots, place, SLOT_NAMES } from '../src/world/archkit.js';
import * as kit from '../src/world/cellarkit.js';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64,innerWidth/innerHeight,.022,38);
const report = {ok:false,triangles:{byPiece:{},total:0},problems:[]};
const allowed = new Set([...SLOT_NAMES,'wetStone','iron','water','mortarMoss','emissive','gummy']);
const pi = Math.PI;
const spec = {width:1.4,rise:.18,run:.27,steps:16};
const flight = kit.stairwell(spec);
const landing = kit.cellarLanding();
const bottom = flight.floorY(spec.run*spec.steps), foot = spec.steps*spec.run;
const transform = (x,y,z,yaw=0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);

function check(label,slots) {
  const counts = report.triangles;
  for (const [slot,g] of Object.entries(slots)) {
    const fail = problem => report.problems.push(label+'/'+slot+' '+problem);
    if (!allowed.has(slot)) fail('unknown slot');
    const {position,normal,uv,color} = g.attributes;
    if (position?.itemSize!==3 || normal?.itemSize!==3 || uv?.itemSize!==2) {
      fail('missing geometry attributes');
      continue;
    }
    if (slot==='gummy' && color?.itemSize!==3) fail('missing candy colors');
    for (const [key,a] of Object.entries(g.attributes)) {
      if (a.count!==position.count || !a.array.every(Number.isFinite)) fail('invalid '+key);
    }
    if (g.index?.array.some(i => i>=position.count)) fail('index out of range');
    const v = new THREE.Vector3();
    for (let i=0; i<normal.count; i++) {
      if (Math.abs(v.fromBufferAttribute(normal,i).length()-1)>.01) {
        fail('bad normal at '+i);
        break;
      }
    }
    const triangles = (g.index?.count ?? position.count)/3;
    if (!Number.isInteger(triangles) || triangles<=0) fail('invalid triangle count');
    counts.byPiece[label] = (counts.byPiece[label] || 0)+triangles;
    counts.total += triangles;
  }
}

// Probe the finished geometry, including the ribs and the edges of each tread.
function checkFlight() {
  const {width,run,rise,steps} = spec;
  const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const meshes = Object.values(flight.slots).map(g => new THREE.Mesh(g,material));
  const ray = new THREE.Raycaster();
  let previous = flight.floorY(0), clearance = Infinity;
  if (previous!==0) report.problems.push('incorrect top height');
  for (let i=1; i<=steps; i++) {
    const y = flight.floorY(i*run);
    if (!(y<previous && Math.abs(previous-y-rise)<1e-6)) report.problems.push('pitch error at '+i);
    previous = y;
    // The previous nosing overhangs the first 33 mm. Start on the exposed board.
    for (const f of [.035/run,.25,.5,.75,.99]) {
      const z = (i-1+f)*run;
      if (Math.abs(flight.floorY(z)+z*rise/run)>1e-6) report.problems.push('uneven slope at '+z);
      for (const x of [-.45,-.33,0,.33,.45]) {
        // Find the actual tread. Above the handrail also check both wall edges.
        ray.ray.origin.set(x*width,y+.09,z);
        ray.ray.direction.set(0,-1,0);
        const tread = ray.intersectObjects(meshes,false)[0];
        if (!tread || Math.abs(tread.point.y-y)>.004) {
          report.problems.push('missing tread at '+z);
          continue;
        }
        const start = Math.abs(x)>.4 ? 1.15 : .01;
        ray.ray.origin.y = tread.point.y+start;
        ray.ray.direction.set(0,1,0);
        const hit = ray.intersectObjects(meshes,false)[0];
        if (!hit) report.problems.push('missing ceiling at '+z);
        else clearance = Math.min(clearance,hit.distance+start);
      }
    }
  }
  material.dispose();
  report.clearance = clearance;
  if (clearance<2) report.problems.push('headroom below two metres');
}

async function materials() {
  const loader = new THREE.TextureLoader();
  async function maps(group,name,repeat) {
    const [map,normalMap,roughnessMap] = await Promise.all(['diff','nor_gl','arm'].map(async kind => {
      const t = await loader.loadAsync('../textures/'+group+'/'+name+'/'+name+'_'+kind+'_1k.jpg');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(repeat);
      t.anisotropy = 8;
      return t;
    }));
    map.colorSpace = THREE.SRGBColorSpace;
    return {map,normalMap,roughnessMap};
  }
  const [brick,stone,rust,oak,plaster] = await Promise.all([
    maps('brick','castle_brick_02_red',.44),maps('concrete','concrete_floor_worn_001',.67),
    maps('metal','rusty_metal_02',1.17),maps('wood','dark_wood',.87),
    maps('wall','worn_cracked_plaster',.48),
  ]);
  // Carry the fine pitting of the old plaster into the timber and stone.
  // Desaturate the varnish and vary the grain under the red light.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(plaster.map.image,0,0);
  const wear = ctx.getImageData(0,0,1024,1024).data;
  for (const surface of [oak,stone]) {
    ctx.drawImage(surface.map.image,0,0);
    const image = ctx.getImageData(0,0,1024,1024), data = image.data;
    for (let i=0; i<data.length; i+=4) {
      const light = (data[i]+data[i+1]+data[i+2])/3;
      for (let c=0; c<3; c++) {
        const grain = surface===oak ? .58*data[i+c]+.42*light : data[i+c];
        data[i+c] = grain+(wear[i+1]-125)*(surface===oak ? .28 : .34);
      }
    }
    ctx.putImageData(image,0,0);
    const copy = document.createElement('canvas');
    copy.width = copy.height = canvas.width;
    copy.getContext('2d').drawImage(canvas,0,0);
    surface.map.source = new THREE.Source(copy);
    surface.map.needsUpdate = true;
  }
  function finish(texture,color,roughness,scale,metalness=0) {
    return new THREE.MeshStandardMaterial({...texture,color,roughness,metalness,
      normalScale:new THREE.Vector2(scale,scale)});
  }
  return {
    brick:finish(brick,0xc9d0cf,.94,1.17),
    stone:finish(stone,0xfff8ed,.88,2.1),
    wetStone:finish(stone,0xb5b5ab,.55,1.43),
    mortarMoss:finish(plaster,0x262b1c,1,1.4),
    plaster:finish(plaster,0xaa9c83,1,.72),
    iron:finish(rust,0x686769,.62,.81,.4),
    metal:finish(rust,0xcbb699,.55,.72,.49),
    trimWood:finish(oak,0xf7eadd,.78,.83),
    glass:new THREE.MeshStandardMaterial({color:0x677352,transparent:true,opacity:.55,
      roughness:.24,metalness:.17,depthWrite:false}),
    gummy:new THREE.MeshBasicMaterial({vertexColors:true}),
    emissive:new THREE.MeshBasicMaterial({color:new THREE.Color(4,.036,.009)}),
  };
}

function build(mat) {
  checkFlight();
  const parts = [];
  function add(name,slots,matrix=new THREE.Matrix4()) {
    check(name,slots);
    parts.push(place(slots,matrix));
  }
  add('stairwell',flight.slots);
  add('gateArch',kit.gateArch(),transform(0,0,-1.16));
  const local = (x,y,z,angle=0) => transform(x,bottom+y,foot+z,angle);
  add('cellarLanding',landing.slots,local(0,0,0));
  add('wineRack',kit.wineRack(),local(1.81,0,1.19,-pi/2));
  add('cellarShelf',kit.cellarShelf(),local(-1.81,0,3.69,pi/2));
  add('barrelStack',kit.barrelStack(),local(1.52,0,3.64,-pi/2-.085));
  add('brokenCrates',kit.brokenCrates(),local(-1.65,0,1.14,pi/2));
  add('coalHeap',kit.coalHeap(),local(-1.39,.002,2.26,.26));
  add('hangingChains',kit.hangingChains(),local(1.13,2.02,2.5,.12));

  const door = kit.lastDoor(), frame = local(0,0,5.15,pi);
  const pivot = frame.clone().multiply(transform(...door.hinge,-.405));
  add('lastDoor',door.frame,frame);
  add('lastDoor',door.leaf,pivot);
  add('lastDoor',door.windowGlow,pivot);

  function block(slot,x,y,z,w,h,d,label='upperRoom') {
    const g = new THREE.BoxGeometry(w,h,d);
    const {normal:n,uv} = g.attributes;
    for (let i=0; i<uv.count; i++) {
      uv.setXY(i,uv.getX(i)*(n.getX(i) ? d : w),uv.getY(i)*(n.getY(i) ? d : h));
    }
    add(label,{[slot]:g},transform(x,y,z));
  }
  block('trimWood',0,-.081,-2.014,4.8,.16,3.972);
  block('plaster',0,3.07,-2,4.8,.14,4);
  block('plaster',0,1.5,-4.09,4.8,3,.18);
  block('brick',0,2.68,.1,1.4,.64,.2);
  block('plaster',0,2.745,-1.16,3,.51,.3);
  for (const s of [-1,1]) {
    block('plaster',s*2.45,1.5,-2,.14,3,4);
    block('plaster',s*1.95,1.5,-1.16,.9,3,.3);
    block('brick',s*1.55,1.5,.1,1.7,3,.2);
    block('trimWood',s*1.65,.114,-.046,1.47,.228,.092);
  }
  // A lit return beyond the door gives the narrow opening real depth.
  const backing = new THREE.PlaneGeometry(3.6,3.3,1,8);
  const {position:p,uv} = backing.attributes;
  const rgb = [];
  for (let i=0; i<p.count; i++) {
    const heat = .009+1.4*Math.exp(-((p.getY(i)+.21)**2)*3.6);
    rgb.push(heat,heat*.008,heat*.002);
    uv.setXY(i,p.getX(i),p.getY(i));
  }
  backing.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  check('doorLight',{emissive:backing});
  const returnWall = new THREE.Mesh(backing,new THREE.MeshBasicMaterial({vertexColors:true}));
  returnWall.rotation.y = pi;
  returnWall.position.set(0,bottom+1.35,foot+5.89);
  scene.add(returnWall);
  block('wetStone',0,bottom-.056,foot+5.5,2,.1,1,'threshold');
  const merged = mergeSlots(parts);
  for (const [slot,g] of Object.entries(merged)) {
    if (slot==='water') {
      const water = new Reflector(g.translate(0,-bottom-.003,0).rotateX(pi/2),{
        color:0x737f85,textureWidth:512,textureHeight:320,clipBias:.001,multisample:0,
      });
      Object.assign(water.material,{
        transparent:true,blending:THREE.CustomBlending,blendAlpha:.7,
        blendSrc:THREE.ConstantAlphaFactor,blendDst:THREE.OneMinusConstantAlphaFactor,
      });
      water.rotation.x = -pi/2;
      water.position.y = bottom+.003;
      scene.add(water);
      continue;
    }
    const mesh = new THREE.Mesh(g,mat[slot]);
    mesh.castShadow = slot!=='emissive' && slot!=='glass';
    mesh.receiveShadow = true;
    mesh.material.shadowSide = THREE.DoubleSide;
    scene.add(mesh);
  }
  // Low red scatter in front of the two light sources.
  function halo(matrix,w,h,power) {
    const g = new THREE.PlaneGeometry(w,h,12,10), tint = [];
    const {position:p,uv} = g.attributes;
    for (let i=0; i<p.count; i++) {
      const u = p.getX(i), v = p.getY(i);
      const brightness = power*Math.max(0,1-4*((u/w)**2+(v/h)**2))**4;
      tint.push(brightness,brightness*.028,brightness*.009);
      uv.setXY(i,u,v);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(tint,3));
    check('lightScatter',{emissive:g});
    scene.add(new THREE.Mesh(g.applyMatrix4(matrix),new THREE.MeshBasicMaterial({vertexColors:true,
      fog:false,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending})));
  }
  halo(pivot.clone().multiply(transform(.6,1.42,.12)),1.73,1.45,.079);
  halo(local(0,.14,landing.lights[1].position[2],pi),1.83,.95,.103);
  if (report.triangles.total>30000) report.problems.push('over triangle budget');
  lights();
}

function lights() {
  scene.background = new THREE.Color(0x080504);
  scene.fog = new THREE.FogExp2(0x271e21,.081);
  scene.add(new THREE.HemisphereLight(0xb7d6ff,0x887469,.51));
  function point(color,power,distance,x,y,z,shadow=false) {
    const light = new THREE.PointLight(color,power,distance);
    light.position.set(x,y,z);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024,1024);
      light.shadow.camera.near = .04;
      light.shadow.camera.far = distance;
      light.shadow.normalBias = .006;
      light.shadow.bias = -.00012;
    }
    scene.add(light);
  }
  point(0xffbe7f,9.2,6.7,-.35,1.97,-1.34,true);
  point(0x9bb8dc,1.23,4.3,-.16,-.19,2.17);
  point(0x91bdd8,2.65,5.8,-.7,bottom+1.56,foot+1.1,true);
  point(0xffceaa,1.98,3.91,.32,bottom+1.22,foot+3.47);
  for (const {position:[x,y,z],color,intensity,distance} of landing.lights) {
    point(color,intensity,distance,x,bottom+y,foot+z,true);
  }
}

const onStair = (x,z) => [x,flight.floorY(z)+1.59,z];
const below = (x,y,z) => [x,bottom+y,foot+z];
const views = [
  [onStair(-.08,-.91),onStair(0,2.93),68],
  [onStair(.13,.45),onStair(-.075,3.93),65],
  [onStair(-.13,1.99),below(.14,.84,1.09),63],
  [onStair(.14,3.52),below(-.25,.94,2.98),64],
  [below(-.12,1.58,.13),below(.04,.98,4.84),67],
  [below(-.68,1.56,3.04),below(.02,1.094,4.93),61],
  [below(.14,1.54,.28),onStair(-.08,1.12),71],
  [below(1.28,1.57,.31),below(-.8,1.06,3.23),80],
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
  renderer.shadowMap.autoUpdate = false;
  report.ok = report.problems.length === 0;
  window.__cellarReport = report;
}

main().catch(error => {
  report.problems.push(error.stack || String(error));
  window.__cellarReport = report;
});
