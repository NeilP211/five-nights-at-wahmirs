// Metres, Y up. Props face +Z with the origin at floor centre unless noted.
import * as THREE from 'three';
import { mergeSlots, place, stairFlight } from './archkit.js';

const pi = Math.PI, sides = [-1, 1], wood = 'trimWood';
const move = (x,y,z,yaw=0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x,y,z);
const distance = (a,b) => Math.hypot(...a.map((v,i) => v-b[i]));

function randomSource(seed) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n,1664525) + 1013904223) >>> 0) / 4294967296);
}

// Dressed stone is not one grey: every block came out of the quarry a little
// lighter or darker, warmer or colder than its neighbour. The tone of the block
// at a place, as [r, g, b] about 1, to multiply the stone's own colour by.
const hash = (x,y,z,k) => { const s = Math.sin(x*12.9898+y*78.233+z*37.719+k*5.17)*43758.5453; return s-Math.floor(s); };
function toneAt(x,y,z,lift=1) {
  const light = lift*(.74+.34*hash(x,y,z,0)), warm = .05*(hash(x,y,z,1)-.5);
  return [light*(1+warm),light,light*(1-1.6*warm)];
}
const JOINT = .3;             // how much of that is left at the bottom of a joint
const dim = (tone,k) => tone.map(v => v*k);

// Independent face vertices keep the masonry edges sharp. Explicit UVs unwrap
// continuous surfaces such as vaults, barrel staves and sloping brick walls.
// A face or a box may carry a tone ([r, g, b], or one per corner for a face):
// then its slot gets a colour per vertex, white where none was given, and a
// face with no UVs of its own starts its grain somewhere else than the last.
class Masonry {
  buffers = new Map();
  parts = [];

  face(slot, a,b,c,d, uv, tone) {
    if (!this.buffers.has(slot)) this.buffers.set(slot,{ p:[], uv:[], index:[], rgb:[], toned:false });
    const buf = this.buffers.get(slot), i = buf.p.length/3;
    buf.p.push(...a,...b,...c);
    buf.index.push(i,i+1,i+2);
    if (d) {
      buf.p.push(...d);
      buf.index.push(i,i+2,i+3);
    }
    if (uv) buf.uv.push(...uv);
    else {
      const u = distance(a,b), v = distance(a,d || c);
      const s = tone ? 3*hash(...a,2) : 0, t = tone ? 3*hash(...a,3) : 0;
      buf.uv.push(s,t,s+u,t,s+u,t+v);
      if (d) buf.uv.push(s,t+v);
    }
    if (tone) buf.toned = true;
    for (let k=0; k<(d ? 4 : 3); k++) buf.rgb.push(...(tone ? (Array.isArray(tone[0]) ? tone[k] : tone) : [1,1,1]));
  }

  box(slot,x,y,z,w,h,depth,roll=0,tone) {
    const g = new THREE.BoxGeometry(w,h,depth);
    const {uv,normal} = g.attributes;
    for (let i=0; i<uv.count; i++) {
      const u = normal.getX(i) ? depth : w, v = normal.getY(i) ? depth : h;
      const a = u*uv.getX(i), b = v*uv.getY(i);
      if (slot === wood && v > u) uv.setXY(i,b+y,a+x);
      else uv.setXY(i,a+(normal.getX(i) ? z : x)-u/2,b+(normal.getY(i) ? z : y)-v/2);
    }
    if (tone) {
      const rgb = new Float32Array(uv.count*3);
      for (let i=0; i<uv.count; i++) rgb.set(tone,i*3);
      g.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    }
    this.parts.push({[slot]:g.rotateZ(roll).translate(x,y,z)});
  }

  // a block of dressed stone: a box in the tone of its place
  block(slot,x,y,z,w,h,depth,lift) {
    this.box(slot,x,y,z,w,h,depth,0,toneAt(x,y,z,lift));
  }

