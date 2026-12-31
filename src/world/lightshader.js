// world/lightshader.js - five small edits to the stock three.js light shaders,
// made once by patchLightShaders(), before any material is compiled (the world
// calls it as it builds its lights; a software renderer keeps the stock
// shaders, which are quicker to build). Each is guarded: if a future three.js
// words a chunk differently the edit is skipped and `patched` says so.
//
// 1. Room clip. Point lights cast no shadows, so a lamp would light the floor
//    of the room behind its own wall. A pooled point light is kept to the
//    rectangle of its room instead, and gets out only the way light does: a
//    pixel past the room is lit when the straight line to it from the lamp goes
//    through an open doorway, and then only as far as the walls of the room on
//    the other side. The slot number rides in the light's decay (2 + 8 * slot)
//    and the rectangles and doorways live in `clip`, which every lit material
//    shares. A light with the plain decay 2 is not clipped.
// 2. Lamp-sized sources. A pooled point light is not a point: within arm's
//    reach the inverse square law is eased, so a sconce does not burn a white
//    hole in its own wall.
// 3. The flashlight's beam. A spot whose decay is 2 + s puts out I / (d*d + s)
//    in place of I / (d*d), eased off again within a few meters, the way an eye
//    (or a camera) stops down when a torch lights the wall in front of it. A
//    spot with the plain decay 2 is unchanged.
// 4. A shoulder. What a surface sends back from the flashlight's beam is
//    rolled off instead of clipped: pale tile, paper and porcelain keep their
//    grain in the hot core, and a glossy one shows a highlight, not a white disc.
//    The highlight of moonlight is held under the bloom the same way.
// 5. Speed, with no change to a lit pixel. A light that cannot reach a pixel (out
//    of range, behind the surface, outside its cone or its room, or an idle pool
//    light at zero) skips everything after the range check: with a fixed pool
//    most pixels are in reach of two or three lights, not eleven. And spot
//    shadows are filtered with 5 taps, not 17.

import * as THREE from 'three';

export const CLIP_SLOTS = 9;               // one per pooled point light, plus slot 0 for "not clipped"
export const WAYS = 3;                     // open doorways a light can shine through (the shader counts on 3)
const ROW = 1 + 2 * WAYS;
export const patched = { clip: false, beam: false, skip: false, taps: false };
export const clip = {
  room: new Float32Array(4 * CLIP_SLOTS),   // per slot: the room's x0, x1, z0, z1
  // The doorways are only read for the pixels past the room, so they sit in a
  // small texture: as uniforms, sent with every draw, they cost over a
  // millisecond a frame. One row a slot: the lamp's x, y, z, then for each way
  // out its wall line, centre along it, half width (+ in a wall along x, -
  // along z) and head height, then the room past it as x0, x1, z0, z1 (an empty
  // rectangle for none).
  ways: new THREE.DataTexture(new Float32Array(4 * ROW * CLIP_SLOTS), ROW, CLIP_SLOTS, THREE.RGBAFormat, THREE.FloatType),
};
clip.ways.needsUpdate = true;
clip.ways.clone = () => clip.ways;          // every material shares the one texture (three clones uniform values)

const SOURCE_SIZE = '0.2';        // square meters added to a pooled light's squared distance
const LAMP_R = 0.12;              // half the width of a lamp, which softens the edge of what a doorway lets through
const SOFT_MIN = 0.015, SOFT_MAX = 0.4;

