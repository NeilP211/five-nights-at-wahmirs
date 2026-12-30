// Meters, Y up, front +Z. Floor pieces have a base-center origin.
// Render cloth, paper and webs double-sided. Enable vertex colors for tinted
// slots (in particular gummy). All placements are local, including support points.
import * as THREE from 'three';
import { place, mergeSlots } from './archkit.js';

const { sin, cos, PI, hypot } = Math;
const tau = PI*2;
const clamp = t => Math.max(0,Math.min(t,1));
const sides = [-1,1];
function random(seed=1) {
  let n=seed>>>0;
  return () => ((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
}

function move(slots,x,y,z,yaw=0,roll=0,pitch=0) {
  const m=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch,yaw,roll,'YXZ'));
  return place(slots,m.setPosition(x,y,z));
}

function piece(slot,g,color) {
  if (color !== undefined) {
    const tint=new THREE.Color(color);
    const a=new Float32Array(g.attributes.position.count*3);
    for (let i=0;i<a.length;i+=3) tint.toArray(a,i);
    g.setAttribute('color',new THREE.BufferAttribute(a,3));
  }
  return {[slot]:g};
}

function box(slot,x,y,z,w,h,d,color) {
  const g=new THREE.BoxGeometry(w,h,d).translate(x,y,z);
  const uv=g.attributes.uv;
  for (let i=0;i<uv.count;i++) {
    const axis=Math.floor(i/8);
    uv.setXY(i,uv.getX(i)*(axis===0 ? d : w),uv.getY(i)*(axis===1 ? d : h));
  }
  return piece(slot,g,color);
}

function drum(slot,x,y,z,r,h,n=10,color) {
  const g=new THREE.CylinderGeometry(r,r,h,n).translate(x,y,z);
  const uv=g.attributes.uv;
  for (let i=0;i<uv.count;i++) {
    const side=i<2*(n+1);
    uv.setXY(i,uv.getX(i)*(side ? tau*r : 2*r),uv.getY(i)*(side ? h : 2*r));
  }
  return piece(slot,g,color);
}