  // Revolve [radius, axial distance] about +Z, or +Y for jars and pins.
  turn(slot,x,y,z,profile,n=10,upright=false) {
    const point = (r,t,i) => {
      const a = 2*pi*i/n, h = r*Math.sin(a);
      return [x+r*Math.cos(a),y+(upright ? t : h),z+(upright ? -h : t)];
    };
    let v = 0;
    for (let k=1; k<profile.length; k++) {
      const [r,t] = profile[k-1], [R,T] = profile[k];
      const du = 2*pi*Math.max(r,R)/n, V = v+distance(profile[k-1],profile[k]);
      for (let i=0; i<n; i++) {
        const a = point(r,t,i), b = point(r,t,i+1), c = point(R,T,i+1), d = point(R,T,i);
        const u = du*i, U = u+du;
        if (!R) this.face(slot,a,b,c,null,[u,v,U,v,u+du/2,V]);
        else if (!r) this.face(slot,a,c,d,null,[u+du/2,v,U,V,u,V]);
        else this.face(slot,a,b,c,d,[u,v,U,v,U,V,u,V]);
      }
      v = V;
    }
  }

  ring(x,y,z,r,tube,yaw=0,stretch=1,n=12) {
    const g = new THREE.TorusGeometry(r,tube,4,n);
    const uv = g.attributes.uv;
    for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getX(i)*pi*r*(1+stretch),uv.getY(i)*2*pi*tube);
    this.parts.push({iron:g.scale(1,stretch,1).rotateY(yaw).translate(x,y,z)});
  }

  finish() {
    const slots = {};
    for (const [slot,buf] of this.buffers) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(buf.p,3));
      g.setAttribute('uv',new THREE.Float32BufferAttribute(buf.uv,2));
      if (buf.toned) g.setAttribute('color',new THREE.Float32BufferAttribute(buf.rgb,3));
      g.setIndex(buf.index);
      g.computeVertexNormals();
      slots[slot] = g;
    }
    return mergeSlots([...this.parts,slots]);
  }
}

function boundsOf(slots) {
  const box = new THREE.Box3();
  for (const g of Object.values(slots)) {
    g.computeBoundingBox();
    box.union(g.boundingBox);
  }
  return box;
}

const crown = (t,spring,lift) => spring+lift*(1-t*t);

// A continuous intrados and individually proud voussoirs. The optional
// spandrels close the rectangular rough opening above the curved head.
function arch(m, half, spring, lift, band, depth, count, top=0, slot='stone',frontOnly=false) {
  const edge = depth/2, gap = .009;       // half a joint, as a share of the half span
  for (let i=0; i<count; i++) {
    const l = 2*i/count-1, r = 2*(i+1)/count-1;
    const key = i === (count-1)/2;
    const point = (t,k,z) => [t*(half+band*k),crown(t,spring,lift)+band*k*(1-.38*t*t),z];
    const a = point(l,0,-edge), b = point(r,0,-edge), c = point(r,0,edge), d = point(l,0,edge);
    // each voussoir its own stone (a brick arch stays as it is), the keystone the palest
    const stone = slot !== 'brick', tone = stone || key ? toneAt(...point((l+r)/2,.5,0),key ? 1.12 : 1) : undefined;
    const deep = tone && dim(tone,JOINT);
    if (stone) {     // the underside too: a dark line where two stones meet
      const P = (t,z) => point(t,0,z);
      m.face(slot,a,P(l+gap,-edge),P(l+gap,edge),d,undefined,[deep,tone,tone,deep]);
      m.face(slot,P(l+gap,-edge),P(r-gap,-edge),P(r-gap,edge),P(l+gap,edge),undefined,tone);
      m.face(slot,P(r-gap,-edge),b,c,P(r-gap,edge),undefined,[tone,deep,deep,tone]);
    } else m.face(slot,a,b,c,d);
    if (top) {
      for (const s of sides) {
        const from = point(l,0,s*(edge-.024)), to = point(r,0,s*(edge-.024));
        const up = p => [p[0],top,p[2]];
        const points = s>0 ? [from,to,up(to),up(from)] : [to,from,up(from),up(to)];
        m.face('brick',...points,points.flatMap(p => [s*p[0],p[1]]));
      }
    }
    for (const s of frontOnly ? [1] : sides) {
      const z = s*(edge+(key ? .038 : .009+.004*Math.cos(i*5)));
      const h = key ? 1.17 : 1;
      const rim = [point(l,0,s*edge),point(r,0,s*edge),point(r,1,s*edge),point(l,1,s*edge)];
      const face = [point(l+gap,.035,z),point(r-gap,.035,z),point(r-gap,h,z),point(l+gap,h,z)];
      if (s<0) { rim.reverse(); face.reverse(); }
      m.face(key ? 'stone' : slot,...face,undefined,tone);
      for (let j=0; j<4; j++) {
        const k = (j+1)%4;
        // the chamfer falls away into the joint, and the joint is dark
        m.face(slot,rim[j],rim[k],face[k],face[j],undefined,stone ? [deep,deep,tone,tone] : undefined);
      }
    }
    if (!top) m.face(slot,point(l,1,edge),point(r,1,edge),point(r,1,-edge),point(l,1,-edge),undefined,stone ? tone : undefined);
  }
}

