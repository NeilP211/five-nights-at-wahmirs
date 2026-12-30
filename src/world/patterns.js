// Draw in a 512-unit print space. The longer dimension of a rug is along V.
// Decals and webs carry RGBA plus a separate, linear green-channel mask.
import * as THREE from 'three';

const tau = Math.PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
function random(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function surface(size = 512, aspect = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = Math.round(size * aspect);
  const c = canvas.getContext('2d');
  c.scale(canvas.width / 512, canvas.height / (512 * aspect));
  return c;
}

function texture(c, srgb = false) {
  const t = new THREE.CanvasTexture(c.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function oval(c, color, x, y, w, h = w, angle = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, angle, 0, tau);
  c.fill();
}

function path(c, color, d, stroke = 0) {
  const p = new Path2D(d);
  if (stroke) {
    c.lineWidth = stroke;
    c.strokeStyle = color;
    c.stroke(p);
  } else {
    c.fillStyle = color;
    c.fill(p);
  }
}

function stamp(c, x, y, sx, sy, angle, draw) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(sx, sy);
  draw();
  c.restore();
}

// Sample closed lattices. Periodic in both axes, even at non-power-of-two sizes.
function grain(w, h, rand, frequencies, stretch = 1) {
  const field = new Float32Array(w*h);
  let amplitude = 1;
  for (const n of frequencies) {
    const m = Math.max(2, Math.round(n*h/w/stretch));
    const values = Float32Array.from({length:n*m}, () => (rand()-.5)*amplitude);
    for (let y=0; y<h; y++) {
      const v = y*m/h, row = Math.floor(v), t = v-row;
      const a = row*n, b = (row+1)%m*n;
      for (let x=0; x<w; x++) {
        const u = x*n/w, i = Math.floor(u), j = (i+1)%n, s = u-i;
        field[y*w+x] += (values[a+i]*(1-s)+values[a+j]*s)*(1-t)
          + (values[b+i]*(1-s)+values[b+j]*s)*t;
      }
    }
    amplitude *= .69;
  }
  return field;
}

// Water tidelines, loss of ink, raised delaminating edges and fungal colonies.
// Keep relief independent of ink color so dark printed shapes don't become pits.
function finish(c, { seed=1, decay=.5 }, kind='paper', joints) {
  const {width:w, height:h} = c.canvas;
  const rand = random(seed);
  const d = clamp(decay);
  const color = c.getImageData(0,0,w,h), pixels = color.data;
  const normal = surface(w,h/w), rough = surface(w,h/w);
  const n = normal.createImageData(w,h), r = rough.createImageData(w,h);
  const relief = new Float32Array(w*h);
  const wet = grain(w,h,rand,[4,9,21,43,91,177]);
  const fleck = grain(w,h,rand,[17,33,82,163],2.7);
  const textile = kind === 'rug', oil = kind === 'oil', tile = !!joints;
  const original = oil ? pixels.slice() : null;
  for (let y=0, i=0; y<h; y++) for (let x=0; x<w; x++, i++) {
    const k = i*4, a = wet[i], b = fleck[i], speck = rand()-.5;
    const water = a + .16*b + speck*.07 + d*.28;
    const rim = clamp(1-Math.abs(water-.46)*26);
    const rot = clamp((water-.48)*4);
    const mould = clamp((b+.32*a+.48*speck-.32)*6)*rot;
    const chip = kind === 'paper' ? clamp((-a+.18*b+.1*speck-1+d*.59)*22) : 0;
    const wear = textile ? clamp((.27-Math.abs(x/w-.49)+.22*a+.11*b)*4)*d : 0;
    const braid = textile ? 13*Math.cos(tau*x/3)+10*Math.sin(tau*y/4)+15*speck : 0;
    const seam = tile ? joints(x/w,y/h) : 0;
    const dirt = (rim*.24+rot*.37+mould*.72)*d;
    const fade = (.14+clamp(-a)*.34)*d+wear*.47;
    const tone = 1+b*.11+a*.09-dirt;
    let source = k;
    if (oil) {
      const xx = Math.max(0,Math.min(w-1,Math.round(x+(b*4+speck)*w/512)));
      const yy = Math.max(0,Math.min(h-1,Math.round(y+(a+b*1.7)*h/512)));
      source = (yy*w+xx)*4;
    }
    for (let ch=0; ch<3; ch++) {
      let value = (original || pixels)[source+ch];
      if (oil) {
        value = value*(1+.14*b+.08*a+speck*.18-dirt*.35)+speck*10;
      } else {
        value += ((156-ch*15)-value)*fade;
        value += (193-19*ch-value)*chip;
        value = value*tone - dirt*ch*16 + speck*24 + braid;
      }
      pixels[k+ch] = value;
    }
    relief[i] = speck*(textile ? .46 : .13)+b*.13+braid*.006
      + chip*(1-chip)*3-chip*.45+rot*.14-seam*1.7+(oil ? pixels[k]/1500 : 0);
    const gloss = (kind === 'glaze' ? 48 : oil ? 137 : textile ? 236 : 204);
    r.data[k] = r.data[k+1] = r.data[k+2] = gloss+seam*155+speck*27+dirt*160+chip*31;
    r.data[k+3] = 255;
  }
  for (let y=0, i=0; y<h; y++) for (let x=0; x<w; x++,i++) {
    const dx = relief[y*w+(x+w-1)%w]-relief[y*w+(x+1)%w];
    const dy = relief[((y+1)%h)*w+x]-relief[((y+h-1)%h)*w+x];
    const f = 127/Math.sqrt(1+dx*dx+dy*dy);
    n.data.set([128+dx*f,128+dy*f,128+f,255],4*i);
  }
  c.putImageData(color,0,0);
  normal.putImageData(n,0,0);
  rough.putImageData(r,0,0);
  return {map:texture(c,true), normalMap:texture(normal), roughnessMap:texture(rough)};
}

const papers = {
  red:['#651e20','#bc8a4a'], green:['#173e37','#759069'],
  blue:['#536d7d','#d7c8a9'], ochre:['#b58950','#774929'], nursery:['#dfcdb1','#99866c'],
};

function ground(opts) {
  const {preset='red', size} = opts;
  const [bg,ink] = papers[preset];
  const c = surface(size);
  c.fillStyle = opts.base ?? bg;
  c.fillRect(0,0,512,512);
  return [c,opts.motif ?? ink];
}

// Split palmette with curled acanthus leaves, opposing S scrolls and picots.
function palmette(c, ink, bg) {
  for (const s of [-1,1]) stamp(c,0,0,s,1,0,() => {
    path(c,ink,'M0 58 C14 33 47 34 48 11 C49 -7 24 -5 29 9 C32 16 41 10 37 5 C47 7 43 20 34 21 C13 24 19 -15 42 -9 C63 -4 54 24 32 34 Q8 45 0 62Z');
    path(c,ink,'M0 48 C2 16 35 4 17 -20 C10 -29 7 -11 15 -11 C7 -1 0 -15 7 -27 Q16 -41 0 -59Z');
    path(c,ink,'M21 -12 Q28 -31 12 -41 Q42 -37 32 -24 Q44 -32 49 -19 Q38 -24 21 -12Z');
    path(c,ink,'M3 37 Q6 24 23 21 Q20 29 3 37 M0 57 Q17 42 30 41 Q23 51 12 50 Q15 58 0 57');
    path(c,bg,'M0 14 Q2 -1 10 2 Q15 7 0 21 M0 -31 Q6 -24 0 -18');
    path(c,ink,'M0 -62 C84 -18 84 19 0 62',1.2);
    for (let i=0;i<8;i++) oval(c,ink,60-.48*i*i,5*i,1.4);
    oval(c,ink,18,-48,2,4,-.74);
  });
}

export function damaskWallpaper(opts={}) {
  const [c,ink] = ground(opts);
  const nursery = opts.preset === 'nursery';
  const step = nursery ? 64 : 128;
  for (let y=0;y<=512;y+=step) for (let x=0;x<=512;x+=step) {
    stamp(c,x,y,1,1,0,() => {
      if (nursery) {
        path(c,ink,'M0 -14 L3 -4 13 -3 5 3 8 12 0 7 -8 12 -5 3 -13 -3 -3 -4Z');
        oval(c,ink,32,32,2);
      } else {
        palmette(c,ink,opts.base ?? papers[opts.preset ?? 'red'][0]);
        stamp(c,64,64,.38,.38,0,() => palmette(c,ink,opts.base ?? papers[opts.preset ?? 'red'][0]));
      }
    });
  }
  return finish(c,opts);
}

export function stripedWallpaper(opts={}) {
  const [c,ink] = ground({preset:'ochre',...opts});
  c.fillStyle = ink;
  for (let x=0;x<512;x+=64) {
    for (const [u,w] of [[3,1],[7,3],[14,12],[30,3],[36,1],[50,2]]) c.fillRect(x+u,0,w,512);
    for (let y=8;y<512;y+=16) oval(c,ink,x+51,y,4,6);
  }
  return finish(c,opts);
}

export function floralWallpaper(opts={}) {
  const [c,ink] = ground({base:'#c7b796',motif:'#873f37',...opts});
  for (let y=0;y<=512;y+=64) for (let x=-32;x<=544;x+=64) {
    stamp(c,x+(y%128 ? 32 : 0),y,1,1,x%128 ? .26 : -.38,() => {
      path(c,'#48553a','M1 25 Q-12 1 3 -12 M-3 4 L12 -3 M-4 -1 L-13 -10',1.6);
      for (const s of [-1,1]) stamp(c,0,s*5,s,1,0,() => {
        path(c,'#565d37','M0 10 Q7 -4 19 0 Q16 9 0 10');
        for (let i=0;i<6;i++) oval(c,ink,5+s*6+Math.sin(i)*4,-18+Math.cos(i)*4,3,4,i);
        oval(c,'#dfba74',5+s*6,-18,2);
      });
    });
  }
  return finish(c,opts);
}

function fractures(c, rand, count, ink, length) {
  for (let i=0;i<count;i++) {
    let x=rand()*512, y=rand()*512, a=rand()*tau;
    c.strokeStyle = ink;
    c.lineWidth = .3+rand()*.55;
    c.beginPath();
    c.moveTo(x,y);
    for (let j=0;j<length;j++) {
      a += rand()*1.65-.82;
      x += Math.sin(a)*3;
      y += Math.cos(a)*3;
      c.lineTo(x,y);
      if (rand()<.11) {
        c.lineTo(x+Math.cos(a)*5,y-Math.sin(a)*5);
        c.moveTo(x,y);
      }
    }
    c.stroke();
  }
}

export function encausticTile(opts={}) {
  const c = surface(opts.size);
  c.fillStyle = '#332d28';
  c.fillRect(0,0,512,512);
  for (let y=0;y<=512;y+=128) for (let x=0;x<=512;x+=128) {
    stamp(c,x,y,1,1,0,() => {
      path(c,'#c6a369','M0 -62 L62 0 0 62 -62 0Z');
      for (let i=0;i<4;i++) stamp(c,0,0,1,1,i*tau/4,() => {
        path(c,'#272523','M0 -57 L12 -29 29 -29 29 -12 57 0 16 0 0 -16Z');
        path(c,'#a34c30','M0 -49 L9 -24 25 -25 17 -9 0 -5Z');
        path(c,'#d8c7a6','M0 20 L12 2 0 -20 -12 -2Z');
      });
      oval(c,'#372b20',0,0,9);
      path(c,'#984731','M64 2 L126 64 64 126 2 64Z');
      path(c,'#252322','M64 11 L117 64 64 117 11 64Z');
      path(c,'#d1b987','M64 22 L106 64 64 106 22 64Z');
      for (let i=0;i<4;i++) stamp(c,64,64,1,1,i*tau/4,() =>
        path(c,'#372a23','M0 0 Q-19 -13 0 -35 Q19 -13 0 0'));
      oval(c,'#b85a36',64,64,6);
    });
  }
  return finish(c,opts,'tile',(u,v) => {
    const dist = t => Math.abs(t*4-Math.round(t*4));
    return clamp((.033-Math.min(dist(u+v+.125),dist(u-v+.125)))*54);
  });
}

export function subwayTile(opts={}) {
  const c = surface(opts.size);
  const rand = random(opts.seed);
  c.fillStyle = '#393632';
  c.fillRect(0,0,512,512);
  for (let j=0;j<8;j++) for (let i=0;i<4;i++) {
    const x=i*128+j%2*64, y=j*64;
    const v = Math.floor(213+rand()*27);
    c.fillStyle = 'rgb('+v+','+(v-3)+','+(v-12)+')';
    c.fillRect(x+1,y+1,126,62);
    if (x>384) c.fillRect(x-511,y+1,126,62);
  }
  fractures(c,rand,170,'#39271f4a',13);
  return finish(c,opts,'glaze',(u,v) => {
    const x = (u*512+Math.floor(v*8)%2*64)%128, y = v*512%64;
    return clamp(1-Math.min(x,128-x,y,64-y)/5);
  });
}

const dyes = {
  red:['#84271e','#152239','#cd9349','#d6c09b','#546d65'],
  green:['#204743','#551f19','#af7538','#dfc897','#233340'],
  blue:['#1f3556','#862f1e','#c58842','#d3bf95','#578080'],
};

function carpet(opts, runner) {
  const {size, aspect=runner ? 2 : 1.5, palette='red'} = opts;
  const c = surface(size,aspect), h=512*aspect;
  const [field,navy,gold,ecru,leaf] = dyes[palette];
  const rand = random(opts.seed);
  const end = runner ? 0 : 15;
  const star = (radius,count,ratio,color) => {
    c.fillStyle = color;
    c.beginPath();
    for (let i=0;i<2*count;i++) {
      const a = i*Math.PI/count, r = radius*(i%2 ? ratio : 1);
      c.lineTo(Math.cos(a)*r,Math.sin(a)*r);
    }
    c.closePath();
    c.fill();
  };
  const flower = () => {
    star(18,8,.48,ecru);
    star(15,8,.42,navy);
    star(10,8,.61,gold);
    oval(c,field,0,0,4);
  };
  function wheel(x,y,r) {
    stamp(c,x,y,r,r,0,() => {
      star(117,16,.82,ecru);
      star(113,16,.82,navy);
      star(92,16,.82,gold);
      star(88,16,.82,leaf);
      for (let i=0;i<16;i++) stamp(c,0,0,1,1,i*tau/16,() => {
        stamp(c,76,0,.79,.79,0,flower);
        stamp(c,97,0,.51,.51,0,flower);
        oval(c,ecru,54,0,12,3);
      });
      star(64,8,.62,navy);
      star(56,8,.62,ecru);
      star(49,8,.62,field);
      stamp(c,0,0,1.6,1.6,.3,flower);
    });
  }
  // Broken warp threads beyond the binding.
  for (let i=2;i<510;i++) {
    c.fillStyle = rand()<.5 ? ecru : '#a28860';
    const t=rand()*10;
    c.fillRect(i,t,1,17);
    c.fillRect(i,h-17,1,17-t);
  }
  for (const [a,color] of [[0,navy],[4,ecru],[6,field],[16,gold],[19,navy],[54,gold],
    [57,field],[68,ecru],[71,navy],[74,field]]) {
    c.fillStyle = color;
    const inset = runner ? 0 : a+end;
    c.fillRect(a,inset,512-2*a,h-2*inset);
  }
  const band = (len) => {
    const step = len / Math.round(len/34);
    for (let i=0; i<len-.01; i+=step) {
      stamp(c,i,37,.92,.92,0,flower);
      for (const y of [11,62]) {
        for (let j=0;j<3;j++) stamp(c,i+j*step/3,y,1,1,0,() => star(5,4,.6,ecru));
      }
      for (const s of [-1,1]) oval(c,leaf,i+step/2,37+s*6,4,10,s*.77);
    }
  };
  for (const s of [-1,1]) {
    stamp(c,s<0?512:0,0,s,1,0,() => {
      const y=runner ? 0 : 52, len=h-2*y;
      stamp(c,0,y,-1,1,-tau/4,() => band(len));
      if (runner) stamp(c,37,h,.92,.92,0,flower);
    });
    if (!runner) stamp(c,37,s<0?h-end:end,1,s,0,() => band(438));
  }
  c.save();
  c.beginPath();
  c.rect(74,runner ? 0 : 89,364,runner ? h : h-178);
  c.clip();
  const rows=2*Math.max(1,Math.round(h/96)), stride=h/rows;
  for (let j=-1;j<=rows;j++) for (let i=-4;i<=4;i++) {
    stamp(c,256+45*i,j*stride,1,1,0,() => {
      path(c,gold,'M-45 0 Q-22 -16 0 0 T45 0 M0 0 Q13 24 0 48',1.4);
      for (const s of [-1,1]) {
        oval(c,leaf,19*s,20,5,13,-s*.74);
        oval(c,ecru,19*s,20,1,9,-s*.74);
      }
      const f = (i+j)%2 ? .62 : .92;
      stamp(c,0,0,f,f,0,flower);
    });
  }
  if (runner) {
    const count=Math.max(1,Math.round(h/300));
    for (let j=0;j<count;j++) wheel(256,(j+.5)*h/count,1.03);
  } else {
    for (const x of [74,438]) for (const y of [89,h-89]) wheel(x,y,1.15);
    for (const s of [-1,1]) wheel(256,h/2+s*h*.23,.43);
    wheel(256,h/2,1.35);
  }
  c.restore();
  return finish(c,opts,'rug');
}

export function persianRug(opts={}) { return carpet(opts,false); }
export function runnerRug(opts={}) { return carpet(opts,true); }

// Transparent glazes over a dark ground. Each dab has a dense core that
// feathers towards the edge, allowing the first block of shadow to show through.
function glaze(c, color, x, y, w, h, angle=0) {
  stamp(c,x,y,w,h,angle,() => {
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,color);
    g.addColorStop(.43,color+'af');
    g.addColorStop(1,color+'00');
    c.fillStyle=g;
    c.fillRect(-1,-1,2,2);
  });
}

