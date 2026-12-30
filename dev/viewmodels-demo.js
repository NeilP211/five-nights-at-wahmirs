import * as THREE from 'three';
import * as vm from '../src/viewmodels.js';
import * as kit from '../src/world/archkit.js';

const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(74,innerWidth/innerHeight,.05,60);
camera.position.set(0,1.57,2.4);
scene.add(camera);
const report={ok:false,triangles:{byItem:{}},problems:[]};
const params=new URLSearchParams(location.search);
const shots=[
  ['pistol'],['shotgun'],['fireAxe'],['phone'],['flashlight'],
  ['pistol','pistolFire',.14],['pistol','pistolReload',.43],
  ['shotgun','shotgunReload',.32],['fireAxe','axeSwing',.3],['phone','phoneRaise',1],
];
const loops={
  pistolFire:['pistol',.42],pistolDraw:['pistol',.59],pistolReload:['pistol',1.85],
  shotgunFire:['shotgun',.7],shotgunDraw:['shotgun',.9],shotgunReload:['shotgun',2.7],
  axeDraw:['fireAxe',.86],axeSwing:['fireAxe',1.12],phoneRaise:['phone',.7],
};

function canvasMap(w,h,paint) {
  const canvas=document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  paint(canvas.getContext('2d'));
  const t=new THREE.CanvasTexture(canvas);
  t.colorSpace=THREE.SRGBColorSpace;
  return t;
}

function radar(c) {
  c.scale(1,1024/840);
  const background=c.createRadialGradient(256,396,50,256,396,490);
  background.addColorStop(0,'#20473a');
  background.addColorStop(1,'#071a17');
  c.fillStyle=background;
  c.fillRect(0,0,512,840);
  c.strokeStyle='#346253';
  c.lineWidth=2;
  for (let i=0; i<=12; i++) {
    c.beginPath();
    c.moveTo(16+i*40,160); c.lineTo(16+i*40,640);
    c.moveTo(16,160+i*40); c.lineTo(496,160+i*40);
    c.stroke();
  }
  c.strokeStyle='#70af87';
  for (const r of [58,114,171,226]) {
    c.beginPath(); c.arc(256,400,r,0,2*Math.PI); c.stroke();
  }
  c.fillStyle='#86efaa';
  c.font='bold 49px monospace';
  c.fillText('WAHMIR-LINK',28,71);
  c.font='26px monospace';
  c.fillText('FIELD TEST    /    01',29,119);
  c.strokeRect(395,39,80,35);
  for (let i=0; i<4; i++) c.fillRect(402+i*16,45,12,23);
  c.fillRect(475,49,6,14);
  c.beginPath();
  c.moveTo(256,400);
  c.arc(256,400,226,-1.1,-.5);
  c.fillStyle='rgba(133,255,166,.17)';
  c.fill();
  c.strokeStyle='#99fbb0';
  c.beginPath(); c.moveTo(256,400); c.lineTo(454,292); c.stroke();
  for (const [x,y] of [[256,400],[371,326],[152,517]]) {
    c.shadowBlur=18;
    c.shadowColor=c.fillStyle='#a6ffc4';
    c.beginPath(); c.arc(x,y,8,0,Math.PI*2); c.fill();
  }
  c.shadowBlur=0;
  c.fillText('RANGE  12 M',28,697);
  c.fillText('CH 03',390,697);
  for (let i=0; i<8; i++) {
    c.fillStyle='hsl(144,42%,'+(12+i*10)+'%)';
    c.fillRect(28+i*57,731,56,31);
  }
  c.fillStyle='#84deab';
  c.fillText('SIGNAL LOCKED',28,809);
}