function jambs(m,half,spring,band,depth,rows) {
  for (const s of sides) {
    const x = s*(half+band/2), h = spring/rows;
    m.box('mortarMoss',x,spring/2,0,band-.012,spring,depth-.018);
    for (let i=0; i<rows; i++) {
      m.block(i ? 'stone' : 'wetStone',x,h*(i+.5),0,band,h-.013,depth+.01*(i%2));
    }
    m.block('stone',x,spring-.048,0,band+.048,.088,depth+.065,1.08);
    m.block('stone',x,spring+.004,0,band+.09,.025,depth+.093,1.08);
  }
}

// Floor centre, halfway through the wall. Width and height are the clear span and apex.
export function gateArch({width=3,height=2.45,wallThickness=.3}={}) {
  const m = new Masonry(), lift = Math.min(.38,width*.17);
  jambs(m,width/2,height-lift,.24,wallThickness+.075,7);
  arch(m,width/2,height-lift,lift,.22,wallThickness+.05,17,height+.04,'brick');
  for (const s of sides) {
    m.block('wetStone',s*(width/2+.12),.11,0,.296,.22,wallThickness+.124);
    for (const y of [.41,height-lift-.32]) {
      m.box('iron',s*(width/2-.018),y,0,.048,.16,.118);
      m.turn('metal',s*(width/2-.055),y,0,[[0,-.068],[.025,-.068],[.025,.068],[0,.068]],8,true);
    }
  }
  return m.finish();
}

// Top nosing at the origin. floorY follows the pitch line through the nosings,
// clamped to both landings. Bounds are a local THREE.Box3 including the shell.
export function stairwell({width=1.4,rise=.18,run=.27,steps=16,wall='brick'}={}) {
  const length = steps*run, drop = steps*rise, half = width/2, pitch = rise/run;
  const floorY = z => z<=0 ? 0 : z>=length ? -drop : -z*pitch;
  const colliders = [], m = new Masonry(), ceiling = 2.32;
  const flight = stairFlight({width,rise,run,steps,handrail:'none'});
  const parts = [{trimWood:flight.trimWood,wetStone:flight.paintWood,metal:flight.metal}];
  for (const s of sides) {
    const x = s*half;
    colliders.push({minX:Math.min(x,x+s*.2),maxX:Math.max(x,x+s*.2),minZ:0,maxZ:length});
    const side = new Masonry();
    side.box(wall,x+s*.1,(ceiling-.25)/2,length/2,.2,ceiling+.55,length);
    const g = side.finish()[wall], {position:p,uv} = g.attributes;
    for (let i=0; i<p.count; i++) {
      p.setY(i,p.getY(i)-pitch*p.getZ(i));
      if (g.attributes.normal.getX(i)) uv.setXY(i,s*p.getZ(i),p.getY(i));
    }
    g.computeVertexNormals();
    parts.push({[wall]:g});
  }
  const slope = Math.atan(pitch), span = Math.hypot(length,drop);
  const inclined = new Masonry();
  inclined.box(wall,0,ceiling*Math.cos(slope)+.08,-ceiling*Math.sin(slope),width+.02,.16,span);
  inclined.block('stone',0,-rise*Math.cos(slope)-.105,rise*Math.sin(slope),width,.21,span);
  const rail = half-.12;
  // Offset the rail along the incline so its end posts stay on the wall.
  const shift = -.88*Math.sin(slope);
  inclined.turn('iron',rail,.88*Math.cos(slope),shift,[[0,-span/2+.09],[.029,-span/2+.09],
    [.029,span/2-.08],[0,span/2-.08]],10);
  const brackets = Math.max(2,Math.ceil(span/1.25));
  for (let i=0; i<brackets; i++) {
    const z = shift+(.5-i/(brackets-1))*(span-.36), y = .88*Math.cos(slope);
    inclined.box('iron',rail+.05,y-.1,z,.138,.026,.032);
    inclined.box('iron',rail,y-.055,z,.027,.106,.032);
    inclined.box('metal',rail+.112,y-.1,z,.023,.157,.075);
    inclined.turn('metal',rail,y,0,[[.033,z-.018],[.033,z+.018]],8);
  }
  parts.push(place(inclined.finish(),new THREE.Matrix4().makeRotationX(slope).setPosition(0,-drop/2,length/2)));
  for (const f of [.32,.74]) {
    const rib = new Masonry();
    arch(rib,half-.015,2.035,.185,.18,.17,9);
    for (const s of sides) {
      rib.block('stone',s*(half-.038),2.071,0,.12,.1,.26);
    }
    const shear = new THREE.Matrix4().set(1,0,0,0, 0,1,-pitch,-drop*f, 0,0,1,length*f, 0,0,0,1);
    parts.push(place(rib.finish(),shear));
  }
  jambs(m,half,2.095,.19,.22,7);
  arch(m,half,2.095,.18,.165,.22,9,2.36);
  parts.push(place(m.finish(),move(0,0,-.108)));
  const slots = mergeSlots(parts);
  return {slots,bounds:boundsOf(slots),floorY,colliders};
}

