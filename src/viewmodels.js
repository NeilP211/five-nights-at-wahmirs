// Camera space, +Y up, -Z forward. The grip is the origin. All output is in
// meters. Use white materials with vertexColors enabled for the finish tints.
// Parts are siblings, except that shell offsets are local to the barrels.
// Apply T(pivot + offset) R(axis, angle) T(-pivot) to each part's slots.
import * as THREE from 'three';
import { mergeSlots, place } from './world/archkit.js';
import { loadTexture } from './assets.js';

const pi = Math.PI, sides = [-1, 1];
const origin = () => [0,0,0];
const steel = 'gunMetal', worn = 'wornMetal', wood = 'wood', dark = 'rubber';
const blue = 0x50545b, iron = 0x2c2f35, nickel = 0xb0a899, brass = 0xd29949;
const walnut = 0x894926, black = 0x17191c;
const meters = v => v.map(n => n * .001);
const translate = (x,y,z) => new THREE.Matrix4().makeTranslation(...meters([x,y,z]));
const rotX = a => new THREE.Matrix4().makeRotationX(a);
const rotY = a => new THREE.Matrix4().makeRotationY(a);

function random(seed) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n,1664525) + 1013904223) >>> 0) / 4294967296);
}

// Work in millimeters at the bench. Box and extrusion faces use a planar
// projection, with the long grain of the furniture running along local Z.
function finish(slot, color, g, project = true) {
  g.scale(.001,.001,.001);
  const {position:p,normal:n,uv} = g.attributes;
  const tint = new THREE.Color(color);
  const colors = new THREE.BufferAttribute(new Float32Array(p.count*3),3);
  for (let i=0; i<p.count; i++) {
    colors.setXYZ(i,tint.r,tint.g,tint.b);
    if (project) {
      const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
      uv.setXY(i,z > x && z > y ? p.getX(i) : p.getZ(i),y > x && y > z ? p.getX(i) : p.getY(i));
    }
  }
  g.setAttribute('color',colors);
  return { [slot]:g };
}

function box(slot,color,x,y,z,w,h,d) {
  return finish(slot,color,new THREE.BoxGeometry(w,h,d).translate(x,y,z));
}

// Thin surface marks avoid paying for hidden sides on small scratches.
function mark(slot,color,x,y,z,w,h,rotation) {
  const g=new THREE.PlaneGeometry(w,h);
  if (rotation) g.applyMatrix4(rotation);
  return finish(slot,color,g.translate(x,y,z));
}

function outline(w,h,r) {
  const a=w/2, b=h/2;
  return [[-a+r,-b],[a-r,-b],[a,-b+r],[a,b-r],[a-r,b],[-a+r,b],[-a,b-r],[-a,-b+r]];
}

const points = path => path.map(([x,y]) => new THREE.Vector2(x,y));
function plate(slot,color,path,depth,bevel=0,holes=[]) {
  const shape = new THREE.Shape(points(path));
  for (const hole of holes) shape.holes.push(new THREE.Path(points(hole)));
  const g = new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:bevel>0,
    bevelSegments:1,bevelSize:bevel,bevelThickness:bevel});
  return finish(slot,color,g.translate(0,0,-depth/2));
}

// Side elevation in [z,y], centered across x.
function side(slot,color,path,width,bevel=0,x=0) {
  return place(plate(slot,color,path,width,bevel),rotY(-pi/2).setPosition(x*.001,0,0));
}

function surface(vertices,uv,indices,normals) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  if (normals) g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  else g.computeVertexNormals();
  return g;
}

// Rings [z,radius] along Z. Separate normals across changes of slope, smooth
// around the circumference. Skip the collapsed triangle at each pole.
function turn(slot,color,x,y,profile,count=16) {
  const p=[], uv=[], indices=[], n=[];
  let v=0;
  for (let k=1; k<profile.length; k++) {
    const [z,r]=profile[k-1], [Z,R]=profile[k];
    const length=Math.hypot(Z-z,R-r), start=p.length/3;
    for (let i=0; i<=count; i++) {
      const a=2*pi*i/count, c=Math.cos(a), s=Math.sin(a);
      p.push(x+c*r,y+s*r,z,x+c*R,y+s*R,Z);
      for (let j=0; j<2; j++) n.push(c*(Z-z)/length,s*(Z-z)/length,(r-R)/length);
      const u=a*Math.max(r,R)*.001;
      uv.push(u,v,u,v+length*.001);
      if (i===count) continue;
      const f=start+i*2;
      if (r) indices.push(f,f+2,f+1);
      if (R) indices.push(f+1,f+2,f+3);
    }
    v+=length*.001;
  }
  return finish(slot,color,surface(p,uv,indices,n),false);
}