// The callback may supply custom UVs after xyz, e.g. for the hem and binding.
function grid(slot,n,m,point,w=1,h=1,color) {
  const p=[], uv=[], index=[];
  for (let j=0;j<=m;j++) for (let i=0;i<=n;i++) {
    const u=i/n, v=j/m;
    const [x,y,z,s=u*w,t=v*h]=point(u,v,i,j);
    p.push(x,y,z);
    uv.push(s,t);
    const a=j*(n+1)+i, b=a+n+1;
    if (i<n && j<m) index.push(a,a+1,b,b,a+1,b+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(index);
  g.computeVertexNormals();
  return piece(slot,g,color);
}

function ribbon(slot,from,to,width,color) {
  const [x,y,z]=from, [a,b,c]=to;
  const len=hypot(a-x,b-y,c-z);
  const scale=width/(hypot(a-x,b-y)||1);
  return grid(slot,1,1,(u,v) => [
    x+(a-x)*u+(y-b)*scale*(v-.5),
    y+(b-y)*u+(a-x)*scale*(v-.5), z+(c-z)*u
  ],len,width,color);
}

export function rug({width=2,length=3,fringe=true,rumple=.25,seed=1}={}) {
  const rand=random(seed), phase=rand()*tau;
  const fold=clamp(rumple);
  const point=(u,v) => {
    let x=(u-.5)*width+.009*sin(v*32+phase), z=(.5-v)*length+.008*cos(31*u+phase);
    const t=Math.max(0,.5*fold-(1-u)*width-v*length);
    const y=.013+.002*sin(25*u+phase)*cos(22*v)+fold*.008*(1+sin(33*v+10*u))
      *Math.pow(Math.abs(2*u-1),4)+.085*sin(Math.min(PI,9*t));
    x-=t;
    z+=t;
    return [x,y+Math.min(t,.046),z,u,v];
  };
  const n=24,m=30;
  const parts=[grid('rug',n,m,point)];
  for (const s of sides) {
    const end=(s+1)/2;
    for (const side of [true,false]) {
      parts.push(grid('rug',side ? m : n,1,(u,v) => {
        const p=side ? point(end,u) : point(u,end);
        p[1]-=.008*v;
        p[side ? 3 : 4]-=s*v*.003;
        return p;
      }));
    }
    if (fringe) for (let i=0;i<68;i++) {
      const reach=.02+rand()*.036;
      parts.push(grid('rug',1,1,(u,v) => {
        const p=point((i+.68*u)/68,end);
        p[2]+=-s*v*reach;
        p[1]=Math.max(.002,p[1]-.007*v);
        p[4]=end-s*.012*v;
        return p;
      }));
    }
  }
  return mergeSlots(parts);
}

// Walk the four edges with a common set of samples. Top and skirt share the
// same support function so a chair back can lift part of the cover.
function cover(width,depth,support,drape,seed,table=false) {
  const rand=random(seed), phase=rand()*tau;
  const n=24, cross=14, m=12;
  const top=(u,v) => {
    const x=(u-.5)*width, z=(.5-v)*depth;
    const edge=Math.max(Math.abs(u-.5),Math.abs(v-.5))*2;
    return [x,support(x,z)+.005*sin(21*u+phase)*cos(v*16)+.004*sin(12*u+21*v)-.026*edge**13,z];
  };
  const parts=[grid('fabric',n,cross,top,width,depth)];
  for (let side=0;side<4;side++) {
    const a=side*PI/2, w=side%2 ? depth : width;
    const freq=Math.max(4,Math.round(w*3.1));
    parts.push(grid('fabric',side%2 ? cross : n,m,(u,v) => {
      const [x,y,z]=top(...[[u,0],[1,u],[1-u,1],[0,1-u]][side]);
      const t=1-v**1.3, corner=Math.pow(Math.abs(2*u-1),5);
      const f=tau*freq*u+phase+(1.9*sin(9*u+side)+.94*sin(11*u+t*4+side))*sin(PI*u);
      const pleat=sin(f)+.28*sin(f*2+.7)+.23*cos(19*u+3*t)*sin(PI*u);
      const pool=table ? 0 : t**8*drape*(.33+.065*sin(f+.72)+.037*pleat);
      const radius=.024*(1-Math.exp(-19*t))+Math.sqrt(t)*(.071+.059*pleat)*(1+corner*.54)+pool;
      const dx=sin(a)+cos(a)*(2*u-1)*corner, dz=cos(a)-sin(a)*(2*u-1)*corner;
      const hem=table ? .02+(.29-corner*.26)*drape : .007+(.011+.01*sin(f))*t**5;
      const slip=table ? t : Math.min(1,t+.083*t**4);
      const height=Math.max(.003,y*(1-slip)+hem*slip
        +(.031*sin(f+13*t)*t+.022*pleat)*sin(PI*t)+.012*t**7*sin(f+38*t));
      return [x+dx*radius,height,z+dz*radius,u*w,height-pool];
    },w,1));
  }
  return mergeSlots(parts);
}

export function dustSheet({width=1.95,depth=.83,height=.84,seed=1,drape=.4}={}) {
  return cover(width,depth,()=>height,drape,seed);
}

// Supports are local [x,y,z] or Vector3s. Keep their original floor coordinates.
// A sloping envelope catches high points, then sags between them.
export function dustSheetOver(points, {seed=1,drape=.4}={}) {
  const pts=points.map(p=>p.isVector3 ? p.toArray() : p);
  const axis=i=>pts.map(p=>p[i]);
  const min=i=>Math.min(...axis(i)), max=i=>Math.max(...axis(i));
  const cx=(min(0)+max(0))/2, cz=(min(2)+max(2))/2;
  // Span neighboring supports with a slack ridge instead of pointy cones.
  const ridges=[];
  pts.forEach(([a,b,c],i)=>{
    for (const [u,v,w] of pts.slice(i+1)) {
      const dx=u-a, dz=w-c, span=hypot(dx,dz);
      if (span<.001 || Math.abs(v-b)>span*.48) continue;
      ridges.push((x,z)=>{
        const t=clamp(((x-a)*dx+(z-c)*dz)/(span*span));
        return b+(v-b)*t-.044*span*sin(PI*t)-hypot(x-a-t*dx,z-c-t*dz);
      });
    }
  });
  const height=(x,z)=>.035+Math.max(.12,...ridges.map(f=>f(x+cx,z+cz)),
    ...pts.map(([a,b,c])=>b-hypot(x+cx-a,z+cz-c)));
  return move(cover(max(0)-min(0)+.1,max(2)-min(2)+.1,height,drape,seed),cx,0,cz);
}

// Origin on the floor below the center of the hanging line.
export function hangingSheet({width=1.45,height=2.3,seed=1}={}) {
  const rand=random(seed), phase=rand()*tau;
  const hem=Array.from({length:49},()=>rand()**6*.27);
  return grid('fabric',48,18,(u,v,i)=>{
    const a=phase+u*tau*8+.7*sin(v*5+u*12);
    const sag=.065*Math.abs(sin(u*PI*3));
    return [(u-.5)*width+.027*sin(6*v+phase)*(1-v),
      v*(height-sag)+(1-v)*(.012+hem[i]+.036*(1+cos(13*u))),
      (.063*sin(a)+.013*sin(2*a)+.058*cos(8*u+v*2))*(1-.84*v**9)];
  },width,height);
}

// Lowest point of the corner drops is just above y=0. Place below the tabletop.
export function tablecloth({width=1.3,length=.8,overhang=.35,seed=1}={}) {
  return cover(width,length,()=>overhang,.98*overhang,seed,true);
}

export function bedCanopy({width=1.8,length=2.1,height=2.2,seed=1}={}) {
  const rand=random(seed);
  const parts=[grid('fabric',8,8,(u,v)=>[(u-.5)*width,
    height-.094*sin(PI*u)*sin(PI*v),(.5-v)*length],width,length)];
  for (let i=0;i<4;i++) {
    const w=i%2 ? length : width, d=i%2 ? width : length;
    const a=i*PI/2;
    parts.push(move(grid('fabric',28,3,(u,v)=>[(u-.5)*w,
      height-(1-v)*(.2+.085*Math.abs(sin(u*PI*3))+.017*sin(18*u)),
      d/2+.087+.028*sin(u*12*tau)],w,.29),0,0,0,a));
    const torn=i===0;
    const hem=Array.from({length:15},()=>torn ? rand()**3*.32 : .018*rand());
    const panel=(u,v,j) => {
      const t=torn ? .58+.11*v : .12+.63*Math.abs(v-.4)**1.35*2.25;
      const reach=(u-.17)*t;
      const angle=.77+u*.78;
      const bend=(.026+.069*t)*sin(u*3*tau+2*v);
      return [-width/2+reach*sin(angle)-.055+bend*cos(angle),
        height*v+(1-v)*(.012+hem[j])-(torn ? .71*u*u*v : 0),
        length/2+.056+.048*sin(u*PI)+bend*sin(angle)];
    };
    const corner=grid('fabric',14,11,panel,.74,height);
    const curtains=[corner];
    if (!torn) curtains.push(grid('fabric',14,1,(u,v,j)=>{
      const p=panel(u,.386+v*.028,j);
      p[0]-=.008;
      p[2]+=.008;
      return p;
    },.16,.06,0x8f6943));
    const scale=new THREE.Matrix4().makeScale(i===0 || i===3 ? 1 : -1,1,i<2 ? 1 : -1);
    parts.push(place(mergeSlots(curtains),scale));
  }
  return mergeSlots(parts);
}

// Absolute local endpoints, useful between two pieces of furniture.
export function cobwebStrands(from,to,count=5,seed=1) {
  const rand=random(seed);
  const a=from.isVector3 ? from.toArray() : from, b=to.isVector3 ? to.toArray() : to;
  const parts=[];
  for (let i=0;i<count;i++) {
    const sag=.045+rand()*.22, tilt=rand()*.16;
    parts.push(grid('web',10,1,(u,v)=>[
      a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])-4*sag*u*(1-u)+.004*v,
      a[2]+u*(b[2]-a[2])+tilt*u*(1-u)+.003*v,u,.2+v*.02]));
  }
  return mergeSlots(parts);
}

