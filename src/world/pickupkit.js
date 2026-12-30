// Place at the center of the footprint on Y=0. Wall items use the center
// of their back on Z=0. Front +Z. All returned coordinates and UV distances
// are meters, except paper, label and screen which take full 0..1 artwork.
// Use double-sided glass and paper (negative polygon offset for flush decals),
// vertex colors on tinted slots (including gummy), transparent amber glass for
// the bottle and clear glass elsewhere. Render torn cardboard double-sided.
import * as THREE from 'three';
import { place, mergeSlots } from './archkit.js';

const { PI, cos, sin } = Math;
const flat = -PI/2, tau = 2*PI, sides = [-1,1];
const vec = a => new THREE.Vector3(...a);
const steel = 'metal', wood = 'trimWood', brass = 'brass', iron = 'iron';

// Shop dimensions are in mm. Keep the small profile and stamping details
// legible, then convert once at the boundary of each assembly.
function part(slot, g, color) {
  if (color !== undefined) {
    const tint = new THREE.Color(color);
    const data = new Float32Array(3*g.attributes.position.count);
    for (let i=0; i<data.length; i+=3) tint.toArray(data,i);
    g.setAttribute('color',new THREE.BufferAttribute(data,3));
  }
  return { [slot]:g };
}

function at(slots,x,y,z,pitch=0,yaw=0,roll=0) {
  const rotation = new THREE.Euler(pitch,yaw,roll,'YXZ');
  return place(slots,new THREE.Matrix4().makeRotationFromEuler(rotation).setPosition(x,y,z));
}

function surface(p,uv,index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function box(slot,x,y,z,w,h,d,color) {
  const g = new THREE.BoxGeometry(w,h,d).translate(x,y,z);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) {
    const axis = Math.floor(i/8);
    uv.setXY(i,uv.getX(i)*(axis===0 ? d : w)/1000,uv.getY(i)*(axis===1 ? d : h)/1000);
  }
  return part(slot,g,color);
}

function print(slot,x,y,z,w,h,pitch=0) {
  return part(slot,new THREE.PlaneGeometry(w,h).rotateX(pitch).translate(x,y,z));
}

// Stitch cross sections from bottom to top. Rings start on the back seam.
// A single point is a pole. Split rows at changes in slope for crisp rims.
function skin(slot,rings,color) {
  const p = [], uv = [], index = [], seams = [];
  const n = Math.max(...rings.map(r => r.length));
  let v = 0;
  for (let k=1; k<rings.length; k++) {
    const a = rings[k-1], b = rings[k], base = p.length/3;
    const next = v+vec(a[0]).distanceTo(vec(b[0]))/1000;
    for (const r of [a,b]) {
      if (r.length===1) {
        const [x,y,z] = r[0];
        p.push(x,y,z);
        uv.push(x/1000,z/1000);
        continue;
      }
      let u = 0;
      seams.push(p.length/3);
      for (let i=0; i<=n; i++) {
        const pt = r[i%n];
        if (i) u += vec(pt).distanceTo(vec(r[i-1]))/1000;
        p.push(...pt);
        if (a.length===1 || b.length===1) uv.push(pt[0]/1000,pt[2]/1000);
        else if (slot==='label') uv.push(i/n,r===a ? 0 : 1);
        else uv.push(u,r===a ? v : next);
      }
    }
    for (let i=0; i<n; i++) {
      const lo = base+i, hi = lo+(a.length===1 ? 1 : n+1);
      if (a.length>1) index.push(lo,lo+1,b.length===1 ? base+n+1 : hi);
      if (b.length>1) index.push(hi,a.length===1 ? base : lo+1,hi+1);
    }
    v = next;
  }
  const g = surface(p,uv,index);
  const normals = g.attributes.normal;
  for (const i of seams) {
    const sum = new THREE.Vector3().fromBufferAttribute(normals,i);
    sum.add(new THREE.Vector3().fromBufferAttribute(normals,i+n)).normalize();
    for (const j of [i,i+n]) normals.setXYZ(j,sum.x,sum.y,sum.z);
  }
  return part(slot,g,color);
}

// Profile entries [radius, height, optional depth radius].
function turn(slot,x,z,profile,n=12,color) {
  const rings = profile.map(([r,y,d=r]) => !r ? [[x,y,z]] :
    Array.from({length:n},(_,i) => [x-r*sin(tau*i/n),y,z-d*cos(tau*i/n)]));
  return skin(slot,rings,color);
}