// Cut a square drain through one flag. Chamfers catch light at grazing angles.
function flags(m,width,depth,rand) {
  const w = width/7, d = depth/9, drain = d*5.5;
  function rectangle(x,z,a,b,y) {
    return [[x-a,y,z+b],[x+a,y,z+b],[x+a,y,z-b],[x-a,y,z-b]];
  }
  function border(slot,outer,inner,tone) {
    const deep = tone && dim(tone,JOINT);
    for (let k=0; k<4; k++) {
      const j = (k+1)%4;
      m.face(slot,outer[k],outer[j],inner[j],inner[k],undefined,tone && [deep,deep,tone,tone]);
    }
  }
  m.box('mortarMoss',0,-.085,depth/2,width,.1,depth);
  for (let j=0; j<9; j++) {
    const offset = j%2 ? 0 : .5, z = (j+.5)*d;
    for (let i=0; i<(offset ? 8 : 7); i++) {
      const left = Math.max(-width/2,(i-3.5-offset)*w);
      const right = Math.min(width/2,(i-2.5-offset)*w);
      const x = (left+right)/2, a = (right-left)/2, y = -rand()*.004;
      const slot = Math.hypot(x,z-drain)<1.25 || rand()<.25 ? 'wetStone' : 'stone';
      const face = rectangle(x,z,a-.011,d/2-.011,y), tone = toneAt(x,0,z);     // no two flags alike
      border(slot,rectangle(x,z,a,d/2,-.037),face,tone);
      if (j===5 && i===3) {
        border(slot,face,rectangle(0,drain,.2,.2,y),tone);
        border('iron',rectangle(0,drain,.201,.201,.001),rectangle(0,drain,.162,.162,.001));
        border('iron',rectangle(0,drain,.162,.162,.001),rectangle(0,drain,.162,.162,-.031));
        m.face('emissive',...rectangle(0,drain,.163,.163,-.03));
        for (let k=-4; k<=4; k++) m.box('iron',k*.035,-.008,drain,.017,.021,.329);
      } else {
        m.face(slot,...face,face.flatMap(([X,,Z]) => [X,-Z]),tone);
      }
    }
  }
  function pool(x,z,a,b,n) {
    const rim = [];
    for (let i=0; i<n; i++) {
      const t = i*2*pi/n, r = .88+.12*Math.sin(5*t)+.14*rand();
      rim.push([x+a*r*Math.cos(t),.003,z-b*r*Math.sin(t)]);
    }
    for (let i=0; i<n; i++) {
      const tri = [[x,.003,z],rim[i],rim[(i+1)%n]];
      m.face('water',...tri,null,tri.flatMap(([X,,Z]) => [X,-Z]));
    }
  }
  pool(-.14,drain-.99,.79,.69,53);
  pool(.67,drain-.87,.14,.103,11);
  pool(-.61,drain-1.65,.253,.116,17);
  pool(.56,drain-.51,.108,.051,9);
  return drain;
}