// Origin at the upper left attachment. Hang towards -Y, spanning +X.
export function cobweb({kind='corner',size=.86,seed=1}={}) {
  if (kind==='strands') return cobwebStrands([0,0,0],[size,-.17*size,0],6,seed);
  const parts=[];
  for (const s of sides) parts.push(grid('web',5,5,(u,v)=>{
    const t=1-v**1.3, corner=kind==='corner';
    return [size*u*(corner ? 1-.68*t : 1),
      -size*t*(corner ? 1-.68*u : .72+.19*sin(PI*u)),
      size*(.05+u*t*.31+s*.15*sin(PI*u)*(.5+t))];
  }));
  return mergeSlots(parts);
}

// Angular rubble has independent broken faces. Use a vertex tint for the thin
// layers of dust, brick, fresh plaster and the dark cavity behind the lath.
function chip(x,z,r,h,rand,color) {
  const g=new THREE.IcosahedronGeometry(1,0);
  const {position:p,uv}=g.attributes;
  const skew=rand()-.5;
  for (let i=0;i<p.count;i++) {
    const a=p.getX(i), b=p.getY(i), c=p.getZ(i);
    p.setXYZ(i,x+(a+skew*c)*r,(b+1)*h*.5,z+c*r*(.68+.25*b));
    uv.setXY(i,a*r,c*r);
  }
  g.computeVertexNormals();
  return piece('plaster',g,color);
}