async function materials() {
  const loader=new THREE.TextureLoader();
  async function texture(folder,name,repeat,suffix='diff') {
    const t=await loader.loadAsync('../textures/'+folder+'/'+name+'/'+name+'_'+suffix+'_1k.jpg');
    if (suffix==='diff') t.colorSpace=THREE.SRGBColorSpace;
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.repeat.setScalar(repeat);
    t.anisotropy=8;
    return t;
  }
  const [oak,wall,floor,patina,metalNormal,grain]=await Promise.all([
    texture('wood','dark_wood',.54),texture('wall','decrepit_wallpaper',.43),
    texture('floor','wood_floor_worn',.53),texture('metal','rusty_metal_02',3.8),
    texture('metal','rusty_metal_02',3.8,'nor_gl'),texture('wood','dark_wood',2.3),
  ]);
  const brushed=canvasMap(1024,1024,c=>{
    c.drawImage(patina.image,0,0);
    c.fillStyle='rgba(248,248,248,.68)';
    c.fillRect(0,0,1024,1024);
  });
  const checks=canvasMap(64,64,c=>{
    c.fillStyle='#f9ebd0'; c.fillRect(0,0,64,64);
    c.strokeStyle='#a58a70'; c.lineWidth=9;
    for (let i=-1; i<2; i++) for (const sign of [-1,1]) {
      c.beginPath(); c.moveTo(i*64,0); c.lineTo((i+sign)*64,64); c.stroke();
    }
  });
  for (const [map,scale] of [[brushed,3.8],[checks,275]]) {
    map.wrapS=map.wrapT=THREE.RepeatWrapping;
    map.repeat.setScalar(scale);
    map.anisotropy=8;
  }
  const standard=opts=>new THREE.MeshStandardMaterial(opts);
  const finish=(metalness,roughness,amount)=>standard({vertexColors:true,metalness,roughness,
    map:brushed,normalMap:metalNormal,normalScale:new THREE.Vector2(amount,amount)});
  // Lift the photographed grain into a neutral albedo before tinting it.
  const lumber=canvasMap(1024,1024,c=>{
    c.drawImage(grain.image,0,0);
    const pixels=c.getImageData(0,0,1024,1024);
    const data=pixels.data;
    for (let i=0; i<data.length; i+=4) {
      const value=60+1.12*data[i]+.66*data[i+1];
      data[i]=data[i+1]=data[i+2]=value;
    }
    c.putImageData(pixels,0,0);
  });
  lumber.wrapS=lumber.wrapT=THREE.RepeatWrapping;
  lumber.repeat.setScalar(2.6);
  const woodwork=color=>standard({color,map:oak,roughness:.68});
  return {
    gunMetal:finish(.36,.41,.28),wornMetal:finish(.62,.31,.18),
    rubber:finish(.08,.54,.13),blade:finish(.71,.27,.19),
    grip:standard({vertexColors:true,map:checks,bumpMap:checks,bumpScale:.0005,roughness:.67}),
    wood:standard({vertexColors:true,map:lumber,roughness:.56}),
    glassDark:standard({vertexColors:true,roughness:.18,transparent:true,opacity:.49,depthWrite:false}),
    screen:new THREE.MeshBasicMaterial({map:canvasMap(512,1024,radar),toneMapped:false}),
    emissive:new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false}),
    trimWood:woodwork(0xe2ba95),doorWood:woodwork(0xf4cba5),paintWood:woodwork(0xbfa287),
    plaster:standard({map:wall,color:0x828680}),floor:standard({map:floor,color:0x938479}),
    books:standard({vertexColors:true}),metal:standard({color:0xbc854c,metalness:.62,roughness:.44}),
    shade:standard({color:0xffdeb5,emissive:0xffac54,emissiveIntensity:2,side:THREE.DoubleSide}),
  };
}

function mesh(parent,geometry,material,x=0,y=0,z=0,shadow=false) {
  const obj=new THREE.Mesh(geometry,material);
  obj.position.set(x,y,z);
  obj.castShadow=obj.receiveShadow=shadow;
  parent.add(obj);
  return obj;
}