function disc(slot,x,y,z,r,h,n=12,color) {
  return turn(slot,x,z,[[0,y],[r,y],[r,y+h],[0,y+h]],n,color);
}

function rod(slot,a,b,r,n=6,color) {
  const dir = vec(b).sub(vec(a)), h = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
  return place(disc(slot,0,0,0,r,h,n,color),new THREE.Matrix4().makeRotationFromQuaternion(q).setPosition(...a));
}

function wire(slot,points,r,n=4,color) {
  return mergeSlots(points.slice(1).map((p,i) => rod(slot,points[i],p,r,n,color)));
}

function loop(slot,x,y,z,r,t,n=14,pitch=flat) {
  const g = new THREE.TorusGeometry(r,t,5,n).rotateX(pitch).translate(x,y,z);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getX(i)*tau*r/1000,uv.getY(i)*tau*t/1000);
  return part(slot,g);
}

// Cut an XY outline from stock centered on z. Preserve flat faces on
// silhouette edges, including concave outlines like the axe and grips.
function cut(slot,outline,depth,z=0,color) {
  const points = outline.map(p => new THREE.Vector2(...p));
  if (THREE.ShapeUtils.isClockWise(points)) points.reverse();
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points),{depth,bevelEnabled:false});
  g.translate(0,0,z-depth/2);
  const uv = g.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getX(i)/1000,uv.getY(i)/1000);
  g.setIndex(Array.from({length:uv.count},(_,i) => i));
  return part(slot,g,color);
}

function finish(parts,{wall=false,axe,moving={}}={}) {
  const units = new THREE.Matrix4().makeScale(.001,.001,.001);
  const slots = place(mergeSlots(parts),units);
  const bounds = new THREE.Box3();
  function measure(group,pivot=[0,0,0]) {
    for (const g of Object.values(group)) {
      g.computeBoundingBox();
      bounds.union(g.boundingBox.clone().translate(vec(pivot)));
    }
  }
  measure(slots);
  const result = {slots,bounds};
  if (axe) {
    result.axe = place(mergeSlots(axe),units);
    measure(result.axe);
  }
  for (const [name,{parts,pivot}] of Object.entries(moving)) {
    const child = {slots:place(mergeSlots(parts),units),pivot:vec(pivot).multiplyScalar(.001).toArray()};
    result[name] = child;
    measure(child.slots,child.pivot);
  }
  const delta = bounds.getCenter(new THREE.Vector3()).negate();
  if (wall) delta.z = -bounds.min.z;
  else delta.y = -bounds.min.y;
  bounds.translate(delta);
  for (const group of [slots,result.axe ?? {}]) {
    for (const g of Object.values(group)) g.translate(delta.x,delta.y,delta.z);
  }
  for (const name of Object.keys(moving)) result[name].pivot = vec(result[name].pivot).add(delta).toArray();
  result.glowAt = wall ? [0,0,bounds.max.z+.06] : [0,bounds.max.y+.045,0];
  return result;
}

export function batteryCells({count=2}={}) {
  if (!Number.isInteger(count) || count<1 || count>3) throw new RangeError('Supply 1 to 3 cells');
  const cell = mergeSlots([
    turn(steel,0,0,[[0,0],[16,0],[17,2],[17,4]],12),
    turn('label',0,0,[[17,4],[17,53]],12),
    turn('red',0,0,[[17,53],[17,58],[15,60],[0,60]],12),
    turn(iron,0,0,[[10,60],[10,61],[6,61]],8),
    turn(steel,0,0,[[6,61],[6,64],[0,64]],10),
  ]);
  const parts = [cell];
  if (count>=2) parts.push(at(cell,37,0,-8,0,.35));
  if (count>=3) parts.push(at(cell,-16,17,42,0,0,-PI/2));
  return finish(parts);
}

export function pillBottle({spilled=false}={}) {
  const parts = [
    turn('glass',0,0,[[0,0],[24,0],[27,4],[27,68],[25,75],[15,83],[15,92],
      [18,93],[18,99],[12,99],[12,90]],12),
    turn('label',0,0,[[27.35,24],[27.35,65]],12),
  ];
  const cork = turn('cardboard',0,0,[[0,0],[12,0],[15,13],[15,20],[0,20]],10);
  parts.push(spilled ? at(cork,45,0,-4) : at(cork,0,90,0));
  const pill = turn('pillWhite',0,0,[[0,0],[6,0],[6,4],[0,5]],9);
  for (const [x,y,z] of [[-10,3,10],[4,3,12],[13,3,1],[-3,8,12],[9,8,9]]) {
    parts.push(at(pill,x,y,z));
  }
  if (spilled) for (const [x,z] of [[35,27],[58,17],[52,42],[13,39]]) parts.push(at(pill,x,0,z));
  return finish(parts);
}