// Loft elliptical sections [z,centerY,halfWidth,halfHeight] for carved wood.
function carve(slot,color,sections,count=12) {
  const p=[],uv=[],indices=[];
  const radius=Math.max(...sections.map(([, ,w,h])=>(w+h)/2));
  for (const [k,[z,y,w,h]] of sections.entries()) {
    for (let i=0; i<=count; i++) {
      const a=2*pi*i/count, f=p.length/3;
      p.push(w*Math.cos(a),y+h*Math.sin(a),z);
      uv.push(z*.001,a*.001*radius);
      if (i && k) {
        const b=f-count-1;
        indices.push(b-1,b,f-1,f-1,b,f);
      }
    }
  }
  const body=surface(p,uv,indices);
  const normals=body.attributes.normal;
  for (let i=0; i<normals.count; i+=count+1) {
    const avg=new THREE.Vector3().fromBufferAttribute(normals,i)
      .add(new THREE.Vector3().fromBufferAttribute(normals,i+count)).normalize();
    for (const j of [i,i+count]) normals.setXYZ(j,avg.x,avg.y,avg.z);
  }
  const caps=[sections[0],sections.at(-1)].map(([z,y,w,h],i) => {
    const g=new THREE.CircleGeometry(1,count).scale(w,h,1);
    if (!i) g.rotateY(pi);
    return finish(slot,color,g.translate(0,y,z));
  });
  return mergeSlots([finish(slot,color,body,false),...caps]);
}

function screw(x,y,z,r=3,tilt=.5) {
  const head=turn(worn,nickel,0,0,[[-1,r],[0,r],[.55,r*.8],[.55,0]],8);
  const cut=mark(dark,black,0,0,.58,r*1.52,.68);
  return place(mergeSlots([head,cut]),translate(x,y,z).multiply(new THREE.Matrix4().makeRotationZ(tilt)));
}

function part(list,pivot,axis=[1,0,0]) {
  return {slots:mergeSlots(list),pivot:meters(pivot),axis};
}

function item(list,parts,muzzle) {
  const slots=mergeSlots(list), bounds=new THREE.Box3();
  for (const group of [slots,...Object.values(parts).map(p => p.slots)]) {
    for (const g of Object.values(group)) {
      g.computeBoundingBox();
      bounds.union(g.boundingBox);
    }
  }
  return {slots,parts,muzzle:meters(muzzle),grip:origin(),bounds};
}

function trigger(x,y,z,bevel=.35) {
  return place(side(steel,0x85827c,[[0,0],[-3,-6],[-2,-12],[3,-17],[0,-17],
    [-5,-13],[-7,-7],[-7,0]],4,bevel),translate(x,y,z));
}

function hammer(x,y,z,bevel=.65) {
  const spur=[side(steel,blue,[[-5,0],[-6,13],[-3,20],[0,20],[2,15],
    [10,18],[14,23],[17,21],[15,14],[5,9],[4,0]],6,bevel)];
  for (let i=0; i<4; i++) spur.push(mark(worn,nickel,0,16+i*1.5,15.74+bevel+i*.43,5.8,.66,rotX(.28)));
  return place(mergeSlots(spur),translate(x,y,z));
}

// Fixed barrel, moving breech block and slide, slotted walnut stocks.
export function pistol({seed=11}={}) {
  const rand=random(seed);
  const frame=[
    side(steel,blue,[[-144,44],[-144,35],[-68,35],[-61,30],[-27,30],[-20,24],
      [4,-54],[39,-54],[17,22],[20,29],[33,32],[35,36],[23,39],[20,44]],24,1),
    side(steel,iron,[[-67,35],[-65,15],[-59,9],[-52,7],[-14,7],[-14,11],[-51,11],
      [-58,13],[-61,17],[-62,34]],9,.6),
    turn(steel,0x797f86,0,58,[[-155,5.6],[-155,8],[-152,8.7],[-63,8.7],[-61,10],[-34,10]],20),
    turn(dark,black,0,58,[[-123,0],[-123,5.6],[-155,5.6]]),
    turn(steel,iron,0,40,[[-152,0],[-152,5],[-78,5]],12),
    box(steel,iron,0,45,-64,25,4,169),
  ];
  const slide=[
    side(steel,blue,[[-151,46],[-151,61],[-146,66],[-67,66],[-65,56],[-34,56],
      [-31,66],[13,66],[18,62],[18,46]],26,1),
    turn(steel,blue,0,58,[[-151,10],[-148,12],[-68,12],[-66,10]],18),
    turn(steel,blue,0,58,[[-32,11],[-31,12],[14,12],[19,10],[19,0]],18),
    turn(worn,nickel,0,58,[[-152,8.9],[-152,10.5],[-150,10.5]],16),
    turn(steel,iron,0,58,[[19,5],[20,4.5],[20,0]],12),
    box(steel,iron,0,70,3,22,3,9),
    side(steel,iron,[[-143,69],[-142,73],[-139,76],[-136,76],[-136,69]],3),
    box(worn,brass,0,74,-135.9,2,3,.4),
  ];
  for (const s of sides) {
    const panel=side('grip',0x653821,[[-17,24],[6,24],[11,19],[30,-45],[27,-49],[10,-49],
      [5,-45],[-14,13]],5,1.75,s*14);
    frame.push(panel);
    const flank=rotY(s*pi/2);
    for (const [y,z,x] of [[13,-4,18.2],[-38,17,18.2],[36,-31,13.5],[35,9,13.5]]) {
      frame.push(place(screw(-s*z,y,x,3,rand()*pi),flank));
    }
    slide.push(box(steel,iron,s*6.8,73.5,4,7.7,6,7),
      turn(worn,0xe9d6a9,s*6,74,[[7.5,1.15],[7.7,1.15],[7.7,0]],8));
    for (let i=0; i<10; i++) {
      const z=11-i*2.8;
      slide.push(side(dark,black,[[z,48],[z+1.5,48],[z+4.8,64],[z+3.3,64]],.3,0,s*14));
    }
    for (let i=0; i<18; i++) {
      const z=-149+rand()*151;
      slide.push(mark(worn,0x948e81,s*14.08,46+rand()*.55,z,rand()*7+.3,.18+rand()*.45,flank));
    }
  }
  frame.push(side(steel,iron,[[-43,36],[-41,40],[-14,40],[-10,35],[-26,35]],3,.6,-14),
    side(steel,blue,[[7,34],[11,40],[26,42],[28,38],[16,35]],4,.6,-14));
  const magazine=[
    side(steel,0x575858,[[-16,16],[10,16],[33,-55],[7,-55]],18,.6),
    box(steel,iron,0,-56,21,29,4,39),
    turn(worn,brass,0,18,[[-19,0],[-16,4],[-11,5],[10,5],[10,0]],10),
  ];
  for (let i=0; i<6; i++) magazine.push(place(turn(dark,black,0,0,[[0,1.8],[0,0]],8),
    translate(-9.7,7-10*i,1+3.1*i).multiply(rotY(-pi/2))));
  return item(frame,{
    slide:part(slide,[0,58,0],[0,0,1]),
    magazine:part(magazine,[0,-54,20],[0,-.955,.2966]),
    hammer:part([hammer(0,42,27)],[0,42,27]),
    trigger:part([trigger(0,30,-33)],[0,30,-33]),
  },[0,58,-155]);
}

