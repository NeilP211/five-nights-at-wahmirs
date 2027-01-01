// postfx.js - the picture: the scene drawn into a 4x MSAA HDR target, bloom on
// the bright sources, then one full screen pass that tone maps, grades and
// puts the result on the canvas.
//
// Order each frame:
//   scene -> 4x MSAA half float target (resolved once)
//   -> bloom mip chain (UnrealBloomPass's own targets and materials)
//   -> final pass: scene + bloom, ACES tone map, sRGB, a light cool grade,
//      brightness, damage red, vignette, dither. Straight to the canvas.
//
// Every target is sized in device pixels in setSize(), in one place, so a
// window or fullscreen resize keeps the bloom at full resolution.
//
// Public interface (consumed by main.js):
//   createPostFX(renderer, scene, camera) -> {
//     render(dt, { camera }),   // camera: draw with another camera (tools)
//     setSize(w, h),            // CSS pixels; the renderer's pixel ratio applies
//     update(dt, params),       // params: { ca, vignette, grain, damage }, all optional 0..1
//     setGrade(k),              // grade strength, 0 is the plain tone mapped image
//     setScale(k),              // share of the canvas resolution the scene is drawn at
//     warm(),                   // compile and draw everything once (after models or creatures are added)
//     stage,                    // stands in for the renderer in rig.prewarm()
//     bloom, final, sceneTarget
//   }
// The grade strength belongs to this file: a `grade` in params is ignored.
//
// Grain note: the noise is interleaved gradient noise computed from
// gl_FragCoord.xy plus a small bounded per-frame seed uniform. Do NOT replace
// it with a hash that multiplies large screen coords (uv*resolution or
// fragCoord) inside a fract/sin chain: that reintroduces visible vertical
// precision banding. Keep ign(gl_FragCoord.xy + seed).

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { image } from './gfx.js';

const GRADE = 0.25;        // how much of the grade is mixed in
const MSAA_SAMPLES = 4;
const BLOOM_MAX = 24;      // times white, the most one pixel gives to the bloom

