import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import * as arch from '../src/world/archkit.js';
import * as soft from '../src/world/softkit.js';
import * as print from '../src/world/patterns.js';

const pi=Math.PI;
const report={ok:false,triangles:{total:0,byPiece:{}},problems:[]};
const views=[
  [[.3,1.54,2.61],[0,1.16,-1.52],56],
  [[-.73,1.91,.51],[-.61,1.91,-2.98],48],
  [[1.24,1.16,-.265],[.926,.787,-.811],43],
  [[-2.81,1.46,.64],[.51,.85,-1.36],54],
  [[1.12,1.58,2.59],[-.24,1.19,-1.49],56],
  [[.66,1.78,.19],[2.04,1.04,-2.31],49],
  [[1.84,1.58,2.48],[-.35,1.1,-1.76],61],
  [[-1.1,1.22,-.17],[.97,.52,-2.58],49],
];

function sheet() {
  const rows=[
    ...['red','green','blue','ochre','nursery'].map(preset=>[preset,print.damaskWallpaper,{preset}]),
    ['Pinstripe',print.stripedWallpaper],['Sprigs',print.floralWallpaper],
    ['Encaustic',print.encausticTile],['Glazed tile',print.subwayTile],
    ...['red','green','blue'].map(palette=>['Persian / '+palette,print.persianRug,{palette}]),
    ['Runner',print.runnerRug],
    ...['man','woman','child','group5'].map(figure=>[figure,print.portrait,{figure}]),
    ['Defaced',print.portrait,{figure:'woman',scratchedEyes:true}],
    ...['water','mould','handprints','claw','drag','footprints'].map(kind=>[kind,print.stainDecal,{kind}]),
    ['Corner',print.cobwebTexture],['Sheet',print.cobwebTexture,{kind:'sheet'}],
    ['Newspaper',print.newspaperPage],['Letter',print.handwrittenNote],
  ];
  const canvas=document.createElement('canvas');
  canvas.width=7*324;
  canvas.height=4*366;
  canvas.id='patterns';
  const c=canvas.getContext('2d');
  c.fillStyle='#191714';
  c.fillRect(0,0,canvas.width,canvas.height);
  c.font='19px Georgia, serif';
  rows.forEach(([label,generate,opts],i)=>{
    const maps=generate({seed:13+i,size:384,decay:.5,...opts});
    for (const t of Object.values(maps)) {
      if (!t.isCanvasTexture || t.wrapS!==THREE.RepeatWrapping || t.wrapT!==THREE.RepeatWrapping)
        report.problems.push(label+' invalid texture');
    }
    const image=maps.map.image;
    const x=i%7*324+12, y=Math.floor(i/7)*366+12, w=300*image.width/image.height;
    c.fillStyle=i>=18 && i<24 ? '#a39984' : '#312e29';
    c.fillRect(x,y,300,300);
    c.drawImage(image,x+(300-w)/2,y,w,300);
    c.fillStyle='#d9c7a6';
    c.fillText(label.toUpperCase(),x+2,y+330);
  });
  return canvas;
}

const pbr=(color,opts={})=>new THREE.MeshStandardMaterial({color,roughness:.87,...opts});
function printed(maps,repeat=1,opts={}) {
  for (const t of Object.values(maps)) t.repeat.setScalar(repeat);
  return pbr(0xffffff,{...maps,...opts});
}