// The forend rides on the hinge. The two shell pivots are at the rims.
export function shotgun({seed=23}={}) {
  const rand=random(seed);
  const frame=[
    carve(wood,walnut,[[-19,20,18,25],[3,15,17,22],[39,3,15,19],[61,-6,16,22],
      [85,-6,19,31],[103,-4,21,39],[143,-6,22,46],[225,-20,24,57],[237,-21,23,57]],16),
    carve(dark,0x302522,[[236,-21,24,58],[244,-22,24,58],[248,-22,22,56]]),
    side(steel,0x6a6661,[[-123,27],[-117,12],[-101,6],[-39,6],[-8,10],[1,32],[-12,47],
      [-26,53],[-60,53],[-60,26]],44,1.6),
    side(steel,iron,[[-91,7],[-86,-10],[-79,-16],[-61,-19],[-34,-16],[-14,-7],
      [18,-7],[18,-4],[-15,-4],[-35,-13],[-61,-16],[-77,-13],[-83,-8],[-87,7]],11),
    side(steel,iron,[[-35,42],[-32,51],[-9,48],[20,37],[51,19],[49,15]],14),
    place(turn(worn,nickel,0,0,[[-25,0],[-25,6],[25,6],[25,0]],8),translate(0,18,-111).multiply(rotY(pi/2))),
  ];
  const barrels=[
    box(steel,iron,0,48,-407,9,7,604),
    side(steel,blue,[[-713,51],[-713,54],[-174,56],[-107,58],[-63,58],[-63,49]],7),
    turn(worn,brass,0,56,[[-703,0],[-701,2.6],[-698,2.6],[-696,0]],8),
    carve(wood,walnut,[[-382,24,7,5],[-374,24,16,9],[-350,20,19,11],[-290,19,21,14],
      [-205,18,24,16],[-142,17,25,13],[-122,20,23,9]],12),
    side(steel,iron,[[-146,9],[-139,29],[-111,26],[-118,10]],36),
    box(steel,0x696562,0,41,-69,5,24,12),
  ];
  const parts={};
  for (const s of sides) {
    const x=s*13.6;
    barrels.push(
      turn(steel,blue,x,41,[[-715,9.2],[-715,11],[-703,11.4],[-222,11.7],
        [-134,13.1],[-64,13.4],[-62,13],[-62,10.9]],16),
      turn(dark,black,x,41,[[-62,10.9],[-192,10],[-192,0]],10),
      turn(dark,black,x,41,[[-667,0],[-667,9.2],[-715,9.2]],8),
      turn(worn,0x958775,x,41,[[-66,13.48],[-64,13.48]],16),
      turn(worn,nickel,x,41,[[-715.2,10.9],[-713,11.1]],12),
      box(worn,0x9d917a,s*3.8,55.4,-140,.65,1.6,113),
    );
    const shell=[
      turn('grip',0xb32d19,x,41,[[-126,0],[-126,9.9],[-76,9.9]],10),
      turn(worn,brass,x,41,[[-78,10.2],[-63,10.2],[-63,11],[-60,11],[-60,0]],12),
      turn(steel,iron,x,41,[[-59.9,4.3],[-59.9,0]],8),
      turn(worn,0xe2c795,x,41,[[-59.8,3.6],[-59.8,0]],8),
    ];
    parts[s<0?'shellLeft':'shellRight']=part(shell,[x,41,-60],[0,0,1]);
    frame.push(hammer(s*21,41,-32,0),
      side(steel,0x585450,[[-67,12],[-19,14],[4,20],[8,31],[-19,39],[-52,41],[-57,27]],
        4,0,s*24.5));
    for (const [z,y] of [[-31,31],[-53,20],[-91,17]]) {
      frame.push(place(screw(-s*z,y,z===-91?24:26.5,4,rand()*pi),rotY(s*pi/2)));
    }
    // Fine wire inlay following the lock plate and the rib.
    frame.push(side(worn,brass,[[-54,38],[-18,36],[0,31],[-18,35],[-54,37]],.28,0,s*26.6));
    for (let i=0; i<12; i++) {
      const z=-204+rand()*137;
      barrels.push(mark(worn,0xaaa397,x,54.5,z,.25+rand()*.5,1+rand()*8,rotX(-pi/2)));
    }
  }
  const lever=[
    place(turn(steel,iron,0,0,[[51,9],[56,9],[58,7],[58,0]],10),translate(0,0,-42).multiply(rotX(-pi/2))),
    side(steel,0x76716b,[[-43,54],[-42,57],[-26,58],[15,48],[19,44],[14,42],[-27,53]],7),
    carve(steel,iron,[[3,48,5,3],[14,46,10,4],[22,44,9,4],[25,43,5,2]],8),
    place(screw(0,42,58,4),rotX(-pi/2)),
  ];
  for (let i=0; i<6; i++) lever.push(mark(worn,0x948774,0,51-i*.46,9+i*2.2,13,.9,rotX(-pi/2-.2)));
  return item(frame,{barrels:part(barrels,[0,18,-111]),lever:part(lever,[0,51,-42],[0,1,0]),
    ...parts,triggers:part([trigger(-4,6,-62,0),trigger(4,6,-42,0)],[0,6,-53])},[0,41,-715]);
}