function room(mat) {
  const z=-1.45, door=-.62, h=3.4;
  const block=(material,x,y,z,w,h,d)=>{
    const g=new THREE.BoxGeometry(w,h,d);
    const uv=g.attributes.uv;
    for (let i=0; i<uv.count; i++) {
      uv.setXY(i,uv.getX(i)*(i<8?d:w),uv.getY(i)*(i>=8&&i<16?d:h));
    }
    mesh(scene,g,material,x,y,z,true);
  };
  block(mat.plaster,0,h/2,z-.11,7,h,.2);
  block(mat.floor,0,-.08,2,7,.16,7);
  block(mat.trimWood,0,h+.08,2,7,.16,7);
  const parts=[];
  function add(slots,x=0,y=0,z=0,yaw=0) {
    parts.push(kit.place(slots,new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z)));
  }
  const trim=run=>kit.wallTrim({...run,height:h},{wainscot:{panelWidth:.63}});
  add(trim({a:[-3.5,z],b:[3.5,z],normal:[0,1],openings:[{from:door+2.79,to:door+4.21,top:2.45}]}));
  add(kit.doorCasing(),door,0,z+.01);
  add(kit.panelDoor({height:2.45}),door-.71,0,z+.056);
  add(kit.bookcase({width:1.94,height:2.55,seed:8}),-2.42,0,z+.035);
  add(kit.bookcase({width:1.89,height:2.56,seed:30}),2.42,0,z+.035);
  for (const s of [-1,1]) {
    block(mat.plaster,s*3.6,h/2,2,.2,h,7);
    add(trim({a:[s*3.5,z],b:[s*3.5,5.5],normal:[-s,0]}));
    add(kit.bookcase({width:2.32,seed:7+s}),s*3.45,0,.4,-s*Math.PI/2);
  }
  for (const [slot,g] of Object.entries(kit.mergeSlots(parts))) mesh(scene,g,mat[slot],0,0,0,true);
  const lampX=.77;
  mesh(scene,new THREE.CylinderGeometry(.019,.019,.36,12),mat.metal,lampX,1.85,z+.2).rotation.x=Math.PI/2;
  mesh(scene,new THREE.CylinderGeometry(.036,.07,.21,16),mat.metal,lampX,1.92,z+.38);
  mesh(scene,new THREE.LatheGeometry([[.076,-.13],[.126,-.06],[.143,.015],[.126,.087],
    [.085,.14],[.091,.163]].map(p=>new THREE.Vector2(...p)),32),mat.shade,lampX,2.12,z+.38);

  scene.add(new THREE.HemisphereLight(0xb5c6ed,0x826555,1.03));
  function light(color,power,range,x,y,z) {
    const bulb=new THREE.PointLight(color,power,range);
    bulb.position.set(x,y,z);
    scene.add(bulb);
    return bulb;
  }
  const lamp=light(0xffb169,6,5,lampX,2.12,z+.38);
  lamp.castShadow=true;
  lamp.shadow.mapSize.set(1024,1024);
  lamp.shadow.normalBias=.006;
  lamp.shadow.camera.near=.08;
  light(0x82b2ed,8.5,6,-1.74,2.2,1.1);
  light(0xffd0a0,2.08,1.85,.73,2.12,2.28);
  light(0xacd5ff,2.6,2,-.49,1.96,1.87);
  light(0xffe2c4,1.38,1.65,-.07,1.72,2.82);
}

const models={};
function build(mat) {
  room(mat);
  for (const name of new Set(shots.map(s=>s[0]))) {
    const model=vm[name](), root=new THREE.Group(), parts={};
    camera.add(root);
    let triangles=0;
    function attach(parent,slots,pivot=[0,0,0]) {
      for (const [slot,g] of Object.entries(slots)) {
        const fail=why=>report.problems.push(name+'/'+slot+' '+why);
        const {position,normal,uv}=g.attributes;
        if (!position || !normal || !uv || position.itemSize!==3 || normal.itemSize!==3 || uv.itemSize!==2) {
          fail('invalid attributes');
          continue;
        }
        for (const attr of Object.values(g.attributes)) {
          if (attr.count!==position.count || !attr.array.every(Number.isFinite)) fail('invalid vertex');
        }
        if (g.index?.array.some(i=>i>=position.count)) fail('invalid index');
        const n=new THREE.Vector3();
        for (let i=0; i<normal.count; i++) {
          if (Math.abs(n.fromBufferAttribute(normal,i).length()-1)>.01) {
            fail('invalid normal');
            break;
          }
        }
        triangles+=(g.index?.count??position.count)/3;
        mesh(parent,g,mat[slot],...pivot.map(v=>-v));
      }
    }
    attach(root,model.slots);
    for (const [key,part] of Object.entries(model.parts)) {
      const joint=new THREE.Group();
      root.add(joint);
      attach(joint,part.slots,part.pivot);
      parts[key]={joint,pivot:part.pivot,axis:new THREE.Vector3(...part.axis)};
    }
    // Children of the hinge use the original model space as their bind pose.
    if (parts.barrels) {
      const mount=new THREE.Group();
      mount.position.fromArray(parts.barrels.pivot).negate();
      parts.barrels.joint.add(mount);
      mount.add(parts.shellLeft.joint,parts.shellRight.joint);
    }
    report.triangles.byItem[name]=triangles;
    if (triangles>3500 || !Number.isInteger(triangles)) report.problems.push(name+' triangle budget');
    models[name]={root,parts};
  }
  checkViews(mat.screen);
}