export function debrisPile({radius=.63,seed=1}={}) {
  const rand=random(seed), parts=[];
  for (let i=0;i<38;i++) {
    const a=rand()*tau, t=rand(), r=t*radius;
    const dust=i<9;
    const scale=(dust ? .29 : .033+rand()*.15)*(1-.58*t)*radius;
    parts.push(chip(cos(a)*r,sin(a)*r,scale,dust ? .004+rand()*.003 : scale*.71,
      rand,dust ? 0x928778 : i%2 ? 0xc8bca6 : 0xede2c9));
  }
  for (let i=0;i<10;i++) {
    const brick=i<3, x=(rand()-.5)*radius, z=(rand()-.5)*radius;
    parts.push(move(brick ? box('plaster',0,.035,0,.174,.065,.084,0x944a32)
      : box('trimWood',0,.012,0,.18+rand()*.31,.017,.038),
      x,.016*rand(),z,rand()*tau,brick ? rand()*.16 : rand()*.18));
  }
  return mergeSlots(parts);
}

// Wall back at z=0, rubble on the floor in front. For a ceiling, height is
// the height of the plaster surface and the opening is directly overhead.
export function fallenPlaster({width=1.15,height=1.72,ceiling=false,seed=1}={}) {
  const rand=random(seed), parts=[];
  for (let i=-7;i<=7;i++) {
    const w=width*(.76+.26*rand())*Math.sqrt(1-(i/8)**2);
    const x=(rand()-.5)*.16, y=i*.057;
    parts.push(box('plaster',x,y,.003,w,.057,.005,0x201a15));
    const gap=(.08+rand()*.47)*w;
    const tint=[0x997958,0xbfa77f,0x816242,0xe5c593][Math.floor(rand()*4)];
    const batten=(center,len,side)=>{
      const board=box('trimWood',0,0,0,len,.036+rand()*.01,.017,tint);
      const p=board.trimWood.attributes.position;
      for (let j=0;j<p.count;j++) {
        if (p.getX(j)*side<0) p.setX(j,p.getX(j)+side*(p.getY(j)>0 ? .021 : -.009));
      }
      board.trimWood.computeVertexNormals();
      const broken=side && i%3===1 && side===(i>0 ? 1 : -1);
      parts.push(move(board,center,y-(broken ? .04 : 0),broken ? .043 : .016,
        0,broken ? .26*side : .024*(rand()-.5)));
    };
    if (Math.abs(i)<4) for (const s of sides) {
      batten(x+s*(w+gap)/4,(w-gap)/2,s);
    } else batten(x,w,0);
    for (const s of sides) {
      const edge=x+s*w/2, r=.042+rand()*.065;
      parts.push(move(chip(0,0,r,.094,rand,0xeee0ca),edge,y-.041,.004));
      parts.push(grid('plaster',3,2,(u,v)=>{
        const dx=(u-.5)*r*2, dy=(v-.5)*.088;
        return [edge+dx,y+dy+.027*(rand()-.5),.029+rand()*.021,dx,dy];
      },1,1,0xd6c5a0));
    }
  }
  return mergeSlots([move(mergeSlots(parts),0,height,0,0,0,ceiling ? PI/2 : 0),
    move(debrisPile({radius:width*.54,seed}),0,0,ceiling ? 0 : width*.52)]);
}