function sitter(c, type, rand, scratched, tilt) {
  const man=type==='man', child=type==='child';
  const brown='#301913', black='#120f0e', gold='#936541';
  const coat=child ? '#624333' : man ? '#292827' : '#382929';
  // Shoulders, satin lapels, collar, sleeve and chain.
  path(c,black,'M-49 -4 Q-51 64 -168 100 Q-207 114 -220 331 H246 Q231 121 165 98 Q61 65 54 -6');
  glaze(c,coat,-98,157,134,119,-.6);
  glaze(c,coat,111,152,118,85,.4);
  path(c,'#42241b','M-45 -30 L50 -29 47 57 -17 125 -53 57Z');
  glaze(c,'#aa7149',-24,60,53,49);
  if (man) {
    path(c,'#a98d69','M-62 35 L-18 76 54 30 -19 201Z');
    path(c,'#38312b','M-65 32 L-101 94 -69 91 -95 108 -21 215Z M54 30 L115 83 74 87 94 103 -21 215Z');
    path(c,black,'M-55 63 Q-13 85 28 57 L21 96 -8 87 -35 101Z');
    path(c,'#9d896c','M54 31 L-21 205 89 103',1.8);
    path(c,gold,'M8 217 Q52 245 103 185',1.8);
    oval(c,gold,4,216,5);
  } else if (child) {
    path(c,'#ba9e7b','M-58 41 Q-23 99 54 42 L73 86 Q4 139 -10 86 Q-37 134 -89 83Z');
    glaze(c,'#f0d39a',-49,78,33,16,.45);
    path(c,'#4e211a','M-49 84 L-8 97 31 80 26 112 -10 103 -46 115Z');
    for (let i=0;i<4;i++) oval(c,gold,-10,136+i*33,4);
  } else {
    path(c,'#79604a','M-60 37 Q-19 121 57 36 L93 67 Q-20 223 -96 68Z');
    for (let i=0;i<29;i++) {
      const x=i*6-88, y=131-x*x*.008;
      glaze(c,'#bca981',x,y,8,18,x*.008);
      oval(c,'#d2b789',x,y-24,2.3,2.6);
    }
    oval(c,brown,-4,118,13,17);
    oval(c,gold,-6,114,9,13);
    glaze(c,'#fff1bf',-10,108,5,8);
  }
  for (let i=0;i<24;i++) {
    const x=rand()*74-181;
    glaze(c,i%2 ? '#352b23' : '#1b1716',x,164+rand()*136,rand()*8+1,rand()*79,.35);
  }
  stamp(c,0,0,child ? .99 : 1,child ? .83 : 1,tilt,() => {
    // Hair and shadow side of the head. The chin turns left of the skull axis.
    oval(c,black,0,-90,81,97);
    glaze(c,black,-4,16,62,32);
    if (!man && !child) {
      oval(c,black,55,-131,58,61);
      for (let i=0;i<28;i++) {
        const x=(rand()-.45)*175;
        oval(c,'#1e1511',x,-129+rand()*118,22,37);
      }
    }
    oval(c,'#633726',67,-45,15,25,.3);
    glaze(c,'#ac7043',64,-52,10,18);
    path(c,'#75442f','M-69 -109 Q-71 -83 -66 -69 L-70 -48 Q-60 -15 -48 12 Q-38 36 -12 32 Q29 23 51 -16 L65 -78 Q57 -170 -24 -156Z');
    glaze(c,'#c38a5f',-21,-63,76,110);
    glaze(c,'#ebc898',-35,-109,59,51,-.4);
    glaze(c,'#f7d4a2',-41,-103,27,26);
    glaze(c,'#3d201a',48,-47,43,86,.1);
    glaze(c,'#471f14',25,-2,37,53,.59);
    glaze(c,'#cd8259',-27,-14,38,44);
    glaze(c,'#75432e',-20,28,35,11,-.15);
    glaze(c,'#eab780',-27,15,24,12);
    glaze(c,'#d08e61',-53,-44,16,23,-.3);
    glaze(c,'#efb77d',6,-39,26,23);
    glaze(c,'#b95e45',18,-30,22,14);
    glaze(c,'#623226',11,-14,19,25,.6);
    // Recessed sockets, hooded lids and minute catches in the varnish.
    for (const [x,width] of [[-54,.71],[13,1]]) stamp(c,x,-65,width,1,0,() => {
      glaze(c,'#55291c',0,-2,37,24);
      glaze(c,'#281614',-6,-2,23,14);
      path(c,'#382019','M-21 -9 Q-7 -25 20 -14 Q8 -16 -18 -6Z');
      glaze(c,'#ae7155',1,-5,17,5);
      path(c,'#bfa27e','M-15 1 Q0 -7 14 0 Q-1 6 -15 1');
      oval(c,'#1a100c',-3,0,6.4,5.4);
      path(c,'#251411','M-16 1 Q-4 -9 17 0 Q0 -4 -16 1');
      glaze(c,'#57291d',-4,8,19,6,.14);
      oval(c,'#fce5bb',-5,-2,1.65);
    });
    // Long narrow bridge and broken reflected light under the nose.
    glaze(c,'#753c28',-17,-46,13,27,-.15);
    path(c,'#995332','M-32 -69 L-47 -28 Q-31 -17 -15 -28 L-24 -34Z');
    glaze(c,'#edbc89',-34,-48,8,26,.19);
    glaze(c,'#ffe4ac',-39,-31,8,6);
    oval(c,brown,-27,-26,5,2,-.22);
    glaze(c,'#803d2d',-29,-7,27,9);
    path(c,'#51231b','M-48 -6 Q-37 -11 -32 -9 Q-25 -11 -4 -5 Q-23 -5 -31 -4Z');
    glaze(c,'#e2956f',-29,-2,13,4);
    if (man && rand()>.32) {
      path(c,'#352219','M-32 -17 Q-13 -20 4 -1 L-32 -9 -54 -3 Q-47 -18 -32 -17');
      glaze(c,'#39251c',-17,23,32,16);
    }
    path(c,'#211510', man
      ? 'M-78 -87 Q-56 -163 -16 -136 Q51 -144 57 -52 Q102 -121 44 -164 Q-71 -205 -78 -87'
      : 'M-81 -53 Q-91 -167 -38 -159 Q18 -221 76 -127 L73 -48 Q9 -93 -30 -147 Q-52 -106 -81 -53');
    glaze(c,child ? '#b28655' : '#53382a',-39,-152,60,18,-.36);
    for (let j=0;j<30;j++) {
      const x=rand()*87-55;
      glaze(c,j%3 ? '#302018' : '#684a33',x,-159+rand()*14,1+rand()*3,15,.94+x*.018);
    }
    if (child) {
      for (let i=0;i<55;i++) {
        const x=rand()*156-78, y=-143+rand()*28+x*x*.006;
        glaze(c,i%3 ? '#492f21' : '#a4764d',x,y,12,23,-.4+x*.007);
      }
    }
    if (!man && !child) {
      oval(c,gold,65,-14,3,11);
      glaze(c,'#f8d695',64,-12,5,9);
    }
    if (scratched) for (const eye of [-54,13]) {
      glaze(c,black,eye,-65,34,23);
      for (let j=0;j<21;j++) {
        const x=eye+rand()*36-18, y=-65+rand()*19-9;
        const dx=rand()*26+6, dy=(rand()-.52)*62;
        const cut='M'+(x-dx)+' '+(y-dy)+' L'+x+' '+y+' '+(x+dx*.7)+' '+(y+dy*.8);
        path(c,'#291413',cut,rand()*6+2);
        path(c,j%3 ? '#d6b37a' : '#fff0bb',cut,.65+rand()*2.6);
      }
    }
  });
}

