// Meters, Y up. Local fronts face +Z. All dimensions include the visible finish.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SLOT_NAMES = Object.freeze([
  'trimWood', 'paintWood', 'doorWood', 'metal', 'glass', 'fabric',
  'plaster', 'brick', 'stone', 'books', 'canvas',
]);

const tau = Math.PI * 2;
const sides = [-1, 1];
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const offset = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const rotate = (axis, angle) => new THREE.Matrix4()['makeRotation' + axis](angle);

function randomSource(seed) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Keep the source reusable, including when reflecting a run or a door.
export function place(slots, matrix4) {
  const mirror = matrix4.determinant() < 0;
  const result = {};
  for (const [name, source] of Object.entries(slots)) {
    const g = source.clone().applyMatrix4(matrix4);
    if (mirror) {
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
      const indices = g.index.array;
      for (let i = 0; i < indices.length; i += 3) {
        [indices[i], indices[i + 2]] = [indices[i + 2], indices[i]];
      }
    }
    result[name] = g;
  }
  return result;
}

export function mergeSlots(list) {
  const groups = new Map();
  for (const slots of list) {
    for (const [key, g] of Object.entries(slots)) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(g);
    }
  }
  const result = {};
  for (const [key, parts] of groups) {
    const indexed = parts.every(g => g.index);
    const colored = parts.some(g => g.attributes.color);
    result[key] = mergeGeometries(parts.map(source => {
      let g = !indexed && source.index ? source.toNonIndexed() : source;
      if (colored && !g.attributes.color) {
        if (g === source) g = g.clone();
        const white = new Float32Array(g.attributes.position.count * 3).fill(1);
        g.setAttribute('color', new THREE.BufferAttribute(white, 3));
      }
      return g;
    }));
    if (!result[key]) throw new Error('Incompatible geometry in ' + key);
  }
  return result;
}

// One indexed buffer per finish. Split vertices at hard edges and grain seams.
// Each face starts with its grain edge. Distances are measured before placement.
class Joinery {
  buffers = new Map();
  matrix = new THREE.Matrix4();
  tint = new THREE.Color();

  at(transform, build) {
    const saved = this.matrix;
    this.matrix = saved.clone().multiply(transform);
    build();
    this.matrix = saved;
  }

  face(slot, a, b, c, d, uv) {
    if (!this.buffers.has(slot)) this.buffers.set(slot, { p: [], uv: [], indices: [], colors: [] });
    const buf = this.buffers.get(slot);
    const base = buf.p.length / 3;
    const point = new THREE.Vector3();
    for (const v of d ? [a, b, c, d] : [a, b, c]) {
      point.fromArray(v).applyMatrix4(this.matrix);
      buf.p.push(point.x, point.y, point.z);
      if (slot === 'books') buf.colors.push(this.tint.r, this.tint.g, this.tint.b);
    }
    if (uv) buf.uv.push(...uv);
    else {
      const u = distance(a, b), v = distance(a, d || c);
      buf.uv.push(0, 0, u, 0, u, v);
      if (d) buf.uv.push(0, v);
    }
    const reverse = this.matrix.determinant() < 0;
    const i = base + (reverse ? 2 : 0), j = base + (reverse ? 0 : 2);
    buf.indices.push(i, base + 1, j);
    if (d) buf.indices.push(i, j, base + 3);
  }

  box(slot, x, y, z, w, h, depth) {
    const half = [w / 2, h / 2, depth / 2];
    const center = [x, y, z];
    for (let axis = 0; axis < 3; axis++) {
      const i = (axis + 1) % 3, j = (axis + 2) % 3;
      for (const side of sides) {
        const corner = (s, t) => {
          const p = center.slice();
          p[axis] += side * half[axis];
          p[i] += s * half[i];
          p[j] += t * half[j];
          return p;
        };
        const corners = [corner(-1, -side), corner(1, -side), corner(1, side), corner(-1, side)];
        if (half[j] > half[i]) corners.push(corners.shift());
        this.face(slot, ...corners);
      }
    }
  }

  // Sweep a stepped profile along X. Profile runs from foot to head, facing +Z.
  molding(slot, length, profile, cap = true) {
    const x = length / 2;
    let v = 0;
    for (let i = 1; i < profile.length; i++) {
      const [y, z] = profile[i - 1], [Y, Z] = profile[i];
      const next = v + Math.hypot(Y - y, Z - z);
      this.face(slot, [-x,y,z], [x,y,z], [x,Y,Z], [-x,Y,Z],
        [0,v, length,v, length,next, 0,next]);
      if (cap && y !== Y) {
        for (const s of sides) {
          const lo = [s*x,y,0], hi = [s*x,Y,0], p = [s*x,y,z], q = [s*x,Y,Z];
          if (Z) this.face(slot, lo, ...(s > 0 ? [hi,q] : [q,hi]));
          if (z) this.face(slot, lo, ...(s > 0 ? [q,p] : [p,q]));
        }
      }
      v = next;
    }
  }