async function materials() {
  const loader=new THREE.TextureLoader();
  async function scan(category,name,repeat) {
    const [map,normalMap,roughnessMap]=await Promise.all(['diff','nor_gl','arm'].map(async key=>{
      const t=await loader.loadAsync('../textures/'+category+'/'+name+'/'+name+'_'+key+'_1k.jpg');
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      t.repeat.setScalar(repeat);
      t.anisotropy=8;
      return t;
    }));
    map.colorSpace=THREE.SRGBColorSpace;
    return {map,normalMap,roughnessMap};
  }
  const [wood,plaster,floor]=await Promise.all([scan('wood','dark_wood',.72),
    scan('wall','painted_plaster_wall',.56),scan('floor','wood_floor_worn',.49)]);
  const cloth=pbr(0xddd3bd,{...plaster,side:THREE.DoubleSide,normalScale:new THREE.Vector2(.23,.23)});
  // Grazing light on the lip and shoulders of the old glass.
  const jar=new THREE.MeshPhongMaterial({color:0x98b0a8,transparent:true,
    opacity:.1,shininess:83,specular:0xffffff,depthWrite:false,side:THREE.DoubleSide});
  jar.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
      diffuseColor.a += 0.49 * edge;
      outgoingLight += edge * vec3(0.16, 0.19, 0.2);
      #include <opaque_fragment>`);
  };
  const velvet=pbr(0x612b25,{...plaster,side:THREE.DoubleSide});
  return {
    trimWood:pbr(0xd2b8a2,{...wood,roughness:.67}), doorWood:pbr(0xf2c9a6,wood),
    paintWood:pbr(0x726659,{normalMap:wood.normalMap}),
    plaster:pbr(0xe7dec9,plaster), stone:pbr(0x817260,plaster), brick:pbr(0x714235,plaster),
    floor:pbr(0xcdc5c3,{...floor,roughness:.79}), fabric:cloth, velvet,
    metal:pbr(0xb38144,{roughness:.4,metalness:.49,normalMap:wood.normalMap,normalScale:new THREE.Vector2(.23,.23)}),
    lid:pbr(0x79716a,{roughness:.35,metalness:.61}),
    glass:pbr(0x978f80,{side:THREE.DoubleSide}),
    window:pbr(0x394759,{emissive:0x92bae5,emissiveIntensity:1.57,emissiveMap:plaster.map,side:THREE.DoubleSide}),
    jar,
    gummy:new THREE.MeshPhongMaterial({shininess:28,specular:0x755f56,vertexColors:true}),
    paper:pbr(0xfff9e8,{side:THREE.DoubleSide}), books:pbr(0xffffff,{vertexColors:true}),
    web:new THREE.MeshBasicMaterial({map:print.cobwebTexture({size:512}).map,side:THREE.DoubleSide,
      transparent:true,opacity:.58,depthWrite:false}),
    strand:pbr(0xe3ddd0,{transparent:true,opacity:.36,side:THREE.DoubleSide,depthWrite:false}),
  };
}

function check(name,g) {
  const fail=issue=>report.problems.push(name+' '+issue);
  const {position,normal,uv}=g.attributes;
  if (!position || !normal || !uv) return fail('missing attributes');
  for (const [attr,a] of Object.entries(g.attributes)) {
    if (a.count!==position.count || !a.array.every(Number.isFinite)) fail('bad '+attr);
  }
  const v=new THREE.Vector3();
  for (let i=0;i<position.count;i++) if (Math.abs(v.fromBufferAttribute(normal,i).length()-1)>.01) {
    fail('invalid normal');
    break;
  }
  if (g.index?.array.some(i=>i>=position.count)) fail('bad index');
  const n=(g.index?.count ?? position.count)/3;
  report.triangles.byPiece[name]=(report.triangles.byPiece[name] || 0)+n;
  report.triangles.total+=n;
}