export function portrait({size,seed=1,figure='man',scratchedEyes=false,tilt=0,decay=.5}={}) {
  const c=surface(size), rand=random(seed);
  c.fillStyle='#130f0e';
  c.fillRect(0,0,512,512);
  glaze(c,'#745032',163,158,254,254);
  glaze(c,'#4d3120',390,291,182,305);
  for (let i=0;i<240;i++) {
    glaze(c,i%2 ? '#3d2919' : '#241b15',rand()*512,rand()*512,rand()*12,rand()*65,.22);
  }
  const pose = (type,x,y,scale,flip) => stamp(c,x,y,scale*flip,scale*.86,0,() =>
    sitter(c,type,rand,scratchedEyes,tilt+rand()*.14-.07));
  if (figure==='group5') {
    pose('man',158,191,.72,1);
    pose('woman',350,188,.7,-1);
    pose('child',75,363,.62,1);
    pose('child',440,355,.61,-1);
    pose('child',251,401,.7,1);
  } else pose(figure,259,222+rand()*21,1.18,seed%2 ? 1 : -1);
  const shade=c.createRadialGradient(230,185,118,248,225,348);
  shade.addColorStop(0,'#120c0600');
  shade.addColorStop(1,'#0d0705da');
  c.fillStyle=shade;
  c.fillRect(0,0,512,512);
  fractures(c,rand,780,'#08040355',15);
  fractures(c,rand,260,'#e4b46a29',12);
  return finish(c,{seed,decay},'oil');
}

