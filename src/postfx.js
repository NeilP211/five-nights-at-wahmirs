// postfx.js - EffectComposer stack. The grade is half the horror.
//
// Stack order:
//   RenderPass -> UnrealBloomPass (bright sources only)
//   -> OutputPass (tonemap + sRGB)
//   -> GradePass (cold sickly color grade + animated film grain + strong
//      vignette w/ dirty-lens smudges + chromatic aberration + subtle barrel
//      distortion + edge desaturation + analog brightness wobble + damage red),
//      renders to screen.
//
// Public interface (consumed by main.js):
//   createPostFX(renderer, scene, camera) -> {
//     composer,
//     render(dt),
//     setSize(w, h),
//     update(dt, params)   // params: { ca, vignette, grain, damage, grade }  all optional 0..1
//   }
//   plus extra refs: bloom (UnrealBloomPass), gradePass (ShaderPass)
//
// Grain note: the film grain is interleaved gradient noise computed from
// gl_FragCoord.xy plus a small bounded per-frame seed uniform. Do NOT replace
// it with a hash that multiplies large screen coords (uv*resolution or
// fragCoord) inside a fract/sin chain: that reintroduces visible vertical
// precision banding. Keep ign(gl_FragCoord.xy + seed).

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse:   { value: null },
    time:       { value: 0 },
    seed:       { value: 0 },     // per-frame grain offset (bounded)
    ca:         { value: 0.0 },   // chromatic aberration strength
    vignette:   { value: 1.0 },   // 0..1+ vignette intensity
    grain:      { value: 0.09 },  // film grain amount
    damage:     { value: 0.0 },   // red damage flash 0..1
    grade:      { value: 1.0 },   // color grade mix
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float seed;
    uniform float ca;
    uniform float vignette;
    uniform float grain;
    uniform float damage;
    uniform float grade;
    uniform vec2 resolution;

    // interleaved gradient noise: stable in screen space, no precision banding.
    // Operates on gl_FragCoord (small magnitude here) so it never trips the
    // large-coordinate fract/sin banding that this used to suffer from.
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    // cheap value noise on LOW-frequency uv (never multiplied by resolution),
    // used only for the slow, soft dirty-lens smudge layer. Coordinates stay
    // in the 0..few range so there is no precision banding.
    float vhash(vec2 p) {
      p = fract(p * vec2(0.3183099, 0.3678794));
      p += dot(p, p + 19.19);
      return fract((p.x + p.y) * p.x);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = vhash(i + vec2(0.0, 0.0));
      float b = vhash(i + vec2(1.0, 0.0));
      float c = vhash(i + vec2(0.0, 1.0));
      float d = vhash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    // soft, static lens-smudge field. Two octaves of low-frequency noise so it
    // reads as greasy patches rather than a clean radial gradient. Returns a
    // 0..1 multiplier that gently darkens, biased toward the edges.
    float dirtyLens(vec2 uv, float r) {
      vec2 q = uv * 3.0;
      float n = vnoise(q) * 0.65 + vnoise(q * 2.3 + 7.0) * 0.35;
      // concentrate smudges away from the optical center
      float edge = smoothstep(0.15, 0.85, r);
      float smudge = mix(1.0, mix(1.0, 0.82, n), edge);
      return smudge;
    }

    void main() {
      vec2 uv = vUv;

      // --- subtle barrel lens distortion (a few percent). Pulls edges inward
      //     so the frame feels like a cheap failing camera without obviously
      //     warping the world.
      vec2 cd = uv - 0.5;
      float r2 = dot(cd, cd);
      float barrel = 1.0 + r2 * (-0.10 + r2 * 0.02);
      // damage tightens the lens slightly for a queasy pull at the edges
      barrel += r2 * damage * 0.06;
      uv = 0.5 + cd * barrel;

      vec2 center = uv - 0.5;
      float r = length(center);
      vec2 dir = center / max(r, 1e-5);

      // --- chromatic aberration: radial channel split, grows with ca + radius.
      //     damage adds extra splitting, heavier toward the edges.
      float caBase = ca * (0.0025 + r * 0.012);
      float caDmg  = damage * (0.0015 + r * 0.010);
      float caAmt  = caBase + caDmg;

      vec3 col;
      col.r = texture2D(tDiffuse, uv - dir * caAmt).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv + dir * caAmt).b;

      // --- cold sickly color grade -----------------------------------------
      float luma = dot(col, vec3(0.299, 0.587, 0.114));

      // tasteful global desaturation, with extra desaturation toward the edges
      // so only the center keeps any life (failing-optics feel).
      float edgeDesat = smoothstep(0.35, 0.95, r) * 0.22;
      vec3 desat = mix(col, vec3(luma), 0.45 + edgeDesat);

      vec3 graded = desat;

      // per-channel gamma: lift+cool, crush red, hold blue (deep blue-black).
      graded = pow(max(graded, 0.0), vec3(1.20, 1.05, 1.10));

      // sickly desaturated-green cast through the mids, cool overall.
      graded *= vec3(0.80, 1.02, 0.95);

      // lifted-but-cold shadows: crush blacks toward a deep blue-black instead
      // of neutral, and bleed a faint diseased green/blue into the low end.
      float shadow = 1.0 - smoothstep(0.0, 0.45, luma);
      graded += vec3(-0.025, 0.010, 0.014) * shadow;   // cold lifted shadow
      graded = mix(graded, vec3(0.012, 0.020, 0.040), shadow * 0.18); // blue-black floor

      // push mids toward sickly green
      float mids = 1.0 - abs(luma - 0.45) * 2.0;
      mids = clamp(mids, 0.0, 1.0);
      graded += vec3(-0.015, 0.022, -0.008) * mids * 0.6;

      // gentle highlight rolloff so bright sources soften rather than clip hard
      vec3 hi = graded / (1.0 + max(graded - 0.78, 0.0) * 0.85);
      graded = mix(graded, hi, smoothstep(0.6, 1.0, luma));

      graded = max(graded, 0.0);
      col = mix(col, graded, grade);

      // --- analog brightness wobble: a slow, tiny unstable-bulb flicker so even
      //     a perfectly still scene breathes. Bounded to ~+/-1.5%, layered from
      //     two slow sines plus a slower drift; never strobes.
      float wobble = sin(time * 1.7) * 0.006
                   + sin(time * 0.41 + 1.3) * 0.006
                   + sin(time * 0.13) * 0.003;
      col *= (1.0 + wobble);

      // --- film grain (animated via bounded per-frame seed, NO precision
      //     banding). Keep ign(gl_FragCoord.xy + seed) exactly.
      float g = ign(gl_FragCoord.xy + seed) - 0.5;
      col += g * grain * (0.6 + (1.0 - luma) * 0.95);

      // --- damage: push toward blood red (heavier at edges) + a brief
      //     desaturated darkening so a hit reads as a sick lurch, not a clean
      //     red tint.
      if (damage > 0.0) {
        float dLuma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(dLuma), damage * 0.25);            // desaturate
        col *= (1.0 - damage * 0.12);                          // darken
        vec3 bloodCol = vec3(0.42, 0.02, 0.015);
        col = mix(col, bloodCol, damage * (0.18 + r * 0.55));  // edge-heavy red
      }

      // --- vignette: corners crush to near black, with a faint procedural
      //     dirty-lens smudge layered in so the falloff is not a clean radial
      //     gradient. damage deepens the corners.
      float v = smoothstep(0.92, 0.18, r);
      v *= dirtyLens(vUv, r);
      v = mix(1.0, v, clamp(vignette, 0.0, 1.6));
      v *= (1.0 - damage * 0.20 * smoothstep(0.2, 0.9, r));
      col *= v;

      // subtle floor so pure black still reads as image, not dead pixels
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const pr = Math.min(renderer.getPixelRatio(), 1.5);

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pr);
  composer.setSize(size.x, size.y);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // bloom: high threshold so only genuinely bright (emissive / lights) sources
  // glow, with modest strength so it stays cinematic and never washes out.
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.6, 0.45, 1.05);
  bloom.threshold = 1.05;   // only emissive sources (which exceed 1 in HDR) bloom, not flashlit surfaces
  bloom.strength = 0.62;
  bloom.radius = 0.5;
  composer.addPass(bloom);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const gradePass = new ShaderPass(GradeShader);
  gradePass.uniforms.resolution.value.set(size.x * pr, size.y * pr);
  composer.addPass(gradePass);

  function setSize(w, h) {
    composer.setSize(w, h);
    bloom.setSize(w, h);
    gradePass.uniforms.resolution.value.set(w * pr, h * pr);
  }

  let t = 0;
  function update(dt, params = {}) {
    t += dt;
    const u = gradePass.uniforms;
    u.time.value = t;
    u.seed.value = (u.seed.value + 17.0) % 1009.0;   // shift grain each frame (bounded)
    if (params.ca != null) u.ca.value = params.ca;
    if (params.vignette != null) u.vignette.value = params.vignette;
    if (params.grain != null) u.grain.value = params.grain;
    if (params.damage != null) u.damage.value = params.damage;
    if (params.grade != null) u.grade.value = params.grade;
  }

  function render(dt) {
    composer.render(dt);
  }

  return { composer, render, setSize, update, bloom, gradePass };
}