// A recessed arch facing +Z, with the wall face at z=0.
function recess(width,sill,spring,lift,top,blocked) {
  const m = new Masonry(), half = width/2, inset = blocked ? .075 : .24;
  m.box(blocked ? 'brick' : 'wetStone',0,(sill+top)/2,-inset-.04,width,top-sill,.08);
  m.box('brick',0,sill/2,-.12,width,sill,.24);
  m.block('stone',0,sill,.025,width+.22,.074,.17);
  for (const s of sides) {
    m.block('stone',s*(half+.049),(sill+spring)/2,-.082,.104,spring-sill,.28);
  }
  arch(m,half,spring,lift,.108,.114,7,top,'stone',true);
  return m.finish();
}

// Floor at the foot of the stairs. Entry at z=0, door at z=depth facing -Z.
// The default rough opening accepts lastDoor rotated by pi around Y.
export function cellarLanding({width=4.2,depth=5,height=2.3,entryWidth=1.4,doorWidth=1.22,
  doorHeight=2.08,seed=7}={}) {
  const m = new Masonry(), parts = [], colliders = [], half = width/2, spring = height-.54;
  const drain = flags(m,width,depth,randomSource(seed));
  const block = (minX,maxX,minZ,maxZ) => colliders.push({minX,maxX,minZ,maxZ});
  let u = 0;
  for (let i=0; i<20; i++) {
    const point = k => [(k/10-1)*half,crown(k/10-1,spring,height-spring),0];
    const a = point(i), b = point(i+1), U = u+distance(a,b);
    m.face('brick',a,b,[b[0],b[1],depth],[a[0],a[1],depth],[u,0,U,0,U,depth,u,depth]);
    u = U;
  }
  // Close the curved vault against the flat underside of the stair ceiling.
  m.block('stone',0,height+.082,.01,entryWidth+.09,.34,.16);
  const rib = new Masonry();
  arch(rib,half-.138,spring-.09,.52,.155,.205,13);
  parts.push(place(rib.finish(),move(0,0,depth/2)));
  for (const s of sides) {
    const x = s*half, side = new Masonry();
    const pier = x-s*.097;
    m.block('stone',pier,spring/2,depth/2,.216,spring,.296);
    m.block('wetStone',pier,.129,depth/2,.285,.258,.369);
    m.block('stone',pier,spring-.12,depth/2,.274,.1,.348,1.08);
    m.block('stone',pier,spring-.058,depth/2,.32,.049,.41,1.08);
    block(pier-.138,pier+.138,depth/2-.182,depth/2+.182);
    block(x-.12+s*.12,x+.12+s*.12,0,depth);
    let start = 0;
    for (const f of [.25,.75]) {
      const z = f*depth, blocked = s===-1 && f===.25;
      const w = Math.min(blocked ? 1.06 : .55,depth*.27);
      const end = z-w/2;
      side.box('brick',x+s*.134,spring/2,(start+end)/2,.268,spring,end-start);
      parts.push(place(recess(w,blocked ? .09 : .795,blocked ? 1.22 : 1.32,
        blocked ? .324 : .247,spring+.025,blocked),move(x,0,z,-s*pi/2)));
      start = z+w/2;
    }
    side.box('brick',x+s*.134,spring/2,(start+depth)/2,.268,spring,depth-start);
    side.box('wetStone',x-s*.025,.073,depth/2,.063,.146,depth);
    const ring = new Masonry();
    ring.box('iron',0,0,.014,.102,.154,.032);
    ring.turn('metal',0,0,0,[[.03,.03],[.023,.086],[0,.086]],8);
    ring.ring(0,-.073,.064,.081,.012,.13,1,10);
    parts.push(side.finish(),place(ring.finish(),move(x,1.23,depth*(s>0 ? .413 : .408),-s*pi/2)));
    for (const back of [false,true]) {
      // Recess the returns slightly behind the walls of the stairwell.
      const gap = back ? doorWidth/2 : entryWidth/2+.006, z = back ? depth+.13 : -.13;
      const centre = s*(half+gap)/2;
      m.box('brick',centre,height/2,z,half-gap,height,.26);
      block(centre-(half-gap)/2,centre+(half-gap)/2,z-.13,z+.13);
    }
  }
  if (height>doorHeight+.035) {
    m.box('brick',0,(height+doorHeight+.035)/2,depth+.13,doorWidth,height-doorHeight-.035,.26);
  }
  const slots = mergeSlots([m.finish(),...parts]);
  return {slots,bounds:boundsOf(slots),colliders,lights:[
    {position:[.13,1.51,depth+.58],color:0xff2f13,intensity:16,distance:7},
    {position:[0,.49,drain],color:0xff4020,intensity:5.1,distance:5.6},
  ]};
}