export function paperScatter({count=9,radius=.73,seed=1}={}) {
  const rand=random(seed), parts=[];
  for (let i=0;i<count;i++) {
    const a=rand()*tau, r=rand()*radius, curl=rand()**2*.056;
    parts.push(move(grid('paper',6,2,(u,v)=>[(u-.5)*.22,
      curl*(u**4+.32*(1-v)**2)+.001*sin(u*11),(.5-v)*.29],.22,.29),
    r*cos(a),.002+i*.001,r*sin(a),rand()*tau));
  }
  return mergeSlots(parts);
}

export function bookPile({count=5,seed=1}={}) {
  const rand=random(seed), parts=[];
  const bindings=[0x53332b,0x754336,0x793328,0x252f36,0x354739,0x976236,0x643743];
  let y=0;
  for (let i=0;i<count;i++) {
    const w=.21+rand()*.088, h=.035+.025*rand(), d=w*.69;
    const color=bindings[Math.floor(rand()*bindings.length)];
    const book=[box('paper',0,h/2,0,w-.009,h-.009,d-.01,0xbba580),
      box('trimWood',0,h/2,d/2,w,h,.009,color)];
    for (const s of sides) book.push(box('trimWood',0,h/2+s*(h/2-.002),0,w,.004,d,color));
    for (const k of [.14,.79,.864]) {
      book.push(grid('metal',1,1,(u,v)=>[(k-.5)*w+.004*u,h*v,d/2+.0049],.004,h,0xaa894f));
    }
    const toppled=i===count-1 && count>1;
    parts.push(move(mergeSlots(book),toppled ? .259 : .027*sin(i),toppled ? 0 : y,
      toppled ? .116 : .022*cos(i),toppled ? .86 : rand()*.83-.41));
    y+=h;
  }
  return mergeSlots(parts);
}