function carton(w,h,d) {
  const lid = mergeSlots([box('cardboard',0,d/2,0,w, d,1.4),
    box('cardboard',0,d+3.8,-1,w-3,8,1.6)]);
  return [
    box('cardboard',0,1,0,w,2,d),
    box('cardboard',0,h/2,d/2,w,h,1.4),
    print('label',0,h/2,d/2+1,w-5,h-4),
    box('cardboard',0,h/2,-d/2,w,h,1.4),
    ...sides.map(s=>box('cardboard',s*(w/2-.7),h/2,0,1.4,h,d)),
    at(lid,0,h,-d/2,-.46),
  ];
}

export function pistolRounds() {
  const parts = carton(70,24,30);
  const round = mergeSlots([
    turn(brass,0,0,[[0,0],[5.6,0],[5.6,22],[4.8,23]],6),
    turn(steel,0,0,[[4.8,23],[4.5,28],[2.8,32],[0,33]],6,0xec9871),
  ]);
  const tip = mergeSlots([turn(brass,0,0,[[5.6,0],[5.6,23],[4.8,23]],6),
    turn(steel,0,0,[[4.8,23],[4.5,28],[0,33]],6,0xec9871)]);
  for (let i=0; i<5; i++) for (const z of [-7,7]) parts.push(at(tip,13*(i-2),2,z));
  parts.push(at(round,-29,4.85,35,0,.15,-PI/2),at(round,29,4.85,50,0,.2,PI/2));
  return finish(parts);
}

export function shotgunShells() {
  const parts = carton(99,51,51);
  const shell = mergeSlots([
    turn(brass,0,0,[[0,0],[11,0],[11,3],[10,3],[10,17]],8),
    turn('red',0,0,[[10,17],[10,65],[8,67],[0,67]],8),
  ]);
  const head = mergeSlots([
    turn(brass,0,0,[[10,0],[10,61],[11,64],[0,64]],6),
    turn(steel,0,0,[[3.6,64],[0,64.5]],8),
  ]);
  for (const x of [-36,-12,12,36]) for (const z of [-12,12]) parts.push(at(head,x,2,z));
  parts.push(at(shell,68,0,11),at(shell,51,0,39),at(shell,-36,11,54,0,.16,-PI/2));
  return finish(parts);
}

function keyBlade(slot,length,r) {
  const x = length-9;
  return [
    rod(slot,[0,r*1.15,0],[length,r*1.15,0],r,10),
    ...[6,14,x-19].map(t=>rod(slot,[t-1.6,r*1.15,0],[t+1.6,r*1.15,0],r*1.15,8)),
    at(cut(slot,[[x-10,0],[x+6,0],[x+6,-17],[x+1,-17],[x+1,-10],
      [x-3,-10],[x-3,-14],[x-10,-14]],r*1.6),0,r,0,flat),
  ];
}

export function studyKey() {
  return finish([
    ...keyBlade(brass,70,3.2),loop(brass,-12,3.6,0,13,3.6,16),
    wire('fabric',[[-23,3,-7],[-34,1.1,-7],[-48,1.1,7],[-38,1.1,26],
      [-17,2.2,34],[-31,1.1,19],[-26,1.1,5],[-23,3,-7]],.95,4,0xc8aa74),
    box('cardboard',15,.55,36,80,1.1,31),
    print('paper',15,1.2,36,80,31,flat),
    loop(brass,-17,1.85,34,3,1,8),
  ]);
}

export function cellarKey() {
  const parts = keyBlade(iron,120,5);
  for (const [x,z] of [[-27,0],[-10,15],[-10,-15]]) parts.push(loop(iron,x,5,z,12,3.5,10));
  parts.push(loop(iron,-57,4,8,24,3.2,15),disc(iron,-9,0,0,7,10,8));
  return finish(parts);
}