  // Mitered bands around a rectangle. Each pair is [inset, face depth].
  panel(slot, x, y, z, w, h, profile, fill = true) {
    const corners = ([t, d]) => {
      const a = w/2 - t, b = h/2 - t;
      return [[x-a,y-b,z+d], [x+a,y-b,z+d], [x+a,y+b,z+d], [x-a,y+b,z+d]];
    };
    let ring = corners(profile[0]);
    for (const step of profile.slice(1)) {
      const inside = corners(step);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const u = distance(ring[i], ring[j]), du = (u - distance(inside[i], inside[j])) / 2;
        const v = Math.hypot(du, inside[i][2] - ring[i][2]);
        this.face(slot, ring[i], ring[j], inside[j], inside[i], [0,0, u,0, u-du,v, du,v]);
      }
      ring = inside;
    }
    if (fill) {
      if (h > w) ring.push(ring.shift());
      this.face(slot, ...ring);
    }
  }

  // Turn [radius, depth] points about +Z, including flat discs and hollow rings.
  turned(slot, x, y, profile, segments = 10) {
    const point = (r, z, i) => [x + r*Math.cos(tau*i/segments), y + r*Math.sin(tau*i/segments), z];
    let v = 0;
    for (let k = 1; k < profile.length; k++) {
      const [r,z] = profile[k-1], [R,Z] = profile[k];
      const next = v + Math.hypot(R-r, Z-z);
      for (let i = 0; i < segments; i++) {
        const a = point(r,z,i), b = point(r,z,i+1), c = point(R,Z,i+1), d = point(R,Z,i);
        const u = tau * Math.max(r,R) / segments;
        if (!R) this.face(slot,a,b,c,null,[0,v, u,v, u/2,next]);
        else if (!r) this.face(slot,a,c,d,null,[u/2,v, u,next, 0,next]);
        else this.face(slot,a,b,c,d,[i*u,v, (i+1)*u,v, (i+1)*u,next, i*u,next]);
      }
      v = next;
    }
  }

  finish() {
    const slots = {};
    for (const [name, { p, uv, indices, colors }] of this.buffers) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      if (colors.length) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.setIndex(indices);
      g.computeVertexNormals();
      if (name === 'fabric') {
        // Smooth the folds while keeping the edges of all woodwork crisp.
        const normals = new Map();
        const key = i => p[i*3] + ',' + p[i*3+1] + ',' + p[i*3+2];
        const n = g.attributes.normal;
        for (let i=0; i<n.count; i++) {
          const k = key(i);
          if (!normals.has(k)) normals.set(k,new THREE.Vector3());
          normals.get(k).add(new THREE.Vector3().fromBufferAttribute(n,i));
        }
        for (let i=0; i<n.count; i++) {
          const v = normals.get(key(i)).normalize();
          n.setXYZ(i,v.x,v.y,v.z);
        }
      }
      slots[name] = g;
    }
    return slots;
  }
}

const ogee = [[0,0],[0,.73],[.09,1],[.22,1],[.28,.71],[.65,.6],[.84,.27],[1,.25],[1,0]];
const casing = [[0,0],[0,.62],[.09,.82],[.18,.64],[.27,.46],[.62,.46],[.78,.86],[.85,1],[1,1],[1,0]];
const field = [[0,0],[.012,.009],[.025,.009],[.038,-.014],[.057,-.014],[.082,-.003]];