// Taper the cheeks toward a convex cutting edge, then draw out a curved pick.
// Each row is [z, bottom, top, half thickness]. The grind bows at mid-height.
export function fireAxe({seed=37}={}) {
  const rand=random(seed), red=0x9d2011;
  const handle=[[-205,-21,17,26],[-196,-19,19,28],[-178,-12,17,25],[-143,-6,15,21],
    [-66,-3,14,20],[0,0,15,21],[85,7,16,22],[182,13,15,19],[301,12,16,20],
    [412,5,17,23],[460,0,19,26],[492,0,18,25],[574,0,16,23]];
  const list=[place(carve(wood,0xb57640,handle,16),rotX(-pi/2)),
    box(worn,0x655546,0,574,0,4,2,35)];
  const rows=[[-152,416,591,1],[-145,419,589,4],[-121,434,581,8],[-82,465,573,11],
    [-55,479,570,14],[-34,481,569,21],[-19,475,569,24],[19,475,569,24],
    [36,482,568,21],[57,501,564,16],[86,519,558,12],[116,535,550,7],[145,538,541,1]];
  const steps=[0,.035,.25,.5,.75,.965,1];
  const point=([z,b,t,w],u,s) => [
    s*w*(u===0 || u===1 ? .8 : 1),b+(t-b)*u,
    z-(z<-110 ? 8 : 0)*4*u*(1-u)+(z>56 ? Math.sin(u*pi)*3 : 0),
  ];
  function face(slot,color,pts) {
    const uv=pts.flatMap(([x,y,z]) => meters([z,y+(pts[0][1]===pts[1][1]?x:0)]));
    list.push(finish(slot,color,surface(pts.flat(),uv,pts.length===3?[0,1,2]:[0,1,2,0,2,3]),false));
  }
  for (let i=1; i<rows.length; i++) {
    const a=rows[i-1], b=rows[i];
    const ground=i<3 || i===12;
    const slot=ground?'blade':steel;
    const tint=ground?(i===2?0x938b81:0xd9d4c9):red;
    for (const s of sides) {
      const u=s===1?1:0;
      face(slot,tint,[point(a,u,-s),point(b,u,-s),point(b,u,s),point(a,u,s)]);
      for (let k=1; k<steps.length; k++) {
        const v=steps[k-1], V=steps[k];
        const pts=[point(a,v,s),point(a,V,s),point(b,V,s),point(b,v,s)];
        face(slot,tint,s>0?pts:pts.reverse());
      }
      // Scuffs on the painted flats, concentrated at the two bevels.
      if (ground) continue;
      for (let j=0; j<17; j++) {
        const v=j<10 ? (j%2 ? .04 : .93) : .1+.8*rand();
        const t=.08+rand()*.55, size=.065+rand()**2*.30;
        function chip(f,h) {
          const left=point(a,h,s), right=point(b,h,s);
          return left.map((n,k) => n+(right[k]-n)*f+(k===0?s*.35:0));
        }
        const pts=[chip(t,v),chip(t+size*.33,v+.014+rand()**2*.048),chip(t+size,v+(rand()-.5)*.081)];
        face(worn,rand()<.48?0x421d12:0xb4ada2,s>0?pts:pts.reverse());
      }
    }
  }
  for (const s of sides) {
    const end=s<0?rows[0]:rows.at(-1);
    for (let k=1; k<steps.length; k++) {
      const v=steps[k-1], V=steps[k];
      face('blade',nickel,[point(end,v,-s),point(end,v,s),point(end,V,s),point(end,V,-s)]);
    }
  }
  return item(list,{},[0,503.5,-160]);
}