function masked(c, opts, erode) {
  const w=c.canvas.width, h=c.canvas.height;
  const alpha=surface(w,h/w);
  const img=c.getImageData(0,0,w,h), mask=alpha.createImageData(w,h);
  const rand=random(opts.seed), d=clamp(opts.decay ?? .5);
  const loss=grain(w,h,rand,[17,47,123]);
  for (let i=0;i<w*h;i++) {
    const k=i*4;
    img.data[k+3] *= clamp(1-(erode ? .36 : .09)-d*(loss[i]+rand()-.55));
    const a=img.data[k+3];
    mask.data.set([a,a,a,255],k);
  }
  c.putImageData(img,0,0);
  alpha.putImageData(mask,0,0);
  return {map:texture(c,true),alphaMap:texture(alpha)};
}

export function stainDecal(opts={}) {
  const {size,seed,kind=opts.type ?? 'water'}=opts;
  const c=surface(size), rand=random(seed);
  const ink='#421f12';
  if (kind==='water' || kind==='mould') {
    const g=grain(512,512,rand,[5,14,39,88,190]);
    const stain=surface(), img=stain.createImageData(512,512);
    for (let i=0;i<g.length;i++) {
      const r=Math.hypot(i%512-256,Math.floor(i/512)-256)/245;
      const v=r+g[i]*.42;
      const a=kind==='water' ? (v<.79 ? .27 : 0)+.54*clamp(1-Math.abs(v-.77)*28)
        +.21*clamp(1-Math.abs(v-.66)*45) : clamp((.53-v+rand()*.32)*3);
      img.data.set([kind==='water' ? 102 : 32,55,24,255*a*clamp((1-r)*6)],4*i);
    }
    stain.putImageData(img,0,0);
    c.drawImage(stain.canvas,0,0);
  } else if (kind==='claw') {
    for (let i=0;i<4;i++) stamp(c,64+i*60,26+rand()*52,.85,.85+rand()*.18,-.26,() => {
      path(c,'#ebc189','M0 0 Q0 142 29 392 L-2 214Z');
      path(c,'#200e08','M0 0 Q-21 129 28 420 Q8 177 0 0Z');
      for (let j=0;j<80;j++) {
        const y=rand()*362;
        oval(c,ink,y*y*.00025-11+rand()*13,y,rand()*2,rand()*6,-.25);
      }
    });
  } else if (kind==='drag') {
    c.globalAlpha=.39;
    for (let j=0;j<380;j++) {
      const x=rand()*211+93, y=rand()*84+17;
      path(c,ink,'M'+x+' '+y+' q-42 172 84 '+(rand()*358+35),rand()*6);
    }
  } else for (const s of [-1,1]) stamp(c,256+s*94,260+s*69,s,1,s*.24,() => {
    if (kind==='handprints') {
      oval(c,ink,0,16,55,62);
      oval(c,ink,42,0,18,45,.64);
      oval(c,ink,69,-42,13,29,.49);
      for (let j=0;j<4;j++) {
        const x=j*27-45, length=[61,87,98,80][j];
        for (let i=0;i<3;i++) oval(c,ink,x*(1+.15*i),-36-i*length/3,10,length*.16,x*.004);
      }
    } else {
      oval(c,ink,0,69,35,41);
      oval(c,ink,0,-37,46,66,.1);
      oval(c,ink,29,18,15,43,.1);
      for (let i=0;i<8;i++) c.clearRect(-52,-100+19*i,105,5);
    }
  });
  return masked(c,opts,true);
}