function build(mat,room) {
  const scene=new THREE.Scene();
  const tiled=room===2, bed=room===1;
  const wall=printed(print.damaskWallpaper({preset:['red','blue','green'][room],decay:.5,seed:17+room}),.81);
  const dado=tiled && printed(print.subwayTile({decay:.35,seed:19}),1.14,{roughness:.86});
  const carpet=printed(tiled ? print.runnerRug({palette:'green'}) :
    print.persianRug({palette:bed ? 'blue' : 'red',size:768,seed:18,decay:.76}),1,
    {side:THREE.DoubleSide,alphaTest:.4});
  const news=printed(print.newspaperPage({seed:9}),1,{side:THREE.DoubleSide});
  const note=printed(print.handwrittenNote({seed:3}),1,{side:THREE.DoubleSide});
  for (const m of [news,note]) for (const key of ['map','normalMap','roughnessMap']) {
    m[key].repeat.set(1/.22,1/.29);
  }
  const touched=new Map();
  function mesh(name,g,m,x=0,y=0,z=0,yaw=0,casts=true) {
    check(name,g);
    if (g.attributes.color && !m.vertexColors) {
      if (!touched.has(m)) {
        const tint=m.clone();
        tint.vertexColors=true;
        touched.set(m,tint);
      }
      m=touched.get(m);
    }
    const obj=new THREE.Mesh(g,m);
    obj.position.set(x,y,z);
    obj.rotation.y=yaw;
    obj.castShadow=casts && !m.transparent;
    obj.receiveShadow=true;
    scene.add(obj);
    return obj;
  }
  function add(name,slots,x=0,y=0,z=0,yaw=0,overrides={}) {
    for (const [key,g] of Object.entries(slots)) {
      if (key==='mirror') {
        check(name,g);
        const mirror=new Reflector(g,{textureWidth:512,textureHeight:768,
          color:0x777974,clipBias:.002,multisample:0});
        mirror.position.set(x,y,z);
        mirror.rotation.y=yaw;
        scene.add(mirror);
      } else mesh(name,g,overrides[key] ?? mat[key],x,y,z,yaw,key!=='glass');
    }
  }
  function box(m,x,y,z,w,h,d) {
    const g=new THREE.BoxGeometry(w,h,d);
    const uv=g.attributes.uv;
    for (let i=0;i<uv.count;i++) {
      const axis=Math.floor(i/8);
      uv.setXY(i,uv.getX(i)*(axis===0?d:w),uv.getY(i)*(axis===1?d:h));
    }
    return mesh('room',g,m,x,y,z);
  }
  function decal(kind,x,y,z,w,h,pitch=0,opacity=.91) {
    const m=new THREE.MeshBasicMaterial({map:print.stainDecal({kind,seed:28}).map,
      transparent:true,depthWrite:false,opacity});
    const obj=mesh(kind,new THREE.PlaneGeometry(w,h),m,x,y,z);
    obj.rotation.x=pitch;
  }
  // Soft contact shadows beneath the pooled hems and scattered objects.
  const shadow=document.createElement('canvas');
  shadow.width=shadow.height=128;
  const ctx=shadow.getContext('2d');
  const fade=ctx.createRadialGradient(64,64,0,64,64,64);
  fade.addColorStop(0,'#000'); fade.addColorStop(.64,'#000a'); fade.addColorStop(1,'#0000');
  ctx.fillStyle=fade;
  ctx.fillRect(0,0,128,128);
  const softShade=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadow),
    transparent:true,depthWrite:false,opacity:.79});
  function contact(x,y,z,w,d,yaw=0) {
    const obj=mesh('contact',new THREE.PlaneGeometry(w,d),softShade,x,y,z,yaw,false);
    obj.rotation.order='YXZ';
    obj.rotation.x=-pi/2;
    obj.renderOrder=-1;
  }
  const H=3.3;
  box(tiled ? printed(print.encausticTile({seed:43}),.78) : mat.floor,0,-.07,0,6.8,.14,6);
  box(mat.plaster,0,H+.07,0,7.3,.14,6.5);
  for (const [a,b,normal] of [
    [[-3.4,-3],[3.4,-3],[0,1]],[[3.4,-3],[3.4,3],[-1,0]],
    [[3.4,3],[-3.4,3],[0,-1]],[[-3.4,3],[-3.4,-3],[1,0]],
  ]) {
    const [nx,nz]=normal;
    const west=nx===1;
    const openings=west ? [{from:2.44,to:3.84,bottom:.87,top:2.65}] : [];
    const rail=tiled ? 1.48 : .9;
    add('wallTrim',arch.wallTrim({a,b,normal,height:H,openings},
      {wainscot:tiled ? false : {},chairRail:{y:rail},pictureRail:{y:2.82},baseboard:{height:tiled ? .1 : .21}}));
    function section(l,r,lo,hi,m,offset) {
      if (hi<=lo) return;
      const u=(l+r)*.5;
      const obj=box(m,a[0]+nz*u-nx*offset,(lo+hi)/2,a[1]-nx*u-nz*offset,
        nz ? r-l : .2,hi-lo,nx ? r-l : .2);
      const uv=obj.geometry.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)+l,uv.getY(i)+lo);
    }
    function panel(l,r,lo,hi) {
      section(l,r,lo,hi,wall,.1);
      if (tiled) section(l,r,lo,Math.min(rail,hi),dado,.087);
    }
    if (west) {
      panel(0,2.44,0,H);
      panel(2.44,3.84,0,.87);
      panel(2.44,3.84,2.65,H);
      panel(3.84,6,0,H);
    } else panel(0,nz ? 6.8 : 6,0,H);
  }
  add('sash',arch.sashWindow({width:1.4,sill:.87,height:1.78,wallThickness:.2,
    boarded:tiled,curtains:tiled ? null : 'torn'}).slots,-3.5,0,-.14,pi/2,{glass:mat.window,fabric:mat.velvet});
  add('rose',arch.ceilingRose(),0,H,0);
  add('shelves',arch.bookcase({seed:32}),-1.92,0,2.99,pi);
  for (const s of [-1,1]) {
    add('web',soft.cobweb({size:1.05}),s*3.33,3.18,-2.95,s<0 ? -.56 : -2.58);
    add('strands',soft.cobwebStrands([s*3.26,3.13,-1.78],[s*2.25,2.71,-2.97]),
      0,0,0,0,{web:mat.strand});
  }
  decal('water',-1.7,3.294,-1.94,2.1,1.65,pi/2);
  decal('mould',2.95,2.47,-2.983,1.31,1.8,0,.62);
  function table(x,z) {
    box(mat.trimWood,x,.724,z,1.08,.072,.69);
    box(mat.trimWood,x,.646,z,1,.1,.61);
    for (const u of [-.43,.43]) for (const v of [-.238,.238]) {
      box(mat.trimWood,x+u,.31,z+v,.059,.62,.059);
      for (const y of [.08,.52]) box(mat.trimWood,x+u,y,z+v,.079,.07,.079);
    }
  }
  if (room===0) {
    add('rug',soft.rug({width:2.46,length:3.61,rumple:.62}),-.43,0,.46,-pi/2,{rug:carpet});
    const family=['woman','child','man','woman','child'];
    family.forEach((figure,i)=>{
      const style=['gilt','dark','gilt','oval','dark'][i];
      const size=[.78,.65,.94,.78,.64][i];
      const painting=printed(print.portrait({seed:[9,10,11,18,21][i],figure,scratchedEyes:i!==2,
        tilt:i===2 ? -.06 : .04}),1,{roughness:1,metalness:.035});
      painting.roughnessMap=null;
      add('portrait',soft.pictureFrame({width:size,height:size*1.29,style,
        askew:[.035,-.12,0,.04,-.052][i]}),[-2.39,-1.53,-.58,.42,1.27][i],
        i%2 ? 1.8 : 1.94,-2.977,0,{canvas:painting});
    });
    add('mirror',soft.mirror({cracked:true}),2.48,.55,-2.94);
    add('sofa',soft.dustSheet({width:2.03,depth:.81,height:.81,seed:37}),-1.15,0,-2.13,.09);
    add('chair',soft.dustSheetOver([[-.31,1.17,-.32],[.31,1.17,-.32],
      [-.31,.57,.32],[.31,.57,.32],[0,.54,.34]],{seed:14}),2.19,0,-.75,-.71);
    contact(-1.15,.002,-2.13,3.32,1.88,.09);
    contact(2.19,.002,-.75,1.61,1.65,-.71);
    table(.8,-.88);
    contact(.852,.761,-.82,.416,.22);
    contact(.665,.761,-.706,.217,.206);
    contact(.499,.761,-1.032,.41,.29);
    add('jar',soft.gummyJar({spilled:true,seed:74}),.87,.761,-.82,0,{glass:mat.jar,metal:mat.lid});
    add('books',soft.bookPile({count:1}),.489,.761,-1.032,.18);
    add('books',soft.bookPile({count:1,seed:74}),.478,.805,-1.029,-.126);
    add('candle',soft.candleStub(),.38,.76,-.625);
    add('matchbox',soft.matchbox(),.504,.76,-.683,.44);
    add('fireplace',arch.fireplace(),3.4,0,1.06,-pi/2);
  } else if (bed) {
    add('rug',soft.rug({width:1.72,length:2.6,rumple:.84}),1.08,0,.37,0,{rug:carpet});
    const x=-.97,z=-1.43;
    contact(x,.002,z,3,3.55);
    box(mat.trimWood,x,.355,z,1.84,.28,2.14);
    box(mat.fabric,x,.568,z,1.78,.22,2.08);
    box(mat.trimWood,x,.73,z-1.05,1.8,1.04,.084);
    for (const a of [-.9,.9]) for (const b of [-1.05,1.05]) {
      box(mat.trimWood,x+a,1.14,z+b,.066,2.28,.066);
      mesh('post',new THREE.SphereGeometry(.062,10,8),mat.metal,x+a,2.31,z+b);
    }
    for (const s of [-1,1]) box(mat.fabric,x+.411*s,.738,z-.673,.72,.123,.41).rotation.y=s*.09;
    add('canopy',soft.bedCanopy(),x,0,z,0,{fabric:pbr(0x7c493d,{map:mat.fabric.map,side:THREE.DoubleSide})});
    add('sheet',soft.hangingSheet({width:1.24,seed:12}),.89,0,-2.72);
    box(mat.trimWood,.89,2.31,-2.72,1.55,.043,.05);
    decal('water',2.29,1.74,-2.992,1.9,1.85);
    contact(2.39,.002,-2.29,1.87,1.48);
    add('plaster',soft.fallenPlaster({width:1.29,seed:45,height:1.58}),2.39,0,-2.982,0,{trimWood:pbr(0xe6c796,{map:mat.fabric.map,normalMap:mat.trimWood.normalMap})});
    add('pages',soft.paperScatter(),1.89,.016,-.98,0,{paper:news});
    add('letter',soft.paperScatter({count:3,radius:.4}),1.48,.025,-.65,0,{paper:note});
    add('key',soft.keyOnHook(),1.69,1.47,-2.97);
  } else {
    add('runner',soft.rug({width:1.15,length:2.82,fringe:false}),-.85,0,.02,.04,{rug:carpet});
    contact(1.95,.002,-2.01,1.56,1.24);
    add('doorCasing',arch.doorCasing({width:1.26,wallThickness:.1}),-.58,.01,-2.982);
    add('door',arch.panelDoor({width:1.212}),-1.186,.018,-2.931);
    add('debris',soft.debrisPile({radius:.77,seed:38}),1.97,0,-2.02);
    decal('claw',.78,.79,-2.974,1.05,1.28);
    decal('handprints',1.79,1.02,-2.974,.52,.66);
    decal('water',-1.6,1.02,-2.974,2.2,1.6);
    decal('mould',2.65,.49,-2.974,1.68,1.57);
    decal('drag',.77,.003,-1.22,1.47,3.56,-pi/2,1);
    decal('drag',.7,.0035,-1.31,1.12,3.63,-pi/2,.75);
    decal('footprints',.98,.004,.93,.48,.68,-pi/2);
    table(-2.12,-2.29);
    add('tablecloth',soft.tablecloth({width:1.14,length:.75,overhang:.46}),-2.12,.32,-2.29);
    add('photo',soft.photoFrame(),-2.16,.786,-2.42,.44,
      {canvas:printed(print.portrait({figure:'group5'}))});
    add('books',soft.bookPile(),-1.96,.786,-2.21);
    add('pages',soft.paperScatter({count:5}),-2.15,0,-1.12,0,{paper:news});
  }
  lights(scene,room,mat,mesh);
  return scene;
}