// WAHMIR-LINK. The display center is 20 mm above the grip. Screen faces +Z.
// Only the quad uses normalized UVs. The glass slot includes the fracture lines.
export function phone({seed=41}={}) {
  const rand=random(seed), shell=0x3b3c38;
  const windowPath=outline(209,339,2).map(([x,y]) => [x,y+20]);
  const list=[
    place(plate(dark,0x242622,outline(242,423,24),32,7),translate(0,0,-6)),
    place(plate(steel,0x585a52,outline(250,427,23),4,2),translate(0,0,11)),
    place(plate(dark,shell,outline(241,421,19),9,4,[windowPath]),translate(0,0,19)),
    place(plate(steel,iron,outline(222,352,9),4,1,[outline(208,338,2)]),translate(0,20,23)),
    finish('screen',0xffffff,new THREE.PlaneGeometry(205,335).translate(0,20,21),false),
    place(turn(dark,black,0,0,[[205,14],[222,14],[227,10],[277,8],[283,6],[284,0]]),
      translate(-84,0,-4).multiply(rotX(-pi/2))),
    place(turn(worn,nickel,0,0,[[219,14.4],[223,14.4]]),translate(-84,0,-4).multiply(rotX(-pi/2))),
    place(plate(dark,0x292a26,outline(48,40,9),18,3,[outline(27,13,4)]),translate(76,-219,-6)),
    place(plate(steel,0x686b63,outline(58,37,9),5,2),translate(0,-181,29)),
    turn(dark,black,0,-181,[[33,15],[36,13],[36,0]]),
    turn(worn,0x96856b,0,-181,[[36,8],[37,7],[37,0]]),
    turn('emissive',0x79ffa6,61,201,[[27,3],[28,3],[28,0]],10),
  ];
  for (const s of sides) {
    for (const y of [-156,178]) list.push(screw(s*115,y,27.5,4,rand()*pi));
    for (const y of [49,102]) {
      list.push(box(steel,iron,s*128,y,-1,9,44,20),box(dark,0x60615b,s*132,y,-1,7,38,15));
    }
    for (let i=0; i<2; i++) list.push(place(plate(dark,black,outline(45,15,4),5,1.4),
      translate(s*65,-170-22*i,28)),box(worn,i?nickel:s<0?0x739558:0xa9402e,s*65,-170-22*i,32,17,2,.6));
    // A few longer rubs follow the four chamfered corners.
    for (const end of sides) {
      for (let i=0; i<11; i++) {
        const d=4+rand()*12;
        const strip=mark(worn,i%3?0x8e8a7b:0x524d44,0,0,0,2+rand()*7,.4+rand()*1.3);
        list.push(place(strip,translate(s*(120-d),end*(191+d),27.65)
          .multiply(new THREE.Matrix4().makeRotationZ(-s*end*pi/4))));
      }
    }
    for (let j=0; j<28; j++) {
      const y=(rand()-.5)*376;
      list.push(mark(worn,0x837d6a,120*s,y,24.25,1.2,rand()*8+.5));
    }
  }
  for (let i=0; i<10; i++) list.push(box(dark,0x101111,i*7-31.5,201,27.6,3,9,.5));
  for (const path of [
    [[102,146],[89,152],[77,148],[69,154],[62,161],[42,165],[33,179],[14,187]],
    [[77,148],[74,134],[63,128],[57,112],[47,107]],
    [[89,152],[87,163],[94,173],[92,180],[96,187]],
    [[87,163],[78,169],[75,181],[65,187]],
    [[87,163],[69,154],[74,134],[93,128],[102,130]],
    [[62,161],[55,153],[50,153],[36,142]],
  ]) {
    for (let i=1; i<path.length; i++) {
      const [x,y]=path[i-1], [X,Y]=path[i];
      const width=1.4-.8*i/path.length;
      const line=mark('glassDark',0xa4b7b9,0,0,0,Math.hypot(X-x,Y-y),width);
      list.push(place(line,translate((x+X)/2,(y+Y)/2,21.55)
        .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(Y-y,X-x)))));
    }
  }
  return item(list,{},[0,20,21]);
}

// Left-hand torch. The muzzle is the front of the rolled lens retaining ring.
export function flashlight({seed=53}={}) {
  const rand=random(seed);
  const list=[
    turn(worn,0x7d7a70,0,0,[[-144,32],[-132,32],[-105,21],[-90,20],[-85,18],
      [68,18],[69,19],[80,19],[82,17],[82,0]],24),
    turn(worn,0x96938a,0,0,[[-142,32],[-145,36],[-162,36],[-165,34],[-165,30],[-162,30]],28),
    turn('blade',0xe1e2db,0,0,[[-125,5],[-130,13],[-143,24],[-160,31]],24),
    turn('glassDark',0x9eabb7,0,0,[[-162,0],[-162,31]],24),
    turn('emissive',0xffdda4,0,0,[[-138,0],[-136,4],[-125,5]],12),
    turn('grip',0x302f29,0,0,[[-19,18],[-17,19],[56,19],[58,18]],20),
    turn(steel,iron,0,0,[[82,13],[84,11],[84,0]],16),
    screw(0,0,84,6),
    place(plate(steel,iron,outline(20,53,5),4,1),translate(0,18,-56).multiply(rotX(-pi/2))),
    box(dark,black,0,21,-54,10,2,38),
    place(plate(worn,brass,outline(15,22,3),4,1),translate(0,24,-60).multiply(rotX(-pi/2))),
  ];
  for (let i=0; i<6; i++) list.push(box(steel,iron,0,27,-67+i*3,14,.55,1));
  for (const [z,r] of [[-158,36],[-151,36],[-142,34],[-99,21],[-93,21],[-26,19],[63,19],[73,20]]) {
    list.push(turn(steel,0x565650,0,0,[[z-2,r-1],[z-1,r+.5],[z+1,r+.5],[z+2,r-1]],20));
  }
  for (let i=0; i<36; i++) {
    const scratch=mark(worn,rand()<.5?0x676158:0xe3d6bf,0,18.12,rand()*48-81,.3,rand()*10+1,rotX(-pi/2));
    list.push(place(scratch,new THREE.Matrix4().makeRotationZ(rand()*pi*2)));
  }
  return item(list,{},[0,0,-165]);
}

