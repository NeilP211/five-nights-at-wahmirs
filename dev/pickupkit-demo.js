import * as THREE from 'three';
import { place, wallTrim, wallPanel } from '../src/world/archkit.js';
import { portrait, damaskWallpaper } from '../src/world/patterns.js';
import * as kit from '../src/world/pickupkit.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38,innerWidth/innerHeight,.012,16);
const report = {ok:false,triangles:{byPiece:{}},problems:[]};
const pi = Math.PI;
const ink = '#30231e', cream = '#ead7ac', ruby = '#8d2018', pine = '#20453f';
const standard = (color,roughness=.7,metalness=0,extra={}) =>
  new THREE.MeshStandardMaterial({color,roughness,metalness,...extra});

// Shared print shop. Artwork uses one unit square per sheet, even around
// the battery jackets. Distress the stock with the house plaster photograph.
function artwork(stock,background,draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  if (background) {
    c.fillStyle = background;
    c.fillRect(0,0,512,512);
  }
  function text(value,y,size,color=ink,max=450,font='bold',x=256) {
    c.fillStyle = color;
    c.font = font+' '+size+'px Georgia, serif';
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.fillText(value,x,y,max);
  }
  function frame(color,margin=12,width=7) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.strokeRect(margin,margin,512-margin*2,512-margin*2);
  }
  draw(c,text,frame);
  if (background) {
    c.globalCompositeOperation = 'multiply';
    c.globalAlpha = .43;
    c.drawImage(stock,0,0,512,512);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return standard(0xffffff,.87,0,{map,side:THREE.DoubleSide});
}