// At a shared corner, slope the ends of each course back to the wall at 45 degrees.
export function wallTrim(run, opts = {}) {
  const { a, b, normal, height = 3.3, openings = [] } = run;
  const { baseboard = {}, chairRail = {}, pictureRail = {}, crown = {},
    wainscot = false, slot = 'trimWood' } = opts;
  const length = distance(a,b);
  const m = new Joinery();
  m.matrix.set((b[0]-a[0])/length,0,normal[0],a[0], 0,1,0,0,
    (b[1]-a[1])/length,0,normal[1],a[1], 0,0,0,1);

  function spans(lo, hi, build) {
    let start = 0;
    for (const gap of [...openings].sort((u,v) => u.from-v.from)) {
      if (gap.top <= lo || (gap.bottom ?? 0) >= hi) continue;
      const end = Math.min(length, gap.from);
      if (end > start) build(start, end);
      start = Math.max(start, gap.to);
    }
    if (length > start) build(start, length);
  }
  function course(material, y, h, depth, profile) {
    spans(y,y+h,(l,r) => {
      const point = (x,[t,d]) => {
        const z = d*depth;
        const cut = Math.min(z,(r-l)/2);
        return [x === 0 ? cut : x === length ? length-cut : x, y+t*h, z];
      };
      let v = 0;
      for (let i = 1; i < profile.length; i++) {
        const p = profile[i-1], q = profile[i];
        const A = point(l,p), B = point(r,p), C = point(r,q), D = point(l,q);
        const next = v + Math.hypot(A[1]-D[1], A[2]-D[2]);
        m.face(material,A,B,C,D,[A[0],v, B[0],v, C[0],next, D[0],next]);
        v = next;
      }
    });
  }
  const base = baseboard ? baseboard.height ?? .24 : 0;
  if (baseboard) course(slot,0,base,baseboard.depth ?? .03,
    [[0,1],[.14,1],[.19,.79],[.71,.79],[.77,.98],[.84,.98],[.9,.55],[1,.42],[1,0]]);
  const chair = chairRail.y ?? .95, railH = chairRail.height ?? .07;
  if (chairRail) course(slot,chair-railH/2,railH,chairRail.depth ?? .035,casing);
  if (pictureRail) course(slot,pictureRail.y ?? 2.55,.046,.031,ogee);
  if (crown) {
    const h = crown.height ?? .14;
    course('plaster',height-h,h,crown.depth ?? .12,
      [[0,0],[0,.16],[.09,.2],[.16,.18],[.23,.32],[.27,.32],[.37,.27],
        [.55,.38],[.72,.62],[.77,.82],[.84,.82],[.86,1],[1,1]]);
  }
  if (wainscot) {
    const top = wainscot.top ?? chair;
    // Continue the lower part of the dado under a high sill.
    const edges = new Set([0,length]);
    for (const o of openings) {
      edges.add(Math.max(0,Math.min(o.from,length)));
      edges.add(Math.max(0,Math.min(o.to,length)));
    }
    const xs = [...edges].sort((a,b) => a-b);
    for (let i=1; i<xs.length; i++) {
      const l = xs[i-1], r = xs[i], w = r-l;
      let h = top;
      for (const o of openings) if (o.from < r && o.to > l && o.top > 0) h = Math.min(h,o.bottom ?? 0);
      if (h <= base) continue;
      m.box(slot,(l+r)/2,(base+h)/2,.007,w,h-base,.014);
      const count = Math.max(1,Math.round(w/(wainscot.panelWidth ?? .75)));
      if (w/count < .29 || h-base < .29) continue;
      for (let j=0; j<count; j++) {
        m.panel(slot,l+(j+.5)*w/count,(base+h)/2,.014,w/count-.11,h-base-.12,
          [[0,0],[.014,.011],[.025,.011],[.042,.001],[.056,.001],[.075,.008]]);
      }
    }
  }
  return m.finish();
}

function jamb(m, x, y, z, length, width, depth, material = 'trimWood', cap = true) {
  m.at(offset(x,y,z).multiply(rotate('Z',Math.PI/2)), () =>
    m.molding(material,length,casing.map(([t,d]) => [(t-.5)*width,d*depth]),cap));
}

// Center of opening at floor level, centered in wall thickness.
export function doorCasing({ width = 1.5, height = 2.45, wallThickness = .3, casingWidth = .13 } = {}) {
  const m = new Joinery(), edge = width/2, z = wallThickness/2, c = casingWidth;
  const wood = 'trimWood';
  for (const s of sides) {
    m.box(wood,s*(edge-.012),height/2,0,.024,height,wallThickness);
    m.box(wood,s*(edge-.031),height/2,-.04,.014,height-.02,.033);
  }
  m.box(wood,0,height-.014,0,width-.048,.028,wallThickness);
  m.box('metal',0,.007,0,width-.048,.014,wallThickness+.04);
  for (const s of sides) m.at(rotate('Y',s < 0 ? Math.PI : 0), () => {
    for (const k of sides) {
      const x = k*(edge+c/2-.018);
      m.at(new THREE.Matrix4().makeScale(-k,1,1), () =>
        jamb(m,-Math.abs(x),(height+.28)/2,z,height-.28,c,.064,wood,false));
      m.box(wood,x,.14,z+.036,c+.022,.28,.072);
      m.box(wood,x,.257,z+.04,c+.032,.035,.08);
      m.box(wood,x,height+c/2,z+.036,c+.008,c,.072);
      m.turned(wood,x,height+c/2,[[c*.46,z+.072],[c*.38,z+.081],[c*.3,z+.073],[0,z+.089]],12);
    }
    m.at(offset(0,height,z), () =>
      m.molding(wood,width-.044,casing.map(([t,d]) => [t*c,d*.064])));
    m.at(offset(0,height+c,z), () =>
      m.molding(wood,width+c*2+.06,[[0,0],[0,.07],[.033,.096],[.048,.096],[.048,0]]));
  });
  return m.finish();
}