function lights(scene,room,mat,mesh) {
  scene.background=new THREE.Color(0x14151b);
  scene.fog=new THREE.FogExp2(0x1b1e27,.068);
  scene.add(new THREE.HemisphereLight(0xb8ccef,0xb59178,.52));
  const point=(color,power,x,y,z,reach)=>{
    const light=new THREE.PointLight(color,power,reach);
    light.position.set(x,y,z);
    scene.add(light);
    return light;
  };
  const lamp=point(room===2 ? 0xd4dabc : 0xffc38a,room===2 ? 11 : 15,0,2.37,0,8);
  // The light is diffused by the frosted shade.
  if (room===1) lamp.decay=1.38;
  lamp.castShadow=true;
  lamp.shadow.mapSize.set(768,768);
  lamp.shadow.normalBias=.009;
  lamp.shadow.bias=-.00028;
  lamp.shadow.camera.near=.06;
  lamp.shadow.camera.far=9;
  const milk=pbr(0xffe9ba,{emissive:0xffc478,emissiveIntensity:2.4});
  function pendant(g,m,y) { mesh('lamp',g,m,0,y,0,0,false); }
  pendant(new THREE.CylinderGeometry(.009,.009,.59,8),mat.metal,2.97);
  pendant(new THREE.CylinderGeometry(.067,.118,.15,16),mat.metal,2.66);
  pendant(new THREE.SphereGeometry(.18,20,12),milk,2.47);
  pendant(new THREE.CylinderGeometry(.198,.198,.031,24),mat.metal,2.46);
  point(0x92bdff,5.4,-2.74,1.88,-.21,4.6);
  if (!room) {
    point(0xffce90,1.7,-1.24,2.65,-1.44,3.5);
    point(0xffe4bd,.74,1.31,1.35,-1.37,1.83);
  } else {
    point(0xabc6ff,3.75,2.17,1.96,-1.54,3.87);
    if (room===2) point(0xffca8e,1.21,-2.14,1.58,-1.84,2.91);
    if (room===1) point(0xb8cced,1.9,-1.6,1.47,-.58,2.64);
    point(0xe7c79f,1.62,1.88,.94,-1.61,2.35);
  }
  const moon=new THREE.DirectionalLight(0x89bbff,9.8);
  moon.castShadow=true;
  moon.position.set(-8,5.22,1.04);
  moon.target.position.set(-3.4,1.88,-.14);
  Object.assign(moon.shadow.camera,{left:-7,right:7,top:8,bottom:-6,near:.1,far:18});
  moon.shadow.mapSize.set(2048,2048);
  moon.shadow.normalBias=.012;
  moon.shadow.bias=-.00007;
  scene.add(moon,moon.target);
}

function frame(shot) {
  const [eye,target,fov]=views[shot-1];
  const camera=new THREE.PerspectiveCamera(fov,innerWidth/innerHeight,.024,40);
  camera.position.set(...eye);
  camera.lookAt(...target);
  return camera;
}

async function main() {
  const params=new URLSearchParams(location.search);
  if (params.get('sheet')==='patterns') {
    document.body.append(sheet());
  } else {
    const shot=views[Number(params.get('shot'))-1] ? Number(params.get('shot')) : 1;
    const scene=build(await materials(),shot<=4 ? 0 : shot<=6 ? 1 : 2);
    const renderer=new THREE.WebGLRenderer({antialias:true});
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.1;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    document.body.append(renderer.domElement);
    const draw=()=>{
      renderer.setSize(innerWidth,innerHeight);
      renderer.render(scene,frame(shot));
    };
    draw();
    window.addEventListener('resize',draw);
    window.addEventListener('keydown',event=>{
      if (/^[1-8]$/.test(event.key)) location.search='?shot='+event.key;
    });
  }
  report.ok=!report.problems.length;
  window.__softReport=report;
}

main().catch(error=>{
  report.problems.push(error.message);
  window.__softReport=report;
  console.error(error);
});
