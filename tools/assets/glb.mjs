// tools/assets/glb.mjs - read and rewrite the JSON chunk of a .glb without any
// dependency. Enough for the asset pipeline: count triangles, list nodes, and
// keep the authored pivots of separate parts through meshopt quantization.

import { readFileSync, writeFileSync } from 'node:fs';

const MAGIC = 0x46546c67; // 'glTF'
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== MAGIC) throw new Error('not a glb: ' + path);
  let json = null;
  let bin = null;
  for (let at = 12; at < buf.length;) {
    const len = buf.readUInt32LE(at);
    const type = buf.readUInt32LE(at + 4);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(body.toString('utf8'));
    else if (type === BIN_CHUNK) bin = body;
    at += 8 + len;
  }
  return { json, bin };
}

export function writeGlb(path, json, bin) {
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  if (text.length % 4) text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
  const parts = [Buffer.alloc(12), Buffer.alloc(8), text];
  parts[1].writeUInt32LE(text.length, 0);
  parts[1].writeUInt32LE(JSON_CHUNK, 4);
  if (bin) {
    const head = Buffer.alloc(8);
    const pad = bin.length % 4 ? Buffer.alloc(4 - (bin.length % 4)) : Buffer.alloc(0);
    head.writeUInt32LE(bin.length + pad.length, 0);
    head.writeUInt32LE(BIN_CHUNK, 4);
    parts.push(head, bin, pad);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  parts[0].writeUInt32LE(MAGIC, 0);
  parts[0].writeUInt32LE(2, 4);
  parts[0].writeUInt32LE(total, 8);
  writeFileSync(path, Buffer.concat(parts));
}

// Triangles drawn by the default scene (a mesh used by two nodes counts twice;
// nodes that are not in the scene do not count).
export function countTriangles(json) {
  const perMesh = (json.meshes || []).map((mesh) => mesh.primitives.reduce((n, p) => {
    if (p.mode !== undefined && p.mode !== 4) return n;
    const acc = json.accessors[p.indices !== undefined ? p.indices : p.attributes.POSITION];
    return n + acc.count / 3;
  }, 0));
  const walk = (i) => {
    const node = json.nodes[i];
    return (node.mesh !== undefined ? perMesh[node.mesh] : 0) + (node.children || []).reduce((n, c) => n + walk(c), 0);
  };
  return json.scenes[json.scene || 0].nodes.reduce((n, i) => n + walk(i), 0);
}

// Meshopt quantization folds a scale and offset into every leaf node that
// carries a mesh, which moves that node's origin away from the pivot the artist
// set (a clock hand would swing around a corner of its bounding box). Moving
// each mesh onto an unnamed-in-the-source child ("<name>_geo") first means the
// named node keeps its exact transform and the child takes the quantization.
export function keepPivots(json) {
  const nodes = json.nodes || [];
  const count = nodes.length;
  for (let i = 0; i < count; i++) {
    const node = nodes[i];
    if (node.mesh === undefined) continue;
    nodes.push({ name: (node.name || 'node' + i) + '_geo', mesh: node.mesh });
    delete node.mesh;
    node.children = [...(node.children || []), nodes.length - 1];
  }
  return json;
}

// Poly Haven exports glass as BLEND over a JPEG with no alpha (it loads as an
// opaque dark sheet in front of clock faces and pictures) or with
// KHR_materials_transmission (an extra full-scene pass in three every frame).
// Make every material a plain metal/rough one the game can afford:
//   - drop transmission, clearcoat, specular and ior
//   - glass becomes a thin alpha blend
//   - anything else marked BLEND with no real alpha goes back to opaque, so it
//     writes depth and never sorts wrong
// "colors" (optional) maps a material name to an [r, g, b, a] base color factor
// for the few cases the rules get wrong (tinted bottle glass).
// Returns one note per material changed.
const HEAVY = ['KHR_materials_transmission', 'KHR_materials_clearcoat', 'KHR_materials_specular', 'KHR_materials_ior'];
const GLASS_ALPHA = 0.16;
const BOTTLE_ALPHA = 0.6;

export function fixMaterials(json, colors = {}) {
  const notes = [];
  const hasAlpha = (material) => {
    const ref = material.pbrMetallicRoughness?.baseColorTexture;
    if (!ref) return false;
    const image = json.images[json.textures[ref.index].source];
    return !/jpe?g/i.test(image.mimeType || image.uri || '');
  };
  for (const material of json.materials || []) {
    const pbr = (material.pbrMetallicRoughness ||= {});
    const dropped = HEAVY.filter((name) => material.extensions && name in material.extensions);
    for (const name of dropped) delete material.extensions[name];
    if (material.extensions && !Object.keys(material.extensions).length) delete material.extensions;
    const transmissive = dropped.includes('KHR_materials_transmission');
    const glass = /glass|lens/i.test(material.name || '');
    const factor = pbr.baseColorFactor || [1, 1, 1, 1];
    const before = (material.alphaMode || 'OPAQUE') + ' a=' + factor[3];

    if (colors[material.name]) {
      pbr.baseColorFactor = colors[material.name];
      if (pbr.baseColorFactor[3] < 1) material.alphaMode = 'BLEND';
      else delete material.alphaMode;
    } else if (glass && (material.alphaMode === 'BLEND' || transmissive)) {
      // A blend material that was already see-through keeps its alpha.
      const alpha = material.alphaMode === 'BLEND' ? (factor[3] < 0.9 || hasAlpha(material) ? factor[3] : GLASS_ALPHA) : BOTTLE_ALPHA;
      material.alphaMode = 'BLEND';
      pbr.baseColorFactor = [factor[0], factor[1], factor[2], alpha];
    } else if (material.alphaMode === 'BLEND' && factor[3] >= 0.9 && !hasAlpha(material)) {
      delete material.alphaMode;
    }
    const after = (material.alphaMode || 'OPAQUE') + ' a=' + (pbr.baseColorFactor || [1, 1, 1, 1])[3];
    if (dropped.length || before !== after) {
      notes.push(material.name + ': ' + before + ' -> ' + after + (dropped.length ? ', dropped ' + dropped.join(' ') : ''));
    }
  }
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (!json[key]) continue;
    json[key] = json[key].filter((name) => !HEAVY.includes(name));
    if (!json[key].length) delete json[key];
  }
  return notes;
}

// Remove named nodes (and their children) from the scene, for source files
// that pack variants the game does not want. Run prune afterwards.
export function dropNodes(json, names) {
  const gone = new Set();
  const mark = (i) => { gone.add(i); for (const c of json.nodes[i].children || []) mark(c); };
  json.nodes.forEach((node, i) => { if (names.includes(node.name)) mark(i); });
  const keep = (list) => list.filter((i) => !gone.has(i));
  for (const scene of json.scenes || []) scene.nodes = keep(scene.nodes || []);
  for (const node of json.nodes) if (node.children) node.children = keep(node.children);
  return gone.size;
}