// A segmental intrados below a rectangular rough opening. Same origin as doorCasing.
export function archway({ width = 1.8, height = 2.45, wallThickness = .3 } = {}) {
  const m = new Joinery(), wood = 'trimWood';
  const a = width/2-.026, z = wallThickness/2, rise = Math.min(.3,width*.15);
  const spring = height-rise-.025, radius = (a*a+rise*rise)/(2*rise);
  const angle = Math.asin(a/radius), count = 16;
  for (const k of sides) {
    m.box(wood,k*(a+.013),height/2,0,.026,height,wallThickness);
    m.at(offset(k*a,0,0).multiply(rotate('Y',-k*Math.PI/2)), () => {
      for (const t of [.28,.73]) {
        m.panel(wood,0,spring*t,0,wallThickness*.8,spring*.4,[[0,0],[.013,.012],[.025,.001],[.044,.005]]);
      }
    });
  }
  const path = (i,r,d) => {
    const theta = angle*(i/count*2-1);
    return [(radius+r)*Math.sin(theta), spring+rise-radius+(radius+r)*Math.cos(theta),d];
  };
  for (let i=0; i<count; i++) {
    m.face(wood,path(i,0,-z),path(i+1,0,-z),path(i+1,0,z),path(i,0,z));
  }
  for (const s of sides) m.at(rotate('Y',s < 0 ? Math.PI : 0), () => {
    for (const k of sides) {
      const x = k*(a+.076);
      jamb(m,x,height/2,z,height,.152,.062,wood,false);
      m.box(wood,x,.14,z+.038,.174,.28,.076);
      m.box(wood,x,spring,z+.042,.21,.114,.084);
      m.box(wood,x,spring+.046,z+.05,.245,.035,.1);
    }
    m.box(wood,0,height+.067,z+.012,width+.24,.134,.024);
    m.at(offset(0,height+.134,z), () =>
      m.molding(wood,width+.314,[[0,0],[0,.039],[.027,.079],[.046,.079],[.046,0]]));
    const bands = [[0,0],[0,.042],[.014,.055],[.038,.028],[.086,.03],[.108,.068],[.14,.068],[.14,0]];
    for (let i=0; i<count; i++) {
      const p = path(i,0,z), q = path(i+1,0,z);
      m.face(wood,p,q,[q[0],height,z],[p[0],height,z]);
      for (let j=1; j<bands.length; j++) {
        const [r,d] = bands[j-1], [R,D] = bands[j];
        m.face(wood,path(i,r,z+d),path(i+1,r,z+d),path(i+1,R,z+D),path(i,R,z+D));
      }
    }
    m.box(wood,0,height+.041,z+.041,.142,.213,.082);
    m.panel(wood,0,height+.041,z+.082,.125,.19,[[0,0],[.019,.014],[.029,.005]]);
  });
  return m.finish();
}

// Both hands have their hinge edge at X=0, extending along +X. Hand selects the
// pin face. Reflect X to hang a right leaf in a common frame (see doubleDoor).
export function panelDoor({ width = 1.42, height = 2.4, thickness = .045, panels = 6, hinge = 'left' } = {}) {
  const m = new Joinery(), wood = 'doorWood', t = thickness/2;
  const stile = Math.min(width*.135,.153), middle = stile*.81;
  const pw = (width-stile*2-middle)/2;
  for (const x of [stile/2,width-stile/2,width/2]) {
    m.box(wood,x,height/2,0,x === width/2 ? middle : stile,height,thickness);
  }
  const rails = panels === 6 ? [[0,.102],[.385,.45],[.745,.79],[.94,1]]
    : [[0,.105],[.387,.45],[.939,1]];
  for (const x of [stile+pw/2,width-stile-pw/2]) {
    for (let i=0; i<rails.length; i++) {
      const [bottom,top] = rails[i];
      m.box(wood,x,height*(bottom+top)/2,0,pw,height*(top-bottom),thickness);
      if (!i) continue;
      const low = rails[i-1][1];
      for (const s of sides) m.at(new THREE.Matrix4().makeScale(1,1,s), () =>
        m.panel(wood,x,(bottom+low)*height/2,t,pw,(bottom-low)*height,field));
    }
  }
  for (const s of sides) m.at(new THREE.Matrix4().makeScale(1,1,s), () => {
    const x = width-stile*.52, y = height*.425;
    m.box('metal',x,y-.047,t+.002,.068,.222,.004);
    m.turned('metal',x,y,[[.047,t+.004],[.042,t+.014],[.017,t+.014],[.014,t+.05],
      [.035,t+.061],[.038,t+.086],[.025,t+.103],[0,t+.108]],12);
    m.turned('metal',x,y-.109,[[.022,t+.004],[.018,t+.01],[0,t+.01]]);
    m.box(wood,x,y-.115,t+.011,.009,.025,.003);
  });
  const hand = hinge === 'right' ? -1 : 1;
  for (const y of [.21,height/2,height-.21]) {
    m.box('metal',.019,y,hand*t,.038,.111,.004);
    m.at(offset(0,y,hand*(t+.006)).multiply(rotate('X',-Math.PI/2)), () =>
      m.turned('metal',0,0,[[0,-.065],[.011,-.065],[.011,.065],[0,.065]],8));
  }
  return m.finish();
}