// Check the reference framing independently of the demo window size.
function checkViews(screen) {
  const projection=new THREE.PerspectiveCamera(74,16/9,camera.near,camera.far).projectionMatrix;
  const local=new THREE.Matrix4(), v=new THREE.Vector3();
  for (const shot of shots) {
    const [name,animation]=shot;
    show(shot);
    camera.updateMatrixWorld();
    const bounds=new THREE.Box3();
    let nearest=Infinity;
    models[name].root.traverse(obj=>{
      if (!obj.isMesh) return;
      local.multiplyMatrices(camera.matrixWorldInverse,obj.matrixWorld);
      const p=obj.geometry.attributes.position;
      for (let i=0; i<p.count; i++) {
        v.fromBufferAttribute(p,i).applyMatrix4(local);
        nearest=Math.min(nearest,-v.z);
        v.applyMatrix4(projection);
        bounds.expandByPoint(v);
        if (animation==='phoneRaise' && obj.material===screen && Math.max(Math.abs(v.x),Math.abs(v.y))>=1) {
          report.problems.push('Raised display is cropped');
        }
      }
    });
    if (!(nearest>camera.near)) report.problems.push((animation||name)+' clips the near plane');
    if (!animation && bounds.min.x<=0 && bounds.max.x>=0 && bounds.min.y<=0 && bounds.max.y>=0) {
      report.problems.push(name+' covers the center');
    }
  }
}

function show([name,animation,t],moving=false) {
  const {root,parts}=models[name];
  for (const model of Object.values(models)) model.root.visible=model.root===root;
  const rest=vm.restPose(name);
  const delta=animation?vm[animation](t,moving):null;
  root.position.fromArray(rest.position);
  root.rotation.set(...rest.rotation.map((v,i)=>v+(delta?.rotation[i]??0)));
  if (delta) root.position.add(new THREE.Vector3(...delta.position));
  for (const [key,{joint,pivot,axis}] of Object.entries(parts)) {
    const change=delta?.parts[key];
    joint.position.fromArray(pivot);
    if (change?.offset) joint.position.add(new THREE.Vector3(...change.offset));
    joint.setRotationFromAxisAngle(axis,change?.angle??0);
  }
}

async function main() {
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.1;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  build(await materials());
  const shot=shots[Number(params.get('shot')||1)-1];
  const play=params.get('play');
  if (!shot || (play && play!=='idleSway' && !Object.hasOwn(loops,play))) throw Error('Unknown shot or animation');
  const start=performance.now();
  function frame() {
    const seconds=(performance.now()-start)/1000;
    if (play==='idleSway') show([shot[0],play,seconds],params.get('moving')==='1');
    else if (play) {
      const [name,duration]=loops[play];
      const t=seconds/duration%(play==='phoneRaise'?3:1.38);
      show([name,play,Math.min(t,1,3-t)]);
    } else show(shot);
    renderer.render(scene,camera);
    renderer.shadowMap.autoUpdate=false;
    if (play) requestAnimationFrame(frame);
  }
  function resize() {
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    if (!play) frame();
  }
  window.addEventListener('resize',resize);
  resize();
  if (play) frame();
  report.ok=!report.problems.length;
  window.__vmReport=report;
}

main().catch(error=>{
  report.problems.push(error.message);
  window.__vmReport=report;
  console.error(error);
});
