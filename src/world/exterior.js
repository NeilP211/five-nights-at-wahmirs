// The scene owns the group. Add it at identity, with the ground floor at Y=0.
// Window positions are at wall center, and facing points OUT into the garden.
import * as THREE from 'three';
import { mergeSlots, place } from './archkit.js';
import { strikeLevel } from './lightrig.js';

const tau = Math.PI * 2;
const groundY = -.14;
const house = { minX:-14, maxX:14, minZ:-37, maxZ:8 };

function randomSource(seed) {
  let n = seed >>> 0;
  return () => ((n = (Math.imul(n,1664525) + 1013904223) >>> 0) / 4294967296);
}

function weather(seed) {
  const rand = randomSource(seed);
  const bytes = Uint8Array.from({length:256*256*4}, () => rand()*256);
  const noise = new THREE.DataTexture(bytes,256,256);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  return {
    noiseMap:{value:noise}, time:{value:0}, flash:{value:0}, rain:{value:1},
    mist:{value:new THREE.Color(0x405267)},
  };
}

const common = `
  uniform sampler2D noiseMap;
  uniform float time, flash, rain;
  uniform vec3 mist;
  varying vec3 world;
  varying vec2 meters;

  float noiseAt(vec2 p) {
    vec2 f = fract(p);
    return texture2D(noiseMap, (floor(p) + f*f*(3.0-2.0*f) + .5)/256.0).r;
  }
  vec3 horizon() {
    return mist + flash * vec3(.83,.81,1.0);
  }
`;

const surface = `
  varying vec3 world;
  varying vec2 meters;
  varying vec3 facing;
  void main() {
    meters = uv;
    facing = mat3(modelMatrix)*normal;
    world = (modelMatrix * vec4(position,1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(world,1.);
  }
`;

// Authored in linear light, independent of the room's exposure and fog.
function shader(uniforms, fragment, options = {}) {
  return new THREE.ShaderMaterial({
    uniforms, fog:false, toneMapped:false, vertexShader:surface,
    fragmentShader:common + fragment + `
      #include <colorspace_fragment>
    }`,
    ...options,
  });
}

function nightSky(uniforms) {
  return shader(uniforms, `
    float clouds(vec2 p) {
      mat2 turn = mat2(1.65,1.23,-1.23,1.65);
      float value = 0.;
      float weight = .51;
      for (int i=0; i<5; ++i) {
        value += weight * noiseAt(p);
        p = turn*p + 14.7;
        weight *= .51;
      }
      return value;
    }
    vec3 skyColor(vec3 ray) {
      if (ray.y <= 0.) return horizon();
      float altitude = ray.y;
      vec2 plane = ray.xz / (.13 + altitude);
      vec2 wind = time * vec2(.026,.008);
      float veil = clouds(plane*1.32 + wind);
      float bank = clouds(plane*2.5 + veil*.68 + 2.6*wind);
      float cover = smoothstep(.28,.77,bank*.76 + veil*.44);
      float gap = 1.0-cover;

      float r = length(ray - normalize(vec3(.072,.192,-1.)));
      float disc = 1.-smoothstep(.029,.032,r);
      float halo = .34*exp(-r*15.) + .055*exp(-r*3.6);
      vec3 blue = vec3(.41,.62,.91);
      vec3 night = vec3(.003,.006,.012) + blue*(.016 + .096*gap)*(1.-.72*altitude);
      night += vec3(.69,.83,1.) * (disc*1.28 + halo) * (.22+.78*gap);
      vec3 lit = vec3(.86,.83,1.) * (.25+1.27*gap+.19*veil);
      float haze = exp(-altitude*9.);
      return mix(night + flash*lit, horizon(), haze);
    }
    void main() {
      gl_FragColor = vec4(skyColor(normalize(world)),1.);
  `, {
    side:THREE.BackSide, depthWrite:false, depthTest:false,
    vertexShader:`
      varying vec3 world;
      void main() {
        world = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position,1.);
        gl_Position = clip.xyww;
      }
    `,
  });
}

// Leave the footprint open so the lawn cannot cap an interior stairwell.
function lawn({minX,maxX,minZ,maxZ}) {
  function strip(left,right,back,front) {
    const width = right-left, depth = front-back;
    const g = new THREE.PlaneGeometry(width,depth);
    const uv = g.attributes.uv;
    for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getX(i)*width,uv.getY(i)*depth);
    g.rotateX(-Math.PI/2).translate((left+right)/2,groundY,(back+front)/2);
    return {ground:g};
  }
  return mergeSlots([
    strip(minX-60,maxX+60,minZ-60,minZ),
    strip(minX-60,maxX+60,maxZ,maxZ+60),
    strip(minX-60,minX,minZ,maxZ),
    strip(maxX,maxX+60,minZ,maxZ),
  ]).ground;
}

