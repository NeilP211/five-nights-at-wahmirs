import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import * as kit from '../src/world/archkit.js';
import * as fit from '../src/world/fittings.js';

const pi = Math.PI, H = 3.3;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.025,42);
const report = {ok:false,triangles:{byPiece:{},total:0},problems:[]};
const rooms = [new THREE.Group(),new THREE.Group(),new THREE.Group()];
const transform = (x,y,z,yaw=0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);

// Count a piece once, including moving parts in their rest pose. The room
// shell and other architecture kit geometry are outside the fittings budget.
function validate(name,piece) {
  const fail = message => report.problems.push(name+' '+message);
  const bounds = new THREE.Box3();
  let count = 0;
  function check(slots,pivot=[0,0,0]) {
    for (const [slot,g] of Object.entries(slots)) {
      if (!kit.SLOT_NAMES.includes(slot) &&
          !['iron','copper','ceramic','enamel','water','rust','mirror'].includes(slot)) fail('unknown slot '+slot);
      const {position,normal,uv} = g.attributes;
      if (position?.itemSize!==3 || normal?.itemSize!==3 || uv?.itemSize!==2) {
        fail(slot+' missing or malformed attribute');
        continue;
      }
      for (const [attr,value] of Object.entries(g.attributes)) {
        if (value.count!==position.count || !value.array.every(Number.isFinite)) fail(slot+' invalid '+attr);
      }
      const v = new THREE.Vector3();
      for (let i=0; i<normal.count; i++) {
        if (Math.abs(v.fromBufferAttribute(normal,i).length()-1)>.01) {
          fail(slot+' invalid normal');
          break;
        }
      }
      if (g.index?.array.some(i=>i>=position.count)) fail(slot+' index out of bounds');
      const n = (g.index?.count ?? position.count)/3;
      if (n<1 || !Number.isInteger(n)) fail(slot+' invalid triangle count');
      count += n;
      g.computeBoundingBox();
      bounds.union(g.boundingBox.clone().translate(new THREE.Vector3(...pivot)));
    }
  }
  check(piece.slots);
  for (const part of [piece.hourHand,piece.minuteHand,...(piece.bells || [])].filter(Boolean)) {
    check(part.slots,part.pivot);
  }
  if (name==='servantBells' && piece.bells?.length!==5) fail('missing bell');
  if (name==='wallClock' && !(piece.hourHand && piece.minuteHand)) fail('missing hand');
  const {x,y,z} = bounds.getSize(new THREE.Vector3());
  const {w,h,d} = piece.footprint;
  if (![w,h,d].every(v=>Number.isFinite(v) && v>0) ||
    !(Math.max(Math.abs(x-w),Math.abs(y-h),Math.abs(z-d))<.0001)) fail('footprint mismatch');
  const budget = ['coalScuttle','towelRail','fireIrons','medicineCabinet'].includes(name) ? 299 : 2500;
  if (count>budget) fail(count+' triangles exceeds '+budget);
  report.triangles.byPiece[name] = count;
  report.triangles.total += count;
}

