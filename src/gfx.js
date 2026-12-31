// gfx.js - the renderer, scene, fog, camera, image-based light and the cold
// base ambient, plus the window resize handler and the shared picture settings.

import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const FOG_COLOR = 0x06080c;
const FOG_DENSITY = 0.06;

// Picture settings shared by the light rig and the post stack. brightness is
// the pause menu slider (1 is as designed): world.setBrightness(k) writes it.
// scale is how much of the canvas resolution the 3D scene is drawn at (each
// way) before the final pass brings it up to the canvas.
// software is true when WebGL runs on the CPU (no GPU, or the headless
// browser the tests use): shadows are left out and nothing is compiled ahead
// of need there, because every shader costs seconds to build. A GPU that only
// speaks WebGL 1 is treated the same: the light shaders need WebGL 2.
export const image = { brightness: 1, scale: 0.8, software: false, eyes: 1 };   // eyes: how far they have opened to the dark (hide.js)

// returns { renderer, scene, camera, ambient, hemi, onResize }. Set onResize to
// a (width, height) callback to follow window resizes (main.js sizes the post
// stack with it).
export function createGfx(canvas) {
  // no antialias here: the post stack draws the scene into its own 4x MSAA
  // target, so the canvas buffer only ever gets one full screen quad
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  // PCF with a radius: 17 taps a light against 36 for the soft type, and three
  // shadow maps are sampled per pixel (the flashlight and two fixtures)
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = true;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  image.software = !renderer.capabilities.isWebGL2 || /swiftshader|llvmpipe|software/i.test(info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '');
  if (image.software) renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 60);
  scene.add(camera);

  // image-based lighting from a pitch-dark night HDRI: drives PBR reflections and
  // a touch of realistic ambient bounce, without showing as the background (the
  // dark fog stays the backdrop). Materials keep a low envMapIntensity.
  const _pmrem = new THREE.PMREMGenerator(renderer);
  new RGBELoader().load('./textures/env/moonless_golf_1k.hdr', (hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = _pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose(); _pmrem.dispose();
  });

  // The cold base fill: enough to make out the shape of a room with the
  // flashlight off, never enough to light it. The intensities stay at 0.16 and
  // 0.08 because the dev overlay toggles these two back to those values; the
  // level is set by the colours. The light rig adds its own pair on top, which
  // only the lightning drives.
  const ambient = new THREE.AmbientLight(0xa5bceb, 0.16);
  scene.add(ambient);
  const hemi = new THREE.HemisphereLight(0x9fb4e6, 0x2a2622, 0.08);
  scene.add(hemi);

  const gfx = { renderer, scene, camera, ambient, hemi, onResize: null };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (gfx.onResize) gfx.onResize(window.innerWidth, window.innerHeight);
  });

  return gfx;
}
