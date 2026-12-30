// world/lightshader.js - four small edits to the stock three.js light shaders,
// made once by patchLightShaders(), before any material is compiled (the world
// calls it as it builds its lights; a software renderer keeps the stock
// shaders, which are quicker to build). Each is guarded: if a future three.js
// words a chunk differently the edit is skipped and `patched` says so.
//
// 1. Room clip. Point lights cast no shadows, so a lamp would light the floor
//    of the room behind its own wall. A pooled point light is clipped to the
//    rectangle of its room instead, fading out a little way past it (through a
//    doorway, into a wall). The slot number rides in the light's decay
//    (2 + 8 * slot) and the rectangles live in two vec4 arrays every lit
//    material shares. A light with the plain decay 2 is not clipped.
// 2. Lamp-sized sources. A pooled point light is not a point: within arm's
//    reach the inverse square law is eased, so a sconce does not burn a white
//    hole in its own wall.
// 3. A torch-sized beam. A spot whose decay is 2 + s puts out I / (d*d + s)
//    in place of I / (d*d): flat up close (a wall, a held gun or a face at arm's
//    length gets no more than I / s), the inverse square law far away. The
//    flashlight uses it; a spot with the plain decay 2 is unchanged.
// 4. Speed, with no change to a lit pixel. A light that does not reach a pixel
//    (out of range, outside its cone or its room, or an idle pool light at zero)
//    skips its whole BRDF: with a fixed pool most pixels are in reach of two or
//    three lights, not eleven. And spot shadows are filtered with 5 taps, not 17.

import * as THREE from 'three';

export const CLIP_SLOTS = 9;               // one per pooled point light, plus slot 0 for "not clipped"
export const clipA = new Float32Array(4 * CLIP_SLOTS);   // x0, x1, z0, z1
export const clipB = new Float32Array(4 * CLIP_SLOTS);   // 1 / fade width for each side
export const patched = { clip: false, beam: false, skip: false, taps: false };

const SOURCE_SIZE = '0.2';        // square meters added to a pooled light's squared distance

let done = false;
export function patchLightShaders() {
  if (done) return;
  done = true;
  let pars = THREE.ShaderChunk.lights_pars_begin || '';

  const pool = 'uniform PointLight pointLights[ NUM_POINT_LIGHTS ];';
  const falloff = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );';
  if (pars.includes(pool) && pars.includes(falloff)) {
    pars = pars
      .replace(pool, `${pool}
	uniform vec4 roomClipA[ ${CLIP_SLOTS} ];
	uniform vec4 roomClipB[ ${CLIP_SLOTS} ];`)
      .replace(falloff, `float clipSlot = floor( pointLight.decay * 0.125 );
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay - 8.0 * clipSlot );
		if ( clipSlot > 0.5 ) {
			light.color *= lightDistance * lightDistance / ( lightDistance * lightDistance + ${SOURCE_SIZE} );
			vec3 clipAt = cameraPosition + ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz;
			vec4 clipRect = roomClipA[ int( clipSlot ) ];
			vec4 clipIn = vec4( clipAt.x - clipRect.x, clipRect.y - clipAt.x, clipAt.z - clipRect.z, clipRect.w - clipAt.z );
			vec4 clipFade = clamp( clipIn * roomClipB[ int( clipSlot ) ] + 1.0, 0.0, 1.0 );
			light.color *= clipFade.x * clipFade.y * clipFade.z * clipFade.w;
		}`);
    for (const name of ['standard', 'physical', 'phong', 'lambert', 'toon', 'shadow']) {
      const lib = THREE.ShaderLib[name];
      if (!lib) continue;
      lib.uniforms.roomClipA = { value: clipA };
      lib.uniforms.roomClipB = { value: clipB };
    }
    patched.clip = true;
  }

  const beam = 'light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );';
  if (pars.includes(beam)) {
    pars = pars.replace(beam, `light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, 2.0 )
				* lightDistance * lightDistance / ( lightDistance * lightDistance + spotLight.decay - 2.0 );`);
    patched.beam = true;
  }
  THREE.ShaderChunk.lights_pars_begin = pars;

  const begin = THREE.ShaderChunk.lights_fragment_begin || '';
  const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  if (begin.includes(direct)) {
    THREE.ShaderChunk.lights_fragment_begin = begin.split(direct).join(`if ( directLight.visible ) { ${direct} }`);
    patched.skip = true;
  }

  const shadow = THREE.ShaderChunk.shadowmap_pars_fragment || '';
  const from = shadow.indexOf('#if defined( SHADOWMAP_TYPE_PCF )');
  const to = shadow.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  if (from >= 0 && to > from) {
    THREE.ShaderChunk.shadowmap_pars_fragment = `${shadow.slice(0, from)}#if defined( SHADOWMAP_TYPE_PCF )
			vec2 tap = shadowRadius / shadowMapSize;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) * 2.0 +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( - tap.x, - tap.y * 0.4 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( tap.x * 0.4, - tap.y ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( tap.x, tap.y * 0.4 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( - tap.x * 0.4, tap.y ), shadowCoord.z )
			) * ( 1.0 / 6.0 );
		${shadow.slice(to)}`;
    patched.taps = true;
  }
}