// Page grid with continuous print coordinates across the lifted corner.
function sheet(w,h,pinned) {
  const p = [], uv = [], index = [];
  for (let j=0; j<=8; j++) for (let i=0; i<=6; i++) {
    const u = i/6, v = j/8;
    const curl = Math.max(0,u-v-.56)**2;
    const lift = curl*128+(pinned ? .65+(1-v)*6 : 0);
    const x = (u-.5)*w-curl*37, y = (v-.5)*h+curl*32;
    p.push(...(pinned ? [x,y,lift] : [x,lift,-y]));
    uv.push(u,v);
    const k = j*7+i;
    if (i<6 && j<8) index.push(k,k+1,k+7,k+7,k+1,k+8);
  }
  return part('paper',surface(p,uv,index));
}

export function note({kind='page'}={}) {
  switch (kind) {
    case 'folded':
      return finish([
        box('cardboard',0,1,0,184,2,102,0xfff1ca),
        print('paper',0,2.2,0,184,102,flat),
        at(cut('plaster',[[-92,51],[92,51],[0,-12]],.7,0,0xe7d6af),0,2.8,0,flat),
        disc('red',0,3,11,12,3,12),loop('red',0,6,11,8,1,10),
      ]);
    case 'photo':
      return finish([box('cardboard',0,.4,0,137,.8,151),print('paper',0,.9,0,137,151,flat)]);
    case 'pinned':
      return finish([sheet(204,272,true),rod(iron,[0,118,0],[0,118,9],2),
        rod(steel,[0,118,9],[0,118,12],6,9)],{wall:true});
    case 'scrawl':
      // Use a transparent mask. All flush paper needs negative polygonOffset.
      return finish([print('paper',0,0,0,515,197)],{wall:true});
    case 'page':
      return finish([sheet(202,268,false)]);
    default: throw new RangeError('Unknown note kind '+kind);
  }
}

// The top is horizontal. Position a page at [0,1.03,0] on the reading shelf.
export function noteStand() {
  const parts = [
    turn(wood,0,0,[[0,0],[174,0],[174,19],[151,35],[56,51],[39,86],
      [39,129],[24,153],[19,846],[38,888],[38,932],[91,995],[0,995]],12),
    box(wood,0,1012.5,0,413,35,335),box(brass,0,1009,0,415,5,337),
  ];
  return finish(parts);
}

// The axe shares the mount's local space. Remove just result.axe on pickup.
export function fireAxeMount() {
  const parts = [
    box(brass,0,192,4,354,84,8),print('label',0,192,8.5,346,76),
  ];
  for (const x of [-260,175]) {
    const seat = x<0 ? -31 : -14;
    parts.push(box(iron,x,5,7,46,143,14),box(iron,x,seat-7,43,29,14,76),
      box(iron,x,seat+17,76,29,59,12));
    for (const y of [-52,57]) parts.push(rod(steel,[x,y,14],[x,y,18],6,8));
  }
  const axe = [
    cut(wood,[[-445,28],[-410,31],[-353,16],[-214,13],[115,31],[296,20],[315,10],
      [315,-22],[152,-13],[-211,-32],[-350,-27],[-404,-15],[-438,-24]],35,43,0xffc690),
    cut('red',[[260,3],[267,76],[288,138],[314,97],[327,36],[327,-13],
      [360,-73],[383,-106],[186,-106],[224,-72]],49,43),
    cut(steel,[[186,-106],[383,-106],[389,-125],[330,-132],[253,-131],[176,-124]],32,43),
    box(iron,289,3,43,53,39,51),
    rod(brass,[289,3,68],[289,3,72],9,10),
    rod(iron,[-422,1,60],[-422,1,62],8,10),
  ];
  return finish(parts,{wall:true,axe});
}

function trigger(x,y,z) {
  return [
    wire(steel,[[x-22,y,z],[x-22,y-18,z],[x-14,y-24,z],[x+17,y-24,z],
      [x+23,y-19,z],[x+23,y,z]],2.8,5),
    wire(iron,[[x-6,y+1,z],[x-6,y-10,z],[x,y-17,z]],3,5),
  ];
}