// Height includes the transom. Place leaves at +/- (width/2 - .032), Y=.018.
// Mirror the right leaf in X so its chain hardware also faces the room.
export function doubleDoor({ width = 2.4, height = 2.6, transom = true, wallThickness = .3 } = {}) {
  const m = new Joinery(), wood = 'trimWood';
  const bar = transom ? height-.35 : height;
  const w = width/2-.035;
  if (transom) {
    m.box(wood,0,bar+.031,0,width-.048,.062,.14);
    const h = height-bar-.09, y = bar+.062+h/2;
    m.box('glass',0,y,0,width-.05,h,.008);
    for (let i=-3; i<=3; i++) m.box(wood,i*width/8,y,0,.027,h,.053);
    for (const s of sides) {
      m.at(offset(0,bar+.062,s*.029), () => {
        for (let i=-3; i<=3; i++) {
          const x = i*width/8;
          m.at(offset(x/2,h/2,0).multiply(rotate('Z',Math.atan2(h,x))), () =>
            m.box('metal',0,0,0,Math.hypot(x,h),.014,.012));
        }
      });
    }
  }
  function leaf(right) {
    const fittings = new Joinery(), links = [];
    fittings.box('metal',w-.115,1.25,.036,.215,.151,.018);
    fittings.turned('metal',w-.128,1.25,[[.05,.045],[.036,.091],[0,.091]]);
    for (const dy of [-.052,.052]) for (const dx of [.036,.196]) {
      fittings.turned('metal',w-dx,1.25+dy,[[.01,.045],[0,.06]],6);
    }
    // A short length of heavy welded links hangs from each staple.
    for (let i=0; i<5; i++) {
      const link = new THREE.TorusGeometry(.026,.007,4,8);
      link.scale(1.18,1,1).rotateX(i%2 ? 1.15 : -.36).rotateZ(-.45)
        .translate(w-.134+i*.03,1.25-.074*Math.sin(i*.37),.1);
      const uv = link.attributes.uv;
      for (let j=0; j<uv.count; j++) uv.setXY(j,uv.getX(j)*.18,uv.getY(j)*.044);
      links.push({ metal: link });
    }
    if (!right) {
      fittings.box('metal',w,1.119,.101,.116,.138,.055);
      fittings.turned('doorWood',w,1.131,[[.013,.129],[0,.13]],8);
      fittings.box('doorWood',w,1.111,.13,.012,.032,.004);
    }
    return mergeSlots([panelDoor({width:w,height:bar-.052,thickness:.06,panels:4}),
      fittings.finish(),...links]);
  }
  return { left: leaf(false), right: leaf(true),
    frame: mergeSlots([doorCasing({ width,height,wallThickness,casingWidth:.18 }),m.finish()]) };
}