async function materials() {
  const loader = new THREE.TextureLoader();
  async function finish(folder,name,repeat,color) {
    const maps = await Promise.all(['diff','nor_gl','arm'].map(async kind => {
      const t = await loader.loadAsync('../textures/'+folder+'/'+name+'/'+name+'_'+kind+'_1k.jpg');
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(repeat);
      t.anisotropy = 8;
      return t;
    }));
    const [map,normalMap,roughnessMap] = maps;
    map.colorSpace = THREE.SRGBColorSpace;
    return standard(color,.85,0,{map,normalMap,roughnessMap,normalScale:new THREE.Vector2(.42,.42)});
  }
  const [wood,floor,plaster,desk,patina] = await Promise.all([
    finish('wood','dark_wood',1.04,0xb4bdc4),
    finish('floor','wood_floor_worn',.64,0x99897a),
    finish('wall','painted_plaster_wall',.8,0xd1b995),
    finish('fabric','velour_velvet',1.42,0x627f81),
    finish('metal','rusty_metal_02',4,0xffffff),
  ]);
  const wallpaper = damaskWallpaper({base:'#807964',motif:'#4c5549',seed:72,decay:.92});
  for (const t of Object.values(wallpaper)) t.repeat.setScalar(.88);
  const mat = {
    wood,floor,desk,wall:standard(0xffffff,.96,0,wallpaper),trimWood:wood.clone(),
    plaster:standard(0xe0d1af),paintWood:standard(0xffffff,.66),
    brass:standard(0xeaae52,.32,.55),metal:standard(0x9da5aa,.36,.62),
    iron:standard(0x696f77,.4,.46),cardboard:standard(0xd5ab77,.9),
    red:standard(0xb82217,.49),fabric:standard(0xffffff,.8),
    pillWhite:standard(0xfff5d8),gummy:standard(0xffffff,.22),
    glass:standard(0xdde4d9,.23,.12,{transparent:true,opacity:.21,depthWrite:false,side:THREE.DoubleSide}),
    amber:standard(0xb34a0d,.24,.04,{transparent:true,opacity:.59,depthWrite:false,side:THREE.DoubleSide}),
    emissive:standard(0xffe3a7,.42,0,{emissive:0xffac45,emissiveIntensity:3}),
  };
  for (const name of ['brass','metal','iron','red','paintWood']) {
    Object.assign(mat[name],{
      normalMap:patina.normalMap,normalScale:new THREE.Vector2(.27,.27),
      roughnessMap:patina.roughnessMap,
    });
  }
  mat.cardboard.side = THREE.DoubleSide;
  mat.fabric.roughness = .65;
  const print = (bg,draw) => artwork(plaster.map.image,bg,draw);
  function label(color,title,line,small) {
    return print(cream,(c,text,frame) => {
      frame(color,9,11);
      frame(color,26,2);
      text(small,94,54,color);
      text(title,230,162,color,437);
      text(line,397,68,color,412);
    });
  }
  mat.pistolRounds = print(cream,(c,text,frame)=>{
    frame(pine,18,13);
    text('PISTOL',255,270,pine);
  });
  mat.shotgunShells = label(ruby,'12 BORE','GAME LOAD','PAPER CASE');
  mat.matchbook = label(ruby,'STRIKE','SAFETY MATCHES','THE CROWN');
  mat.gummyBag = label(ruby,'GUMS','FRUIT JELLIES','PENNY SWEETS');
  mat.musicBox = label(ink,'Nocturne','GENEVE','MUSIQUE');
  mat.batteryCells = print(pine,(c,text) => {
    c.fillStyle = cream;
    c.fillRect(0,94,512,298);
    text('D',224,206,ruby);
    text('DRY CELL',350,44);
    text('1.5 VOLT',453,50,cream);
    text('+',57,70,cream);
  });
  mat.pillBottle = print(cream,(c,text,frame) => {
    frame(ruby,21,12);
    text('Rx',113,86,ruby);
    text('TABLETS',257,94,ink,239);
    text('ONE AT NIGHT',400,45,ruby,204);
  });
  mat.fireAxeMount = print(ruby,(c,text,frame) => {
    frame(cream,14,7);
    text('IN CASE OF FIRE',266,235,cream,444);
  });
  mat.studyKey = print(cream,(c,text,frame) => {
    frame(ink,17,6);
    text('STUDY',279,190,ink,335,'bold',293);
  });
  for (const letter of 'PEAL') mat[letter] = print(cream,(c,text,frame)=>{
    frame(ruby,20,12);
    text(letter,284,423,pine);
  });
  mat.screen = print('#0e201f',(c,text,frame)=>{
    frame('#659584',21,5);
    text('NO SIGNAL',65,33,'#a7e6b0',400);
    text('03:17',225,101,'#bde9b7');
    text('1 MISSED CALL',418,44,'#bde9b7');
  });
  mat.screen.emissiveMap = mat.screen.map;
  mat.screen.emissive.setHex(0x86ac98);
  mat.folded = print(cream,(c,text,frame)=>{
    frame('#94663c',8,3);
    text('To the next visitor',404,74,ink,375,'italic');
  });
  for (const [name,lines] of Object.entries({
    page:['If you are reading this','you have the cellar key,','which means you are close','to out, which means I have','a choice to make.','','I could not save them.','I have had a long time','to learn that.'],
    pinned:['One each, they said.','A treat. A little brightness','in a long dark house.','','I would not take mine.','Something in the smell.','The others laughed at me,','Cumbert the careful,','Cumbert the dull.'],
  })) {
    mat[name] = print(cream,(c,text)=>{
      c.translate(0,10);
      c.rotate(-.035);
      lines.forEach((line,i)=>text(line,76+i*40,33,ink,391,'italic',246));
      text('C.',457,52,ink,70,'italic',403);
    });
  }
  // Uneven knife cuts. A pale lip of exposed plaster on the lower edge.
  mat.scrawl = print(null,c=>{
    const strokes = {
      K:[[2,0,0,139],[49,0,0,71],[9,61,49,138]],
      E:[[46,0,4,9,0,137,50,131],[2,72,38,60]],
      P:[[0,140,3,4,47,0,44,59,2,70]],
      I:[[21,0,23,137]],
      T:[[0,10,56,0],[31,8,27,148]],
      S:[[52,0,6,7,0,59,44,70,46,127,0,140]],
      A:[[0,144,28,-4,53,131],[10,95,47,84]],
      L:[[3,5,0,136,49,130]],
      D:[[1,141,4,0,50,34,42,109,1,141]],
    };
    c.transform(1,-.14,-.08,1,49,112);
    for (const [line,y] of [['KEEP IT',0],['SEALED',189]]) {
      Array.from(line).forEach((letter,i)=>{
        for (const stroke of strokes[letter] || []) {
          for (const [offset,color,width] of [[4,'#e1be81',9],[0,'#281511',11],[-3,'#5f2819',3]]) {
            c.beginPath();
            c.strokeStyle = color;
            c.lineWidth = width;
            for (let j=0; j<stroke.length; j+=2) {
              c.lineTo(69*i+stroke[j]+offset,y+stroke[j+1]+offset+8*Math.sin(i*8));
            }
            c.stroke();
          }
        }
      });
    }
  });
  Object.assign(mat.page,{polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  Object.assign(mat.scrawl,{alphaTest:.35,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  for (const name of ['photo','locket']) {
    const group = name==='photo';
    const portraitMap = portrait({size:512,seed:5,figure:group ? 'group5' : 'child',decay:.3}).map;
    mat[name] = print(cream,(c,text)=>{
      c.drawImage(portraitMap.image,20,20,472,group ? 416 : 472);
      if (group) text('Peal always listening',475,34,ink,402,'italic');
    });
  }
  return mat;
}

function mesh(g,material) {
  if (g.attributes.color) {
    material = material.clone();
    material.vertexColors = true;
  }
  const obj = new THREE.Mesh(g,material);
  obj.castShadow = !material.transparent && !material.alphaTest;
  obj.receiveShadow = !(material.side===THREE.DoubleSide && material.map);
  scene.add(obj);
  return obj;
}

function check(name,piece) {
  let count = 0;
  const groups = [piece.slots,piece.axe,piece.hourHand?.slots,piece.minuteHand?.slots,piece.lid?.slots];
  const wall = ['fireAxeMount','shotgunOnRack','note.pinned','note.scrawl'].includes(name);
  const {bounds,glowAt} = piece;
  const center = bounds.getCenter(new THREE.Vector3());
  const alignment = wall ? Math.abs(center.y)+Math.abs(bounds.min.z)
    : Math.abs(center.z)+Math.abs(bounds.min.y);
  if (!(alignment+Math.abs(center.x)<1e-6)) report.problems.push(name+' off its placement origin');
  if (bounds.isEmpty() || !glowAt.every(Number.isFinite)) report.problems.push(name+' invalid bounds or glow');
  for (const slots of groups.filter(Boolean)) for (const [slot,g] of Object.entries(slots)) {
    const fail = message => report.problems.push(name+'/'+slot+' '+message);
    const {position,normal,uv,color} = g.attributes;
    if (position?.itemSize!==3 || normal?.itemSize!==3 || uv?.itemSize!==2) fail('missing attributes');
    if (slot==='gummy' && !color) fail('missing candy colors');
    if (['paper','screen','label'].includes(slot) && uv.array.some(x=>x<0 || x>1)) fail('print UV outside unit square');
    for (const a of Object.values(g.attributes)) {
      if (a.count!==position.count || !a.array.every(Number.isFinite)) fail('invalid vertex');
    }
    if (g.index?.array.some(i=>i>=position.count)) fail('bad index');
    const v = new THREE.Vector3(), a = v.clone(), b = v.clone();
    const vertex = (target,i) => target.fromBufferAttribute(position,g.index ? g.index.getX(i) : i);
    for (let i=0; i<(g.index?.count ?? position.count); i+=3) {
      vertex(v,i);
      vertex(a,i+1).sub(v);
      vertex(b,i+2).sub(v);
      if (!(a.cross(b).lengthSq()>1e-24)) {
        fail('degenerate face');
        break;
      }
    }
    for (let i=0; i<normal.count; i++) {
      if (Math.abs(v.fromBufferAttribute(normal,i).length()-1)>.001) {
        fail('non-unit normal');
        break;
      }
    }
    count += (g.index?.count ?? position.count)/3;
  }
  if (!Number.isInteger(count) || count<1 || count>=(name==='fireAxeMount' ? 1200 : 700)) {
    report.problems.push(name+' triangle count '+count);
  }
  report.triangles.byPiece[name] = count;
}

function build(mat) {
  function prop(name,x,y,z,yaw=0,options={}) {
    const piece = kit[name](options);
    const key = options.kind || name;
    check(options.kind ? 'note.'+key : name,piece);
    const transform = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);
    function draw(slots,matrix=transform) {
      for (const [slot,g] of Object.entries(place(slots,matrix))) {
        let material = mat[slot];
        if (slot==='paper' || slot==='label') material = mat[key];
        if (slot==='glass' && name==='pillBottle') material = mat.amber;
        if (g.userData.letters) material = g.userData.letters.map(letter=>mat[letter]);
        mesh(g,material);
      }
    }
    draw(piece.slots);
    if (piece.axe) draw(piece.axe);
    for (const [part,rotation] of [
      [piece.lid,new THREE.Matrix4().makeRotationX(-1.87)],
      [piece.hourHand,new THREE.Matrix4().makeRotationY(-1.7)],
      [piece.minuteHand,new THREE.Matrix4().makeRotationY(.77)],
    ]) {
      if (part) draw(part.slots,transform.clone().multiply(rotation.setPosition(...part.pivot)));
    }
  }

  function block(material,x,y,z,w,h,d) {
    const g = new THREE.BoxGeometry(w,h,d).translate(x,y,z);
    const uv = g.attributes.uv;
    for (let i=0; i<uv.count; i++) {
      const axis = Math.floor(i/8);
      uv.setXY(i,uv.getX(i)*(axis===0 ? d : w),uv.getY(i)*(axis===1 ? d : h));
    }
    mesh(g,material);
  }
  block(mat.floor,.75,-.06,2,10,.12,5);
  block(mat.wall,.75,1.55,-.1,10,3.1,.2);
  const trim = wallTrim({a:[-4.25,0],b:[5.75,0],normal:[0,1],height:3.1},
    {chairRail:{y:.92},wainscot:{top:.92}});
  for (const [slot,g] of Object.entries(trim)) mesh(g,mat[slot]);

  function furniture(x,y,w,drawers) {
    block(mat.wood,x,y-.026,.424,w,.052,.765);
    block(mat.wood,x,y-.072,.424,w-.041,.04,.731);
    block(mat.brass,x,y-.045,.424,w+.002,.002,.768);
    for (const s of [-1,1]) for (const z of [.131,.717]) {
      block(mat.wood,x+s*(w/2-.109),(y-.083)/2,z,.103,y-.083,.103);
    }
    if (drawers) block(mat.wood,x,y/2,.41,w-.16,y-.163,.65);
    for (let j=0; j<(drawers ? 4 : 1); j++) {
      const h = y-.18-j*.198;
      block(mat.wood,x,h,.75,w-.23,.18,.05);
      for (const s of [-1,1]) {
        mesh(new THREE.SphereGeometry(.021,12,8).translate(x+s*.37,h,.785),mat.brass);
      }
    }
  }
  furniture(-2.27,.8,1.53,false);
  furniture(2.65,.77,1.55,false);
  furniture(4.39,.94,1.58,true);
  block(mat.desk,2.65,.772,.435,1.4,.004,.635);
  const frame = wallPanel({width:1.32,height:.78});
  for (const [slot,g] of Object.entries(place(frame,new THREE.Matrix4().makeTranslation(4.39,1.4,0)))) {
    mesh(g,slot==='canvas' ? mat.desk : mat.wood);
  }

  prop('pistolOnSurface',-2.6,.8,.518,-.22);
  prop('pistolRounds',-2.718,.8,.346,.13);
  prop('shotgunShells',-2.455,.8,.332,-.18);
  prop('lantern',-2.086,.8,.279,.13);
  prop('matchbook',-2.141,.8,.496,-.28);
  prop('batteryCells',-1.992,.8,.509,.18,{count:3});
  prop('pillBottle',-1.844,.8,.448,-.15,{spilled:true});

  prop('fireAxeMount',-1.013,1.495,0);
  prop('note',-.389,1.52,0,0,{kind:'pinned'});
  prop('note',-.463,1.197,0,0,{kind:'scrawl'});
  prop('shotgunOnRack',.51,1.455,0);
  prop('noteStand',1.293,0,.39);
  prop('note',1.293,1.03,.39,.08,{kind:'page'});

  prop('studyKey',2.23,.774,.55,.23);
  prop('cellarKey',2.273,.774,.401,-.24);
  prop('pocketWatch',2.393,.774,.556,-.33);
  prop('note',2.87,.774,.424,-.18,{kind:'page'});
  prop('note',3.135,.774,.352,.14,{kind:'folded'});
  prop('phoneOnSurface',3.089,.774,.587,.28);

  prop('toyBlocks',4.072,.94,.282,-.08,{word:'PEAL'});
  prop('childShoe',3.88,.94,.505,.69);
  prop('gummyBag',4.159,.94,.534,-.48);
  prop('musicBox',4.59,.94,.339,-.2);
  prop('note',4.771,.94,.544,.22,{kind:'photo'});
  prop('locket',4.568,.94,.573,-.22);

  for (const name of Object.keys(kit)) {
    const keys = name==='note' ? ['page','pinned','folded','photo','scrawl'].map(k=>'note.'+k) : [name];
    for (const key of keys) {
      if (!report.triangles.byPiece[key]) report.problems.push('Missing demo piece '+key);
    }
  }

  scene.background = new THREE.Color(0x110e0d);
  scene.add(new THREE.HemisphereLight(0xbdcdf0,0x856142,.59));
  const moon = new THREE.DirectionalLight(0x9cbcff,1.09);
  moon.position.set(4,3,2.1);
  scene.add(moon);
  // Narrow pools from shaded lamps keep shadows crisp across the small pieces.
  for (const [x,y,z,tx,ty,power,cone] of [
    [-2.75,1.55,.75,-2.25,.8,2.51,.97],
    [-.96,2.34,1.18,-.82,1.34,4.35,.98],
    [1.29,2.14,1.04,.69,1.29,3.28,1.06],
    [2.11,1.52,.86,2.63,.77,2.94,1.08],
    [4.75,1.74,.87,4.35,.94,2.93,1.01],
  ]) {
    const lamp = new THREE.SpotLight(0xffcb91,power,3.3,cone,.61);
    lamp.position.set(x,y,z);
    lamp.target.position.set(tx,ty,ty>1 ? 0 : .4);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(1024,1024);
    lamp.shadow.camera.near = .18;
    lamp.shadow.bias = -.00009;
    lamp.shadow.normalBias = .0011;
    scene.add(lamp,lamp.target);
  }
  const flame = new THREE.PointLight(0xff9939,.049,.65);
  flame.position.set(-2.086,.918,.279);
  scene.add(flame);
}

const views = [
  [[-2.476,1.31,.932],[-2.59,.826,.426],29],
  [[-1.788,1.243,1.07],[-1.99,.958,.383],36],
  [[2.17,1.339,.803],[2.304,.78,.492],26],
  [[-1.08,1.67,1.37],[-.842,1.427,.03],35],
  [[1.452,1.49,1.831],[.738,1.122,.18],43],
  [[3.185,1.397,.829],[2.988,.787,.507],38],
  [[3.977,1.304,1.067],[4.035,.985,.43],31],
  [[4.825,1.408,1.061],[4.65,1.019,.458],36],
];

async function main() {
  const renderer = new THREE.WebGLRenderer({antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.append(renderer.domElement);
  build(await materials());
  const shot = Number(new URLSearchParams(location.search).get('shot'));
  const [eye,target,fov] = views[shot-1] ?? views[0];
  camera.position.set(...eye);
  camera.lookAt(...target);
  function render() {
    camera.aspect = innerWidth/innerHeight;
    camera.fov = 360/pi*Math.atan(Math.tan(fov*pi/360)*Math.max(1,1.6/camera.aspect));
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight);
    renderer.render(scene,camera);
    renderer.shadowMap.autoUpdate = false;
  }
  window.addEventListener('resize',render);
  render();
  report.ok = !report.problems.length;
  window.__pkReport = report;
}

main().catch(error=>{
  report.problems.push(error.stack || String(error));
  window.__pkReport = report;
});