export function pistolOnSurface() {
  // Build the profile upright first, then lay it down on the grip panel.
  const parts = [
    cut(iron,[[-100,34],[-92,42],[112,42],[112,14],[-94,14]],28),
    box(steel,11,38,0,198,10,23),
    cut(steel,[[-101,16],[107,16],[105,5],[35,3],[24,-6],[-29,-6],
      [-48,-101],[-94,-101],[-73,-10],[-78,2],[-104,5]],25),
    cut(wood,[[-69,1],[-33,-4],[-51,-94],[-90,-94]],34,0,0xdd9572),
    box(iron,-72,-101,0,50,7,32),box(iron,-79,46,0,14,8,20),
    box(steel,101,46,0,7,8,5),box(steel,34,29,14,48,16,2),
    rod(steel,[109,27,0],[116,27,0],10,10),rod(iron,[116,27,0],[117,27,0],7,10),
    ...trigger(-7,-5,0),
  ];
  for (let i=0; i<7; i++) parts.push(box(steel,-86+i*5,27,14,2,20,1.5));
  for (const [x,y] of [[-56,-16],[-71,-80],[-60,7]]) {
    parts.push(rod(steel,[x,y,12],[x,y,18],3.6,8));
  }
  parts.push(wire(steel,[[-96,23,0],[-111,31,0],[-106,42,0]],5));
  return finish([at(mergeSlots(parts),0,0,0,flat)]);
}

export function shotgunOnRack({wall=true}={}) {
  const parts = [
    cut(wood,[[-553,25],[-320,36],[-253,11],[-158,26],[-148,-26],[-232,-31],
      [-270,-71],[-312,-61],[-299,-31],[-540,-105]],49,60),
    cut(iron,[[-565,25],[-551,25],[-539,-105],[-553,-105]],52,60),
    cut(steel,[[-194,26],[-52,26],[-65,-19],[-92,-34],[-180,-29]],52,60),
    cut(wood,[[-61,-1],[204,-1],[184,-22],[42,-35],[-61,-23]],46,60),
    box(iron,255,29,60,608,5,10),box(brass,531,35,60,6,9,6),
    ...trigger(-158,-28,60),
  ];
  for (const z of [47,73]) {
    parts.push(rod(iron,[-55,15,z],[560,15,z],13,12),
      rod(steel,[554,15,z],[561,15,z],13.5,8),rod(iron,[561,15,z],[562,15,z],10,8));
  }
  for (const x of [-162,-93]) parts.push(rod(brass,[x,-5,86],[x,-5,89],6,8));
  if (!wall) return finish([at(mergeSlots(parts),0,0,0,flat)]);
  for (const [x,y] of [[-378,-66],[294,-8]]) {
    parts.push(box(wood,x,y+10,8,49,116,16),
      rod(brass,[x,y,16],[x,y,104],10,8),rod(brass,[x,y,104],[x,y+37,104],10,8));
  }
  return finish(parts,{wall});
}

function rounded(w,h,r) {
  const points = [];
  for (let i=0; i<4; i++) for (let j=0; j<4; j++) {
    const a = (i+j/3)*PI/2;
    points.push([(w/2-r)*(i===0||i===3 ? 1 : -1)+r*cos(a),
      (h/2-r)*(i<2 ? 1 : -1)+r*sin(a)]);
  }
  return points;
}

export function phoneOnSurface() {
  const parts = [
    cut(iron,rounded(74,151,13),18),
    cut(steel,rounded(75,152,14),3,6),
    cut(iron,rounded(71,148,12),3,10,0x828282),
    print('screen',0,10,11.7,61,91),
    box(steel,0,64,12,26,4,1),
    box(iron,0,-46,12,25,16,2),box(steel,0,-46,13,15,9,2),
    box(iron,-22,85,-2,10,29,10),box(steel,-22,96,-2,11,4,11),
  ];
  for (const s of sides) parts.push(box(s<0 ? 'paintWood' : 'red',s*23,-46,12,15,10,2));
  for (let i=0; i<6; i++) parts.push(box(steel,(i%3-1)*20,-59-8*Math.floor(i/3),12,14,5,2));
  return finish([at(mergeSlots(parts),0,0,0,flat)]);
}

export function lantern() {
  const parts = [
    turn(iron,0,0,[[0,0],[75,0],[76,10],[66,16],[55,54],[44,61],[0,61]],10),
    turn(brass,0,0,[[58,47],[58,54],[44,62],[36,76],[0,76]],10),
    turn('glass',0,0,[[30,76],[50,95],[55,126],[36,217]],12),
    turn('emissive',0,0,[[0,76],[16,88],[11,112],[0,148]],6),
    turn(iron,0,0,[[36,212],[60,217],[60,224],[35,242],[31,268],[44,276],[0,281]],10),
    loop(brass,0,293,0,14,3,8,0),
  ];
  for (const s of sides) {
    parts.push(wire(iron,[[s*57,31,0],[s*78,66,0],[s*78,215,0],[s*31,254,0]],9,4),
      rod(brass,[s*30,70,21],[-s*37,219,37],2.2,4));
  }
  const bail = Array.from({length:6},(_,i)=>[82*cos(i*PI/5),213+154*sin(i*PI/5),0]);
  parts.push(wire(iron,bail,3.7));
  return finish(parts);
}