const FinalShader = {
  uniforms: {
    tScene:     { value: null },
    tBloom:     { value: null },
    exposure:   { value: 1.0 },
    seed:       { value: 0 },     // per-frame grain offset (bounded)
    ca:         { value: 0.0 },   // chromatic aberration strength
    vignette:   { value: 1.0 },   // 0..1+ vignette intensity
    grain:      { value: 0.0 },   // film grain amount (off)
    damage:     { value: 0.0 },   // red damage flash 0..1
    grade:      { value: GRADE }, // color grade mix
    gamma:      { value: 1.0 },   // 1 / brightness
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tScene;
    uniform sampler2D tBloom;
    uniform float exposure;
    uniform float seed;
    uniform float ca;
    uniform float vignette;
    uniform float grain;
    uniform float damage;
    uniform float grade;
    uniform float gamma;

    // interleaved gradient noise: stable in screen space, no precision banding
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    vec3 hdr(vec2 uv) { return texture2D(tScene, uv).rgb + texture2D(tBloom, uv).rgb; }

    // the ACES filmic fit three.js uses for ACESFilmicToneMapping
    vec3 rrtOdt(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 aces(vec3 color) {
      const mat3 inMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= exposure / 0.6;
      return clamp(outMat * rrtOdt(inMat * color), 0.0, 1.0);
    }
    vec3 toSRGB(vec3 c) {
      return mix(pow(c, vec3(0.41666)) * 1.055 - vec3(0.055), c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
    }

    void main() {
      vec2 uv = vUv;

      // a faint pull on damage for a queasy lurch; otherwise undistorted
      vec2 cd = uv - 0.5;
      uv = 0.5 + cd * (1.0 + dot(cd, cd) * damage * 0.05);

      vec2 center = uv - 0.5;
      float r = length(center);

      // chromatic aberration: radial channel split, only when threatened or hurt
      float caAmt = ca * (0.0025 + r * 0.012) + damage * (0.0015 + r * 0.010);
      vec3 col;
      if (caAmt > 0.00005) {
        vec2 dir = center / max(r, 1e-5);
        col = vec3(hdr(uv - dir * caAmt).r, hdr(uv).g, hdr(uv + dir * caAmt).b);
      } else {
        col = hdr(uv);
      }

      col = toSRGB(aces(col));

      // the grade: a little less saturation, shadows pulled toward blue (never
      // green), highlights left warm so lamps and flames keep their colour, and
      // a touch more contrast
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 g = mix(col, vec3(luma), 0.40);
      float shadow = 1.0 - smoothstep(0.0, 0.40, luma);
      g *= mix(vec3(1.0), vec3(0.84, 0.95, 1.14), shadow);
      g *= mix(vec3(1.0), vec3(1.07, 1.0, 0.90), smoothstep(0.45, 1.0, luma));
      g = mix(g, g * g * (3.0 - 2.0 * g), 0.45);
      col = mix(col, max(g, 0.0), grade);

      // the brightness setting: a gamma lift, so the shadows open up without
      // the lamps blowing out
      col = pow(max(col, 0.0), vec3(gamma));

      // film grain: off by default (grain uniform driven to 0)
      if (grain > 0.0001) {
        float n = ign(gl_FragCoord.xy + seed) - 0.5;
        col += n * grain * (0.6 + (1.0 - luma) * 0.95);
      }

      // damage: push toward blood red (heavier at edges) with a brief
      // desaturated darkening so a hit reads as a sick lurch
      if (damage > 0.0) {
        float dLuma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(dLuma), damage * 0.25);
        col *= (1.0 - damage * 0.12);
        col = mix(col, vec3(0.42, 0.02, 0.015), damage * (0.18 + r * 0.55));
      }

      // vignette: the corners fall away; damage deepens them
      float v = smoothstep(1.0, 0.25, r);
      v = mix(1.0, v, clamp(vignette, 0.0, 1.6));
      v *= (1.0 - damage * 0.20 * smoothstep(0.2, 0.9, r));
      col *= v;

      // half a code value of static dither, so the dark gradients do not band
      col += (ign(gl_FragCoord.xy) - 0.5) / 255.0;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera) {
  const size = new THREE.Vector2();
  const px = new THREE.Vector2();
  const css = new THREE.Vector2();
  const clear = new THREE.Color();

  // the scene target: HDR, 4x MSAA, resolved by three when the scene is drawn
  // (a software renderer gets neither MSAA nor bloom: both are pure cost there)
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: image.software ? 0 : MSAA_SAMPLES });
  if (!image.software && renderer.extensions.has('EXT_color_buffer_float')) {
    // 32 bits a sample in place of 64: nothing reads the target's alpha, and
    // four samples a pixel make this the widest thing the GPU writes. (three
    // passes a string format straight to WebGL.)
    sceneTarget.texture.format = 'RGB';
    sceneTarget.texture.internalFormat = 'R11F_G11F_B10F';
  }

  // bloom: high threshold so only emissive sources (which exceed 1 in HDR)
  // glow, not lit surfaces. Only its mip chain is used here; the final pass
  // adds the result, because blending into an MSAA target after its resolve is
  // not defined.
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0.62, 0.5, 1.05);

  bloom.enabled = !image.software;
  // a glint on glazed china can be thousands of times white in one pixel: unclamped, each
  // blooms into a square flash. Lamps, flames and muzzle flashes stay under this.
  const highPass = bloom.materialHighPassFilter, read = 'vec4 texel = texture2D( tDiffuse, vUv );';
  highPass.fragmentShader = highPass.fragmentShader.replace(read, `${read} texel.rgb = min( texel.rgb, vec3( ${BLOOM_MAX.toFixed(1)} ) );`);
  // its blur loops over the kernel in the shader; written out instead, the Metal
  // compiler can optimise it (ANGLE stops it from unrolling a loop)
  for (const blur of bloom.separableBlurMaterials) {
    blur.fragmentShader = blur.fragmentShader.replace(/for\s*\( int i = 1; i < KERNEL_RADIUS; i \+\+ \) {([\s\S]+?)}/, (loop, body) => {
      let out = '';
      for (let i = 1; i < blur.defines.KERNEL_RADIUS; i++) out += `{${body.replace('float(i)', i.toFixed(1)).replace('[i]', `[${i}]`)}}\n`;
      return out;
    });
  }

  const finalMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms),
    vertexShader: FinalShader.vertexShader,
    fragmentShader: FinalShader.fragmentShader,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new FullScreenQuad(finalMat);
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);   // stands in while bloom.enabled is false
  black.needsUpdate = true;
  const u = finalMat.uniforms;

  function setSize(w, h) {
    const pr = renderer.getPixelRatio();
    css.set(w, h);
    px.set(Math.max(1, Math.round(w * pr * image.scale)), Math.max(1, Math.round(h * pr * image.scale)));
    sceneTarget.setSize(px.x, px.y);
    bloom.setSize(px.x, px.y);
  }
  // draw the scene at another share of the canvas resolution (image.scale)
  function setScale(k) { image.scale = k; setSize(css.x, css.y); }
  renderer.getSize(size);
  setSize(size.x, size.y);

  // the bloom mip chain of UnrealBloomPass.render, without its last blend
  function renderBloom(input) {
    const q = bloom.fsQuad;
    bloom.highPassUniforms.tDiffuse.value = input;
    bloom.highPassUniforms.luminosityThreshold.value = bloom.threshold;
    q.material = bloom.materialHighPassFilter;
    renderer.setRenderTarget(bloom.renderTargetBright);
    renderer.clear();
    q.render(renderer);

    let source = bloom.renderTargetBright;
    for (let i = 0; i < bloom.nMips; i++) {
      const blur = bloom.separableBlurMaterials[i];
      q.material = blur;
      blur.uniforms.colorTexture.value = source.texture;
      blur.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      renderer.setRenderTarget(bloom.renderTargetsHorizontal[i]);
      renderer.clear();
      q.render(renderer);
      blur.uniforms.colorTexture.value = bloom.renderTargetsHorizontal[i].texture;
      blur.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      renderer.setRenderTarget(bloom.renderTargetsVertical[i]);
      renderer.clear();
      q.render(renderer);
      source = bloom.renderTargetsVertical[i];
    }

    q.material = bloom.compositeMaterial;
    bloom.compositeMaterial.uniforms.bloomStrength.value = bloom.strength;
    bloom.compositeMaterial.uniforms.bloomRadius.value = bloom.radius;
    bloom.compositeMaterial.uniforms.bloomTintColors.value = bloom.bloomTintColors;
    renderer.setRenderTarget(bloom.renderTargetsHorizontal[0]);
    renderer.clear();
    q.render(renderer);
    return bloom.renderTargetsHorizontal[0].texture;
  }

  function update(dt, params = {}) {
    u.seed.value = (u.seed.value + 17.0) % 1009.0;   // shift grain each frame (bounded)
    if (params.ca != null) u.ca.value = params.ca;
    if (params.vignette != null) u.vignette.value = params.vignette;
    if (params.grain != null) u.grain.value = params.grain;
    if (params.damage != null) u.damage.value = params.damage;
  }

  function setGrade(k) { u.grade.value = k; }

  // Build every shader and upload every texture and mesh the scene can need
  // now, off screen: three.js otherwise does that the first time a thing comes
  // into view, which is a hitch on the first step into each room and the first
  // time the phone comes up. compile() builds the shaders; one frame drawn with
  // nothing culled or hidden (and every shadow map redrawn) covers the rest, down
  // to what the driver only prepares for a thing it has to draw. Runs on
  // the first frame and again when the environment map arrives (it changes
  // every program), except on a software renderer, where building a shader
  // nobody looks at costs seconds; call warm() after adding models or creatures.
  let warmedFor;
  const lit = new Set();
  function warm() {
    warmedFor = scene.environment;
    renderer.setRenderTarget(sceneTarget);
    renderer.compile(scene, camera);
    const culled = [], shadows = [], hidden = [];
    // the phone, the guns, the night outside the windows and rooms out of sight
    // are shown for this one frame, but no light is: the count must not change
    scene.traverseVisible((o) => { if (o.isLight) lit.add(o); });
    scene.traverse((o) => {
      if (o.isLight ? o.visible && !lit.has(o) : !o.visible) { hidden.push(o); o.visible = !o.visible; }
    });
    lit.clear();
    scene.traverse((o) => {
      if (o.userData.warmTexture) renderer.initTexture(o.userData.warmTexture);   // one no material holds yet
      if ((o.isMesh || o.isSprite || o.isPoints || o.isLine) && o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      if (o.isLight && o.castShadow && o.shadow && !o.shadow.autoUpdate && !o.shadow.needsUpdate) { shadows.push(o.shadow); o.shadow.needsUpdate = true; }
    });
    renderer.render(scene, camera);
    for (const o of culled) o.frustumCulled = true;
    for (const o of hidden) o.visible = !o.visible;
    // a shadow map drawn only for the warm up is drawn again when its light asks
    for (const shadow of shadows) shadow.needsUpdate = false;
  }

  // What rig.prewarm(postfx.stage, scene, camera) wants in place of the renderer.
  // A shader is built for the target it draws into, so compiling the creatures
  // against the canvas left theirs to be built when the first one walked in
  // (about 400 ms each). Here they stand in the scene for one warm() instead,
  // once the environment map, which changes every program, has come in.
  const stage = Object.assign(Object.create(renderer), {
    async compileAsync(group) {
      for (let i = 0; i < 100 && !scene.environment; i++) await new Promise((r) => setTimeout(r, 100));
      if (image.software) return;
      // three keeps one shadow material for everything and rebuilds it when a two
      // sided, textured mesh follows a skinned one: have that happen now as well
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: black }));
      group.add(box);
      const shy = [];      // they wait with their shadows off, and a shadow has a shader of its own
      group.traverse((o) => { if (o.isMesh && !o.castShadow) { shy.push(o); o.castShadow = true; } });
      scene.add(group);
      warm();
      scene.remove(group);
      for (const o of shy) o.castShadow = false;
      box.removeFromParent();
      box.geometry.dispose();
    },
  });

  // Things made later (a creature spawned, a model that finished loading, a
  // decal): once a second, any material not seen before has its shader built
  // while the thing is most likely still out of sight.
  const known = new WeakSet();
  let frames = 0;
  function compileNew() {
    let fresh = false;
    scene.traverse((o) => {
      const m = o.material;
      if (!m) return;
      for (const one of Array.isArray(m) ? m : [m]) if (!known.has(one)) { known.add(one); fresh = true; }
    });
    if (fresh) {
      renderer.setRenderTarget(sceneTarget);
      renderer.compile(scene, camera);
    }
  }

  function render(dt, opts = {}) {
    if (!image.software) {
      if (warmedFor !== scene.environment) { compileNew(); warm(); }
      else if (++frames % 60 === 0) compileNew();
    }
    renderer.setRenderTarget(sceneTarget);
    // nothing reads the scene's depth afterwards: drop it instead of resolving it
    renderer.properties.get(sceneTarget).__ignoreDepthValues = true;
    renderer.render(scene, opts.camera || camera);

    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    u.tBloom.value = bloom.enabled ? renderBloom(sceneTarget.texture) : black;
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;

    u.tScene.value = sceneTarget.texture;
    u.exposure.value = renderer.toneMappingExposure * image.eyes;
    u.gamma.value = 1 / Math.min(2, Math.max(0.5, image.brightness));
    renderer.setRenderTarget(null);
    quad.render(renderer);
  }

  return { render, setSize, setScale, update, setGrade, warm, stage, bloom, final: finalMat, sceneTarget, image };
}
