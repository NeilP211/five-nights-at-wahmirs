// postfx.js - EffectComposer stack. The grade is half the horror.
//
// Stack order:
//   RenderPass -> UnrealBloomPass (bright sources only)
//   -> OutputPass (tonemap + sRGB)
//   -> GradePass (cold sickly color grade + animated film grain + strong
//      vignette + chromatic aberration + damage red), renders to screen.
//
// Public interface (consumed by main.js):
//   createPostFX(renderer, scene, camera) -> {
//     composer,
//     render(dt),
//     setSize(w, h),
//     update(dt, params)   // params: { ca, vignette, grain, damage }  all optional 0..1
//   }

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

    // interleaved gradient noise: stable in screen space, no precision banding
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec2 uv = vUv;
      vec2 center = uv - 0.5;
      float r = length(center);

      // chromatic aberration: radial channel split, grows with ca + radius
      float caAmt = ca * (0.0025 + r * 0.012);
      vec2 dir = normalize(center + 1e-5);
      vec3 col;
      col.r = texture2D(tDiffuse, uv - dir * caAmt).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv + dir * caAmt).b;

      // cold sickly color grade
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 desat = mix(col, vec3(luma), 0.45);
      // crush blacks, lift toward diseased green/blue in the mids
      vec3 graded = desat;
      graded = pow(max(graded, 0.0), vec3(1.18, 1.05, 1.12));        // gamma per channel
      graded *= vec3(0.82, 1.02, 0.96);                              // cool/green cast
      graded += vec3(-0.02, 0.012, 0.006) * (1.0 - luma);           // sick tint in shadows
      graded = max(graded, 0.0);
      col = mix(col, graded, grade);

      // film grain (animated via bounded per-frame seed, no precision banding)
      float g = ign(gl_FragCoord.xy + seed) - 0.5;
      col += g * grain * (0.6 + (1.0 - luma) * 0.95);

      // damage: push toward blood red, heavier at edges
      vec3 bloodCol = vec3(0.42, 0.02, 0.015);
      col = mix(col, bloodCol, damage * (0.18 + r * 0.55));

      // vignette: corners crush to near black
      float v = smoothstep(0.92, 0.18, r);
      v = mix(1.0, v, clamp(vignette, 0.0, 1.6));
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

  // bloom: low threshold so only genuinely bright (emissive / lights) sources glow
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.7, 0.5, 0.72);
  bloom.threshold = 0.72;
  bloom.strength = 0.85;
  bloom.radius = 0.55;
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
    u.seed.value = (u.seed.value + 17.0) % 1009.0;   // shift grain each frame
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