const pose = (position=origin(),rotation=origin(),parts={}) => ({position,rotation,parts});
const times = (v,t) => v.map(x=>x*t);
const ramp = (t,a,b) => {
  const u=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return u*u*(3-2*u);
};
const pulse = (t,a,b,c,d) => ramp(t,a,b)-ramp(t,c,d);

// Position and XYZ Euler deltas add to this camera-relative pose. Angles are
// radians, offsets are local [x,y,z] translations. Bounds are at rest.
// No hand is modelled: the guns and the torch sit low enough that the grip is
// below the bottom of the picture and the missing hand with it.
export function restPose(name) {
  switch (name) {
    case 'pistol': return pose([.148,-.2,-.295],[.045,.2,-.07]);
    case 'shotgun': return pose([.172,-.21,-.33],[.05,.13,-.07]);
    case 'axe':
    case 'fireAxe': return pose([.29,-.47,-.36],[-.56,.8,-.16]);
    case 'phone': return pose([.315,-.325,-.49],[-.37,-.32,-.14]);
    case 'flashlight': return pose([-.2,-.225,-.3],[.06,-.3,.18]);
    default: throw new RangeError('Unknown viewmodel ' + name);
  }
}

export function pistolFire(t) {
  const kick=pulse(t,0,.14,.14,.89)-.07*pulse(t,.56,.82,.82,1);
  const slide=pulse(t,0,.12,.17,.45);
  return pose(times([-.009,.016,.007],kick),times([.22,-.04,-.08],kick),{
    slide:{offset:[0,0,.031*slide]},hammer:{angle:1.22*slide-.23*pulse(t,0,.04,.04,.12)},
    trigger:{angle:-.25*pulse(t,0,.06,.37,.74)},
  });
}

export function pistolReload(t) {
  const hold=pulse(t,0,.23,.76,1), drop=pulse(t,.16,.4,.49,.68);
  const rack=pulse(t,.7,.81,.81,.9);
  return pose([-.03*hold,.115*hold-.01*rack,-.06*hold],[.2*hold,.98*hold,-.57*hold],{
    magazine:{offset:times([0,-.117,.0363],drop)},slide:{offset:[0,0,.031*rack]},
    hammer:{angle:1.22*rack},
  });
}

export function shotgunFire(t) {
  const kick=pulse(t,0,.12,.12,.91)-.06*pulse(t,.58,.85,.85,1);
  return pose(times([.008,.02,.016],kick),times([.22,-.05,.086],kick),{
    triggers:{angle:-.26*pulse(t,0,.07,.26,.7)},
  });
}

export function shotgunReload(t) {
  const open=pulse(t,.12,.3,.81,.92), hold=pulse(t,0,.26,.86,1);
  function shell(s) {
    const lift=pulse(t,.25,.31,.77,.81);
    const eject=ramp(t,.32,.48), insert=ramp(t,.51+(s+1)*.045,.71+(s+1)*.035);
    const out=eject-insert;
    // Clear the chambers before separating. Reuse each shell once offscreen.
    const free=Math.max(0,(out-.24)/.76);
    const lateral=-.16+s*.088+(-.18-s*.046)*ramp(t,.48,.51);
    return {offset:[lateral*free,.44*free,.022*lift+.23*out+.22*free]};
  }
  return pose([-.114*hold,.025*hold,0],[-.082*hold,.326*hold,-.231*hold],{
    barrels:{angle:-35*pi/180*open}, lever:{angle:.52*pulse(t,.02,.14,.77,.94)},
    shellLeft:shell(-1),shellRight:shell(1),
  });
}

function draw(t,position,rotation) {
  const low=1-ramp(t,0,.84)-.045*pulse(t,.58,.84,.84,1);
  return pose(times(position,low),times(rotation,low));
}
export const pistolDraw = t => draw(t,[.08,-.33,-.04],[-.9,.22,-.65]);
export const shotgunDraw = t => draw(t,[.1,-.39,-.04],[-.95,.3,-.24]);
export const axeDraw = t => draw(t,[.16,-.79,-.1],[-.43,.2,-.66]);

export function axeSwing(t) {
  const wind=pulse(t,0,.29,.32,.53), chop=pulse(t,.32,.55,.58,1);
  return pose([.079*wind-.36*chop,.159*wind+.097*chop,-.083*wind-.15*chop],
    [.43*wind-1.29*chop,.24*wind-.42*chop,-.2*wind+.92*chop]);
}

export function phoneRaise(t) {
  const up=ramp(t,0,.94);
  return pose([-.315*up,.305*up+.012*pulse(t,.42,.8,.8,1),.074*up],times([.29,.32,.14],up));
}

export function idleSway(time,moving=false) {
  const step=moving?Math.sin(time*4.7):0, bob=moving?Math.cos(time*9.4):0;
  return pose([.002*Math.sin(time*1.28)+.006*step,.003*Math.sin(time*1.65)-.005*bob,.002*bob],
    [.005*bob,.006*Math.cos(time*1.28),-.012*step]);
}