// No loops in here: ANGLE keeps the Metal compiler from unrolling them, and a
// three step loop in every light of every pixel cost 7 ms a frame.
const CLIP_GLSL = `
	uniform vec4 clipRoom[ ${CLIP_SLOTS} ];
	uniform highp sampler2D clipWays;
	bool inRect( const in vec4 r, const in vec2 p ) {
		return all( greaterThanEqual( p, r.xz ) ) && all( lessThanEqual( p, r.yw ) );
	}
	float lightPass( const in int slot, const in vec3 p ) {
		if ( inRect( clipRoom[ slot ], p.xz ) ) return 1.0;
		// rooms do not overlap, so at most one of the doorways leads to where p is
		int at = 2;
		if ( ! inRect( texelFetch( clipWays, ivec2( 2, slot ), 0 ), p.xz ) ) {
			at = inRect( texelFetch( clipWays, ivec2( 4, slot ), 0 ), p.xz ) ? 4 : 6;
			if ( at == 6 && ! inRect( texelFetch( clipWays, ivec2( 6, slot ), 0 ), p.xz ) ) return 0.0;
		}
		vec4 way = texelFetch( clipWays, ivec2( at - 1, slot ), 0 );
		vec3 lamp = texelFetch( clipWays, ivec2( 0, slot ), 0 ).xyz;
		vec2 a = way.z > 0.0 ? lamp.zx : lamp.xz;
		vec2 b = way.z > 0.0 ? p.zx : p.xz;
		float t = clamp( ( a.x - way.x ) / ( a.x - b.x ), 0.001, 1.0 );   // how far along the ray the wall stands
		float soft = clamp( ${LAMP_R} * ( 1.0 - t ) / t, ${SOFT_MIN}, ${SOFT_MAX} );
		vec2 off = vec2( abs( mix( a.y, b.y, t ) - way.y ) - abs( way.z ), mix( lamp.y, p.y, t ) - way.w );
		vec2 fall = 1.0 - smoothstep( vec2( - soft ), vec2( soft ), off );
		return fall.x * fall.y;
	}`;

const POINT_INFO = `vec3 lVector = pointLight.position - geometryPosition;
		float lightDistance2 = dot( lVector, lVector );
		light.color = pointLight.color;
		light.direction = vec3( 0.0, 1.0, 0.0 );
		light.visible = pointLight.color.r + pointLight.color.g + pointLight.color.b > 0.0
			&& ( pointLight.distance <= 0.0 || lightDistance2 < pointLight.distance * pointLight.distance );
		if ( light.visible ) {
			float lightDistance = sqrt( lightDistance2 );
			light.direction = lVector / lightDistance;
			float clipSlot = floor( pointLight.decay * 0.125 );
			light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay - 8.0 * clipSlot );
			if ( clipSlot > 0.5 ) light.color *= lightDistance2 / ( lightDistance2 + ${SOURCE_SIZE} );
		}`;

// The beam near by: at arm's length NEAR_FLOOR of what the law above gives, half
// way back at about NEAR_REACH meters, all of it across a room.
const NEAR_FLOOR = 0.32, NEAR_REACH = 2.7;
// The shoulder: up to KNEE a surface's light is untouched, past it the rest is
// squeezed into SPAN. Diffuse and highlight each have their own.
const KNEE = 0.28, SPAN = 0.32, GLOSS_KNEE = 0.1, GLOSS_SPAN = 0.3;
// The highlight of moonlight, five times as strong in a lightning flash, stays
// under the bloom's threshold: a polished floor shows a reflection of the window
// and not a glowing blob. lights.js marks those spots with the decay MOON_DECAY.
export const MOON_DECAY = 1;
const MOON_KNEE = 0.35, MOON_SPAN = 0.5;
const SHOULDER_GLSL = `
	vec3 beamShoulder( const in vec3 c, const in float knee, const in float span ) {
		float peak = max( c.r, max( c.g, c.b ) ), over = max( peak - knee, 0.0 );
		return c * ( ( peak - over + over * span / ( span + over ) ) / max( peak, 1e-5 ) );
	}`;

