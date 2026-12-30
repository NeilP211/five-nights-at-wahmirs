import * as THREE from 'three';
import { mergeSlots, place, sashWindow, wallTrim } from '../src/world/archkit.js';
import { createExterior, rainGlassMaterial } from '../src/world/exterior.js';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60,innerWidth/innerHeight,.04,60);
const report = {ok:false,triangles:0,drawCalls:0,problems:[]};
const H = 3.3;
const windows = [
  {x:8,z:-37,facing:[0,-1]},
  {x:12,z:-37,facing:[0,-1]},
  {x:14,z:-33.4,facing:[1,0]},
].map(w => ({...w,width:1.44,height:2.04,sill:.69}));
const exterior = createExterior({windows,wallHeight:H,seed:19});

async function materials() {
  const loader = new THREE.TextureLoader();
  async function finish(folder,name,scale) {
    const [map,normalMap,roughnessMap] = await Promise.all(['diff','nor_gl','arm'].map(async suffix => {
      const t = await loader.loadAsync('../textures/'+folder+'/'+name+'/'+name+'_'+suffix+'_1k.jpg');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(scale);
      t.anisotropy = 8;
      return t;
    }));
    map.colorSpace = THREE.SRGBColorSpace;
    return {map,normalMap,roughnessMap};
  }
  const [wood,wall,floor] = await Promise.all([
    finish('wood','dark_wood',.72),finish('wall','painted_plaster_wall',.49),
    finish('floor','wood_floor_worn',.55),
  ]);
  const pbr = (maps,color,roughness=.82,metalness=0) => new THREE.MeshStandardMaterial({
    ...maps,color,roughness,metalness,normalScale:new THREE.Vector2(.7,.7),
  });
  const fabric = pbr(wall,0x682c29);
  fabric.side = THREE.DoubleSide;
  return {
    wall:pbr(wall,0x848575), plaster:pbr(wall,0xccbfa8), floor:pbr(floor,0xa5957d,.61),
    trimWood:pbr(wood,0xcebca8,.67), paintWood:pbr(wall,0xb7a38b,.73),
    stone:pbr(wall,0x998776), metal:pbr({},0x765327,.68,.62), fabric,
    glass:rainGlassMaterial({exterior}),
  };
}

function validate() {
  for (const obj of exterior.group.children) {
    const g = obj.geometry;
    const fail = s => report.problems.push(obj.name+' '+s);
    const {position,normal,uv} = g.attributes;
    if (position?.itemSize!==3 || normal?.itemSize!==3 || uv?.itemSize!==2 ||
        g.index.array.some(i => i>=position.count)) fail('invalid geometry');
    for (const [key,a] of Object.entries(g.attributes)) {
      if (!a.array.every(Number.isFinite) ||
          a.count !== (a.isInstancedBufferAttribute ? g.instanceCount : position.count)) fail('invalid '+key);
    }
    if (obj.castShadow || obj.receiveShadow || obj.material.fog) fail('affected by interior lighting or fog');
    report.triangles += g.index.count/3*(g.instanceCount ?? 1);
    report.drawCalls++;
  }
  if (report.triangles>25000 || report.drawCalls>12) report.problems.push('Exterior over budget');
}