const sweets=[0xff142c,0xff8607,0xffed12,0x44f833,0x07d6ff,0xff28a6];
export function gummyJar({fill=.76,open=false,spilled=false,seed=1}={}) {
  const rand=random(seed), parts=[], loose=[];
  const profile=[[.001,.003],[.076,.003],[.086,.016],[.086,.166],[.069,.191],
    [.068,.21],[.072,.213],[.072,.221],[.062,.221],[.062,.193],[.079,.165],
    [.079,.018],[.001,.018]];
  let dist=0;
  const v=[0];
  for (let i=1;i<profile.length;i++) {
    const [r,y]=profile[i], [a,b]=profile[i-1];
    v.push(dist+=hypot(r-a,y-b));
  }
  parts.push(grid('glass',24,profile.length-1,(u,t,i,j)=>{
    const [r,y]=profile[j];
    return [r*sin(tau*u),y,r*cos(tau*u),u*tau*.086,v[j]];
  }));
  const lid=mergeSlots([drum('metal',0,.009,0,.075,.018,20),
    drum('metal',0,.02,0,.068,.005,20)]);
  if (open || spilled) loose.push(move(lid,-.207,0,.114));
  else parts.push(move(lid,0,.208,0));
  const count=Math.round(39*clamp(fill));
  const spots=[];
  for (let i=0;i<count;i++) {
    const color=sweets[Math.floor(rand()*sweets.length)];
    const candy=piece('gummy',new THREE.SphereGeometry(1,7,4).scale(.022,.015,.016),color);
    const uv=candy.gummy.attributes.uv;
    for (let k=0;k<uv.count;k++) uv.setXY(k,uv.getX(k)*.105,uv.getY(k)*.045);
    if (spilled && i>=count*.35) {
      let x,z;
      for (let j=0;j<80;j++) {
        x=.128+rand()*.25;
        z=(rand()-.5)*(.22+(x-.12)*1.16);
        if (spots.every(([a,b])=>hypot(x-a,z-b)>.044)) break;
      }
      spots.push([x,z]);
      loose.push(move(candy,x,.015,z,rand()*tau,rand()*.22,rand()*.34));
    } else if (spilled) {
      const row=Math.floor(i/4), z=(i%4-1.5)*.034;
      const x=Math.sqrt(.063**2-z*z)-.032*Math.floor(row/3);
      parts.push(move(candy,x,.041+row%3*.052,z,0,PI/2,rand()*.38));
    } else {
      const layer=Math.floor(i/10), a=i*tau/8+layer*.53;
      const inner=i%10>=8, r=inner ? .022 : .057;
      const angle=inner ? i*PI+layer : a;
      parts.push(move(candy,r*sin(angle),.035+layer*.033+rand()*.003,r*cos(angle),
        angle,rand()*.27,rand()*.33));
    }
  }
  const body=mergeSlots(parts);
  return mergeSlots([spilled ? move(body,-.106,.086,0,0,-PI/2) : body,...loose]);
}

// Wall frames pivot about the center of their back. Width and height include
// the outer molding. The oval is a recessed oval opening in a rectangular mat.
export function pictureFrame({width=.82,height=1.04,style='gilt',hang=true,askew=0}={}) {
  const w=width/2,h=height/2,t=Math.min(w,h)*.21;
  const parts=[], gold=style!=='dark', oval=style==='oval';
  const slot=gold ? 'metal' : 'trimWood';
  const depth=Math.min(1,t/.055);
  const profile=[[0,.004],[0,.047],[.11,.062],[.2,.062],[.27,.047],[.34,.052],
    [.4,.045],[.69,.026],[.75,.028],[.8,.045],[.92,.049],[1,.037],[1,.018]];
  // Separate strips give the molding crisp bevels at miters.
  for (let i=1;i<profile.length;i++) {
    for (let k=0;k<4;k++) {
      const a=k*PI/2;
      const x=k%2 ? h : w, y=k%2 ? w : h;
      const strip=grid(i===10 ? 'metal' : slot,1,1,(u,v)=>{
        const [inset,z]=profile[i-1+v], d=t*inset;
        return [(2*u-1)*(x-d),d-y,z*depth,u*(x-d)*2,d+.35*z*depth];
      });
      parts.push(move(strip,0,0,0,0,a));
    }
  }
  const plane=grid('canvas',1,1,(u,v)=>[(2*u-1)*(w-t),(2*v-1)*(h-t),.019*depth]);
  parts.push(plane);
  if (oval) {
    parts.push(grid('trimWood',48,1,(u,v)=>{
      const a=tau*u, r=v ? .94 : 1.01/Math.max(Math.abs(cos(a)),Math.abs(sin(a)));
      const x=(w-t)*r*cos(a),y=(h-t)*r*sin(a);
      return [x,y,.021*depth,x,y];
    }));
    parts.push(grid('metal',48,4,(u,v)=>{
      const a=tau*u, r=1-v*.09;
      return [(w-t)*r*cos(a),(h-t)*r*sin(a),depth*(.022+.022*sin(v*PI)),u*tau*w,v*t];
    }));
  }
  if (gold) for (const x of sides) for (const y of sides) {
    for (let j=-3;j<=3;j++) {
      const a=PI*.25+j*.28;
      const g=new THREE.IcosahedronGeometry(1,0).scale(.16*t,.113*t,.23*t);
      const uv=g.attributes.uv;
      for (let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*t,uv.getY(i)*t);
      parts.push(piece('metal',g.translate(x*(w-t*.23-t*.61*cos(a)),
        y*(h-t*.23-t*.61*sin(a)),.053*depth)));
    }
  }
  const frame=move(mergeSlots(parts),0,0,0,0,askew);
  if (!hang) return frame;
  const wire=sides.map(s=>ribbon('metal',[0,h+.09,.006],
    [s*w*.86*cos(askew)-h*.55*sin(askew),s*w*.86*sin(askew)+h*.55*cos(askew),.006],.004));
  return mergeSlots([frame,...wire]);
}