// Floor below opening center, midway through wall. Panes count columns and rows per sash.
export function sashWindow({ width = 1.1, height = 1.7, sill = .85, wallThickness = .3,
  panes = [2,2], boarded = false, curtains = null, seed = 1 } = {}) {
  const m = new Joinery(), paint = 'paintWood', z = wallThickness/2, rand = randomSource(seed);
  const mid = sill+height/2, top = sill+height;
  const w = width-.196, h = (height-.062)/2-.1;
  for (const s of sides) {
    m.box(paint,s*(width/2-.024),mid,0,.048,height,wallThickness);
    jamb(m,s*(width/2+.03),mid,z,height,.12,.051,paint,false);
  }
  m.box(paint,0,top-.025,0,width-.096,.05,wallThickness);
  m.at(offset(0,top,z), () => m.molding(paint,width+.23,casing.map(([t,d]) => [t*.12,d*.06])));
  m.box('stone',0,sill-.036,.035,width+.32,.072,wallThickness+.14);
  m.at(offset(0,sill-.072,z), () => m.molding(paint,width+.14,ogee.map(([t,d]) => [t*.109-.109,d*.048])));

  for (const side of sides) {
    const y = sill+(h+.1)*(side > 0 ? 1.5 : .5), depth = -side*.029;
    for (const s of sides) {
      m.box(paint,s*(w/2+.025),y,depth,.05,h+.1,.058);
      m.box(paint,0,y+s*(h/2+.025),depth,w,.05,.058);
    }
    const [cols, rows] = panes;
    for (let i=1; i<cols; i++) m.box(paint,w*(i/cols-.5),y,depth,.024,h,.037);
    for (let i=1; i<rows; i++) m.box(paint,0,y+h*(i/rows-.5),depth,w,.024,.034);
    for (let i=0; i<cols; i++) for (let j=0; j<rows; j++) {
      const X = w*((i+.5)/cols-.5), Y = y+h*((j+.5)/rows-.5);
      m.face('glass',[X-w/cols/2,Y-h/rows/2,depth],[X+w/cols/2,Y-h/rows/2,depth],
        [X+w/cols/2,Y+h/rows/2,depth],[X-w/cols/2,Y+h/rows/2,depth]);
    }
  }
  // the sash fastener: a small dark catch and its lever, turned across
  m.box('iron',0,mid-.024,.064,.05,.012,.018);
  m.turned('iron',0,mid-.014,[[.011,.056],[.011,.07],[.006,.074],[0,.074]],10);
  m.at(offset(.018,mid-.013,.07).multiply(rotate('Z',.16)), () => m.box('iron',0,0,0,.05,.008,.007));

  if (boarded) {
    // Nailers bridge the stepped casing under the two courses of boards.
    for (const s of sides) m.box('trimWood',s*(width/2+.027),mid,z+.051,.081,height,.032);
    for (let i=0; i<4; i++) {
      const span = width+.19+rand()*.12;
      const y = sill+height*(i+.54)/4;
      m.at(offset(rand()*.045-.02,y,z+.087+(i%2)*.042)
        .multiply(rotate('Z',(i%2 ? 1 : -1)*(.09+rand()*.28))), () => {
          const thick = .138+rand()*.075;
          m.box('trimWood',0,0,0,span,thick,.042);
          for (const k of sides) {
            m.box('trimWood',k*.024,k*(thick/2+.006),-.004,span-.1,.012,.032);
            for (const dy of [-.035,.034]) {
              const nail = k*(width/2+.029)+rand()*.024;
              if (i%2) m.box('trimWood',nail,dy,-.042,.039,.068,.042);
              m.turned('metal',nail,dy,[[.009,.021],[0,.029]],6);
            }
          }
        });
    }
  }
  const cords = [];
  if (curtains) {
    const rod = top+.218, reach = width/2+.302, front = z+(boarded ? .286 : .188);
    m.at(offset(0,rod,front).multiply(rotate('Y',Math.PI/2)), () => {
      m.turned('metal',0,0,[[.018,-reach],[.018,reach]]);
      for (const s of sides) m.at(new THREE.Matrix4().makeScale(1,1,s), () =>
        m.turned('metal',0,0,[[.024,reach],[.04,reach+.037],[0,reach+.084]]));
    });
    for (const s of sides) {
      m.box('metal',s*(reach-.02),rod,front/2+z/2,.028,.027,front-z);
      const nx = 60, ny = 14, grid = [];
      for (let i=0; i<=nx; i++) {
        const u = 1-(1-i/nx)**1.5;     // finest at the free edge, where the folds are
        const tear = curtains === 'torn' ? rand()**4*.58 : 0;
        const edge = .066+.035*Math.sin(17*u+s)+tear;
        const column = [];
        for (let j=0; j<=ny; j++) {
          const t = j/ny, pinch = Math.exp(-(((t-.64)*4.6)**2));
          const spread = curtains === 'drawn' ? reach-.035 : .48+.115*t-.375*pinch;
          const phase = tau*(u*5+.055*Math.sin(7*t+4*u)+.08*t);
          const x = s*(reach-.044-spread*u+.068*pinch+.012*Math.sin(phase));
          const y = rod-.026-(rod-.026-edge)*t-.07*u*Math.sin(Math.PI*t);
          // below the cord the cloth spreads, and goes on spreading in folds to its very edge
          const flare = curtains === 'drawn' ? 0 : Math.min(1,Math.max(0,(t-.67)*4));
          const depth = front+(.061-.04*pinch)*Math.cos(phase)+.065*t*t+.022*Math.sin(phase*1.6+t)
            +.03*flare*Math.sin(tau*(u*u*11+.3*t)+s);
          column.push([x,y,depth,u]);
        }
        grid.push(column);
        if (i%12 === 0) {
          m.at(offset(column[0][0],rod,front).multiply(rotate('Y',Math.PI/2)), () =>
            m.turned('metal',0,0,[[.023,-.007],[.034,-.007],[.034,.007],[.023,.007]],6));
        }
      }
      for (let i=0; i<nx; i++) for (let j=0; j<ny; j++) {
        const a = grid[i][j], b = grid[i+1][j], c = grid[i+1][j+1], d = grid[i][j+1];
        // Warp follows each hanging pleat. Preserve the weave across adjacent quads.
        const v = a[3]*1.44, V = b[3]*1.44;
        const u = rod*j/ny, U = rod*(j+1)/ny;
        if (s > 0) m.face('fabric',a,b,c,d,[u,v,u,V,U,V,U,v]);
        else m.face('fabric',b,a,d,c,[u,V,u,v,U,v,U,V]);
      }
      if (curtains !== 'drawn') {
        // an old cord drawn round the cloth, lowest at the front
        const loop = new THREE.CatmullRomCurve3(Array.from({ length:12 }, (_,i) => {
          const a = tau*i/12;
          return new THREE.Vector3(s*(reach-.066)+.106*Math.cos(a),rod*.366-.024*Math.sin(a),front+.03+.06*Math.sin(a));
        }), true);
        cords.push({ trimWood: new THREE.TubeGeometry(loop,36,.0075,6,true) });
      }
    }
  }
  return { slots:mergeSlots([m.finish(),...cords]), glassRect:{ w, h:2*h+.1, y:mid-.031 } };
}