function wetGround(uniforms) {
  return shader(uniforms, `
    void main() {
      vec2 p = world.xz;
      vec3 ray = world-cameraPosition;
      float d = length(ray);
      float grass = noiseAt(p*1.7) + .36*noiseAt(p*7.);
      float grain = noiseAt(p*54.) - .5;
      float mud = noiseAt(p*.67)+.35*noiseAt(p*3.)+.13*noiseAt(p*13.)+.11*grain;
      float pool = smoothstep(.8,.94,mud);
      vec3 earth = mix(vec3(.014,.011,.01), vec3(.009,.014,.012),
                       smoothstep(.36,.87,grass));
      earth *= (.24 + .48*grass + .7*grain);
      float ripple = noiseAt(p*vec2(6.,43.) + vec2(0.,time*.68));
      float sheen = pow(1.-abs(ray.y)/d,4.)*(.16+.47*pool+.23*ripple);
      vec3 color = earth*(.46+flash*5.1) + horizon()*sheen*(.13+.42*pool);
      gl_FragColor = vec4(mix(color,horizon(),smoothstep(4.,34.,d)),1.);
  `);
}

// Four gnarled profiles. Draw once, including the fine outer sprays and the
// dead grass at the roots. Each quarter of the atlas spans 12 by 12 meters.
function winterAtlas(rand) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  function stroke(x,y,X,Y,r) {
    ctx.lineWidth = Math.max(.012,r*2);
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(X,Y);
    ctx.stroke();
  }

  function bough(x,y,angle,length,r,depth) {
    const steps = depth > 2 ? 7 : 4;
    for (let i=1; i<=steps; i++) {
      angle += (rand()-.5)*.69 - Math.sin(angle)*.056;
      const step = length/steps*(.57+rand()*.84);
      const X = x+step*Math.sin(angle), Y = y+step*Math.cos(angle);
      if (Math.abs(X)>5.93 || Y>11.91 || Y<.05) break;
      stroke(x,y,X,Y,r*(1-.6*i/steps));
      x = X;
      y = Y;
      if (depth && (i === steps-1 || i === Math.floor(steps*.48))) {
        const side = (rand()<.5 ? -1 : 1);
        bough(x,y,angle+side*(.48+rand()*.85),length*(.35+rand()*.47),r*.38,depth-1);
      }
    }
    if (depth) bough(x,y,angle,length*(.59+rand()*.24),r*.51,depth-1);
  }

  for (let i=0; i<4; i++) {
    ctx.save();
    ctx.translate(512+1024*(i%2),2048-1024*Math.floor(i/2));
    ctx.scale(1024/12,-1024/12);
    ctx.beginPath();
    ctx.rect(-5.96,0,11.92,11.94);
    ctx.clip();
    const lean = (rand()-.5)*.26;
    let x = 0, y = 0;
    for (let j=0; j<14; j++) {
      const X = x+(rand()-.5)*.14+lean*.4, Y = y+.4;
      stroke(x,y,X,Y,.25-j*.012+(j < 2 ? .08 : 0));
      x = X;
      y = Y;
      if (j >= 4 && j !== 6 && j !== 9) {
        const side = (j+i)%2 ? 1 : -1;
        const angle = j < 6 ? 1.49 : .54+rand()*1.04;
        bough(x,y,side*angle,1.43+rand()*.76,.12-j*.004,j < 7 ? 3 : 4);
      }
    }
    bough(x,y,lean,2.1,.085,4);
    for (let j=0; j<14; j++) stroke((rand()-.5)*2.4,0,0,rand()*.85,.06);
    for (let j=0; j<54; j++) {
      const X = (rand()-.5)*4.8;
      const height = .05+rand()*.42;
      for (let k=0; k<13; k++) {
        stroke(X+.18*rand(),0,X+rand()*.48-.1,height*rand(),.009);
      }
    }
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

// Base center at the root. The wider card faces +Z.
function tree(profile) {
  function card(i) {
    const g = new THREE.PlaneGeometry(12,12).translate(0,6,0);
    const uv = g.attributes.uv;
    for (let j=0; j<uv.count; j++) {
      uv.setXY(j,12*(i%2+uv.getX(j)),12*(Math.floor(i/2)+uv.getY(j)));
    }
    return {trees:g};
  }
  const cross = new THREE.Matrix4().makeRotationY(Math.PI/2).scale(new THREE.Vector3(.72,1,1));
  return mergeSlots([card(profile),place(card((profile+1)%4),cross)]);
}

function treeline(bounds,windows,rand) {
  const {minX,maxX,minZ,maxZ} = bounds;
  const variants = [0,1,2,3].map(tree);
  const parts = [];
  function plant(x,z,yaw,scale) {
    const matrix = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,groundY,z);
    matrix.scale(new THREE.Vector3(scale,scale,scale));
    parts.push(place(variants[Math.floor(rand()*4)],matrix));
  }
  // Offset from the nearest point on the footprint, including at corners.
  function around(angle,radius,scale) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const edge = Math.min((maxX-minX)/Math.abs(dx),(maxZ-minZ)/Math.abs(dz))*.5;
    const x = (minX+maxX)/2 + dx*(edge+radius);
    const z = (minZ+maxZ)/2 + dz*(edge+radius);
    const X = THREE.MathUtils.clamp(x,minX,maxX), Z = THREE.MathUtils.clamp(z,minZ,maxZ);
    const d = Math.hypot(x-X,z-Z);
    if (d > 0) plant(X+(x-X)*radius/d,Z+(z-Z)*radius/d,rand()*tau,scale);
  }
  for (let i=0; i<56; i++) around((i+rand())*tau/56,12+rand()*28,.78+rand()*.82);
  const near = [];
  for (const {x,z,facing:[nx,nz]} of windows) {
    const side = near.length%2 ? 1.35 : -1.35;
    const depth = 5.4+rand()*1.5;
    const X = x+nx*depth-nz*side, Z = z+nz*depth+nx*side;
    if (near.some(p => Math.hypot(X-p.x,Z-p.z)<3.2)) continue;
    plant(X,Z,Math.atan2(nx,nz),.94+rand()*.24);
    near.push({x:X,z:Z});
    if (near.length === 8) break;
  }
  for (let i=near.length; i<8; i++) around((i+.7)*tau/8,8+rand(),.81+rand()*.27);
  return mergeSlots(parts).trees;
}