export function cobwebTexture(opts={}) {
  const {size,kind='corner',seed}=opts;
  const rand=random(seed), c=surface(size);
  c.strokeStyle='white';
  const origin=kind==='corner' ? [94,92] : [261,177];
  const rays=kind==='corner' ? 22 : 32;
  const ends=Array.from({length:rays},(_,i) => {
    const a=(i+rand()*.46)*tau/rays, x=Math.cos(a), y=Math.sin(a);
    const r=Math.min((x>0 ? 512-origin[0] : -origin[0])/x,
      (y>0 ? 512-origin[1] : -origin[1])/y);
    return [x*r,y*r];
  });
  const dot=(i,t) => {
    const [a,b]=ends[i%rays];
    return [origin[0]+a*t,origin[1]+b*t+Math.sin(t*Math.PI)*(kind==='sheet'?47:11)];
  };
  function thread([x,y],[u,v],weight) {
    c.beginPath();
    c.moveTo(x,y);
    c.lineWidth=weight;
    c.globalAlpha=.38+rand()*.61;
    c.quadraticCurveTo((x+u)/2,(y+v)/2+Math.abs(x-u)*.16,u,v);
    c.stroke();
  }
  for (let i=0;i<rays;i++) {
    const torn=rand()*.55+.46;
    for (let j=0;j<22;j++) {
      const t=(j+i/rays)/22, a=dot(i,t), b=dot(i+1,t+1/(22*rays));
      thread(dot(i,j/22),dot(i,(j+1)/22),1.6);
      if (t<torn && rand()>.14) thread(a,b,rand()+.7);
      if (kind==='sheet' && rand()<.13) thread(a,dot(i+2,Math.min(1,t+rand()*.32)),1);
    }
  }
  return masked(c,opts,false);
}