// Frame origin at floor centre in the wall. Both leaf and windowGlow are
// hinge-local (+X from the pin), so parent both to a pivot at hinge.
export function lastDoor({width=1.22,height=2.08,thickness=.083,wallThickness=.3}={}) {
  const frame = new Masonry(), leaf = new Masonry(), glow = new Masonry();
  const lift = height*.17, spring = height-lift, half = width/2;
  const hinge = [-half+.012,0,wallThickness/2+.02];
  jambs(frame,half,spring,.184,wallThickness+.08,7);
  arch(frame,half,spring,lift,.164,wallThickness+.08,13,height+.035);
  const w = width-.026, t = thickness, y = height*.68, gap = height*.083;
  const pitch = w/10;
  // Cut the arched head across ten full-depth planks, leaving a real aperture.
  function plank(l,r,base,L,R) {
    const a = [l,base,0], b = [r,base,0], c = [r,R,0], d = [l,L,0];
    const back = p => [p[0],p[1],-t];
    leaf.face(wood,b,c,d,a,[base,l,R,l,L,r,base,r]);
    leaf.face(wood,...[a,d,c,b].map(back),[base,r,L,r,R,l,base,l]);
    for (const [p,q] of [[a,b],[b,c],[c,d],[d,a]]) leaf.face(wood,p,back(p),back(q),q);
  }
  for (let i=0; i<10; i++) {
    const l = i*pitch+.0018, r = (i+1)*pitch-.0018;
    const top = x => crown(x/w*2-1,spring,lift)-.017;
    const cut = i>=3 && i<7;
    if (cut) plank(l,r,.014,y-gap,y-gap);
    plank(l,r,cut ? y+gap : .014,top(l),top(r));
  }
  // Recessed splines seal the gaps while leaving dark seams between planks.
  for (let i=1; i<10; i++) {
    const x = i*pitch, top = crown(x/w*2-1,spring,lift)-.026;
    const spline = (a,b) => leaf.box('iron',x,(a+b)/2,-t/2,.005,b-a,t-.017);
    if (i>=3 && i<=7) {
      spline(.02,y-gap);
      spline(y+gap,top);
    } else spline(.02,top);
  }
  function stud(x,y,z) {
    leaf.turn('metal',x,y,z,[[.014,0],[0,.014]],6);
  }
  for (const level of [.14,.52,.819]) {
    const Y = height*level, reach = w*(level===.52 ? .57 : .81);
    leaf.box('iron',reach/2,Y,.012,reach,.094,.024);
    leaf.box('iron',reach,Y,.013,.081,.081,.026,pi/4);
    leaf.turn('metal',0,Y,.022,[[0,-.105],[.027,-.105],[.024,.105],[0,.105]],8,true);
    frame.box('iron',-half-.064,Y,hinge[2]+.031,.14,.078,.034);
    for (let j=0; j<=4; j++) stud(.059+(reach-.059)*j/4,Y,.026);
    leaf.box(wood,w/2,Y,-t-.024,w-.108,.113,.048);
    for (const s of sides) {
      leaf.box('iron',reach-.084,Y+s*.057,.012,.136,.027,.02,s*.42);
      stud(reach-.027,Y+s*.082,.022);
    }
  }
  for (const s of sides) {
    const x = w/2+s*(pitch*2+.024);
    leaf.box('iron',x,y,.013,.05,gap*2+.109,.032);
    leaf.box('iron',w/2,y+s*(gap+.024),.014,4*pitch,.051,.032);
    for (const k of sides) stud(x,y+k*(gap+.022),.029);
  }
  for (let k=-2; k<=2; k++) {
    const x = w/2+k*pitch*.66;
    leaf.turn('iron',x,y,.003,[[.013,-gap-.013],[.013,gap+.013]],8,true);
  }
  leaf.box('iron',w/2,y,-.012,4*pitch,.023,.023);
  glow.face('emissive',[3*pitch,y-gap,-t],[7*pitch,y-gap,-t],[7*pitch,y+gap,-t],[3*pitch,y+gap,-t]);
  const x = w-.145, h = height*.459;
  leaf.box('iron',x,h,.012,.147,.236,.024);
  leaf.box('iron',x,h+.107,.013,.106,.106,.026,pi/4);
  leaf.turn('metal',x,h,.024,[[.061,0],[.053,.018],[.021,.023],[.028,.083],[0,.089]],12);
  leaf.ring(x,h-.091,.089,.093,.014,.05,1,16);
  for (const s of sides) for (const k of sides) stud(x+s*.054,h+k*.094,.024);
  return {frame:frame.finish(),leaf:leaf.finish(),hinge,windowGlow:glow.finish()};
}