export function matchbook() {
  const parts = [
    box('cardboard',0,1,0,56,2,62),box('red',0,5.5,24,56,3,14),
    box(iron,0,7.3,24,46,.8,6),box('cardboard',0,5,-31,56,10,2),
    at(mergeSlots([box('cardboard',0,29,0,56,58,1.5),
      print('label',0,29,1,55,57)]),0,10,-31,-.97),
  ];
  for (let i=-4; i<=4; i++) {
    parts.push(box('plaster',i*5,3,5,3.6,2,45),box('red',i*5,3.5,-20,4.4,3,7));
  }
  return finish(parts);
}

// Both hands point towards twelve (-Z). Rotate about local Y at each pivot.
export function pocketWatch() {
  const hand = (length,y) => ({
    pivot:[0,y,0],
    parts:[at(cut(iron,[[-1,-6],[-1.3,6],[-2.2,length*.66],[0,length],
      [2.2,length*.66],[1.3,6],[1,-6]],.6),0,0,0,flat)],
  });
  const parts = [
    turn(brass,0,0,[[0,0],[28,0],[34,4],[34,10],[31,14],[28,14],[28,10]],18),
    disc('plaster',0,8,0,28,2,20),disc(brass,0,10,0,2,4,8),
    rod(brass,[0,7,-32],[0,7,-43],5,8),loop(brass,0,7,-50,10,2.5,12),
  ];
  for (let i=0; i<12; i++) {
    parts.push(at(box(iron,0,10.3,-23,i%3 ? 1.3 : 2.4,.5,i%3 ? 4 : 7),0,0,0,0,i*PI/6));
  }
  return finish(parts,{moving:{hourHand:hand(16,11),minuteHand:hand(24,12)}});
}

export function gummyBag() {
  const parts = [];
  // The gussets collapse near the crimp, then bulge and split at the mouth.
  const cross = [[-47,4],[-42,1],[43,1],[47,7],[43,27],[32,32],[-32,32],[-46,25]];
  const rings = [-75,-52,9,49].map((z,k) => cross.map(([x,y],i) =>
    [x+(k===3 ? sin(i*7)*4 : 0),k===0 ? 4+y*.06 : y,z+(k===3 ? sin(i*5)*10 : 0)]));
  // Each section runs counterclockwise looking down +Z towards the seam.
  const torn = rings[3].flatMap(([x,y,z],i) => {
    const [a,b,c] = rings[3][(i+1)%cross.length];
    return [[x,y,z],[(x+a)/2,(y+b)/2,(z+c)/2+(i%2 ? 11 : -8)]];
  });
  const mouth = rings[2].flatMap(([x,y,z],i) => {
    const [a,b] = rings[2][(i+1)%cross.length];
    return [[x,y,z],[(x+a)/2,(y+b)/2,z]];
  });
  parts.push(skin('cardboard',rings.slice(0,3)),skin('cardboard',[mouth,torn]),
    box('red',0,4,-75,95,5,9),
    print('label',0,32.2,-21,63,59,flat));
  const colors = [0xff4026,0xe6bb09,0x81c333,0xe12a5a];
  for (const [i,[x,z]] of [[-31,51],[-4,43],[19,50],[5,65],[42,77],[-28,91],[13,101]].entries()) {
    parts.push(turn('gummy',x,z,[[0,0],[8,0,10],[10,6,12],[7,13,9],[0,14]],8,colors[i%4]));
  }
  return finish(parts);
}