function build(mat) {
  validate();
  scene.add(exterior.group);
  scene.fog = new THREE.FogExp2(0x080b11,.085);
  const room = [];
  const add = (slots,x=0,y=0,z=0,yaw=0) =>
    room.push(place(slots,new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z)));
  function block(slot,x,y,z,w,h,d) {
    const g = new THREE.BoxGeometry(w,h,d);
    const uv = g.attributes.uv;
    for (let i=0; i<uv.count; i++) {
      const axis = Math.floor(i/8);
      uv.setXY(i,uv.getX(i)*(axis===0 ? d : w)+x+z,uv.getY(i)*(axis===1 ? d : h)+y-h/2);
    }
    add({[slot]:g},x,y,z);
  }
  function wall(a,b,normal,sashes=[]) {
    const dx = normal[1], dz = -normal[0], length = Math.hypot(b[0]-a[0],b[1]-a[1]);
    const openings = sashes.map(w => {
      const u = dx*(w.x-a[0])+dz*(w.z-a[1]);
      return {from:u-w.width/2,to:u+w.width/2,bottom:w.sill,top:w.sill+w.height};
    });
    add(wallTrim({a,b,normal,openings,height:H},{
      chairRail:{y:.91},wainscot:{},pictureRail:{y:2.99},
    }));
    function section(l,r,low,high) {
      const u = (l+r)/2;
      block('wall',a[0]+dx*u-.15*normal[0],(low+high)/2,a[1]+dz*u-.15*normal[1],
        dx ? r-l : .3,high-low,dz ? r-l : .3);
    }
    let start = 0;
    for (const gap of openings) {
      section(start,gap.from,0,H);
      section(gap.from,gap.to,0,gap.bottom);
      section(gap.from,gap.to,gap.top,H);
      start = gap.to;
    }
    section(start,length,0,H);
  }
  const nw = [6.15,-36.85], ne = [13.85,-36.85], sw = [6.15,-30.15], se = [13.85,-30.15];
  wall(nw,ne,[0,1],windows.slice(0,2));
  wall(ne,se,[-1,0],windows.slice(2));
  wall(se,sw,[0,-1]);
  wall(sw,nw,[1,0]);
  for (const x of [6,14]) for (const z of [-37,-30]) block('wall',x,H/2,z,.3,H,.3);
  block('floor',10,-.09,-33.5,8.3,.18,7.3);
  block('plaster',10,H+.08,-33.5,8.3,.16,7.3);
  for (const [i,w] of windows.entries()) {
    const curtains = i===1 ? 'torn' : 'open';
    const sash = sashWindow({...w,curtains,seed:i+12});
    add(sash.slots,w.x,0,w.z,Math.atan2(-w.facing[0],-w.facing[1]));
  }
  for (const [slot,g] of Object.entries(mergeSlots(room))) scene.add(new THREE.Mesh(g,mat[slot]));

  // A tarnished brass sconce and a single low flame between the windows.
  function fitting(g,x,y,z,material=mat.metal) {
    const m = new THREE.Mesh(g,material);
    m.position.set(x,y,z);
    scene.add(m);
  }
  fitting(new THREE.SphereGeometry(.15,16,12).scale(.65,1.4,.26),10,1.76,-36.84);
  fitting(new THREE.CylinderGeometry(.019,.021,.32,10).rotateX(Math.PI/2),10,1.7,-36.68);
  const plate = new THREE.TorusGeometry(.135,.009,6,28).scale(.65,1.4,1);
  fitting(plate,10,1.76,-36.816);
  for (const y of [1.62,1.89]) {
    fitting(new THREE.SphereGeometry(.016,8,6),10,y,-36.81);
  }
  const cup = [[.014,-.13],[.038,-.096],[.023,-.067],[.039,-.053],
    [.033,-.03],[.086,.016],[.097,.028],[.091,.042],[.032,.045]];
  fitting(new THREE.LatheGeometry(cup.map(p => new THREE.Vector2(...p)),16),10,1.75,-36.52);
  fitting(new THREE.CylinderGeometry(.024,.026,.15,12),10,1.87,-36.52,mat.plaster);
  fitting(new THREE.SphereGeometry(.017,12,8).scale(.8,2.5,.8),10,1.988,-36.52,
    new THREE.MeshBasicMaterial({color:0xffe1a0,toneMapped:false}));
  const rim = new THREE.TorusGeometry(.093,.008,6,24).rotateX(Math.PI/2);
  fitting(rim,10,1.795,-36.52);
  const glow = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 p = modelViewMatrix*vec4(0.,0.,0.,1.);
        gl_Position = projectionMatrix*(p+vec4(position.xy,.003,0.));
      }`,
    fragmentShader:`
      varying vec2 vUv;
      void main() {
        float d = length(vUv-.5);
        gl_FragColor = vec4(1.,.52,.18,.39*exp(-12.*d)+.54*exp(-54.*d));
      }`,
  });
  fitting(new THREE.PlaneGeometry(1.24,1.24),10,1.988,-36.52,glow);
  const lamp = new THREE.PointLight(0xffad65,1.27,7);
  lamp.position.set(10,2,-36.48);
  scene.add(lamp,new THREE.HemisphereLight(0x9baecc,0x665448,.24));
  for (const {x,z,facing:[nx,nz]} of windows) {
    const spill = new THREE.PointLight(0x8bbdff,.82,3.6);
    spill.position.set(x-nx*.6,1.81,z-nz*.6);
    scene.add(spill);
  }
}

const views = [
  [[7.94,1.58,-34.55],[8.52,1.62,-37],54],
  [[12.07,1.55,-35.54],[11.95,1.8,-37],61],
  [[12.5,1.49,-33.42],[14,1.84,-33.39],59],
];

function frame(shot) {
  const [eye,target,fov] = views[(shot-1)%3];
  camera.position.set(...eye);
  camera.lookAt(...target);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  exterior.flash(shot>3 ? 1 : 0);
  exterior.update(.04,9.8,camera);
}

async function main() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  build(await materials());
  const orbit = params.has('orbit');
  const shot = Number(params.get('shot'));
  const fixed = !orbit && Number.isInteger(shot) && shot>=1 && shot<=6;
  frame(fixed ? shot : 1);
  function render() {
    renderer.render(scene,camera);
    if (!report.problems.length && renderer.info.programs.some(p => p.diagnostics?.runnable===false)) {
      report.problems.push('Shader failed to compile');
    }
    report.ok = !report.problems.length;
    window.__extReport = report;
  }
  function resize() {
    renderer.setSize(innerWidth,innerHeight);
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    render();
  }
  addEventListener('resize',resize);
  resize();
  if (fixed) return;

  const clock = new THREE.Clock();
  let next = 4;
  function animate() {
    const dt = clock.getDelta(), t = clock.elapsedTime;
    if (orbit) {
      camera.position.set(10+Math.sin(t*.14)*11,3.6+Math.sin(t*.32)*2,-33.5-Math.cos(t*.14)*11);
      camera.lookAt(10,1.8,-33.5);
    }
    if (t>next) {
      exterior.flash(1);
      next += 8;
    }
    exterior.update(dt,9.8+t,camera);
    render();
    requestAnimationFrame(animate);
  }
  animate();
}

main().catch(error => {
  report.problems.push(error.message);
  window.__extReport = report;
  console.error(error);
});