// Deep pigeonholes with dark bottles stored on their sides.
export function wineRack({width=1.14,height=1.45,depth=.38,seed=12}={}) {
  const m = new Masonry(), rand = randomSource(seed), dx = (width-.07)/5, dy = (height-.14)/6;
  m.box(wood,0,height/2,-depth/2+.014,width,height,.028);
  for (let i=0; i<=5; i++) m.box(wood,(i-2.5)*dx,height/2,0,.034,height,depth);
  for (let j=0; j<=6; j++) {
    const y = .076+dy*j;
    m.box(wood,0,y,0,width,.035,depth+.014);
    if (j===6) continue;
    for (let i=-2; i<=2; i++) {
      if (rand()<.33) continue;
      const x = i*dx+(rand()-.5)*.049, z = depth/2-rand()*.067;
      m.turn('glass',x,y+.075,z,[[.057,-.235],[.057,-.081],[.023,-.037],[.022,.034]],8);
      m.turn(i%2 ? 'metal' : wood,x,y+.075,z,[[.026,.032],[.026,.057],[0,.057]],8);
    }
  }
  return m.finish();
}

// Horizontal oak casks. Two rest on chocks, a third can nest between them.
export function barrelStack({count=3}={}) {
  const m = new Masonry();
  for (const s of sides) {
    m.box(wood,0,.049,s*.276,1.48,.098,.108);
    for (const k of sides) m.box(wood,k*.647,.149,s*.276,.112,.138,.103,k*-.44);
  }
  for (const [x,y] of [[-.35,.416],[.35,.416],[0,1.032]].slice(0,count===2 ? 2 : 3)) {
    const profile = [[.278,-.448],[.317,-.302],[.35,0],[.317,.302],[.278,.448]];
    m.turn(wood,x,y,0,profile,16);
    for (const s of sides) {
      m.turn(wood,x,y,0,s>0 ? [[.277,.433],[0,.433]] : [[0,-.433],[.277,-.433]],16);
      for (const [z,r] of [[.419,.293],[.187,.337]]) {
        const k = z>.3 ? .006 : .003;
        const hoop = [[r+k,z-.021],[r-k,z+.021],[r-k-.011,z+.021]];
        m.turn('iron',x,y,0,s>0 ? hoop : hoop.reverse().map(([a,b])=>[a,-b]),16);
      }
    }
    for (let i=-2; i<=2; i++) {
      const Y = .104*i+.027;
      m.box('mortarMoss',x,y+Y,.434,2*Math.sqrt(.276**2-Y**2),.004,.003);
    }
    m.turn(wood,x+.063,y-.15,0,[[.032,.432],[.03,.46],[0,.46]],8);
  }
  return m.finish();
}