// Back center at floor level. Leave a deep, open firebox between the returns.
export function fireplace({ width = 1.8, height = 1.3, depth = .45, chimneyBreast = true, ceiling = 3.3 } = {}) {
  const m = new Joinery(), wood = 'trimWood';
  const w = width*.523, h = height*.635, front = depth*.78;
  const post = width*.135;
  if (chimneyBreast) m.box('plaster',0,(height+ceiling)/2,front*.46,width*.81,ceiling-height,front*.92);
  m.box('stone',0,.045,(depth+.336)/2,width*1.055,.09,depth+.336);
  m.box('stone',0,.101,front/2,w+.14,.022,front+.12);
  m.box('brick',0,(h+.1)/2,.024,w,h-.1,.048);
  const rows = 10, dy = (h-.108)/rows, dx = w/4;
  for (let j=0; j<rows; j++) {
    for (let i=0; i<4+j%2; i++) {
      const l = Math.max(0,(i-.5*(j%2))*dx), r = Math.min(w,(i+1-.5*(j%2))*dx);
      m.box('brick',(l+r-w)/2,.108+(j+.5)*dy,.052,r-l-.009,dy-.009,.016);
    }
  }
  m.box('brick',0,h+.031,front/2,w,.062,front);
  m.box(wood,0,(h+height)/2,front/2,width*.91,height-h,front);
  m.panel(wood,0,(h+height)/2,front,width*.55,(height-h)*.56,
    field.map(([inset,d]) => [inset,d+.015]));
  for (const s of sides) {
    const x = s*(w/2+post*.77);
    m.box('brick',s*(w/2+.041),h/2,front/2,.082,h,front);
    m.box(wood,x,h/2,front/2,post*1.21,h,front);
    m.box('stone',s*(w/2+.042),h/2,front+.01,.092,h,.02);
    m.box(wood,x,height*.5,front+.024,post,height*.78,.048);
    for (let i=-2; i<=2; i++) {
      jamb(m,x+i*post*.16,height*.48,front+.048,height*.572,post*.128,.016);
    }
    for (const y of [.175,h+.034]) {
      m.box(wood,x,y,front+.04,post*1.25,.158,.08);
      m.box(wood,x,y+.068,front+.047,post*1.34,.032,.094);
    }
    m.turned('metal',x,height-.187,[[.077,front+.048],[.063,front+.066],
      [.049,front+.061],[0,front+.09]],14);
    m.box('metal',s*w*.342,.245,front-.061,.023,.291,.024);
    m.turned('metal',s*w*.342,.392,[[.027,front-.074],[0,front-.03]]);
  }
  m.box('stone',0,h+.024,front+.015,w+.16,.056,.03);
  for (let i=0; i<3; i++) m.box('metal',0,.185+.073*i,front-.058,w*.72,.019,.025);
  for (let i=-5; i<=5; i++) m.box('metal',w*.06*i,.166,(front+.01)/2,.026,.024,front-.089);
  m.at(offset(0,height-.117,0), () => m.molding(wood,width,
    [[0,0],[0,depth*.8],[.016,depth*.87],[.041,depth*.89],[.073,depth],[.113,depth],[.117,depth*.989],[.117,0]]));
  return m.finish();
}

// Center at ceiling level, projecting down.
export function ceilingRose({ radius = .45 } = {}) {
  const m = new Joinery();
  m.at(rotate('X',Math.PI/2), () => {
    m.turned('plaster',0,0,[[1,0],[.98,.027],[.93,.032],[.92,.017],[.85,.017],
      [.81,.038],[.74,.017],[.32,.017],[.27,.055],[.18,.049],[.14,.079],[0,.079]].map(([r,d]) => [radius*r,d]),32);
    for (let i=0; i<16; i++) m.at(rotate('Z',tau*i/16), () => {
      const tip = [.737*radius,0,.017], root = [.285*radius,0,.017], ridge = [.51*radius,0,.059];
      const left = [.584*radius,.095*radius,.017], right = [.584*radius,-.095*radius,.017];
      for (const [a,b] of [[tip,left],[left,root],[root,right],[right,tip]]) {
        m.face('plaster',a,b,ridge);
      }
    });
  });
  return m.finish();
}

export function ceilingBeams({ x0,x1,z0,z1,y }, { spacing = 1.6, along = 'x', size = [.16,.2] } = {}) {
  const m = new Joinery(), east = along === 'x';
  const span = east ? z1-z0 : x1-x0;
  const count = Math.max(1,Math.floor(span/spacing));
  for (let i=0; i<count; i++) {
    const d = (i-(count-1)/2)*spacing;
    m.box('trimWood',(x0+x1)/2+(east ? 0 : d),y-size[1]/2,(z0+z1)/2+(east ? d : 0),
      east ? x1-x0 : size[0],size[1],east ? size[0] : z1-z0);
  }
  return m.finish();
}

