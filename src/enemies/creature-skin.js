// creature-skin.js - skins for the skinned creatures (three r160). Self
// contained: one import of three, no textures, no other files.
//
//   applyCorpseSkin(material, opts)  humanoid.glb / humanoid_f.glb: turns the
//       clean base body into a dead thing. Call it on the 'body' and on the
//       'eyes' material (it tells them apart by material.name).
//   applyHunterSkin(material, opts)  cumshas.glb: wet, raw, darker in the folds.
//   applyGhostSkin(material, opts)   any body: a warm see-through apparition.
//
// Each call patches a MeshStandardMaterial in place with onBeforeCompile and
// returns it. The live uniforms are left on material.userData.skin so the game
// can animate them, for example material.userData.skin.uFade.value = 0.4.
//
// The corpse skin places its marks (eyes, mouth, hands, feet) in the body's
// untouched rest space, which the humanoid files carry as the _RESTPOS vertex
// attribute, so it keeps working after creature-rig.js reshapes the mesh.

import * as THREE from 'three';

// All the blotches come out of one small block of random numbers. Reading it is
// one filtered lookup where computing the noise took eight hashes, and there are
// about twenty of them per pixel.
const N = 32;
let noiseBlock = null;
function noiseTexture() {
  if (noiseBlock) return noiseBlock;
  const data = new Uint8Array(N ** 3);
  let a = 20481;
  for (let i = 0; i < data.length; i++) { a = (Math.imul(a, 1103515245) + 12345) >>> 0; data[i] = a >>> 23; }
  const t = noiseBlock = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const NOISE = /* glsl */`
uniform highp sampler3D uNoise;
float csHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float csNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  vec3 at = (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${N}.0;
#ifdef CS_VERTEX
  return textureLod(uNoise, at, 0.0).r;
#else
  return texture(uNoise, at, -0.8).r;
#endif
}
// three octaves, scaled to span 0..1 like the noise itself
float csFbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * csNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s * 1.1429;
}
`;
const BUMP = /* glsl */`
// bump from a height in meters, no tangents needed
vec3 csBump(vec3 pos, vec3 nrm, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, nrm), r2 = cross(nrm, sx);
  float det = dot(sx, r1) * face;
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * nrm - grad);
}
`;

// where things are on each body, in rest space (meters, y up, facing +z)
export const BODY_MARKS = {
  male: { eye: [0.0338, 1.6985, 0.0696], mouth: [0, 1.622, 0.092], handX: 0.706, chin: 1.58 },
  female: { eye: [0.0345, 1.6559, 0.0631], mouth: [0, 1.583, 0.089], handX: 0.641, chin: 1.535 },
};

// The flashlight is strong enough to burn skin out to white up close. This rolls
// everything over `knee` off toward knee + room, like film does.
const shoulder = (knee, room) => `
{
  float csL = max(max(outgoingLight.r, outgoingLight.g), max(outgoingLight.b, 1e-4));
  if (csL > ${knee.toFixed(2)}) outgoingLight *= (${knee.toFixed(2)} + (csL - ${knee.toFixed(2)}) / (1.0 + (csL - ${knee.toFixed(2)}) / ${room.toFixed(2)})) / csL;
}
`;

const color = (v) => (v && v.isColor ? v.clone() : new THREE.Color(v));

function patch(material, key, uniforms, edit) {
  uniforms.uNoise = { value: noiseTexture() };
  material.userData.skin = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    edit(shader);
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
  return material;
}
const after = (src, chunk, add) => {
  if (!src.includes(chunk)) throw new Error('creature-skin: shader chunk not found: ' + chunk);
  return src.replace(chunk, chunk + '\n' + add);
};

// ---------------------------------------------------------------------------
// corpse
// ---------------------------------------------------------------------------

const CORPSE_DEFAULTS = {
  body: 'male',            // 'male' (humanoid.glb) or 'female' (humanoid_f.glb)
  tint: 0xffffff,          // multiplies the finished skin
  skin: 0x65685b,          // dead grey-green (kept dark: the flashlight is strong)
  skinAlt: 0x7c7769,       // waxy pale patches
  bruise: 0x3f3045,        // livid purple pooling
  vein: 0x1d2b30,          // dark veins
  stain: 0x191315,         // hands, feet, mouth
  bloodColor: 0x230404,
  mottle: 1,               // 0..1 how much bruising
  veins: 1,                // 0..1 how visible the veins are
  grime: 0.5,              // 0..1 dirt in the creases and in patches
  stainAmount: 1,          // 0..1 how black the hands and feet go
  wetness: 0.35,           // 0..1 overall damp sheen
  blood: 0.45,             // 0..1 amount of wet dark blood
  mouth: 1,                // 0..1 black stained mouth and the spill below it
  socket: 1,               // 0..1 how black the eye sockets go
  socketRadius: 0.046,     // meters
  sink: 0.007,             // meters the eyes and sockets are pushed in
  eyes: 'black',           // 'black' wet orbs, 'dead' clouded, 'glint' black with a lit pupil
  eyeColor: 0xd8dcc8,      // glint color
  eyeGlow: 1.6,            // glint strength (above 1 it blooms)
  pupil: 0.86,             // where the glint starts, 1 at the very middle of the eye
  // the rags it was buried in: { shirt, trousers: colors, hem, collar, sleeve: meters
  // in rest space, torn: 0..1 }. Without a shirt color they end at the collar height.
  cloth: null,
  seed: 1,                 // moves every blotch: one per creature
  fade: 1,                 // 1 solid .. 0 dissolved away
};

// What is left of its clothes: 1 where cloth covers a rest-space point, 0 on
// bare skin, ragged at the hem, the cuffs and the collar and torn through.
const CLOTH = /* glsl */`
uniform vec4 uCut;      // hem height, collar height, sleeve length, how torn
uniform float uShirt;   // 1 covers the shoulders too, 0 ends at the waist
float csCloth(vec3 r) {
  vec3 q = r + uClothSeed * vec3(2.3, 0.7, 1.1);
  float shred = csNoise(q * vec3(26.0, 5.0, 26.0)) * 0.6 + csNoise(q * 61.0) * 0.4 - 0.5;
  float x = abs(r.x);
  float hem = smoothstep(-0.012, 0.012, r.y + shred * 0.34 - uCut.x);
  float collar = smoothstep(-0.01, 0.01, uCut.y + uShirt * 0.3 * smoothstep(0.05, 0.13, x) - r.y + shred * 0.05);
  float cuff = smoothstep(-0.01, 0.01, uCut.z - x + shred * 0.2);
  float hole = csNoise(q * vec3(13.0, 4.0, 13.0) + 3.0) * 0.62 + csNoise(q * vec3(33.0, 15.0, 33.0)) * 0.38;
  hole -= 0.6 * smoothstep(0.2, 0.05, abs(r.y - 0.93));   // the seat of the trousers holds
  float whole = 1.0 - smoothstep(0.0, 0.03, hole - (1.0 - uCut.w));
  return hem * collar * cuff * whole;
}
`;
const CLOTH_SEED = 'uniform float uClothSeed;\n';

const CORPSE_VERT_PARS = /* glsl */`
attribute vec3 _restpos;
varying vec3 vRest;
uniform vec3 uEye;
uniform float uSocketR;
uniform float uSink;
` + CLOTH_SEED + '#define CS_VERTEX\n' + NOISE + CLOTH;
const CORPSE_VERT = /* glsl */`
vRest = _restpos;
{
  float csD = min(distance(_restpos, uEye), distance(_restpos, uEye * vec3(-1.0, 1.0, 1.0)));
  transformed.z -= uSink * smoothstep(uSocketR, uSocketR * 0.4, csD);
  // cloth hangs a little off the body, in folds
  float csC = uCut.z > 0.0 ? csCloth(_restpos) : 0.0;
  if (csC > 0.0) transformed += objectNormal * csC * (0.008 + 0.022 * csNoise(_restpos * vec3(17.0, 5.0, 17.0) + uClothSeed));
}
`;

const CORPSE_FRAG_PARS = CLOTH_SEED + /* glsl */`
varying vec3 vRest;
uniform vec3 uShirtColor, uTrouserColor;
uniform vec3 uTint, uSkinA, uSkinB, uBruise, uVein, uStain, uBlood, uEye, uMouth, uEyeColor;
uniform float uMottle, uVeins, uGrime, uStainAmt, uWet, uBloodAmt, uMouthAmt, uSocket, uSocketR, uHandX, uSeed, uFade, uEyeGlow, uEyeMode, uPupil;
` + NOISE + BUMP + CLOTH;

const CORPSE_BODY = /* glsl */`
{
  if (uFade < 1.0 && csNoise(vRest * 70.0 + uSeed) > uFade * 1.02 - 0.01) discard;
  vec3 clothColor = vec3(0.0);
  float clothHeight = 0.0, clothBlood = 0.0;
  vec3 p = vRest + uSeed * vec3(3.71, 1.93, 2.57);
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float shade = pow(clamp(lum / 0.22, 0.2, 1.25), 1.4);          // the paint's own shading, deepened
  #ifdef USE_ROUGHNESSMAP
    float cavity = texture2D(roughnessMap, vRoughnessMapUv).r;   // occlusion channel: 0 in the creases
  #else
    float cavity = 1.0;
  #endif
  float crease = 1.0 - smoothstep(0.25, 0.95, cavity);
  float cloth = uCut.z > 0.0 ? csCloth(vRest) : 0.0;
  if (cloth > 0.0) {
    // coarse cloth: threads, folds, dirt that climbs from the hem, old blood
    vec3 q = vRest + uClothSeed * vec3(2.3, 0.7, 1.1);
    float fold = csNoise(vRest * vec3(17.0, 5.0, 17.0) + uClothSeed) * 0.6 + csNoise(q * vec3(47.0, 13.0, 47.0)) * 0.4;
    float thread = csNoise(q * vec3(420.0, 90.0, 420.0)) * 0.5 + csNoise(q * vec3(110.0, 420.0, 110.0)) * 0.5;
    float muck = csNoise(q * 5.0 + 11.0) * 0.6 + csNoise(q * 19.0) * 0.4;
    vec3 w = vRest.y > 1.0 + (fold - 0.5) * 0.03 && uShirt > 0.0 ? uShirtColor : uTrouserColor;
    w *= (0.2 + 1.3 * fold * fold + 0.3 * fold) * (0.6 + 0.8 * thread);
    w = mix(w, uStain * 0.9, smoothstep(0.42, 0.72, muck + 0.25 * smoothstep(0.7, 0.1, vRest.y)) * 0.8);
    clothBlood = smoothstep(0.78 - uBloodAmt * 0.3, 0.86 - uBloodAmt * 0.26, csNoise(q * 4.3 + 31.7) * 0.7 + thread * 0.3) * step(0.001, uBloodAmt);
    w = mix(w, uBlood * 0.9, clothBlood * 0.85);
    clothColor = w * mix(0.5, 1.0, smoothstep(0.0, 0.9, cloth));    // a frayed, darker edge
    clothHeight = fold * 0.011 + thread * 0.0005 + cloth * 0.003;
  }
  vec3 c = vec3(0.0);
  float blood = 0.0, mouth = 0.0, socket = 0.0;
  if (cloth < 1.0) {
  float nBig = csFbm(p * 3.1), nMid = csFbm(p * 9.0 + 5.0), nFine = csFbm(p * 43.0);

  vec3 skin = mix(uSkinA, uSkinB, smoothstep(0.32, 0.68, nBig));
  float livor = smoothstep(0.40, 0.74, nMid * 0.72 + nBig * 0.45) * uMottle;
  skin = mix(skin, uBruise, livor * 0.8);
  skin *= 0.5 + 1.0 * nFine;
  // small dark spots where the skin has started to go
  float spots = smoothstep(0.62, 0.78, csNoise(p * 47.0 + 4.0) * 0.7 + nFine * 0.3) * smoothstep(0.42, 0.62, nMid);
  skin = mix(skin, uStain * 1.5, spots * 0.4 * uMottle);

  // veins: soft, broken lengths under the skin, only in patches
  vec3 warp = vec3(nBig, csNoise(p * 4.0 + 7.3), csNoise(p * 4.0 + 13.1)) * 2.4;
  float trunk = smoothstep(0.04, 0.0, abs(csNoise(p * 8.0 + warp) - 0.5));
  float twig = smoothstep(0.05, 0.0, abs(csNoise(p * 21.0 + warp * 2.0) - 0.5)) * 0.6;
  float vein = max(trunk, twig) * smoothstep(0.45, 0.65, csNoise(p * 3.0 + 9.0)) * smoothstep(0.3, 0.7, csNoise(p * 11.0 + 3.0));
  skin = mix(skin, uVein, vein * uVeins * 0.5);

  // grime gathers in the creases and darkens them
  skin = mix(skin, uStain * 1.6, crease * (0.45 + 0.4 * uGrime));
  float dirt = smoothstep(0.5, 0.72, csNoise(p * 6.0 + 51.0) * 0.6 + nFine * 0.4) * uGrime;
  skin = mix(skin, uStain * 2.2, dirt * 0.6);

  // and it ran down the skin in streaks
  float ran = smoothstep(0.52, 0.8, csNoise(p * vec3(41.0, 3.5, 41.0))) * smoothstep(0.35, 0.65, csNoise(p * 4.7 + 23.0));
  skin = mix(skin, uStain * 2.0, ran * (0.25 + 0.5 * uGrime));

  // hands and feet blacken toward the tips
  float hand = smoothstep(uHandX - 0.16, uHandX + 0.10, abs(vRest.x) + (nMid - 0.5) * 0.16);
  float foot = smoothstep(0.22, 0.02, vRest.y + (nMid - 0.5) * 0.14);
  float ends = max(hand, foot) * uStainAmt;
  skin = mix(skin, uStain, ends * 0.92);

  // mouth: a black stain, and what ran out of it down the chin and chest
  vec3 dm = (vRest - uMouth) * vec3(0.62, 1.25, 0.7);
  mouth = smoothstep(0.036, 0.012, length(dm) + (nFine - 0.5) * 0.014) * uMouthAmt;
  float below = uMouth.y - vRest.y;
  float run = csNoise(vec3(vRest.x * 55.0, vRest.y * 7.0, uSeed));
  float spill = smoothstep(0.05 + below * 0.22, 0.0, abs(vRest.x) + (run - 0.5) * 0.05) * smoothstep(0.5, 0.0, below) * step(0.0, below) * smoothstep(-0.06, 0.02, vRest.z) * uMouthAmt;
  spill *= smoothstep(0.25, 0.6, run + 0.35 - below * 0.5);

  // sockets
  float eyeD = min(length((vRest - uEye) * vec3(0.78, 1.0, 1.0)), length((vRest - uEye * vec3(-1.0, 1.0, 1.0)) * vec3(0.78, 1.0, 1.0)));
  socket = smoothstep(uSocketR, uSocketR * 0.42, eyeD + (nFine - 0.5) * 0.008) * uSocket;

  // wet dark blood: patches, plus the mouth spill
  float patchN = (csNoise(p * 5.3 + 31.7) * 0.62 + csNoise(p * 11.9 + 3.1) * 0.38) * 0.75 + nFine * 0.25;
  blood = smoothstep(0.80 - uBloodAmt * 0.3, 0.85 - uBloodAmt * 0.26, patchN) * step(0.001, uBloodAmt);
  blood = max(blood, spill * (0.4 + 0.6 * uBloodAmt));

  c = skin * shade * 0.62;                                       // dark: the flashlight is strong
  c = mix(c, uBlood * (0.4 + 0.9 * nFine), blood * 0.95);
  c = mix(c, uStain * 0.5, mouth);
  c = mix(c, vec3(0.006, 0.004, 0.005), socket * 0.97);
  csWet = clamp(uWet * (0.3 + 0.9 * smoothstep(0.35, 0.7, nMid)) + blood * 0.95 + mouth * 0.8 + socket * 0.5, 0.0, 1.0);
  csHeight = nFine * 0.0011 + csNoise(p * 120.0) * 0.0003 + vein * uVeins * 0.0004 - blood * 0.0003 - spots * 0.0004;
  }
  diffuseColor.rgb = mix(c, clothColor, cloth) * uTint;
  csWet = mix(csWet, 0.35 * clothBlood, cloth);
  csHeight = mix(csHeight, clothHeight, cloth);
  csRough = cloth;
}
`;

const CORPSE_EYE = /* glsl */`
{
  if (uFade < 1.0 && csNoise(vRest * 70.0 + uSeed) > uFade * 1.02 - 0.01) discard;
  vec3 center = uEye * vec3(sign(vRest.x), 1.0, 1.0);
  float front = normalize(vRest - center).z;                    // 1 at the pupil
  vec3 dead = mix(vec3(0.30, 0.30, 0.27), diffuseColor.rgb * 0.5 + 0.16, 0.5) * (0.55 + 0.45 * front);
  vec3 black = vec3(0.004);
  diffuseColor.rgb = (uEyeMode < 0.5 ? black : (uEyeMode < 1.5 ? dead : black)) * uTint;
  csWet = 1.0;
  csGlint = uEyeMode > 1.5 ? smoothstep(uPupil, uPupil + 0.11, front) : 0.0;
}
`;

/**
 * Makes a UBC body read as a corpse. See CORPSE_DEFAULTS for every option.
 * @param {THREE.MeshStandardMaterial} material the 'body' or the 'eyes' material
 */
export function applyCorpseSkin(material, opts = {}) {
  const o = { ...CORPSE_DEFAULTS, ...opts };
  const marks = BODY_MARKS[o.body] || BODY_MARKS.male;
  const isEye = /eye/i.test(material.name);
  const w = { shirt: null, trousers: 0x141312, hem: 0.3, collar: 1.02, sleeve: 0.5, torn: 0.2, ...o.cloth };
  const u = {
    uTint: { value: color(o.tint) }, uSkinA: { value: color(o.skin) }, uSkinB: { value: color(o.skinAlt) },
    uBruise: { value: color(o.bruise) }, uVein: { value: color(o.vein) }, uStain: { value: color(o.stain) }, uBlood: { value: color(o.bloodColor) },
    uEye: { value: new THREE.Vector3(...marks.eye) }, uMouth: { value: new THREE.Vector3(...marks.mouth) },
    uEyeColor: { value: color(o.eyeColor) }, uEyeGlow: { value: o.eyeGlow }, uPupil: { value: o.pupil },
    uEyeMode: { value: o.eyes === 'dead' ? 1 : (o.eyes === 'glint' ? 2 : 0) },
    uMottle: { value: o.mottle }, uVeins: { value: o.veins }, uGrime: { value: o.grime }, uStainAmt: { value: o.stainAmount }, uWet: { value: o.wetness },
    uBloodAmt: { value: o.blood }, uMouthAmt: { value: o.mouth }, uSocket: { value: o.socket }, uSocketR: { value: o.socketRadius },
    uSink: { value: o.sink }, uHandX: { value: marks.handX }, uSeed: { value: o.seed }, uFade: { value: o.fade },
    uClothSeed: { value: o.seed }, uCut: { value: new THREE.Vector4(w.hem, w.collar, o.cloth && !isEye ? w.sleeve : 0, w.torn) },
    uShirt: { value: w.shirt == null ? 0 : 1 }, uShirtColor: { value: color(w.shirt || 0) }, uTrouserColor: { value: color(w.trousers) },
  };
  if (isEye) { material.roughness = 0.06; material.metalness = 0; material.envMapIntensity = 1.0; }
  else { material.color.set(0xffffff); material.envMapIntensity = 0.35; }
  return patch(material, isEye ? 'creature-corpse-eye' : 'creature-corpse-body', u, (shader) => {
    shader.vertexShader = after(shader.vertexShader, '#include <common>', CORPSE_VERT_PARS);
    shader.vertexShader = after(shader.vertexShader, '#include <begin_vertex>', CORPSE_VERT);
    let f = shader.fragmentShader;
    f = after(f, '#include <common>', CORPSE_FRAG_PARS);
    f = after(f, 'void main() {', 'float csWet = 0.0; float csHeight = 0.0; float csGlint = 0.0; float csRough = 0.0;');
    f = after(f, '#include <map_fragment>', isEye ? CORPSE_EYE : CORPSE_BODY);
    f = after(f, '#include <roughnessmap_fragment>', isEye
      ? 'roughnessFactor = 0.06;'
      : 'roughnessFactor = mix(mix(clamp(roughnessFactor, 0.5, 1.0), 0.95, csRough), 0.14, csWet);');
    if (!isEye) f = after(f, '#include <normal_fragment_maps>', 'normal = csBump(-vViewPosition, normal, csHeight, faceDirection);');
    // cloth has no skin's sheen: at the usual 4% it would light up grey
    if (!isEye) f = after(f, '#include <lights_physical_fragment>', 'material.specularColor *= 1.0 - 0.85 * csRough * (1.0 - csWet);');
    if (!isEye) f = f.replace('#include <opaque_fragment>', shoulder(0.3, 0.42) + '#include <opaque_fragment>');
    f = after(f, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += uEyeColor * uEyeGlow * csGlint;');
    shader.fragmentShader = f;
  });
}

// ---------------------------------------------------------------------------
// hunter (cumshas.glb)
// ---------------------------------------------------------------------------

const HUNTER_DEFAULTS = {
  tint: 0xb9aaa6,          // multiplies the finished skin (kept dark: the flashlight is strong)
  wetness: 0.75,           // 0..1 how much of the surface glistens
  blood: 0.6,              // 0..1 how far the raw red is pushed
  folds: 0.85,             // 0..1 how dark the creases go
  foldColor: 0x1c0504,     // what the creases darken toward
  contrast: 1.3,           // deepens the painted texture
  seed: 1,
  fade: 1,
};

const HUNTER_FRAG_PARS = /* glsl */`
varying vec3 vRest;
uniform vec3 uTint, uFoldColor;
uniform float uWet, uBloodAmt, uFolds, uContrast, uSeed, uFade;
` + NOISE + BUMP;

const HUNTER_BODY = /* glsl */`
{
  if (uFade < 1.0 && csNoise(vRest * 70.0 + uSeed) > uFade * 1.02 - 0.01) discard;
  vec3 p = vRest + uSeed * vec3(3.71, 1.93, 2.57);
  vec3 c = diffuseColor.rgb;
  float nMid = csFbm(p * 7.0), nFine = csFbm(p * 38.0);
  #ifdef USE_ROUGHNESSMAP
    float cavity = texture2D(roughnessMap, vRoughnessMapUv).r;   // occlusion channel: 0 in the creases
  #else
    float cavity = 1.0;
  #endif
  float raw = clamp((c.r - max(c.g, c.b)) * 4.0, 0.0, 1.0);      // where the paint is open muscle
  c = pow(c, vec3(uContrast)) * (1.0 + 0.5 * (uContrast - 1.0));
  c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), 0.25);   // the paint is candy red: pull it back
  c = mix(c, c * vec3(1.1, 0.55, 0.5), uBloodAmt * (0.35 + 0.65 * raw));
  c *= 0.74 + 0.5 * nFine;
  float fold = (1.0 - smoothstep(0.2, 0.9, cavity)) * uFolds;
  c = mix(c, uFoldColor, fold * 0.9);
  float clot = smoothstep(0.55, 0.75, nMid) * uBloodAmt;
  c = mix(c, uFoldColor * 1.6, clot * 0.55);
  diffuseColor.rgb = c * uTint;
  csWet = clamp(uWet * (0.35 + 0.65 * raw + 0.5 * smoothstep(0.4, 0.7, nMid)) + fold * 0.3 + clot * 0.5, 0.0, 1.0);
  csHeight = nFine * 0.0012 + csNoise(p * 95.0) * 0.0004;
}
`;

/**
 * Wet, raw skin for the Cumshas model: glistening, darker in the folds.
 * It reads the folds from the occlusion channel of the model's own ORM texture.
 */
export function applyHunterSkin(material, opts = {}) {
  const o = { ...HUNTER_DEFAULTS, ...opts };
  const u = {
    uTint: { value: color(o.tint) }, uFoldColor: { value: color(o.foldColor) },
    uWet: { value: o.wetness }, uBloodAmt: { value: o.blood }, uFolds: { value: o.folds }, uContrast: { value: o.contrast },
    uSeed: { value: o.seed }, uFade: { value: o.fade },
  };
  material.envMapIntensity = 0.6;
  return patch(material, 'creature-hunter', u, (shader) => {
    shader.vertexShader = after(shader.vertexShader, '#include <common>', 'varying vec3 vRest;');
    shader.vertexShader = after(shader.vertexShader, '#include <begin_vertex>', 'vRest = position;');
    let f = shader.fragmentShader;
    f = after(f, '#include <common>', HUNTER_FRAG_PARS);
    f = after(f, 'void main() {', 'float csWet = 0.0; float csHeight = 0.0;');
    f = after(f, '#include <map_fragment>', HUNTER_BODY);
    f = after(f, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(clamp(roughnessFactor, 0.45, 1.0), 0.1, csWet);');
    f = after(f, '#include <normal_fragment_maps>', 'normal = csBump(-vViewPosition, normal, csHeight, faceDirection);');
    f = f.replace('#include <opaque_fragment>', shoulder(0.3, 0.75) + '#include <opaque_fragment>');
    shader.fragmentShader = f;
  });
}

// ---------------------------------------------------------------------------
// ghost (Cumbert)
// ---------------------------------------------------------------------------

const GHOST_DEFAULTS = {
  color: 0xffb060,         // warm amber
  core: 0.1,               // light in the middle of the body
  rim: 1.5,                // light at the edges
  rimPower: 2.2,
  opacity: 1,              // overall strength, fade this in and out
  feetFade: 0.35,          // meters over which the legs fade into the floor
  smooth: false,           // true drops the painted detail and leaves a plain figure of light
  flicker: 0.0,            // set uTime from the game to make it waver
  tear: 0,                 // 1 breaks it into torn scan lines, like a bad signal
};

const GHOST_FRAG_PARS = /* glsl */`
varying vec3 vRest;
uniform vec3 uGhost;
uniform float uCore, uRim, uRimPower, uStrength, uFeet, uTime, uFlicker, uTear;
` + NOISE;

/**
 * A warm, additive, see-through figure. Order independent (no sorting seams),
 * drawn after the room. Do not let it cast shadows.
 */
export function applyGhostSkin(material, opts = {}) {
  const o = { ...GHOST_DEFAULTS, ...opts };
  const u = {
    uGhost: { value: color(o.color) }, uCore: { value: o.core }, uRim: { value: o.rim }, uRimPower: { value: o.rimPower },
    uStrength: { value: o.opacity }, uFeet: { value: o.feetFade }, uTime: { value: 0 }, uFlicker: { value: o.flicker }, uTear: { value: o.tear },
  };
  if (o.smooth) material.map = material.normalMap = null;
  material.transparent = true;
  material.blending = THREE.AdditiveBlending;
  material.depthWrite = false;
  material.side = THREE.FrontSide;
  material.fog = true;
  return patch(material, 'creature-ghost' + (o.smooth ? '-smooth' : ''), u, (shader) => {
    shader.vertexShader = after(shader.vertexShader, '#include <common>', 'varying vec3 vRest;');
    shader.vertexShader = after(shader.vertexShader, '#include <begin_vertex>', 'vRest = position;');
    let f = shader.fragmentShader;
    f = after(f, '#include <common>', GHOST_FRAG_PARS);
    // replace the lit result with light of its own: dim through the middle, bright at the edges
    f = after(f, '#include <opaque_fragment>', /* glsl */`
{
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  float rim = pow(1.0 - facing, uRimPower);
  float waver = 1.0 + uFlicker * (csNoise(vec3(vRest.y * 6.0 - uTime * 1.7, uTime * 0.9, 3.0)) - 0.5);
  float feet = smoothstep(0.0, max(uFeet, 0.001), vRest.y);
  float glow = (uCore * (0.5 + lum * 2.0) + uRim * rim) * waver * feet * uStrength;
  if (uTear > 0.0) {
    float tick = floor(uTime * 18.0), band = floor(gl_FragCoord.y / 5.0);
    glow *= step(0.45, csNoise(vec3(band * 0.37, tick * 3.1, 1.0))) * (0.4 + 1.2 * csHash(vec3(band, floor(gl_FragCoord.x / 9.0), tick)));
  }
  #ifdef USE_FOG
    glow *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
  gl_FragColor = vec4(uGhost * glow, 1.0);
}`);
    f = f.replace('#include <fog_fragment>', '');   // it adds light, so the fog only dims it (above)
    shader.fragmentShader = f;
  });
}