// Lid is closed at zero rotation. Rotate about local X by -1.8 to open.
export function musicBox() {
  const parts = [
    box(wood,0,12,0,212,24,147),box(brass,0,21,0,214,4,149),
    box('fabric',0,39,0,190,32,125,0x9f3041),
    box(brass,0,60,74,28,32,5),box(iron,0,61,77,6,13,3),
  ];
  for (const s of sides) {
    parts.push(box(wood,0,49,s*68,208,51,11),box(wood,s*99,49,0,10,51,125),
      box(brass,0,73,s*68,209,4,12),box(brass,s*99,72.9,0,11,4,125),
      rod(brass,[s*65-12,75,-73],[s*65+12,75,-73],5,8));
  }
  parts.push(rod(brass,[-94,58,-23],[94,58,-23],16,12),box(iron,0,61,34,151,11,13));
  for (let i=0; i<13; i++) parts.push(box(steel,i*11-66,68,17,7,3,43));
  for (let i=0; i<12; i++) {
    parts.push(box(brass,i*12-66,73,-23+6*sin(i*12.8),3,6,3));
  }
  const lid = {
    pivot:[0,75,-73],
    parts:[
      box(wood,0,12,73,211,20,148),box(wood,0,25,73,194,9,133),
      box(brass,0,2,73,212,4,149),box('fabric',0,-1,73,191,4,129,0x9f3041),
      at(print('label',0,0,0,164,106),0,-3.2,73,PI/2),
    ],
  };
  return finish(parts,{moving:{lid}});
}

// One to eighteen letters, read across the upper row first. The label has
// one six-index group per letter in reading order. Bind an array
// of materials or use label.userData.letters to fill a custom atlas.
export function toyBlocks({word='PEAL'}={}) {
  const letters = Array.from(word.toUpperCase());
  if (!letters.length || letters.length>18) throw new RangeError('Supply 1 to 18 letters');
  const parts = [], top = Math.floor(letters.length/2);
  for (let i=0; i<letters.length; i++) {
    const upper = i<top;
    const columns = upper ? top : letters.length-top;
    const x = ((upper ? i : i-top)-(columns-1)/2)*65;
    const block = mergeSlots([
      box('paintWood',0,32,0,64,64,64,[0xa32b21,0x38645f,0xd49c49,0x4f6374][i%4]),
      box('plaster',0,32,32,56,56,1),print('label',0,32,32.7,54,54),
      box('plaster',0,63.5,0,54,1.4,54),
    ]);
    parts.push(at(block,x,upper ? 64.2 : 0,0));
  }
  const result = finish(parts), g = result.slots.label;
  g.userData.letters = letters;
  letters.forEach((_,i)=>g.addGroup(i*6,6,i));
  return result;
}

export function childShoe() {
  // A high lace-up boot with a separate sole and tongue.
  const sole = [[-24,-68],[22,-68],[32,-47],[31,-12],[38,21],[38,57],[29,78],
    [12,86],[-15,86],[-30,80],[-39,63],[-38,28],[-29,-15],[-31,-48]];
  const section = (y,w,d,z) => sole.map(([x,t])=>[x*w,y,t*d+z]).reverse();
  const parts = [
    skin(iron,[section(0,.99,.99,0),section(11,1,1,0),section(15,.95,.96,0)]),
    at(cut(iron,sole,3),0,1.5,0,PI/2),
    skin('fabric',[section(15,.97,.96,0),section(33,.95,.94,-1),
      section(44,.91,.85,-6),section(53,.83,.53,-25),section(81,.88,.46,-34),
      section(90,.91,.47,-34),section(90,.74,.4,-34),section(48,.67,.38,-34)],0x954d36),
    disc(iron,0,44,-31,24,5,12),
    box('fabric',0,65,5,34,46,7,0x703024),
  ];
  for (let i=0; i<4; i++) {
    const y = 47+i*10, z = [51,23,17,12][i];
    for (const s of sides) {
      parts.push(rod('plaster',[s*20,y,z],[-s*20,y+9,[23,17,12,10][i]],2,5),
        rod(brass,[s*20,y,z-13],[s*20,y,z+1],3.5,4));
    }
  }
  return finish(parts);
}

export function locket() {
  const parts = [
    loop(brass,24,4,-26,6,1.6,9),rod(brass,[0,4,-10],[0,4,10],3,8),
    print('paper',-24,4.2,0,26,26,flat),
  ];
  for (const x of [-24,24]) {
    parts.push(turn(brass,x,0,[[0,0],[20,0],[23,3],[23,6],[19,6],[19,4],[0,4]],16));
  }
  parts.push(wire(brass,[[24,4,-30],[41,1,-41],[34,1,-59],[10,1,-63],
    [-6,1,-48],[9,1,-37],[24,4,-30]],1));
  return finish(parts);
}