export function coalHeap({seed=37}={}) {
  const m = new Masonry(), rand = randomSource(seed);
  for (let i=0; i<29; i++) {
    const t = i*2.4, r = Math.sqrt(i/29), x = .528*r*Math.cos(t), z = .336*r*Math.sin(t);
    const a = .092+rand()*.099, b = a*(.67+rand()*.35), h = (.15+rand()*.153)*(1-.48*r);
    const y = .21*(1-r), top = [x+a*(rand()-.5),y+h*.72,z+b*(rand()-.5)];
    const rim = [[x-a,y+.076*rand(),z],[x,y+.094*rand(),z+b],[x+a,y+.075*rand(),z],[x,y+.089*rand(),z-b]];
    for (let j=0; j<4; j++) {
      const p = rim[j], q = rim[(j+1)%4];
      m.face('iron',p,q,top);
      m.face('iron',q,p,[x,0,z]);
    }
  }
  return m.finish();
}

export function cellarShelf({width=1.31,height=1.52,depth=.36,seed=27}={}) {
  const m = new Masonry(), rand = randomSource(seed);
  const colors = [0xff2948,0x88ef35,0xffb01e,0x34cfef];
  for (const s of sides) for (const k of sides) {
    m.box(wood,s*(width/2-.032),height/2,k*(depth/2-.028),.063,height,.056);
  }
  m.box(wood,0,height/2,-depth/2-.019,Math.hypot(width-.08,height-.1),.063,.039,
    Math.atan2(height-.1,width-.08));
  for (let j=0; j<=4; j++) {
    const y = .13+(height-.13)*j/4;
    m.box(wood,0,y-.02,0,width,.04,depth);
    if (j===4) continue;
    for (let i=-2; i<=2; i++) {
      if (rand()<.29 && i!==0) continue;
      const x = i*(width-.34)/4, z = rand()*.112-.05, h = .157+rand()*.084;
      const r = .069+rand()*.015;
      m.turn('glass',x,y,z,[[r,0],[r,h-.035],[r*.77,h-.012],[r*.77,h]],8,true);
      m.turn('metal',x,y,z,[[r*.86,h-.003],[r*.86,h+.018],[0,h+.018]],8,true);
      if (i===0 || (j===2 && i===2)) {
        for (let k=0; k<5; k++) {
          const g = new THREE.OctahedronGeometry(.03);
          g.scale(.88,1.12,.79).rotateZ(rand()-.5)
            .translate(x+.028*(k%2 ? 1 : -1),y+.034+Math.floor(k/2)*.054,z+rand()*.03);
          const {position:p,uv} = g.attributes, rgb = new THREE.Color(colors[(k+j)%4]);
          const tint = new THREE.Float32BufferAttribute(new Float32Array(p.count*3),3);
          for (let v=0; v<p.count; v++) {
            tint.setXYZ(v,rgb.r,rgb.g,rgb.b);
            uv.setXY(v,uv.getX(v)*.18,uv.getY(v)*.16);
          }
          g.setAttribute('color',tint);
          m.parts.push({gummy:g});
        }
      }
    }
  }
  return m.finish();
}

// Ceiling centre. Alternating planes let the oval links interlock.
export function hangingChains({links=17,seed=41}={}) {
  const m = new Masonry(), rand = randomSource(seed);
  for (const s of sides) {
    const x = s*.157;
    m.box('iron',x,-.019,0,.109,.048,.115);
    const length = s>0 ? links : Math.ceil(links*.64);
    for (let i=0; i<length; i++) {
      m.ring(x,-.061-.083*i,0,.035,.009,pi/2*(i%2)+s*.33+.19*rand(),1.53,8);
    }
  }
  return m.finish();
}

export function brokenCrates({seed=8}={}) {
  const rand = randomSource(seed), parts = [];
  for (const s of sides) {
    const m = new Masonry();
    m.box(wood,0,.018,0,.536,.036,.47);
    for (const k of sides) {
      m.box(wood,k*.228,.19,.202,.043,.38,.044);
      m.box(wood,k*.261,.185,0,.024,.304,.434);
      for (let i=0; i<3; i++) {
        if (i===2 && k>0) continue;
        m.box(wood,0,.094+i*.107,k*.238,.54,.096,.024);
      }
    }
    m.box(wood,-.122,.31,.249,.312,.084,.028,-.31+rand()*.23);
    m.box(wood,.063,.147,.268,.387,.057,.024,.57);
    parts.push(place(m.finish(),move(.324*s,0,s*.115,s*.208)));
  }
  return mergeSlots(parts);
}