// Keep the chips and stains from the photographed plaster under the fired
// glaze. The floor uses octagonal tiles with small contrasting inserts.
function tileMap(map,floor) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(map.image,0,0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = '#b3ab9f';
  ctx.lineWidth = 2.5;
  const n = floor ? 8 : 10, a = 1024/n;
  for (let i=0; i<n; i++) for (let j=0; j<n; j++) {
    const x = i*a, y = j*a;
    ctx.fillStyle = (i*19+j*37)%7 ? '#ecede0' : '#d5d5c3';
    ctx.fillRect(x,y,a,a);
    ctx.strokeRect(x,y,a,a);
  }
  if (floor) for (let i=0; i<=n; i++) for (let j=0; j<=n; j++) {
    ctx.save();
    ctx.translate(a*i,a*j);
    ctx.rotate(pi/4);
    ctx.fillStyle = '#374343';
    ctx.fillRect(-26,-26,52,52);
    ctx.strokeRect(-26,-26,52,52);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(floor ? .61 : .667);
  texture.anisotropy = 8;
  return texture;
}

async function materials() {
  const loader = new THREE.TextureLoader();
  async function maps(category,name,scale) {
    const [map,normalMap,roughnessMap] = await Promise.all(['diff','nor_gl','arm'].map(async type => {
      const t = await loader.loadAsync('../textures/'+category+'/'+name+'/'+name+'_'+type+'_1k.jpg');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(scale);
      t.anisotropy = 8;
      return t;
    }));
    map.colorSpace = THREE.SRGBColorSpace;
    return {map,normalMap,roughnessMap};
  }
  const [oak,boards,plaster,metal,brick] = await Promise.all([
    maps('wood','dark_wood',.78),maps('floor','wood_floor_worn',.55),
    maps('wall','painted_plaster_wall',.52),maps('metal','rusty_metal_02',1.6),
    maps('tile','dirty_tiles',.37),
  ]);
  const finish = (maps,color,roughness=1,metalness=0,bump=.4) => new THREE.MeshStandardMaterial({
    ...maps,color,roughness,metalness,normalScale:new THREE.Vector2(bump,bump),
  });
  const mat = {
    trimWood:finish(oak,0xafaeb4,.78),
    doorWood:finish(boards,0xaaaebc,.83),
    paintWood:finish(plaster,0x81948a,.82,0,.27),
    plaster:finish(plaster,0xf1e2c7),
    bath:finish(plaster,0x63817c),
    kitchen:finish(plaster,0xb7a788,1,0,.74),
    hall:finish(plaster,0x697361),
    tiles:finish({...plaster,map:tileMap(plaster.map,false)},0xf3f6ef,.39,0,.14),
    bathFloor:finish({...plaster,map:tileMap(plaster.map,true)},0xbfbeb1,.65,0,.29),
    floor:finish(boards,0xa19b95,.77,0,.8),
    brick:finish(brick,0xc1c8ce,.94),
    stone:finish(plaster,0x959493,.62,.15),
    metal:finish({...metal,map:plaster.map},0xf3c37b,.52,.59,.17),
    iron:finish({...metal,map:plaster.map},0x51555a,.6,.51,.32),
    copper:finish({...metal,map:plaster.map},0xfc925f,.52,.55,.17),
    rust:finish(metal,0x8d4023,.98),
    water:finish({},0x132820,.104,.31),
    fabric:finish(plaster,0xe7d8bf,.99,0,.57),
    enamel:finish(plaster,0xfffdf3,.28,.05,.078),
    ceramic:finish(plaster,0xfff9e2,.39,0,.1),
    glass:new THREE.MeshStandardMaterial({color:0x121c27,emissive:0x7599c0,
      emissiveMap:plaster.map,emissiveIntensity:1.8,roughness:.56,side:THREE.DoubleSide}),
  };
  for (const key of ['floor','bathFloor','plaster','tiles','bath','kitchen','hall','brick']) {
    mat[key].shadowSide = THREE.DoubleSide;
  }
  for (const material of Object.values(mat)) material.envMapIntensity = .085;
  mat.fabric.side = THREE.DoubleSide;
  return mat;
}

function build(mat) {
  scene.background = new THREE.Color(0x09111b);
  scene.fog = new THREE.FogExp2(0x222b37,.067);
  scene.add(new THREE.HemisphereLight(0xb6ceef,0xac9586,.64),...rooms);
  let room,parts;
  function mesh(g,material,x=0,y=0,z=0,shadow=true) {
    const obj = new THREE.Mesh(g,material);
    obj.position.set(x,y,z);
    obj.castShadow = shadow;
    obj.receiveShadow = true;
    room.add(obj);
    return obj;
  }
  function block(material,x,y,z,w,h,d) {
    const g = new THREE.BoxGeometry(w,h,d);
    const uv = g.attributes.uv;
    for (let i=0; i<24; i++) {
      const axis = Math.floor(i/8);
      uv.setXY(i,uv.getX(i)*(axis===0 ? d : w),uv.getY(i)*(axis===1 ? d : h));
    }
    return mesh(g,material,x,y,z);
  }
  function add(slots,x=0,y=0,z=0,yaw=0) {
    parts.push(kit.place(slots,transform(x,y,z,yaw)));
  }
  // Soft, short-range occlusion under large objects complements the hard
  // cast shadows. Dimensions come from the actual footprint of each fitting.
  const shadeCanvas = document.createElement('canvas');
  shadeCanvas.width = shadeCanvas.height = 1024;
  const ctx = shadeCanvas.getContext('2d');
  const gradient = ctx.createRadialGradient(512,512,0,512,512,512);
  gradient.addColorStop(0,'rgba(0,0,0,.72)');
  gradient.addColorStop(.57,'rgba(0,0,0,.44)');
  gradient.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,1024,1024);
  const shadow = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadeCanvas),
    transparent:true,depthWrite:false});
  function put(name,x,y,z,yaw=0,opts={}) {
    const p = fit[name](opts);
    validate(name,p);
    const matrix = transform(x,y,z,yaw);
    if (['clawfootTub','pedestalSink','highTankToilet','bathScreen','castIronRange','belfastSink',
      'butcherBlock','larderShelves','fireScreen','fireIrons','coalScuttle','umbrellaStand'].includes(name)) {
      const {w,d} = p.footprint;
      const under = mesh(new THREE.PlaneGeometry(w*1.57,d*1.74),shadow,0,0,0,false);
      under.rotation.set(-pi/2,yaw,0,'YXZ');
      under.position.set(x,y+.002,z);
      if (name==='pedestalSink' || name==='highTankToilet') under.position.z += d*.54;
    }
    const {mirror,...slots} = p.slots;
    if (name==='clawfootTub' && slots.water) {
      const surface = slots.water;
      const level = surface.boundingBox.max.y;
      const reflector = new Reflector(surface.clone().translate(0,-level,0).rotateX(pi/2),{
        textureWidth:640,textureHeight:384,color:0x304644,clipBias:.001,multisample:0,
      });
      reflector.position.set(x,y+level,z);
      reflector.rotation.set(-pi/2,yaw,0,'YXZ');
      room.add(reflector);
      delete slots.water;
    }
    parts.push(kit.place(slots,matrix));
    if (mirror) {
      const center = new THREE.Vector3();
      mirror.boundingBox.getCenter(center);
      const normal = new THREE.Vector3().fromBufferAttribute(mirror.attributes.normal,0);
      const angle = Math.atan2(normal.x,normal.z);
      const surface = mirror.clone().translate(...center.clone().negate().toArray()).rotateY(-angle);
      const reflector = new Reflector(surface,{textureWidth:640,textureHeight:640,
        color:0x8d9388,clipBias:.002,multisample:0});
      reflector.position.copy(center.applyMatrix4(matrix));
      reflector.rotation.y = yaw+angle;
      room.add(reflector);
    }
    const moving = (part,a) => parts.push(kit.place(part.slots,matrix.clone()
      .multiply(new THREE.Matrix4().makeRotationZ(a).setPosition(...part.pivot))));
    if (p.hourHand) {
      moving(p.hourHand,-(10+8/60)*pi/6);
      moving(p.minuteHand,-8*pi/30);
    }
    p.bells?.forEach((bell,i) => moving(bell,i===3 ? -.125 : 0));
  }
  function finish() {
    for (const [slot,g] of Object.entries(kit.mergeSlots(parts))) {
      if (!mat[slot]) throw new Error('No material for '+slot);
      const material = mat[slot].clone();
      material.vertexColors = !!g.attributes.color;
      material.envMapIntensity = {metal:.48,copper:.81,iron:.62,water:.87}[slot] ?? .11;
      mesh(g,material,0,0,0,slot!=='glass');
    }
  }

  // Cut the wall solids at the same openings used by the trim.
  function wall(a,b,normal,openings=[],wainscot=false) {
    const bath = room===rooms[0], hall = room===rooms[2];
    const surface = bath ? mat.bath : hall ? mat.hall : mat.kitchen;
    add(kit.wallTrim({a,b,normal,openings,height:H},{wainscot,chairRail:bath ? {y:1.36} : hall ? {} : false,
      pictureRail:{y:2.82},baseboard:bath ? {height:.117} : {},slot:bath ? 'paintWood' : 'trimWood'}));
    const len = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const dx = (b[0]-a[0])/len, dz = (b[1]-a[1])/len;
    function section(l,r,lo,hi) {
      if (r<=l || hi<=lo) return;
      const u = (l+r)/2;
      const slab = (material,low,high,depth,offset) => block(material,
        a[0]+dx*u+normal[0]*offset,(low+high)/2,a[1]+dz*u+normal[1]*offset,
        dx ? r-l : depth,high-low,dz ? r-l : depth);
      slab(surface,lo,hi,.3,-.15);
      if (bath && lo<1.36) slab(mat.tiles,lo,Math.min(hi,1.36),.012,.006);
    }
    let start = 0;
    for (const o of openings) {
      section(start,o.from,0,H);
      section(o.from,o.to,0,o.bottom || 0);
      section(o.from,o.to,o.top,H);
      start = o.to;
    }
    section(start,len,0,H);
  }

  function roomShell(index,w,d,openings=[],gate=false) {
    room = rooms[index];
    parts = [];
    const half = w/2, back = -d/2;
    const gap = {from:d/2-.67,to:d/2+.67,bottom:.89,top:2.68};
    wall([-half,back],[half,back],[0,1],openings,gate);
    wall([-half,-back],[half,-back],[0,-1],[],gate);
    wall([-half,back],[-half,-back],[1,0],[gap],gate);
    wall([half,back],[half,-back],[-1,0],gate ? [{from:d/2-1.45,to:d/2+1.45,top:2.65}] : [],gate);
    add(kit.sashWindow({width:1.34,height:1.79,sill:.89}).slots,-half-.15,0,0,pi/2);
    block(index===0 ? mat.bathFloor : index===1 ? mat.brick : mat.floor,0,-.075,0,w,.15,d);
    block(mat.plaster,0,H+.073,0,w+.4,.146,d+.4);
    if (index===0) {
      for (const s of [-1,1]) {
        for (const y of [1.218,1.279]) {
          block(mat.bath,0,y,s*(d/2-.014),w,.017,.005);
          if (s>0) block(mat.bath,half-.014,y,0,.005,.017,d);
          else for (const t of [-1,1]) {
            block(mat.bath,-half+.014,y,t*(d/2+.67)/2,.005,.017,d/2-.67);
          }
        }
      }
    }
    if (index===1) add(kit.ceilingBeams({x0:-half,x1:half,z0:back,z1:-back,y:H},{along:'z',spacing:1.2}));
    lights(half,index===2 ? .08 : .23);
  }

  function lights(half,z) {
    const x = half>4 ? .3 : -.34;
    const moon = new THREE.DirectionalLight(0x89bfff,12);
    moon.position.set(-half-4,4.35,1.96);
    moon.target.position.set(-half,1.76,0);
    moon.castShadow = true;
    Object.assign(moon.shadow.camera,{left:-6,right:6,top:5,bottom:-5,near:.2,far:20});
    moon.shadow.mapSize.set(2048,2048);
    moon.shadow.normalBias = .007;
    moon.shadow.bias = -.00009;
    room.add(moon,moon.target);
    const fill = new THREE.PointLight(0x99ccff,3.7,4.6);
    fill.position.set(-half+.3,1.82,0);
    const bulb = new THREE.PointLight(0xffca91,half>4 ? 17 : 11,9);
    bulb.position.set(x,2.418,z);
    bulb.castShadow = true;
    bulb.shadow.mapSize.set(768,768);
    bulb.shadow.normalBias = .008;
    bulb.shadow.camera.near = .08;
    bulb.shadow.camera.far = 10;
    // Cool light scattered back from the opposite wall.
    const bounce = new THREE.PointLight(0xaccfff,half>4 ? 4.6 : 2.7,6.5);
    bounce.position.set(half-.79,2.27,1.26);
    room.add(fill,bulb,bounce);
    add(kit.ceilingRose({radius:.34}),x,H,z);
    mesh(new THREE.CylinderGeometry(.008,.008,.66,8),mat.metal,x,2.91,z,false);
    mesh(new THREE.CylinderGeometry(.041,.075,.145,12),mat.metal,x,2.605,z,false);
    const shade = new THREE.LatheGeometry([[.047,.138],[.115,.104],[.174,.052],[.182,.018],
      [.217,-.017],[.217,-.034]].map(p=>new THREE.Vector2(...p)),32);
    mesh(shade,new THREE.MeshStandardMaterial({color:0xe8d4aa,side:THREE.DoubleSide,
      emissive:0xffb86b,emissiveIntensity:1.7}),x,2.474,z,false);
    mesh(new THREE.SphereGeometry(.07,24,16),new THREE.MeshBasicMaterial({color:0xffefc1,
      toneMapped:false}),x,2.415,z,false);
    mesh(new THREE.TorusGeometry(.217,.007,6,36),mat.metal,x,2.44,z,false).rotation.x = pi/2;
  }

  roomShell(0,5.1,4.2);
  put('clawfootTub',-1.396,0,-1.41,-.075,{water:.71,rust:true});
  put('towelRail',-1.251,1.155,-2.087);
  put('pedestalSink',.149,0,-2.087);
  put('medicineCabinet',.149,1.586,-2.062);
  put('highTankToilet',1.443,0,-2.064);
  put('bathScreen',2.004,0,-.112,-1.19);
  finish();

  roomShell(1,5.8,4.8);
  put('castIronRange',-1.374,0,-1.935);
  put('belfastSink',.596,0,-2.004);
  put('plateRack',.596,1.913,-2.397);
  put('larderShelves',2.526,0,-1.299,-pi/2);
  put('butcherBlock',.84,0,.011,.045);
  put('potRack',.919,H,.034,-.168);
  put('meatHooks',-1.946,H,.081,pi/2);
  finish();

  roomShell(2,8.8,4.3,[{from:5.22,to:6.6,top:2.45},{from:7.01,to:8.39,top:2.45}],true);
  add(kit.fireplace(),-3.045,0,-2.122);
  put('fireScreen',-3.045,.09,-1.615);
  put('fireIrons',-2.338,.09,-1.606);
  put('coalScuttle',-3.711,.09,-1.632);
  put('wallClock',-3.045,1.965,-1.807);
  put('coatHooks',-1.411,1.254,-2.148);
  put('umbrellaStand',-.401,0,-1.706);
  put('servantBells',.015,1.592,-2.148);
  for (const x of [1.51,3.3]) {
    add(kit.doorCasing({width:1.38}),x,0,-2.3);
    add(kit.panelDoor({width:1.31}),x-.655,.018,-2.302);
  }
  put('boardedDoor',1.51,0,-2.074,0,{width:1.38});
  put('chainAndPadlock',3.3,1.336,-2.01,0,{from:[-.746,0,0],to:[.746,-.09,0],sag:.218});
  for (const x of [2.554,4.046]) {
    block(mat.iron,x,x<3 ? 1.336 : 1.246,-2.052,.073,.169,.088);
  }
  add(kit.archway({width:2.9,height:2.65}),4.55,0,0,-pi/2);
  put('ironGate',4.534,0,-1.38,-pi/2+.79,{width:2.72,height:2.24});
  block(mat.stone,6.489,-.08,0,4.178,.16,3.18);
  block(mat.brick,8.616,1.65,0,.19,H,3.21);
  for (const s of [-1,1]) block(mat.brick,6.614,1.65,s*1.592,3.87,H,.14);
  block(mat.stone,6.58,H+.074,0,4.44,.15,3.36);
  const cold = new THREE.PointLight(0x96c5ff,9,6);
  cold.position.set(6.58,1.93,.881);
  room.add(cold);
  finish();

  for (const name of Object.keys(fit)) {
    if (!(name in report.triangles.byPiece)) report.problems.push('Untested builder '+name);
  }
}