// ------------------------------------------------------------- in the game
// mount(name) builds an item once as meshes to hang on the camera, and set()
// poses it: the rest pose plus any number of the deltas above.

const BUILD = { pistol, shotgun, axe:fireAxe, phone, flashlight };
const AMBIENT = .2, SPILL = 1.1;  // of the lamplight they mirror, in the dark and by the flashlight
const REPEAT = 3.8, GRAIN = 2.6, CHECKS = 275;   // texture repeats per meter

// A canvas that starts plain and is painted once the photograph is in, so a
// material has its map (and its shader) from the first frame.
function painted(size,repeat,url,paint) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#ddd';
  ctx.fillRect(0,0,size,size);
  const t=new THREE.CanvasTexture(canvas);
  t.colorSpace=THREE.SRGBColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.repeat.setScalar(repeat);
  t.anisotropy=8;
  if (url) new THREE.ImageLoader().load(url,img=>{ ctx.drawImage(img,0,0,size,size); paint(ctx,size); t.needsUpdate=true; });
  else paint(ctx,size);
  return t;
}

// What the metal in the player's hands mirrors: a dark room with lamplight along
// the walls. The night sky the house uses would turn it green.
function lamplight() {
  const w=512, h=256, canvas=document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  const c=canvas.getContext('2d'), walls=c.createLinearGradient(0,0,0,h);
  for (const [at,color] of [[0,'#16181d'],[.3,'#3c3833'],[.47,'#a8967f'],[.56,'#6d5a48'],[.75,'#2a201a'],[1,'#120e0c']]) walls.addColorStop(at,color);
  c.fillStyle=walls;
  c.fillRect(0,0,w,h);
  for (let i=0; i<8; i++) {   // uneven: lamps, and the gaps between them
    const x=(i+.5)*w/8, lit=i%2===0, g=c.createRadialGradient(x,h*.42,0,x,h*.42,lit?26:44);
    g.addColorStop(0,lit?'rgba(255,238,212,1)':'rgba(8,8,10,.85)');
    g.addColorStop(1,lit?'rgba(255,214,160,0)':'rgba(8,8,10,0)');
    c.fillStyle=g;
    c.fillRect(0,0,w,h);
  }
  const t=new THREE.CanvasTexture(canvas);
  t.colorSpace=THREE.SRGBColorSpace;
  t.mapping=THREE.EquirectangularReflectionMapping;
  return t;
}

// A thing in the hand can be a hand's breadth from a lamp: it takes a part of
// what the room's lights give, and its brightest spots are eased off, so it is
// lit and never a white hole in the picture.
function soften(shader) {
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
	reflectedLight.directDiffuse *= 0.3;
	reflectedLight.directSpecular *= 0.6;`)
    .replace('#include <opaque_fragment>',`outgoingLight /= 1.0 + 0.9 * max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) );
#include <opaque_fragment>`);
}

let finishes;
function materials() {
  if (finishes) return finishes;
  const patina=painted(512,REPEAT,'./textures/metal/rusty_metal_02/rusty_metal_02_diff_1k.jpg',(c,n)=>{
    const pixels=c.getImageData(0,0,n,n), data=pixels.data;   // wear without the rust's color, which would turn blued steel green
    for (let i=0; i<data.length; i+=4) data[i]=data[i+1]=data[i+2]=160+.6*data[i];
    c.putImageData(pixels,0,0);
  });
  const relief=loadTexture('./textures/metal/rusty_metal_02/rusty_metal_02_nor_gl_1k.jpg');   // shared with the house: one image, one upload
  relief.repeat.setScalar(REPEAT);
  // the photographed grain lifted to a pale grey: the vertex colors tint it
  const grain=painted(1024,GRAIN,'./textures/wood/dark_wood/dark_wood_diff_1k.jpg',(c,n)=>{
    const pixels=c.getImageData(0,0,n,n), data=pixels.data;
    for (let i=0; i<data.length; i+=4) data[i]=data[i+1]=data[i+2]=60+1.12*data[i]+.66*data[i+1];
    c.putImageData(pixels,0,0);
  });
  const checks=painted(64,CHECKS,null,(c,n)=>{
    c.fillStyle='#f9ebd0';
    c.fillRect(0,0,n,n);
    c.strokeStyle='#a58a70';
    c.lineWidth=9;
    for (let i=-1; i<2; i++) for (const s of sides) {
      c.beginPath(); c.moveTo(i*n,0); c.lineTo((i+s)*n,n); c.stroke();
    }
  });
  const envMap=lamplight();
  const standard=opts=>new THREE.MeshStandardMaterial({vertexColors:true,envMap,envMapIntensity:AMBIENT,...opts});
  const metal=(metalness,roughness,k)=>standard({metalness,roughness,map:patina,normalMap:relief,
    normalScale:new THREE.Vector2(k,k)});
  finishes={
    gunMetal:metal(.8,.4,.28),wornMetal:metal(.8,.36,.18),
    rubber:metal(.08,.54,.13),blade:metal(.6,.34,.19),
    grip:standard({map:checks,roughness:.67}),wood:standard({map:grain,roughness:.56}),
    glassDark:standard({roughness:.3,transparent:true,opacity:.49,depthWrite:false}),
    emissive:new THREE.MeshBasicMaterial({vertexColors:true}),
  };
  for (const m of Object.values(finishes)) if (m.isMeshStandardMaterial) m.onBeforeCompile=soften;
  return finishes;
}