// Open case with its back centered on the floor. Each bay has its own book order.
export function bookcase({ width = 1.6, height = 2.4, depth = .36, shelves = 5,
  fill = .8, seed = 1 } = {}) {
  const m = new Joinery(), wood = 'trimWood', rand = randomSource(seed);
  const bay = (height-.234)/shelves, inside = width-.18;
  const bindings = [0x53332b,0x754336,0x793328,0x252f36,0x354739,0x976236,0x643743,0x39302a,0x806952];
  m.box(wood,0,height/2,.014,width-.04,height-.04,.028);
  for (const s of sides) {
    m.box(wood,s*(width/2-.06),height/2,depth/2,.06,height,depth);
    jamb(m,s*(width/2-.06),height/2,depth,height-.19,.084,.034);
  }
  m.box(wood,0,.073,depth/2,width,.146,depth+.045);
  m.box(wood,0,height-.062,depth/2,width,.124,depth);
  m.at(offset(0,height-.107,depth), () =>
    m.molding(wood,width+.046,[[0,0],[0,.021],[.019,.028],[.029,.017],[.071,.053],[.107,.053],[.107,0]]));
  for (let row=0; row<shelves; row++) {
    const y = .15+row*bay, maxH = bay-.046, d = depth*.69;
    m.box(wood,0,y-.018,depth/2,inside,.036,depth);
    m.box(wood,0,y-.017,depth+.009,inside,.021,.018);
    let x = -inside/2+.004;
    const end = inside/2-.004;
    const stack = row%3 === 1 && fill > .3 && inside > .7;
    const limit = stack ? end-.344 : end;
    while (x < limit-.04) {
      const w = .033+.045*rand(), h = maxH*(.58+.398*rand());
      if (rand() >= fill) {
        x += w+.027;
        continue;
      }
      const lean = rand() < .155 ? .09+.19*rand() : 0;
      const span = w*Math.cos(lean)+h*Math.sin(lean);
      if (x+span > limit) break;
      const front = depth-.009-rand()*.056;
      m.at(offset(x,y+w*Math.sin(lean),front).multiply(rotate('Z',-lean)), () => {
        m.tint.setHex(bindings[Math.floor(rand()*bindings.length)]);
        m.box('books',w/2,h/2,-d/2,w,h,d);
        m.tint.setHex(0xaa894f);
        for (const level of [.14,.79,.864]) {
          const t = h*level;
          m.face('books',[.003,t,.001],[w-.003,t,.001],[w-.003,t+.004,.001],[.003,t+.004,.001]);
        }
        m.tint.setHex(0xbba580);
        m.face('books',[.004,h+.0005,-.009],[w-.004,h+.0005,-.009],
          [w-.004,h+.0005,-d+.006],[.004,h+.0005,-d+.006]);
      });
      x += span+.002;
    }
    if (stack) {
      for (let i=0; i<3; i++) {
        m.tint.setHex(bindings[(row+i)%bindings.length]);
        m.at(offset(end-.17,y+.024+i*.048,depth*.56).multiply(rotate('Y',rand()*.15-.075)), () =>
          m.box('books',0,0,0,.292-rand()*.045,.048,d));
      }
    }
  }
  return m.finish();
}

// Top nosing at (0,0,0), looking down +Z. Left and right as seen descending.
export function stairFlight({ width = 1.2, rise = .18, run = .27, steps = 16, handrail = 'both' } = {}) {
  const m = new Joinery(), wood = 'trimWood';
  const length = steps*run, drop = steps*rise, slope = Math.atan2(rise,run);
  m.box(wood,0,-.023,.003,width,.046,.048);
  for (let i=0; i<steps; i++) {
    const y = -rise*i, z = run*i;
    const lip = .044;
    m.box('paintWood',0,y-(rise+lip)/2,z-.014,width-.042,rise-lip,.028);
    m.box(wood,0,y-rise-.022,z+run/2-.002,width,.044,run+.052);
    m.box(wood,0,y-rise-.018,z+run+.025,width,.029,.016);
    m.box('metal',0,y-rise+.001,z+run-.004,width-.08,.003,.012);
  }
  for (const s of sides) {
    const x = s*width/2;
    function inclined(height, w, h) {
      m.at(offset(x,height-drop/2,length/2).multiply(rotate('X',slope)), () =>
        m.box(wood,0,0,0,w,h,Math.hypot(length,drop)+.043));
    }
    inclined(-rise*.59,.079,rise*1.86);
    if (handrail !== 'both' && handrail !== (s > 0 ? 'left' : 'right')) continue;
    inclined(.898,.089,.081);
    inclined(.927,.104,.045);
    for (let i=1; i<steps*2; i++) {
      m.box(wood,x,.429-rise*i/2,run*i/2,.035,.925,.035);
    }
    for (const i of [0,steps]) {
      const y = -i*rise, z = i*run;
      m.box(wood,x,y+.41,z,.128,1.27,.128);
      for (const t of [.09,.823,1.024]) m.box(wood,x,y+t,z,.159,.052,.159);
      m.at(offset(x,y+1.05,z).multiply(rotate('X',-Math.PI/2)), () =>
        m.turned(wood,0,0,[[.055,0],[.041,.019],[.065,.074],[.047,.119],[0,.138]]));
    }
  }
  return m.finish();
}

// Back center at the origin, artwork faces +Z.
export function wallPanel({ width = .85, height = 1.14 } = {}) {
  const m = new Joinery();
  const t = Math.min(.094,width*.21,height*.21);
  m.panel('trimWood',0,0,0,width,height,[[0,0],[0,.047],[t*.2,.062],[t*.33,.05],
    [t*.68,.029],[t*.8,.053],[t,.053],[t,.021]],false);
  const x = width/2-t, y = height/2-t;
  m.face('canvas',[-x,-y,.022],[x,-y,.022],[x,y,.022],[-x,y,.022]);
  return m.finish();
}