const views = [
  [[.694,1.6,1.03],[-1.104,.821,-1.543],52],
  [[-.941,1.6,1.679],[1.147,1.103,-1.364],52],
  [[-1.141,1.6,.772],[-.564,1.111,-1.913],59],
  [[-.335,1.6,2.156],[1.361,.964,-1.315],60],
  [[1.517,1.6,2.186],[-.433,1.771,-.64],62],
  [[-.998,1.6,1.562],[-1.598,1.211,-1.91],52],
  [[.477,1.6,.644],[2.137,1.27,-2.038],55],
  [[1.772,1.6,1.234],[4.736,1.149,-.412],57],
];

// Capture the actual room once for the reflections on brass and glazed ware.
function environment(renderer) {
  const target = new THREE.WebGLCubeRenderTarget(128,{type:THREE.HalfFloatType});
  const probe = new THREE.CubeCamera(.08,24,target);
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  probe.position.set(0,1.55,-.65);
  const mirrors = [];
  scene.traverseVisible(obj => {
    if (obj instanceof Reflector) mirrors.push(obj);
  });
  for (const mirror of mirrors) mirror.visible = false;
  scene.environment = null;
  probe.update(renderer,scene);
  scene.environment = target.texture;
  for (const mirror of mirrors) mirror.visible = true;
}

function select(index) {
  rooms.forEach((room,i) => room.visible = i===(index<2 ? 0 : index<5 ? 1 : 2));
  const [eye,target,fov] = views[index];
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

async function main() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setSize(innerWidth,innerHeight);
  document.body.append(renderer.domElement);
  build(await materials());
  const i = Number(new URLSearchParams(location.search).get('shot'))-1;
  select(views[i] ? i : 0);
  environment(renderer);
  const render = () => renderer.render(scene,camera);
  window.addEventListener('resize',() => {
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    render();
  });
  render();
  report.ok = !report.problems.length;
  window.__fitReport = report;
}

main().catch(error => {
  report.problems.push(error.stack || String(error));
  window.__fitReport = report;
});