// The room gives back some of a flashlight's beam, and that is what shows the
// player their own hands: k is how much of the beam there is, 0 to 1.
export function spill(k) {
  for (const m of Object.values(materials())) if ('envMapIntensity' in m) m.envMapIntensity=AMBIENT+SPILL*k;
}

// Held things are drawn into the nearest sliver of the depth buffer: they hide
// each other as usual, but no wall, door or creature can cut into them however
// close it is.
const SLIVER = .06;
export function inFront(mesh) {
  mesh.onBeforeRender=renderer=>renderer.getContext().depthRange(0,SLIVER);
  mesh.onAfterRender=renderer=>renderer.getContext().depthRange(0,1);
  mesh.renderOrder=20;
  mesh.frustumCulled=false;
  return mesh;
}

// own holds materials for slots that are not the kit's (the phone's screen).
export function mount(name,own={}) {
  const model=BUILD[name](), rest=restPose(name), mats={...materials(),...own};
  const root=new THREE.Group(), joints={}, meshes={};
  function attach(parent,slots,pivot=origin()) {
    for (const [slot,g] of Object.entries(slots)) {
      const mesh=inFront(new THREE.Mesh(g,mats[slot]));
      mesh.position.fromArray(pivot).negate();
      parent.add(mesh);
      meshes[slot]??=mesh;
    }
  }
  attach(root,model.slots);
  for (const [key,{slots,pivot,axis}] of Object.entries(model.parts)) {
    const joint=new THREE.Group();
    joint.position.fromArray(pivot);
    root.add(joint);
    attach(joint,slots,pivot);
    joints[key]={joint,pivot,axis:new THREE.Vector3(...axis)};
  }
  if (joints.barrels) {   // the shells ride in the barrels
    const chambers=new THREE.Group();
    chambers.position.fromArray(joints.barrels.pivot).negate();
    chambers.add(joints.shellLeft.joint,joints.shellRight.joint);
    joints.barrels.joint.add(chambers);
  }
  function set(...deltas) {
    const p=[...rest.position], r=[...rest.rotation];
    for (const d of deltas) for (let i=0; i<3; i++) { p[i]+=d.position[i]; r[i]+=d.rotation[i]; }
    root.position.fromArray(p);
    root.rotation.set(...r);
    for (const [key,{joint,pivot,axis}] of Object.entries(joints)) {
      const at=[...pivot];
      let angle=0;
      for (const d of deltas) {
        const move=d.parts?.[key];
        if (!move) continue;
        if (move.offset) for (let i=0; i<3; i++) at[i]+=move.offset[i];
        angle+=move.angle??0;
      }
      joint.position.fromArray(at);
      joint.quaternion.setFromAxisAngle(axis,angle);
    }
  }
  set();
  return {root,meshes,muzzle:model.muzzle,set};
}

// A spent pistol case, long axis along Z.
export function spentCase() {
  const {wornMetal:g}=turn(worn,brass,0,0,[[-10,0],[-10,5],[8,5],[9,4.4],[9,0]],8);
  return inFront(new THREE.Mesh(g,materials().wornMetal));
}

// The burst at a muzzle: two crossed sheets along the barrel and one across it,
// additive, so it lights nothing and needs no light of its own.
export function muzzleFlash() {
  const n=128, canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const c=canvas.getContext('2d'), rand=random(7);
  c.translate(n/2,n/2);
  c.globalCompositeOperation='lighter';
  function glow(r,stops) {
    const g=c.createRadialGradient(0,0,0,0,0,r);
    stops.forEach(([at,color])=>g.addColorStop(at,color));
    c.fillStyle=g;
  }
  glow(n*.3,[[0,'rgba(255,240,205,1)'],[.35,'rgba(255,190,95,.6)'],[1,'rgba(255,90,20,0)']]);
  c.fillRect(-n/2,-n/2,n,n);
  for (let i=0; i<9; i++) {   // ragged tongues, no two the same
    const a=i/9*2*pi+rand()*.5, long=n*(.26+.23*rand()), wide=.09+.13*rand();
    glow(long,[[0,'rgba(255,225,165,.9)'],[.5,'rgba(255,150,55,.45)'],[1,'rgba(255,80,10,0)']]);
    c.beginPath();
    c.moveTo(0,0);
    c.quadraticCurveTo(Math.cos(a-wide)*long*.6,Math.sin(a-wide)*long*.6,Math.cos(a)*long,Math.sin(a)*long);
    c.quadraticCurveTo(Math.cos(a+wide)*long*.6,Math.sin(a+wide)*long*.6,0,0);
    c.fill();
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  const material=new THREE.MeshBasicMaterial({map,color:new THREE.Color(5,4.2,3.2),transparent:true,
    blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,fog:false});
  const across=new THREE.PlaneGeometry(.15,.15), along=new THREE.PlaneGeometry(.24,.1);
  const group=new THREE.Group();
  group.add(inFront(new THREE.Mesh(across,material)));
  for (let i=0; i<2; i++) {
    const sheet=inFront(new THREE.Mesh(along,material));
    sheet.rotation.set(i*pi/2,pi/2,0,'ZYX');
    sheet.position.z=-.07;
    group.add(sheet);
  }
  return group;
}