function silhouette(uniforms, atlas) {
  return shader(atlas ? {...uniforms,atlas:{value:atlas}} : uniforms, `
    #ifdef TREE
      uniform sampler2D atlas;
      varying vec3 facing;
    #endif
    void main() {
      #ifdef TREE
        // Suppress edge-on cards before their roots form a dark straight seam.
        float angle = abs(dot(facing,normalize(cameraPosition-world)));
        float coverage = texture2D(atlas,meters/24.).a;
        if (coverage*smoothstep(.24,.52,angle) < .33) discard;
      #endif
      float d = length(world-cameraPosition);
      float fog = smoothstep(6.,49.,d);
      float drift = noiseAt(world.xz*.29 + time*.042);
      fog += (1.-fog)*(.04+.22*drift)*smoothstep(9.,20.,d)*exp(-max(world.y,0.)*.92);
      vec3 bark = vec3(.0016,.0023,.0035);
      gl_FragColor = vec4(mix(bark,horizon(),fog*mix(1.,fog,min(flash,1.)*.57)),1.);
  `, {side:THREE.DoubleSide, defines:atlas ? {TREE:1} : {}});
}

// Flat, double-sided ironwork, 3 m from post to post, viewed from the house.
// Local origin is at the foot of the left post. The rail falls towards a break.
function ironPanel(rand,broken) {
  const positions = [], uv = [], indices = [];
  function face(...points) {
    const start = positions.length/3;
    for (const [x,y] of points) {
      positions.push(x,y,0);
      uv.push(x,y);
    }
    indices.push(start,start+1,start+2);
    if (points.length === 4) indices.push(start,start+2,start+3);
  }
  function band(x,y,w,h,lean=0) {
    face([x-w/2,y],[x+w/2,y],[x+w/2+lean,y+h],[x-w/2+lean,y+h]);
  }
  const end = broken ? 2.25 : 3;
  const fall = broken ? .39 : rand()*.052;
  for (const y of [.26,1.29,1.47]) {
    face([0,y],[end,y-fall],[end,y-fall+.044],[0,y+.044]);
  }
  for (let i=1; i<15; i++) {
    const x = i*.2;
    if (x>end || rand()<.07) continue;
    const h = 1.61-fall*x/end+rand()*.045;
    const lean = (rand()-.5)*.053+(broken && i>8 ? (i-8)**2*.038 : 0);
    band(x,0,.03,h,lean);
    const X = x+lean;
    band(X,h-.064,.065,.036);
    face([X,h-.023],[X+.055,h+.05],[X+lean*.13,h+.204],[X-.055,h+.05]);
  }
  band(0,0,.098,1.85);
  for (const y of [.16,1.49,1.71,1.84]) band(0,y,.154,.06);
  face([0,1.88],[.088,1.99],[0,2.19],[-.088,1.99]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return {iron:g};
}

function fence(windows,rand) {
  const panels = new Map();
  for (const {x,z,facing:[nx,nz]} of windows) {
    const u = z*nx-x*nz, depth = x*nx+z*nz+7.8;
    const start = Math.floor((u-2)/3), stop = Math.ceil((u+2)/3);
    for (let i=start; i<stop; i++) {
      const key = [nx,nz,depth.toFixed(2),i].join('/');
      if (panels.has(key)) continue;
      // The mansion takes about 55 shared panels even when fully glazed.
      // Keep room for rain if given many unrelated wall orientations.
      if (panels.size>=200) break;
      const X = nx*depth-nz*i*3, Z = nz*depth+nx*i*3;
      const matrix = new THREE.Matrix4().makeRotationY(Math.atan2(-nx,-nz)).setPosition(X,groundY,Z);
      panels.set(key,place(ironPanel(rand,panels.size%3===1),matrix));
    }
  }
  return mergeSlots([...panels.values()]).iron;
}

// Local XY quad. Each instance carries the center and tangent of its band,
// along with a stable phase, speed, length and offset from the outside wall.
function streaks(windows,wallHeight,count,rand,uniforms) {
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1));
  const bands = [], drops = [], spans = [];
  for (let i=0; i<count; i++) {
    // rainHalf: how far to either side of the window the rain may fall, where
    // another wing of the house stands close by (rain must stay outdoors).
    const {x,z,facing:[nx,nz],width=1.1,height=1.7,sill=.85,rainHalf=Infinity} = windows[i%windows.length];
    const depth = .2+rand()*5.8;
    bands.push(x+nx*depth,z+nz*depth,-nz,nx);
    drops.push(rand(),rand(),6.5+rand()*3.9,.085+rand()*.21);
    spans.push(Math.min(width+1.1+depth*.95,2*rainHalf),Math.max(wallHeight,sill+height)+depth*.62);
  }
  g.instanceCount = count;
  g.setAttribute('band',new THREE.InstancedBufferAttribute(new Float32Array(bands),4));
  g.setAttribute('drop',new THREE.InstancedBufferAttribute(new Float32Array(drops),4));
  g.setAttribute('span',new THREE.InstancedBufferAttribute(new Float32Array(spans),2));
  const mat = shader(uniforms, `
    varying float opacity;
    void main() {
      vec2 p = abs(meters*2.-1.);
      float a = (1.-p.x)*(1.-p.y*p.y)*opacity;
      gl_FragColor = vec4(vec3(.42,.61,.83)+.56*flash,a);
  `, {
    transparent:true, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
    vertexShader:`
      uniform float time, rain, flash;
      attribute vec4 band, drop;
      attribute vec2 span;
      varying float opacity;
      varying vec2 meters;
      void main() {
        meters = uv;
        float fall = time*drop.z;
        float v = fract(drop.y-fall/span.y);
        float u = fract(drop.x+fall*.16/span.x);
        float dy = position.y*drop.w;
        vec2 xz = band.xy+band.zw*((u-.5)*span.x - dy*.16 + position.x*.012);
        vec3 p = vec3(xz.x,v*span.y+dy,xz.y);
        opacity = rain*(.136+.19*drop.y+.17*flash)*smoothstep(0.,.09,min(v,1.-v));
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(g,mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

// Pass {exterior} to share its clock, rain level, flash envelope and noise.
// Standalone use accepts {seed} and exposes uniforms.time, .rain and .flash.
export function rainGlassMaterial({exterior,seed=1} = {}) {
  const uniforms = exterior ? exterior.materials.sky.uniforms : weather(seed);
  return shader(uniforms, `
    varying vec3 facing;
    // Stable wetting sites with a dark meniscus and a pinprick of reflected sky.
    vec2 beads(vec2 p, float fall) {
      vec2 cell = floor(p);
      vec4 h = texture2D(noiseMap,(cell+.5)/256.);
      vec2 q = fract(p)-.5;
      q.x += .62*(h.x-.5);
      q.y += (h.y-.5)*.61;
      q.y *= .83;
      float radius = .041+.091*h.z;
      float edge = max(.001,.5*length(fwidth(p)));
      float d = length(q)/radius;
      float body = 1.-smoothstep(.62,1.+edge/radius,d);
      float glint = max(0.,1.-length(q/radius-vec2(-.17,-.43))*1.48);
      return vec2(body,glint) * step(h.w,fall) * min(1.,radius/edge);
    }
    vec2 trickles(vec2 p) {
      float lane = floor(p.x);
      vec4 h = texture2D(noiseMap,(vec2(lane,17.)+.5)/256.);
      float t = time*(.25+.46*h.y)+h.w*27.;
      float y = fract(p.y+t+.074*sin(t*11.));
      float x = fract(p.x)-.19-.6*h.z+.017*sin(p.y*21.+h.w*32.)+.009*sin(p.y*59.);
      float w = .025+.015*h.x;
      float bead = length(vec2(x,(y-.13)*4.));
      float head = 1.-smoothstep(.56*w,w*1.5,bead);
      float trail = (1.-smoothstep(.002,w*.69,abs(x)))*smoothstep(.12,.14,y)*(1.-smoothstep(.14,.7,y));
      return vec2(head+.78*trail,head*max(0.,.7-x/w)+trail*(.28+.22*sin(143.*y)));
    }
    void main() {
      vec3 v = normalize(cameraPosition-world);
      vec3 n = normalize(facing);
      vec2 p = vec2(dot(world.xz,vec2(n.z,-n.x)),world.y);
      vec2 wet = beads(p*24.,.44) + beads(p*48.,.23)*.61 + trickles(p*vec2(8.,1.43));
      wet *= rain;
      float fresnel = pow(max(0.,1.-abs(dot(n,v))),3.);
      float stain = noiseAt(p*vec2(37.,5.))*.048 + noiseAt(p*96.)*.047;
      float shine = wet.y*(.52+.59*flash);
      vec3 reflection = vec3(.012,.024,.039) + vec3(.04,.07,.1)*fresnel;
      reflection += vec3(.52,.67,.87)*shine + vec3(.05,.06,.11)*flash;
      float alpha = .078+stain+.42*fresnel+.34*wet.x+.54*shine;
      gl_FragColor = vec4(reflection, min(alpha,.92));
  `, {transparent:true, depthWrite:false, side:THREE.DoubleSide, extensions:{derivatives:true}});
}

export function createExterior({bounds=house,wallHeight=3.3,seed=1,windows=[]} = {}) {
  const group = new THREE.Group();
  const rand = randomSource(seed);
  const uniforms = weather(seed);
  const materials = {};
  function add(name,geometry,material) {
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = name;
    materials[name] = material;
    group.add(mesh);
    return mesh;
  }

  const sky = add('sky',new THREE.BoxGeometry(2,2,2),nightSky(uniforms));
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  add('ground',lawn(bounds),wetGround(uniforms));
  add('trees',treeline(bounds,windows,rand),silhouette(uniforms,winterAtlas(randomSource(seed))));

  const runs = windows.length ? windows : [
    {x:(bounds.minX+bounds.maxX)/2,z:bounds.minZ,facing:[0,-1]},
  ];
  const iron = fence(runs,rand);
  add('iron',iron,silhouette(uniforms));
  let rainMesh;
  if (windows.length) {
    const staticTris = group.children.reduce((n,m) => n+m.geometry.index.count/3,0);
    const budget = Math.floor((25000-staticTris)/2);
    const count = Math.min(420*windows.length,budget);
    rainMesh = streaks(windows,wallHeight,count,rand,uniforms);
    rainMesh.name = 'rain';
    group.add(rainMesh);
    materials.rain = rainMesh.material;
  }

  let elapsed = 0, strength = 0;
  function flash(value=1) {
    elapsed = 0;
    strength = Math.max(0,value);
    uniforms.flash.value = strength;
  }
  // The renderer supplies cameraPosition per pass, including for reflected views.
  function update(dt,time,camera) {
    uniforms.time.value = time ?? uniforms.time.value+dt;
    if (!strength) return;
    elapsed += dt;
    uniforms.flash.value = strength*strikeLevel(elapsed);
    if (elapsed>1.1) strength = uniforms.flash.value = 0;
  }
  // The house's light rig times its own strikes: it writes the level here each
  // frame, so the sky and the rooms flash as one.
  function setFlash(level) {
    strength = 0;
    uniforms.flash.value = level;
  }
  function setRain(amount) {
    uniforms.rain.value = THREE.MathUtils.clamp(amount,0,1);
    if (rainMesh) rainMesh.visible = uniforms.rain.value>0;
  }
  function setFogColor(color) {
    uniforms.mist.value.set(color);
  }
  return {group,update,flash,setFlash,setRain,setFogColor,materials};
}