export function photoFrame({width=.18,height=.24,style='dark'}={}) {
  return mergeSlots([move(pictureFrame({width,height,style,hang:false}),0,height*.5,0,0,0,-.14),
    move(box('trimWood',0,0,0,width*.29,height*.58,.009),0,height*.265,-.052,0,0,.53)]);
}

export function mirror({width=.83,height=1.92,cracked=false,seed=1}={}) {
  const {canvas,...frame}=pictureFrame({width,height,hang:false});
  const parts=[frame,{mirror:canvas}];
  if (cracked) {
    const rand=random(seed);
    for (let i=0;i<9;i++) {
      const a=i*tau/9;
      let p=[width*.13,height*.12,.02];
      for (let j=1;j<=9;j++) {
        const q=[width*(.13+(.257*cos(a)-.13)*j/9+rand()*.022),
          height*(.12+(.386*sin(a)-.12)*j/9+rand()*.018),.02];
        parts.push(ribbon('glass',p,q,.001+rand()*.002));
        p=q;
      }
    }
  }
  return move(mergeSlots(parts),0,height/2,0);
}

export function candleStub({height=.081,seed=1}={}) {
  const rand=random(seed);
  const parts=[drum('fabric',0,height/2,0,.029,height,14,0xe5c58c),
    drum('trimWood',0,height+.005,0,.002,.014,5,0x2a1e18)];
  for (let i=0;i<7;i++) {
    const a=i*tau/7, h=height*(.16+rand()*.72);
    parts.push(drum('fabric',.028*sin(a),height-h/2,.028*cos(a),.004,h,6,0xf2d79f));
  }
  return mergeSlots(parts);
}

export function matchbox({open=true}={}) {
  const parts=[box('paper',0,.009,0,.063,.018,.043,0x8a3021),
    box('paper',0,.009,.0217,.062,.012,.0003,0x37251a),
    box('paper',0,.0183,0,.05,.0005,.033,0xe3bd7b)];
  if (open) {
    parts.push(box('paper',.044,.003,0,.026,.005,.041,0xc4a981));
    for (let i=-2;i<=2;i++) {
      parts.push(box('trimWood',.044,.009,.007*i,.025,.003,.003,0xefca87),
        box('paper',.054,.009,.007*i,.007,.005,.005,0x662525));
    }
  }
  return mergeSlots(parts);
}

// Hook location on the wall, key below.
export function keyOnHook({length=.125}={}) {
  return mergeSlots([box('metal',0,0,.018,.007,.008,.036),
    box('metal',0,.006,.036,.007,.016,.006),
    grid('metal',14,6,(u,v)=>{
      const r=.021+.003*cos(v*tau);
      return [r*cos(u*tau),r*sin(u*tau)-.008,.023+.003*sin(v*tau)];
    },.132,.019),
    box('metal',0,-.029-length/2,.023,.008,length,.008),
    box('metal',.01,-length-.019,.023,.019,.017,.006),
    box('metal',.011,-length+.001,.023,.02,.006,.006)]);
}