let done = false;
export function patchLightShaders() {
  if (done) return;
  done = true;
  const chunk = THREE.ShaderChunk;
  let pars = chunk.lights_pars_begin || '', begin = chunk.lights_fragment_begin || '';

  const pool = 'uniform PointLight pointLights[ NUM_POINT_LIGHTS ];';
  const infoFrom = pars.indexOf('vec3 lVector = pointLight.position - geometryPosition;');
  const infoEnd = 'light.visible = ( light.color != vec3( 0.0 ) );';
  const infoTo = pars.indexOf(infoEnd, infoFrom);
  const askPoint = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  const declare = 'PointLight pointLight;';
  if (pars.includes(pool) && infoFrom > 0 && infoTo > infoFrom && begin.includes(askPoint) && begin.includes(declare)) {
    pars = (pars.slice(0, infoFrom) + POINT_INFO + pars.slice(infoTo + infoEnd.length)).replace(pool, pool + CLIP_GLSL);
    begin = begin
      .replace(declare, `${declare}
	vec3 clipAt = cameraPosition + ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz;`)
      .replace(askPoint, `${askPoint}
		if ( directLight.visible && pointLight.decay > 8.0 ) {
			float pass = lightPass( int( pointLight.decay * 0.125 ), clipAt );
			directLight.color *= pass;
			directLight.visible = pass > 0.0;
		}`);
    for (const name of ['standard', 'physical', 'phong', 'lambert', 'toon', 'shadow']) {
      const lib = THREE.ShaderLib[name];
      if (!lib) continue;
      lib.uniforms.clipRoom = { value: clip.room };
      lib.uniforms.clipWays = { value: clip.ways };
    }
    patched.clip = true;
  }

  const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const facing = `directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0`;

  // the spot loop: everything after the cone and range check goes inside one test
  const beam = 'light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );';
  const askSpot = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  const spotFrom = begin.indexOf(askSpot), spotTo = begin.indexOf(direct, spotFrom);
  if (pars.includes(beam) && spotFrom > 0 && spotTo > spotFrom) {
    pars = pars.replace(beam, `light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, 2.0 );
				if ( spotLight.decay > 2.0 ) {
					float beamD2 = lightDistance * lightDistance;
					light.color *= beamD2 / ( beamD2 + spotLight.decay - 2.0 ) * mix( ${NEAR_FLOOR}, 1.0, beamD2 / ( beamD2 + ${(NEAR_REACH * NEAR_REACH).toFixed(2)} ) );
				}`)
      .replace('uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];', (s) => s + SHOULDER_GLSL);
    begin = begin.slice(0, spotFrom + askSpot.length) + `
		if ( ${facing} ) {` + begin.slice(spotFrom + askSpot.length, spotTo) + `vec3 diffuseSoFar = reflectedLight.directDiffuse, glossSoFar = reflectedLight.directSpecular;
			reflectedLight.directDiffuse = reflectedLight.directSpecular = vec3( 0.0 );
			${direct}
			if ( spotLight.decay > 2.0 ) {
				reflectedLight.directDiffuse = beamShoulder( reflectedLight.directDiffuse, ${KNEE.toFixed(2)}, ${SPAN.toFixed(2)} );
				reflectedLight.directSpecular = beamShoulder( reflectedLight.directSpecular, ${GLOSS_KNEE.toFixed(2)}, ${GLOSS_SPAN.toFixed(2)} );
			} else if ( spotLight.decay < 1.5 ) {
				reflectedLight.directSpecular = beamShoulder( reflectedLight.directSpecular, ${MOON_KNEE.toFixed(2)}, ${MOON_SPAN.toFixed(2)} );
			}
			reflectedLight.directDiffuse += diffuseSoFar;
			reflectedLight.directSpecular += glossSoFar;
		}` + begin.slice(spotTo + direct.length);
    patched.beam = true;
  }

  const pointTo = begin.indexOf(direct);
  if (patched.clip && pointTo > 0 && pointTo < begin.indexOf(askSpot)) {
    begin = begin.slice(0, pointTo) + `if ( ${facing} ) { ${direct} }` + begin.slice(pointTo + direct.length);
    patched.skip = true;
  }
  chunk.lights_pars_begin = pars;
  chunk.lights_fragment_begin = begin;

  const shadow = chunk.shadowmap_pars_fragment || '';
  const from = shadow.indexOf('#if defined( SHADOWMAP_TYPE_PCF )');
  const to = shadow.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
  if (from >= 0 && to > from) {
    chunk.shadowmap_pars_fragment = `${shadow.slice(0, from)}#if defined( SHADOWMAP_TYPE_PCF )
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
