// assets.js - the one loader for models and image textures.
//
//   loadModel(file)               Promise of a template Object3D for assets/models/<file>
//                                 (one fetch and one parse per file, however often asked)
//   cloneModel(template)          a copy to place in the scene (shares geometry and materials)
//   instanceModel(template, matrices)  one InstancedMesh per mesh of the model, for
//                                 repeats (4 or more copies of one model)
//   loadTexture(url, { srgb })    a Texture for an image file. Every Texture made for
//                                 one url shares a single image and a single upload,
//                                 while keeping its own repeat and offset.
//
// Importing this module also hooks three's default LoadingManager into
// loading.js, so loading.progress and loading.ready cover every loader.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loading } from './loading.js';

loading.watch(THREE.DefaultLoadingManager);

const MODEL_DIR = './assets/models/';
const ENV_INTENSITY = 0.3;        // same low image-based light as the rest of the house

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const models = new Map();         // file -> Promise<Object3D>

// Nothing in this house is polished any more: a floor on roughness keeps a
// flashlight a meter away from burning a white hole in varnish and old glass.
function dull(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
    '#include <roughnessmap_fragment>\n\troughnessFactor = max( roughnessFactor, 0.34 );');
}

function prepare(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if ('envMapIntensity' in m) m.envMapIntensity = ENV_INTENSITY;
      if (m.map) m.map.anisotropy = 4;
      if (m.isMeshStandardMaterial) m.onBeforeCompile = dull;
    }
  });
  root.updateMatrixWorld(true);
  return root;
}

export function loadModel(file) {
  let p = models.get(file);
  if (!p) {
    p = gltf.loadAsync(MODEL_DIR + file).then((g) => prepare(g.scene));
    models.set(file, p);
    loading.track(p, file).catch(() => {});
  }
  return p;
}

export function cloneModel(template) {
  return template.clone(true);
}

// matrices: Matrix4[] in the space of the returned group
export function instanceModel(template, matrices) {
  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  template.updateMatrixWorld(true);
  template.traverse((o) => {
    if (!o.isMesh) return;
    const inst = new THREE.InstancedMesh(o.geometry, o.material, matrices.length);
    for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, m.multiplyMatrices(matrices[i], o.matrixWorld));
    inst.instanceMatrix.needsUpdate = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  });
  return group;
}

// ---------------------------------------------------------------- textures
const images = new Map();         // url -> { source, users: [Texture], loaded }
const imageLoader = new THREE.ImageLoader();

export function loadTexture(url, opts = {}) {
  let entry = images.get(url);
  if (!entry) {
    entry = { source: new THREE.Source(null), users: [], loaded: false };
    images.set(url, entry);
    const e = entry;
    imageLoader.load(url, (img) => {
      e.source.data = img;
      e.loaded = true;
      for (const t of e.users) t.needsUpdate = true;
    });
  }
  const t = new THREE.Texture();
  t.source = entry.source;
  if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = opts.anisotropy != null ? opts.anisotropy : 8;
  entry.users.push(t);
  if (entry.loaded) t.needsUpdate = true;
  return t;
}

// how many distinct images are held (for the texture-sharing scenario)
export function textureStats() {
  let textures = 0;
  for (const e of images.values()) textures += e.users.length;
  return { images: images.size, textures };
}