function page(opts,note) {
  const c=surface(opts.size), rand=random(opts.seed);
  c.fillStyle=note ? '#dbc99f' : '#bcb195';
  c.fillRect(0,0,512,512);
  const ink='#36261d';
  if (note) {
    for (let y=65;y<472;y+=31) {
      let x=38;
      const end=rand()>.18 ? 450 : 240;
      c.beginPath();
      while (x<end) {
        c.moveTo(x,y);
        const letters=2+rand()*11;
        for (let i=0;i<letters;i++) {
          c.bezierCurveTo(x+16,y-4-rand()*38,x-6,y+rand()*26,x+7,y-rand()*5);
          x+=7;
        }
        x+=12+rand()*13;
      }
      c.strokeStyle=ink;
      c.lineWidth=1.8;
      c.stroke();
    }
  } else {
    c.fillStyle=ink;
    c.fillRect(17,17,478,4);
    c.fillRect(17,74,478,2);
    for (let x=58;x<452;x+=12) c.fillRect(x,32+rand()*9,4+rand()*7,25+rand()*10);
    for (let i=0;i<4;i++) for (let y=88;y<490;y+=6) {
      const left=19+i*121;
      if (i===2 && y<193) {
        c.fillRect(left,y,110,6);
        c.fillStyle='#86705a';
        c.fillRect(left+rand()*54,y,rand()*54,4);
        c.fillStyle=ink;
        continue;
      }
      for (let x=0;x<104;x+=rand()*17+7) c.fillRect(left+x,y,rand()*11+4,2+rand()*1.6);
    }
  }
  return finish(c,opts);
}
export function newspaperPage(opts={}) { return page(opts,false); }
export function handwrittenNote(opts={}) { return page(opts,true); }
