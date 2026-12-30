// gfx.js - the renderer, scene, fog, camera, image-based light and the two faint
// fill lights, plus the window resize handler.

import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const FOG_COLOR = 0x070a0c;

// returns { renderer, scene, camera, ambient, hemi, onResize }. Set onResize to
// a (width, height) callback to follow window resizes (main.js sizes the post
// stack with it).
export function createGfx(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.085);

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

  // near-zero ambient so the dark is the default
  const ambient = new THREE.AmbientLight(0x10161a, 0.16);
  scene.add(ambient);
  const hemi = new THREE.HemisphereLight(0x0e151a, 0x05070a, 0.08);
  scene.add(hemi);

  const gfx = { renderer, scene, camera, ambient, hemi, onResize: null };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (gfx.onResize) gfx.onResize(window.innerWidth, window.innerHeight);
  });

  return gfx;
}
