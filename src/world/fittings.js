// Meters, Y up, front +Z. Floor pieces stand on the center of their bounds.
// Wall pieces center on their back unless noted. The two plumbed wall fixtures
// (pedestal sink and toilet) sit on Y=0, back against Z=0. Ceiling fittings
// hang from Y=0. The gate and doorway hardware use their own origins.
// Optional vertex colors vary the finish on garments, provisions and timber.
import * as THREE from 'three';
import { mergeSlots, place } from './archkit.js';

const pi = Math.PI, tau = 2*pi, sides = [-1,1];
const brass = 'metal', iron = 'iron', wood = 'trimWood', china = 'ceramic';
const move = (x,y,z) => new THREE.Matrix4().makeTranslation(x,y,z);
const turn = (axis,a) => new THREE.Matrix4()['makeRotation'+axis](a);
const vec = p => new THREE.Vector3(...p);
const distance = (a,b) => vec(a).distanceTo(vec(b));
const circle = (n,fn) => Array.from({length:n},(_,i) => fn(tau*i/n,i));
function random(seed) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(1664525,state)+1013904223) >>> 0)/4294967296);
}

// Stitch rings in order from the underside, up the outside and down the
// inside. A point ring is a pole. Split the UV seam and hard profile edges,
// sharing normals around each circumference. Distances follow the actual path.
function skin(rings, smooth = false) {
  const pos = [], uv = [], indices = [], seams = [];
  const n = Math.max(...rings.map(r => r.length));
  let v = 0, prev;
  for (let k=1; k<rings.length; k++) {
    const a = rings[k-1], b = rings[k];
    const next = v + distance(a[0],b[0]);
    // Planar projection avoids a radial texture pinch at the center of a cap.
    let project;
    if (!smooth && (a.length===1 || b.length===1)) {
      const outer = a.length>1 ? a : b;
      const center = vec(a.length===1 ? a[0] : b[0]);
      const axis = vec(outer[0]).sub(center).normalize();
      const across = vec(outer[Math.floor(n/4)]).sub(center);
      across.addScaledVector(axis,-axis.dot(across)).normalize();
      project = p => {
        const d = vec(p).sub(center);
        return [axis.dot(d),across.dot(d)];
      };
    }
    function row(r,t) {
      const start = pos.length/3;
      let u = 0;
      for (let i=0; i<=n; i++) {
        const p = r[i%r.length];
        if (i) u += distance(p,r[(i-1)%r.length]);
        pos.push(...p);
        if (project) uv.push(...project(p));
        else uv.push(u,t);
      }
      seams.push([start,start+n]);
      return start;
    }
    const lo = smooth && prev !== undefined ? prev : row(a,v);
    const hi = row(b,next);
    for (let i=0; i<n; i++) {
      if (a.length>1) indices.push(lo+i,lo+i+1,hi+i);
      if (b.length>1) indices.push(hi+i,lo+i+1,hi+i+1);
    }
    prev = hi;
    v = next;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const normals = g.attributes.normal;
  for (const [i,j] of seams) {
    const a = new THREE.Vector3().fromBufferAttribute(normals,i);
    const b = new THREE.Vector3().fromBufferAttribute(normals,j);
    a.add(b).normalize();
    normals.setXYZ(i,a.x,a.y,a.z);
    normals.setXYZ(j,a.x,a.y,a.z);
  }
  return g;
}

const power = (v,e) => Math.sign(v)*Math.pow(Math.abs(v)<1e-10 ? 0 : Math.abs(v),e);
function ring(x,y,z,w,d,n,e=1) {
  if (!w) return [[x,y,z]];
  return circle(n,t => [x+w*power(Math.sin(t),e),y,z+d*power(Math.cos(t),e)]);
}

class Shop {
  parts = [];
  matrix = new THREE.Matrix4();
  color = 0xffffff;

  at(x,y,z,axis,angle,fn) {
    const saved = this.matrix;
    this.matrix = saved.clone().multiply(move(x,y,z)).multiply(turn(axis,angle));
    fn();
    this.matrix = saved;
  }

  add(slot,g) {
    if (this.color !== 0xffffff) {
      const c = new THREE.Color(this.color), data = new Float32Array(g.attributes.position.count*3);
      for (let i=0; i<data.length; i+=3) c.toArray(data,i);
      g.setAttribute('color',new THREE.BufferAttribute(data,3));
    }
    this.parts.push({[slot]:g.applyMatrix4(this.matrix)});
  }

  box(slot,x,y,z,w,h,d) {
    const g = new THREE.BoxGeometry(w,h,d);
    const uv = g.attributes.uv;
    for (let i=0; i<24; i++) {
      const axis = Math.floor(i/8);
      const a = axis===0 ? d : w, b = axis===1 ? d : h;
      const u = uv.getX(i)*a, v = uv.getY(i)*b;
      uv.setXY(i,a>=b ? u : v,a>=b ? v : u);
    }
    this.add(slot,g.translate(x,y,z));
  }

  face(slot,a,b,c,d) {
    const g = new THREE.BufferGeometry();
    const p = d ? [a,b,c,d] : [a,b,c];
    const u = vec(b).sub(vec(a)).normalize();
    const v = vec(d || c).sub(vec(a));
    v.addScaledVector(u,-v.dot(u)).normalize();
    const uv = p.flatMap(point => {
      const r = vec(point).sub(vec(a));
      return [r.dot(u),r.dot(v)];
    });
    g.setAttribute('position',new THREE.Float32BufferAttribute(p.flat(),3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    g.setIndex(d ? [0,1,2,0,2,3] : [0,1,2]);
    g.computeVertexNormals();
    this.add(slot,g);
  }

  // Each station is [X radius, Y, optional Z radius, optional Z shift].
  lathe(slot,x,z,profile,n=12,e=1,smooth=false) {
    this.add(slot,skin(profile.map(([r,y,d=r,dz=0]) => ring(x,y,z+dz,r,d,n,e)),smooth));
  }

  dial(slot,x,y,profile,n=12) {
    this.at(x,y,0,'X',pi/2,() => this.lathe(slot,0,0,profile,n));
  }

  // Parallel transport a round cross section through pipe elbows and hooks.
  pipe(slot,r,points,n=6,caps=true) {
    const path = points.map(vec);
    const dirs = path.slice(1).map((p,i) => p.clone().sub(path[i]).normalize());
    let right = Math.abs(dirs[0].x)<.9 ? vec([1,0,0]) : vec([0,0,1]);
    const rings = path.map((p,i) => {
      const up = (dirs[i-1] || dirs[0]).clone().add(dirs[i] || dirs[i-1]).normalize();
      const front = right.clone().cross(up).normalize();
      right = up.clone().cross(front);
      return circle(n,t => p.clone().addScaledVector(right,r*Math.sin(t))
        .addScaledVector(front,r*Math.cos(t)).toArray());
    });
    if (caps) {
      rings.unshift([points[0]]);
      rings.push([points.at(-1)]);
    }
    this.add(slot,skin(rings));
  }

  rod(slot,r,a,b,n=6,caps=true) {
    this.pipe(slot,r,[a,b],n,caps);
  }

  slots() {
    return mergeSlots(this.parts);
  }

  finish(origin='floor',moving={}) {
    const slots = this.slots(), bounds = new THREE.Box3();
    const measure = (group,pivot=[0,0,0]) => {
      for (const g of Object.values(group)) {
        g.computeBoundingBox();
        bounds.union(g.boundingBox.clone().translate(vec(pivot)));
      }
    };
    measure(slots);
    const parts = Object.values(moving).flat();
    for (const part of parts) measure(part.slots,part.pivot);
    const {x:w,y:h,z:d} = bounds.getSize(new THREE.Vector3());
    const {x,y,z} = bounds.getCenter(new THREE.Vector3());
    const transform = origin==='floor' ? move(-x,-bounds.min.y,-z) :
      origin==='wall' ? move(0,-y,-bounds.min.z) : null;
    if (transform) {
      for (const part of parts) part.pivot = vec(part.pivot).applyMatrix4(transform).toArray();
    }
    return {slots:transform ? place(slots,transform) : slots,footprint:{w,d,h},...moving};
  }
}

function tap(m,x,y,z,reach=.135) {
  m.at(x,y,z,'Y',0,() => {
    m.lathe(brass,0,0,[[.036,0],[.034,.014],[.019,.021],[.017,.088],
      [.026,.099],[.023,.122],[.01,.13],[.01,.155]],8);
    m.pipe(brass,.014,[[0,.103,0],[0,.101,reach-.029],[0,.089,reach-.008],[0,.061,reach]],7);
    for (const a of [.29,.29+pi/2]) m.at(0,.152,0,'Y',a,() =>
      m.rod(brass,.009,[-.051,0,0],[.051,0,0]));
    m.lathe(china,0,0,[[.016,.15],[.016,.164],[0,.165]],8);
  });
}

// water is the fraction of usable bowl depth. Set rust to add enamel drips.
export function clawfootTub({water=0,rust=false}={}) {
  const m = new Shop(), n = 32, e = .72;
  const inside = [[.792,.577,.336],[.724,.33,.291],[.648,.218,.244],[.55,.184,.19]];
  m.lathe('enamel',0,0,[[0,.146],[.56,.146,.19],[.687,.189,.261],
    [.75,.305,.314],[.816,.549,.36],[.849,.556,.389],[.862,.577,.401],
    [.851,.6,.393],[.823,.61,.364],...inside,[0,.184]],n,e,true);
  if (water>0) {
    const y = .184+.392*Math.min(1,water);
    const i = inside.findIndex(p => p[1]<=y);
    const interpolate = k => {
      const a = inside[i-1], b = inside[i];
      return a[k]+(b[k]-a[k])*(y-a[1])/(b[1]-a[1])+.001;
    };
    m.lathe('water',0,0,[[interpolate(0),y,interpolate(2)],[0,y]],n,e);
  }
  m.lathe(brass,.495,0,[[.034,.183],[.03,.188],[0,.188]],10);
  for (const s of sides) for (const t of sides) {
    const x = s*.502, z = t*.216;
    m.lathe(brass,x,z,[[.023,0],[.045,.022],[.044,.05],[.022,.071],[.039,.103],
      [.069,.177,.063,-t*.03],[.062,.233,.065,-t*.054]],8);
    for (const dx of [-.032,0,.032]) {
      m.pipe(brass,.009,[[x+dx,.11,z+t*.026],[x+dx,.066,z+t*.041],
        [x+dx*.85,.026,z+t*.035]],4);
    }
  }
  m.lathe(brass,.901,0,[[.066,0],[.06,.023],[.032,.05],[.025,.621],[.04,.639],
    [.04,.665],[.022,.681],[.021,.769],[0,.786]],10);
  m.pipe(brass,.021,[[.901,.717,0],[.867,.741,0],[.73,.741,0],[.694,.721,0],[.689,.67,0]],8);
  m.rod(brass,.012,[.901,.75,-.073],[.901,.75,.073]);
  m.rod(china,.013,[.85,.764,0],[.952,.764,0]);
  if (rust) {
    // Trace tapered drips down the same facets as the outer shell.
    for (const [i,u,w,length] of [[2,.15,.084,.86],[2,.28,.041,.51],[1,.87,.055,.37],[29,.15,.08,.8]]) {
      const path = [[.816,.549,.36],[.75,.305,.314]].map(([r,y,d]) => ring(0,y,0,r,d,n,e));
      const p = (t,side) => {
        const [a,b] = path.map(row => vec(row[i]).lerp(vec(row[i+1]),u+side*w*(1.01-t)));
        const point = a.lerp(b,t);
        point.z += .001;
        return point.toArray();
      };
      m.face('rust',p(length,-1),p(length,1),p(0,1),p(0,-1));
    }
  }
  return m.finish();
}

// Wall against Z=0, floor at Y=0.
export function pedestalSink() {
  const m = new Shop();
  const column = [[.145,0],[.145,.028],[.119,.057],[.094,.08],[.079,.128],
    [.071,.526],[.091,.574],[.105,.593],[.099,.609],[.149,.673]];
  m.add(china,skin(column.map(([r,y],j) => circle(40,(t,i) => {
    const k = r-(j===4 || j===5 ? .007*(i%2) : 0);
    return [Math.sin(t)*k,y,.276+Math.cos(t)*k];
  }))));
  m.lathe(china,0,.273,[[0,.618],[.143,.636,.129],[.272,.722,.198],
    [.334,.794,.249,-.013],[.345,.839,.263,-.01],[.328,.855,.246,-.01],
    [.261,.85,.174,.038],[.242,.817,.161,.038],[.18,.723,.116,.038],
    [.091,.692,.065,.038],[0,.692,0,.038]],24,.77,true);
  m.lathe(brass,0,.311,[[.031,.691],[.03,.696],[0,.696]]);
  m.box(china,0,.818,.045,.57,.065,.09);
  for (const s of sides) tap(m,s*.168,.85,.089);
  m.lathe(china,0,.078,[[.089,.849,.047],[.091,.868,.048],[.076,.869,.037],
    [.068,.855,.031],[0,.855]],12,.48);
  for (let i=-2; i<=2; i++) m.box(china,i*.023,.857,.078,.009,.006,.056);
  return m.finish('fixed');
}

export function highTankToilet() {
  const m = new Shop();
  m.lathe(china,0,.424,[[.149,0,.215],[.149,.032,.215],[.126,.057,.168],
    [.096,.145,.124],[.111,.183,.152],[.18,.255,.224],[.198,.36,.25],
    [.19,.395,.241],[.155,.395,.207],[.133,.277,.172],[.071,.205,.107],[0,.205]],22,1,true);
  m.lathe('water',0,.424,[[.103,.237,.138],[0,.237]],22);
  m.lathe(wood,0,.43,[[.139,.404,.181],[.191,.404,.241],[.207,.419,.25],
    [.201,.444,.245],[.144,.445,.186],[.133,.431,.176],[.139,.404,.181]],24);
  for (const s of sides) m.box(brass,s*.083,.397,.22,.035,.043,.083);
  m.pipe(china,.061,[[0,.123,.339],[0,.109,.213],[0,.108,0]],10);
  m.pipe(brass,.025,[[0,.327,.21],[0,.33,.109],[0,.378,.062],[0,1.96,.062]],10);
  for (const y of [.538,1.472,1.894]) {
    m.lathe(brass,0,.062,[[.026,y],[.037,y+.006],[.037,y+.034],[.026,y+.04]],8);
    m.box(brass,0,y+.02,.024,.083,.023,.048);
  }
  m.lathe(iron,0,.141,[[0,1.94],[.284,1.94,.125],[.31,1.976,.139],[.31,2.236,.139],
    [.331,2.246,.141],[.332,2.278,.141],[.29,2.296,.121],[0,2.296]],24,.28);
  m.dial(brass,0,2.102,[[.063,.278],[.055,.29],[.043,.284],[0,.294]],14);
  for (const s of sides) {
    const x = s*.198;
    m.box(iron,x,1.787,.022,.044,.313,.044);
    m.box(iron,x,1.926,.128,.052,.028,.256);
    m.rod(iron,.017,[x,1.669,.031],[x,1.929,.223]);
    m.box(brass,0,2.102+s*.102,.281,.485,.007,.005);
  }
  m.rod(brass,.011,[.284,2.201,.17],[.472,2.216,.17]);
  m.rod(brass,.004,[.46,2.216,.17],[.46,1.249,.17],5);
  for (let i=0; i<24; i++) {
    const y = 1.27+i*.039;
    m.lathe(brass,.46,.17,[[.004,y],[.009,y+.01],[.004,y+.021]],5);
  }
  m.lathe(china,.46,.17,[[0,1.103],[.029,1.12],[.03,1.144],[.014,1.223],[.023,1.25],[0,1.262]],9);
  return m.finish('fixed');
}

// The mirror slot contains just the tilted glass surface.
export function medicineCabinet() {
  const m = new Shop();
  m.box('paintWood',0,0,.011,.536,.744,.022);
  for (const s of sides) {
    m.box('paintWood',s*.257,0,.074,.022,.744,.148);
    m.box('paintWood',0,s*.373,.09,.59,.034,.18);
    m.box('paintWood',0,s*.352,.081,.56,.015,.162);
    m.box('paintWood',0,s*.122,.074,.501,.014,.13);
    m.rod(brass,.009,[-.256,s*.25-.041,.153],[-.256,s*.25+.041,.153],4);
  }
  m.at(-.258,0,.158,'Y',-.28,() => {
    m.box('paintWood',.258,0,0,.516,.693,.018);
    for (const s of sides) {
      m.box('paintWood',.258+s*.236,0,.024,.044,.693,.03);
      m.box('paintWood',.258,s*.324,.024,.428,.045,.03);
      m.box(brass,.258+s*.215,0,.024,.006,.604,.01);
      m.box(brass,.258,s*.3,.024,.434,.006,.01);
    }
    m.face('mirror',[.043,-.302,.016],[.473,-.302,.016],[.473,.302,.016],[.043,.302,.016]);
    m.dial(brass,.494,-.067,[[.014,.039],[.009,.061],[.021,.073],[0,.088]],7);
  });
  return m.finish('wall');
}

export function towelRail() {
  const m = new Shop();
  for (const s of sides) {
    m.dial(brass,.34*s,0,[[.048,0],[.04,.015],[.014,.023],[.013,.109],[0,.118]],8);
  }
  m.rod(china,.016,[-.364,0,.094],[.364,0,.094],10);
  return m.finish('wall');
}

export function bathScreen() {
  const m = new Shop();
  for (const i of [-1,0,1]) {
    const a = i*-.74;
    m.at(i*.28*(1+Math.cos(a)),0,.28*Math.abs(Math.sin(a)),'Y',a,() => {
      for (const s of sides) {
        const x = s*.254;
        m.box(wood,x,.873,0,.047,1.746,.043);
        m.lathe(brass,x,0,[[.018,1.746],[.026,1.774],[0,1.811]],8);
        m.box(wood,0,.94+s*.704,0,.467,.054,.038);
        m.box(brass,x,.96+s*.484,0,.054,.104,.048);
        m.box(wood,s*.225,.94,0,.015,1.364,.031);
      }
      for (let j=-3; j<=3; j++) {
        const x = j*.069;
        m.rod(wood,.009,[x,1.668,0],[x,1.765-.079*Math.abs(j/3),0],5,false);
      }
      m.pipe(wood,.021,[[-.26,1.7,0],[-.145,1.721,0],[0,1.771,0],[.145,1.721,0],[.26,1.7,0]]);
      m.box('fabric',0,.937,0,.444,1.364,.009);
      for (const s of sides) for (const t of sides) {
        m.box(brass,.191*s,.94,.006*t,.004,1.28,.002);
        m.box(brass,0,.94+.64*s,.006*t,.386,.004,.002);
      }
    });
  }
  return m.finish();
}

// Framed, recessed door with applied bead.
function panel(m,slot,x,y,z,w,h,r=.035) {
  m.box(slot,x,y,z,w,h,.022);
  for (const s of sides) {
    m.box(slot,x+s*(w-r)/2,y,z+.022,r,h,.026);
    m.box(slot,x,y+s*(h-r)/2,z+.022,w-2*r,r,.026);
    m.box(slot,x+s*(w/2-r-.005),y,z+.015,.011,h-2*r,.013);
    m.box(slot,x,y+s*(h/2-r-.005),z+.015,w-2*r-.021,.011,.013);
  }
}

export function castIronRange({ceiling=3.3}={}) {
  const m = new Shop();
  for (const x of [-.616,.616]) for (const z of [-.248,.248]) {
    m.lathe(iron,x,z,[[.064,0],[.059,.025],[.043,.076],[.081,.146]],8);
  }
  m.box(iron,0,.492,0,1.402,.718,.604);
  m.box(iron,0,.146,0,1.459,.069,.654);
  m.box(iron,0,.849,0,1.502,.069,.69);
  m.box(brass,0,.814,.332,1.466,.009,.014);
  m.box(iron,0,.976,-.317,1.469,.194,.052);
  m.box(brass,0,1.075,-.317,1.483,.014,.059);
  for (const x of [-.412,.323]) {
    for (const z of [-.13,.158]) {
      const r = z>0 ? .157 : .118;
      m.lathe(iron,x,z,[[r,.882],[r,.898],[r-.011,.901],[r-.018,.892],
        [r-.022,.9],[.053,.9],[.047,.893],[0,.894]],12);
      m.box(iron,x,.903,z,.056,.013,.012);
    }
  }
  for (const [x,y,w,h] of [[-.374,.51,.562,.562],[.292,.583,.672,.416],[.292,.272,.672,.149]]) {
    panel(m,iron,x,y,.316,w,h,.028);
    for (const s of sides) {
      const u = x-w/2, v = y+s*h*.307;
      m.box(iron,u+.044,v,.357,.141,.031,.014);
      m.rod(brass,.012,[u,v-.031,.36],[u,v+.031,.36]);
      m.dial(brass,u+.091,v,[[.011,.364],[0,.372]],5);
      m.box(brass,x,y+s*(h/2-.017),.352,w-.061,.006,.004);
    }
    const latch = x+w/2-.067;
    m.dial(brass,latch,y,[[.032,.333],[.027,.389],[0,.397]],10);
    m.rod(brass,.012,[latch,y,.389],[latch-.13,y-.023,.389]);
    m.rod(wood,.021,[latch-.081,y-.014,.389],[latch-.153,y-.026,.389],8);
  }
  for (let i=-3; i<=3; i++) m.box(iron,-.374+.045*i,.39,.342,.018,.105,.047);
  m.dial(brass,-.374,.602,[[.093,.327],[.087,.346],[.071,.346],[.068,.337],[0,.342]],16);
  m.dial(iron,-.374,.602,[[.057,.341],[0,.347]],12);
  for (const x of [-.691,0,.691]) m.rod(brass,.017,[x,.824,.321],[x,.824,.435]);
  m.rod(brass,.019,[-.754,.824,.43],[.754,.824,.43],10);
  m.lathe(iron,0,-.164,[[.143,.883],[.139,.948],[.101,.979],[.095,ceiling-.081],
    [.148,ceiling-.048],[.148,ceiling]],16);
  for (const y of [1.165,(ceiling+1.13)/2,ceiling-.285]) {
    m.lathe(iron,0,-.164,[[.094,y],[.106,y+.009],[.106,y+.044],[.094,y+.049]],8);
  }
  return m.finish();
}

export function belfastSink() {
  const m = new Shop(), oak = 'paintWood';
  m.box(oak,0,.354,0,1.441,.534,.552);
  m.box(wood,0,.058,0,1.368,.116,.512);
  for (const x of [-.53,-.163,.202,.559]) {
    panel(m,oak,x,.364,.289,.346,.503,.043);
    m.dial(brass,x+(x===-.53 || x===.202 ? .11 : -.11),.518,
      [[.028,.324],[.017,.339],[.026,.355],[0,.377]],9);
  }
  m.box(oak,.368,.738,0,.697,.24,.559);
  m.box(wood,.368,.87,0,.713,.046,.631);
  for (let i=-5; i<=5; i++) m.box(wood,.368,.897,i*.052,.702,.015,.033);
  m.lathe(china,-.359,.021,[[0,.62],[.349,.62,.295],[.375,.651,.316],[.375,.881,.316],
    [.361,.905,.302],[.328,.905,.262],[.317,.889,.25],[.308,.696,.244],[.282,.671,.22],[0,.671]],28,.22);
  m.lathe(brass,-.486,.042,[[.042,.67],[.041,.675],[0,.675]],12);
  m.box(china,0,.944,-.31,1.47,.226,.053);
  m.box(wood,0,1.067,-.31,1.5,.024,.08);
  for (const x of [-.524,-.197]) {
    m.dial(brass,x,.949,[[.041,-.29],[.037,-.263],[.02,-.257],[.02,-.193],[0,-.181]],10);
    tap(m,x,.946,-.204,.215);
  }
  return m.finish();
}

// Fold a triangular wire section around each oblong link. Alternate the
// planes so the suspension stays legible when viewed from directly below.
function suspension(m,x,z,drop) {
  m.lathe(iron,x,z,[[0,-.038],[.041,-.029],[.05,0]],7);
  const count = Math.round(drop/.09), step = (drop-.022)/count;
  for (let i=0; i<count; i++) {
    m.at(x,-.022-step*(i+.5),z,'Y',i%2 ? -1.13 : .44,() => {
      const loop = (r,z) => [[-r,-step*.4,z],[0,-step*.4-r,z],[r,-step*.4,z],
        [r,step*.4,z],[0,step*.4+r,z],[-r,step*.4,z]];
      const outside = loop(.018,0);
      m.add(iron,skin([outside,loop(.009,.005),loop(.009,-.005),outside]));
    });
  }
}

// Origin on the ceiling. The long axis of each utensil hangs down from a hook.
export function potRack() {
  const m = new Shop(), y = -.812;
  for (const s of sides) {
    suspension(m,s*.636,0,-y);
    m.box(iron,0,y,s*.167,1.316,.038,.03);
    m.box(iron,s*.636,y,0,.041,.04,.334);
    m.rod(iron,.013,[s*.636,y-.003,0],[s*.636,y+.129,0]);
  }
  const utensils = [
    [-.528,.167,.126,.09,'copper'],[-.266,-.167,.154,.064,iron],
    [-.154,.167,.059,.056,'copper'],[.064,-.167,.119,.102,'copper'],
    [.27,.167,.138,.045,iron],[.52,-.167,.101,.072,'copper'],
  ];
  for (const [x,z,r,d,slot] of utensils) {
    const h = (r<.08 ? .383 : .256)+r+(z<0 ? .104 : 0);
    m.at(x,y,z,'Y',Math.sin(9*x)*.69,() => {
      m.pipe(iron,.007,[[0,0,0],[0,-.061,0],[.023,-.08,0],[.044,-.062,0],[.044,-.038,0]],4,false);
      m.rod(iron,r<.08 ? .009 : .015,[.018,-.064,0],[.018,-h+r*.81,r<.08 ? -.022 : 0],5);
      m.at(.018,-h,0,'X',r<.08 ? 1.13 : pi/2,() => {
        if (r<.08) {
          m.lathe(slot,0,0,[[0,-d],[r*.53,-d*.88],[r*.92,-d*.46],[r,0],
            [r*.91,0],[r*.76,-d*.54],[0,-d*.88]],10,1,true);
        } else {
          m.lathe(slot,0,0,[[0,-d],[r*.76,-d],[r*.89,-d*.88],[r,0],
            [r*.934,.004],[r*.785,-d*.83],[0,-d*.84]],16);
          if (d>.08) {
            m.pipe(iron,.009,[[-.049,0,-r*.87],[-.054,0,-r-.022],
              [0,0,-r-.037],[.054,0,-r-.022],[.049,0,-r*.87]],5,false);
          }
        }
      });
      if (r>.08) m.dial(brass,.018,-h+r*.94,[[.012,0],[0,.014]],6);
    });
  }
  return m.finish('fixed');
}

function jar(m,x,y,z,r,h,slot) {
  m.lathe(slot,x,z,[[r*.91,y],[r,y+h*.68],[r*.74,y+h*.81],[r*.74,y+h*.91]],9);
  m.lathe(wood,x,z,[[r*.86,y+h*.88],[r*.86,y+h],[0,y+h]],9);
}

// Back centered on the wall.
export function plateRack() {
  const m = new Shop();
  for (const s of sides) m.box(wood,s*.649,0,.12,.044,.876,.24);
  for (const y of [-.411,-.126,.16,.429]) {
    m.box(wood,0,y,.126,1.328,.028,.252);
    m.box(wood,0,y+.019,.24,1.337,.031,.022);
    m.box(wood,0,y+.064,.025,1.264,.108,.05);
  }
  m.box(wood,0,.464,.143,1.417,.043,.286);
  for (const y of [-.283,.002]) {
    for (let i=-2; i<=2; i++) {
      const x = .246*i;
      m.at(x,y,.12,'X',-.32,() => {
        m.dial(china,0,0,[[0,-.023],[.073,-.023],[.121,.014],[.12,.025],
          [.093,.015],[.069,-.012],[0,-.012]],10);
        m.dial('paintWood',0,0,[[.115,.024],[.108,.022]],10);
      });
    }
    m.rod(brass,.008,[-.642,y-.063,.199],[.642,y-.063,.199]);
  }
  for (let i=-2; i<=2; i++) {
    const x = i*.232;
    jar(m,x,.174,.138,.076,.189+.034*(i%2),i%2 ? 'copper' : china);
    m.pipe(brass,.008,[[x,-.423,.134],[x,-.494,.134],[x,-.495,.171],[x,-.468,.176]],4,false);
    m.at(x,-.555,.149,'Z',-.52,() => {
      m.lathe(china,.043,0,[[0,-.055],[.035,-.055],[.059,.05],[.051,.05],[.032,-.045],[0,-.045]],8);
      m.pipe(china,.008,[[0,.034,0],[-.029,.049,0],[-.043,.024,0],[-.035,-.009,0],[.005,-.021,0]],4,false);
    });
  }
  return m.finish('wall');
}

export function butcherBlock({seed=7}={}) {
  const m = new Shop(), rand = random(seed);
  for (const s of sides) {
    for (const t of sides) {
      const x = s*.362, z = t*.248;
      m.lathe(wood,x,z,[[.052,0],[.069,.041],[.05,.082],[.05,.129],[.078,.148],
        [.062,.184],[.053,.206],[.069,.49],[.081,.52],[.074,.562],[.069,.616]],10);
      m.box(wood,x,.621,z,.15,.129,.15);
    }
    m.box(wood,s*.362,.144,0,.069,.071,.504);
    m.box(wood,0,.614,s*.262,.789,.133,.071);
    m.box(wood,s*.368,.614,0,.079,.13,.456);
  }
  m.box(wood,0,.143,0,.734,.057,.062);
  m.box('doorWood',0,.771,0,.961,.21,.701);
  for (let i=-5; i<=5; i++) for (let j=-3; j<=3; j++) {
    m.color = [0xffebc0,0xe8c69b,0xd1b28d,0xf2d4ab,0xffdfad][Math.floor(rand()*5)];
    const x = .0873*i, z = .1*j;
    m.face('doorWood',[x-.04365,.877,z+.05],[x+.04365,.877,z+.05],
      [x+.04365,.877,z-.05],[x-.04365,.877,z-.05]);
  }
  m.color = 0xffffff;
  for (const s of sides) {
    m.box(iron,0,.742,s*.354,.974,.04,.01);
    m.box(iron,s*.485,.742,0,.011,.04,.698);
    for (const x of [-.418,.418]) m.rod(brass,.012,[x,.742,s*.358],[x,.742,s*.367],6);
  }
  m.at(-.037,.879,.052,'Y',-.158,() => m.at(0,0,0,'Z',.428,() => {
    m.box('stone',0,.068,0,.218,.128,.008);
    m.box('enamel',0,.009,0,.218,.01,.009);
    m.box(iron,0,.13,0,.218,.012,.014);
    m.box(iron,.142,.117,0,.097,.027,.01);
    m.box(wood,.225,.117,0,.149,.041,.033);
    m.box(brass,.154,.117,0,.013,.044,.035);
    for (const x of [.179,.261]) m.rod(brass,.006,[x,.117,-.018],[x,.117,.018]);
    m.dial(iron,-.087,.106,[[.011,.005],[0,.005]],8);
  }));
  return m.finish();
}

export function larderShelves({seed=17}={}) {
  const m = new Shop(), rand = random(seed);
  for (const s of sides) {
    for (const t of sides) m.box(wood,.722*s,1.074,.199*t,.068,2.148,.071);
    m.rod(iron,.009,[s*.718,.097,-.224],[-s*.718,2.049,-.224],5);
  }
  for (let row=0; row<=5; row++) {
    const y = .135+row*.4;
    m.box(wood,0,y-.023,0,1.429,.046,.382);
    m.box(wood,0,y-.044,.192,1.436,.057,.032);
    if (row===5) break;
    const count = row<2 ? 4 : 6;
    for (let i=0; i<count; i++) {
      const x = (i-(count-1)/2)*1.315/count+(rand()-.5)*.028;
      const z = (rand()-.37)*.088, h = .172+rand()*.122;
      const kind = row===0 ? 0 : row===1 ? 1 : (i+Math.floor(rand()*4))%4;
      const r = (row<2 ? .136 : .088)*(.84+rand()*.15);
      if (kind===0) {
        m.color = i%2 ? 0xcfa879 : 0xbfae8c;
        m.add('fabric',skin([[1,0],[1.1,.32],[.87,.76],[.34,.85],[.54,1],[0,.98]]
          .map(([w,t]) => w ? circle(8,(a,j) => [x+r*w*Math.sin(a)+.027*t,y+t*h,
            z+r*w*Math.cos(a)*(1-.15*(j%2))]) : [[x+.027,y+t*h,z]]),true));
      } else if (kind===1) {
        m.color = i%3 ? 0xae794b : 0x5b827b;
        m.lathe(china,x,z,[[r*.77,y],[r,y+h*.63],[r*.81,y+h*.86],[r*.86,y+h],
          [r*.72,y+h],[r*.6,y+h*.76],[0,y+h*.65]],8);
      } else if (kind===2) {
        m.lathe(i%2 ? iron : 'copper',x,z,[[r,y],[r,y+h],[0,y+h]],8);
        m.color = 0xa58b5a;
        m.lathe(china,x,z,[[r+.002,y+h*.19],[r+.002,y+h*.81]],8);
      } else {
        m.color = i%2 ? 0x829d82 : 0xe6d5b3;
        jar(m,x,y,z,r,h,china);
      }
      m.color = 0xffffff;
    }
  }
  return m.finish();
}

export function meatHooks() {
  const m = new Shop();
  for (const s of sides) suspension(m,s*.674,0,.94);
  m.rod(iron,.024,[-.759,-.94,0],[.759,-.94,0],10);
  for (let i=-2; i<=2; i++) {
    m.at(i*.281,-.94,0,'Y',.7*Math.sin(5*i),() => {
      m.pipe(iron,.012,[[-.037,-.013,0],[-.032,.026,0],[.015,.042,0],
        [.039,.017,0],[.011,-.053,0],[-.042,-.124,0],[-.047,-.193,0],
        [-.026,-.234,0],[.029,-.241,0],[.064,-.215,0],[.078,-.161,0]],6);
    });
  }
  return m.finish('fixed');
}

export function coalScuttle() {
  const m = new Shop();
  const lip = (r,h) => circle(12,t => {
    const k = Math.max(0,Math.cos(t));
    return [r*Math.sin(t),h+.114*k*k,.19*Math.cos(t)+.077*k*k];
  });
  m.add(iron,skin([[[0,0,0]],ring(0,0,0,.125,.137,12),ring(0,.03,0,.118,.129,12),
    lip(.163,.267),lip(.174,.286),lip(.15,.295),ring(0,.031,0,.108,.12,12),[[0,.031,0]]]));
  m.pipe(brass,.009,circle(11,t => [-.167*Math.cos(t*.55),.226+.236*Math.sin(t*.55),0]),5);
  for (const s of sides) m.rod(brass,.023,[.149*s,.225,0],[.179*s,.225,0],4);
  return m.finish();
}

export function fireIrons() {
  const m = new Shop();
  m.lathe(brass,0,0,[[.138,0],[.133,.026],[.027,.051],[.013,.782],[.036,.815],[0,.86]],6);
  m.rod(brass,.012,[-.14,.681,0],[.14,.681,0],4);
  for (const x of [-.099,0,.099]) {
    m.rod(iron,.008,[x,.171,.023],[x,.69,.023],4,false);
    m.lathe(brass,x,.023,[[.02,.61],[.017,.682],[.022,.691],[.013,.743],[0,.772]],4);
  }
  m.pipe(iron,.008,[[.099,.311,.023],[.099,.092,.023],[.099,.065,.081]],4);
  for (const s of sides) {
    m.pipe(iron,.007,[[0,.403,.023],[s*.029,.133,.023],[s*.014,.069,.023]],4,false);
  }
  m.at(-.099,.174,.027,'X',-.41,() => {
    m.box(iron,0,-.055,0,.09,.169,.009);
    for (const s of sides) m.box(iron,s*.045,-.055,.012,.006,.17,.027);
  });
  return m.finish();
}

export function fireScreen() {
  const m = new Shop();
  for (const s of sides) {
    m.rod(brass,.015,[s*.34,.02,0],[s*.34,.611,0],8);
    m.lathe(brass,s*.34,0,[[.021,.595],[.027,.623],[0,.663]],8);
    m.pipe(brass,.014,[[s*.34,.014,-.144],[s*.34,.06,0],[s*.34,.014,.144]]);
    m.box(brass,0,.323+s*.265,0,.676,.035,.029);
  }
  m.pipe(brass,.011,[[-.076,.601,0],[-.067,.667,0],[.067,.667,0],[.076,.601,0]]);
  // Clip both directions of the woven diamond mesh to the frame opening.
  for (const s of sides) for (let i=-22; i<=22; i++) {
    const c = i*.025, lo = Math.max(-.338,c-.261), hi = Math.min(.338,c+.261);
    const p = (x,a) => [x,.323+s*(x-c)+a,s*.002];
    const a = p(lo,-.002), b = p(hi,-.002), d = p(lo,.002), e = p(hi,.002);
    m.face(brass,a,b,e,d);
    m.face(brass,d,e,b,a);
  }
  return m.finish();
}

// Wall center. Each moving part is {pivot:[x,y,z], slots} in the parent's
// space, with its geometry local to that pivot. Rotate about Z to animate.
// Both hands point to twelve before rotation.
export function wallClock() {
  const m = new Shop();
  m.box(wood,0,-.222,.06,.34,.474,.12);
  panel(m,wood,0,-.319,.129,.318,.256,.029);
  m.box(wood,0,-.453,.077,.387,.036,.154);
  m.box(wood,0,-.481,.072,.351,.026,.144);
  m.dial(wood,0,-.454,[[.126,0],[.126,.126],[.099,.143],[0,.147]],16);
  m.dial(iron,0,-.334,[[.088,.142],[0,.152]],20);
  m.dial(brass,0,-.34,[[.059,.152],[.047,.163],[0,.173]],16);
  m.dial(wood,0,0,[[0,0],[.248,0],[.26,.061],[.262,.124],[.243,.141],[.227,.134],[0,.14]],32);
  m.dial(brass,0,0,[[.226,.133],[.219,.16],[.201,.163],[.195,.149]],32);
  m.dial(china,0,0,[[.199,.15],[0,.15]],32);
  const roman = ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'];
  for (let i=0; i<60; i++) {
    m.at(0,0,0,'Z',-tau*i/60,() => {
      const w = i%5 ? .0016 : .005;
      m.face(iron,[-w,.178,.151],[w,.178,.151],[w,.19,.151],[-w,.19,.151]);
      if (i%5) return;
      const chars = roman[i/5];
      for (let j=0; j<chars.length; j++) {
        const x = (j-(chars.length-1)/2)*.016;
        const stroke = (a,b) => m.face(iron,[x+a-.0024,.132,.151],[x+a+.0024,.132,.151],
          [x+b+.0024,.169,.151],[x+b-.0024,.169,.151]);
        if (chars[j]==='I') stroke(0,0);
        else for (const s of sides) stroke(chars[j]==='X' ? -s*.006 : 0,s*.006);
      }
    });
  }
  function hand(length,width,z) {
    const h = new Shop();
    for (const s of sides) {
      h.face(iron,[-width*.42,-.035,0],[width*.42,-.035,0],[width*.28,length*.61,0],[-width*.28,length*.61,0]);
      h.face(iron,[0,length*.49,0],[width,length*.69,0],[0,length,0],[-width,length*.69,0]);
      if (s<0) h.matrix.makeRotationY(pi);
    }
    h.dial(brass,0,0,[[.014,0],[0,.004]],10);
    return {slots:h.slots(),pivot:[0,0,z]};
  }
  return m.finish('wall',{hourHand:hand(.117,.014,.156),minuteHand:hand(.181,.009,.163)});
}

// bells[0..4] use the same pivot-local convention as the clock hands.
export function servantBells() {
  const m = new Shop(), bells = [];
  m.box(wood,0,0,.027,1.32,.445,.054);
  for (const s of sides) {
    m.box(wood,0,s*.223,.046,1.393,.037,.092);
    m.box(brass,0,s*.198,.058,1.325,.008,.012);
  }
  for (let i=-2; i<=2; i++) {
    const x = i*.248;
    m.dial(brass,x,.086,[[.032,.054],[.026,.084],[0,.096]],8);
    const spring = Array.from({length:25},(_,j) => {
      const t = j/24, r = .016+.063*t;
      return [x-r*Math.sin(t*2*tau),.086+r*Math.cos(t*2*tau),.089];
    });
    m.pipe(iron,.006,spring,3,false);
    m.box(brass,x,-.149,.064,.176,.059,.02);
    m.box(china,x,-.149,.075,.146,.036,.004);
    // Number the porcelain inserts in Roman numerals. Leave room for decals.
    const label = ['I','II','III','IV','V'][i+2];
    for (let j=0; j<label.length; j++) {
      const u = x+(j-(label.length-1)/2)*.013;
      for (const dx of label[j]==='V' ? [-.007,.007] : [0]) {
        m.face(iron,[u-.0015,-.16,.078],[u+.0015,-.16,.078],
          [u+dx+.0015,-.138,.078],[u+dx-.0015,-.138,.078]);
      }
    }
    for (const s of sides) m.dial(iron,x+s*.08,-.149,[[.005,.074],[0,.078]],5);
    const bell = new Shop();
    bell.rod(brass,.009,[0,0,0],[0,-.084,0],5);
    bell.lathe(brass,0,0,[[.084,-.181],[.086,-.166],[.063,-.143],[.049,-.088],
      [.032,-.064],[0,-.055]],12);
    bell.lathe(iron,0,0,[[0,-.084],[.053,-.144],[.076,-.181],[.084,-.181]],10);
    bell.lathe(brass,0,0,[[0,-.209],[.019,-.194],[.008,-.176],[.008,-.081]],6);
    bells.push({pivot:[x,.165,.124],slots:bell.slots()});
    m.rod(brass,.009,[x,.165,.085],[x,.165,.129],5);
  }
  return m.finish('wall',{bells});
}

export function umbrellaStand() {
  const m = new Shop();
  m.lathe(brass,0,0,[[.168,0],[.176,.041],[.142,.064],[0,.052]],14);
  for (const y of [.093,.516]) {
    m.lathe(brass,0,0,[[.146,y],[.163,y],[.163,y+.031],[.146,y+.031],[.146,y]],14);
  }
  for (const t of circle(9,a=>a)) {
    m.rod(brass,.009,[.154*Math.cos(t),.038,.154*Math.sin(t)],
      [.154*Math.cos(t),.535,.154*Math.sin(t)],5,false);
  }
  for (const s of sides) {
    m.at(s*.025,.057,.016*s,'Z',-s*.106,() => {
      m.rod(wood,.012,[0,0,0],[0,.895+s*.06,0],7);
      m.color = s>0 ? 0x2d3336 : 0x582d2c;
      m.add('fabric',skin([[.011,.097],[.046,.521],[.069,.723],[.014,.683]]
        .map(([r,y]) => circle(14,(t,i) => [r*Math.cos(t)*(1-.31*(i%2)),
          y-(i%2)*.042*y,r*Math.sin(t)*(1-.31*(i%2))]))));
      m.color = 0xffffff;
      const h = .891+s*.06;
      m.pipe(wood,.014,[[0,h,0],[s*.012,h+.045,0],[s*.054,h+.066,0],
        [s*.093,h+.052,0],[s*.106,h+.008,0],[s*.093,h-.013,0]],7);
    });
  }
  return m.finish();
}

export function coatHooks() {
  const m = new Shop();
  m.box(wood,0,0,.028,1.395,.174,.056);
  for (const s of sides) m.box(wood,0,s*.086,.039,1.421,.024,.078);
  for (let i=-2; i<=2; i++) {
    const x = i*.308;
    m.dial(brass,x,0,[[.043,.055],[.031,.076],[0,.078]],8);
    m.pipe(brass,.012,[[x,.003,.069],[x,-.041,.128],[x,-.042,.168],[x,.006,.186]],5);
    m.pipe(brass,.011,[[x,0,.07],[x,.084,.093],[x,.109,.136]],5);
    m.dial(brass,x,.108,[[.019,.127],[0,.152]],6);
  }
  for (const s of sides) {
    const x = s*.308, h = s<0 ? 1.228 : .921;
    m.color = s<0 ? 0x645346 : 0x455b66;
    // The same folds run down from a pinched neck to an uneven flared hem.
    const rows = [[.246,-h,.125],[.213,-h*.71,.112],[.156,-.442,.096],
      [.184,-.229,.11],[.191,-.122,.105],[.069,.034,.069],[.048,.066,.043]];
    m.add('fabric',skin(rows.map(([w,y,d]) => circle(32,t => {
      const phase = 8*t+.88*y+s;
      const f = 1+.176*Math.cos(phase)+.071*Math.sin(5*t-y);
      return [x+w*f*Math.sin(t)+.026*s*y,y+.034*Math.sin(5*t)*y,
        .175+d*f*Math.cos(t)-.029*y];
    })),true));
    for (const k of sides) {
      m.add('fabric',skin([[.047,-.836],[.056,-.56],[.067,-.344],[.069,-.168],[.037,-.101]]
        .map(([r,y]) => circle(10,t => [x+k*(.151-y*.079+r*Math.sin(t)),
          y+.011*Math.cos(3*t),.198-y*.081+r*Math.cos(t)])),true));
      m.face('fabric',[x,-.348,.324],[x+k*.106,-.098,.294],[x+k*.074,.024,.231]);
      m.face('fabric',[x,-.348,.324],[x+k*.074,.024,.231],[x+k*.106,-.098,.294]);
    }
    m.color = 0xffffff;
    for (let j=0; j<3; j++) m.dial(wood,x,-.354-j*.079,[[.011,.304],[0,.316]],6);
  }
  return m.finish('wall');
}

// Center of doorway at floor level. Z=0 is the face of the outer casing.
export function boardedDoor({width=1.42,height=2.4,seed=22}={}) {
  const m = new Shop(), rand = random(seed);
  for (let i=0; i<6; i++) {
    const a = (i%2 ? -1 : 1)*Math.min(.07+rand()*.204,Math.atan(.18*height/(width+.25)));
    const y = (.124+.15*i)*height;
    m.at(0,y,.019+.039*(i%2),'Z',a,() => {
      const w = (width/2+.125)/Math.cos(a), h = height*(.029+rand()*.014);
      m.color = [0xc3cccd,0x8da0ab,0xd3e8f0][i%3];
      // Ragged saw cuts at both ends of a plank.
      const cuts = sides.map(s => Array.from({length:8},() => s*(w-rand()*.065)));
      const p = (i,j,z) => [cuts[i][j],h*(2*j/7-1),z*.019];
      for (let j=0; j<7; j++) {
        m.face('doorWood',p(0,j,1),p(1,j,1),p(1,j+1,1),p(0,j+1,1));
        m.face('doorWood',p(1,j,-1),p(0,j,-1),p(0,j+1,-1),p(1,j+1,-1));
        m.face('doorWood',p(0,j,-1),p(0,j,1),p(0,j+1,1),p(0,j+1,-1));
        m.face('doorWood',p(1,j,1),p(1,j,-1),p(1,j+1,-1),p(1,j+1,1));
      }
      m.face('doorWood',p(0,7,1),p(1,7,1),p(1,7,-1),p(0,7,-1));
      m.face('doorWood',p(0,0,-1),p(1,0,-1),p(1,0,1),p(0,0,1));
      m.color = 0xffffff;
      for (const s of sides) for (const t of sides) {
        const x = s*(width/2+.032)/Math.cos(a)+rand()*.021;
        m.dial(iron,x,t*h*.51,[[.012,.019],[.01,.024],[0,.025]],6);
      }
    });
  }
  return m.finish('fixed');
}

function keyhole(m,slot,x,y,z) {
  m.dial(slot,x,y,[[.017,z],[0,z+.002]],9);
  m.face(slot,[x-.013,y-.041,z+.002],[x+.013,y-.041,z+.002],
    [x+.005,y-.008,z+.002],[x-.005,y-.008,z+.002]);
}

// Endpoint coordinates are in the caller's space. Distribute an odd number
// of links by arc length so they still mesh near the bottom of a deep sag.
export function chainAndPadlock({from=[-.59,0,0],to=[.59,0,0],sag=.15}={}) {
  const m = new Shop();
  const path = Array.from({length:129},(_,i) => {
    const t = i/128;
    const p = vec(from).lerp(vec(to),t);
    p.y -= 4*sag*t*(1-t);
    return p;
  });
  const arc = [0];
  for (let i=1; i<path.length; i++) arc.push(arc[i-1]+path[i-1].distanceTo(path[i]));
  const length = arc.at(-1);
  if (length<.001) throw new RangeError('Chain needs two separated anchor points or a sag');
  const sample = u => {
    const d = Math.min(length,Math.max(0,u*length));
    const i = Math.max(1,arc.findIndex(a => a>=d));
    return path[i-1].clone().lerp(path[i],(d-arc[i-1])/(arc[i]-arc[i-1]));
  };
  const half = Math.max(1,Math.min(16,Math.round(length/.102)));
  const step = length/(2*half), r = step*.414;
  for (let i=-half; i<=half; i++) {
    const u = .5+i/(2*half);
    const tangent = sample(u+.001).sub(sample(u-.001)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(vec([1,0,0]),tangent);
    const g = new THREE.TorusGeometry(r,r*.269,4,8);
    const uv = g.attributes.uv;
    for (let k=0; k<uv.count; k++) uv.setXY(k,uv.getX(k)*tau*r*1.28,uv.getY(k)*tau*r*.269);
    g.scale(1.54,1,1).rotateX(i%2 ? .17 : pi/2+.17).applyQuaternion(q).translate(...sample(u).toArray());
    m.add(iron,g);
  }
  const lock = sample(.5);
  m.at(lock.x+.047*Math.cos(.17),lock.y,lock.z-.047*Math.sin(.17),'Y',.17,() => {
    m.pipe(brass,.013,[[-.047,-.086,0],[-.047,-.014,0],[-.028,.018,0],[0,.028,0],
      [.028,.018,0],[.047,-.014,0],[.047,-.086,0]],8,false);
    m.lathe(brass,0,0,[[0,-.207],[.076,-.207,.034],[.089,-.186,.042],[.089,-.078,.042],
      [.079,-.066,.035],[0,-.066]],16,.25);
    keyhole(m,iron,0,-.118,.043);
    for (const x of [-.064,.064]) m.dial(iron,x,-.136,[[.008,.041],[0,.048]],6);
  });
  return m.finish('fixed');
}

// One leaf extends along +X from the hinge pin. Swing about local Y.
export function ironGate({width=3,height=2.45}={}) {
  const m = new Shop();
  const count = Math.min(21,Math.max(3,Math.round(width/.146)));
  for (let i=0; i<=count; i++) {
    const x = (width-.049)*i/count;
    const r = i===0 || i===count ? .03 : .017;
    m.rod(iron,r,[x,.046,0],[x,height-.183,0],6);
    m.lathe(brass,x,0,[[.031,height-.241],[.031,height-.207],[.018,height-.194]],6);
    m.lathe(iron,x,0,[[.014,height-.208],[.055,height-.139,.028],[0,height]],6);
  }
  for (const y of [.348,height-.431]) {
    m.box(iron,width/2,y,0,width,.086,.068);
    m.box(iron,width/2,y+.044,0,width,.009,.079);
    m.lathe(iron,0,0,[[0,y-.143],[.054,y-.143],[.055,y+.143],[0,y+.143]],8);
    for (const x of [.108,width-.117]) m.dial(brass,x,y,[[.018,.034],[0,.052]],7);
  }
  m.box(iron,width-.137,1.061,0,.288,.324,.113);
  m.box(brass,width-.104,1.066,.06,.101,.144,.014);
  keyhole(m,iron,width-.104,1.079,.068);
  m.rod(brass,.016,[width-.234,.975,.051],[width-.234,1.165,.051]);
  m.pipe(brass,.015,[[width-.234,.991,.054],[width-.234,1.003,.135],
    [width-.234,1.137,.135],[width-.234,1.151,.054]]);
  return m.finish('fixed');
}
