// world/atmosphere.js - dust in the flashlight's beam: one cloud of points that
// drifts in world space and wraps round the camera, lit only inside the cone.
// Nothing is moved on the CPU, and a point is a few pixels wide, so the whole
// cloud costs about a tenth of a millisecond a frame.
//
//   const dust = createDust(light)   light: the flashlight's SpotLight, on the camera
//   camera.add(dust.points)          the shader places them; where they hang does not matter
//   dust.update(time, level)         level: how bright the beam is, 0 to 1

import * as THREE from 'three';

const COUNT = 2000;
const REACH = 3.6;                 // meters round the camera that hold dust

export function createDust(light) {
  const uniforms = {
    clock: { value: 0 }, power: { value: 0 }, pixels: { value: 1000 },
    extent: { value: new THREE.Vector3(REACH, 1.8, REACH) },
    origin: { value: new THREE.Vector3() }, aim: { value: new THREE.Vector3() }, rim: { value: 0.8 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */`
      uniform float clock, power, pixels, rim;
      uniform vec3 extent, origin, aim;
      varying float bright;
      void main() {
        float phase = dot( position, vec3( 17.0, 32.0, 71.0 ) ), size = fract( phase );
        // a slow fall with a little swirl, wrapped into the box round the camera
        vec3 drift = vec3( 0.023, - 0.010 - 0.014 * size, 0.009 ) * clock
          + 0.07 * sin( clock * vec3( 0.43, 0.32, 0.51 ) + phase * vec3( 1.0, 1.5, 3.0 ) );
        vec3 delta = mod( position * extent + drift - cameraPosition + extent, 2.0 * extent ) - extent;
        vec3 side = abs( delta / extent );
        vec4 view = viewMatrix * vec4( cameraPosition + delta, 1.0 );
        vec3 ray = cameraPosition + delta - origin;
        float d = length( ray );
        bright = power * smoothstep( rim, mix( rim, 1.0, 0.7 ), dot( ray, aim ) / max( d, 0.001 ) )
          * smoothstep( 0.35, 0.9, - view.z ) * ( 1.0 - smoothstep( 0.75, 1.0, max( side.x, max( side.y, side.z ) ) ) )
          / ( 1.0 + 0.06 * d * d ) * ( 0.25 + 0.75 * size * size ) * ( 0.75 + 0.25 * sin( phase * 9.0 + clock * 1.7 ) );
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp( pixels * ( 0.0030 + 0.0046 * size ) / max( 0.6, - view.z ), 1.6, 9.0 );
        if ( bright < 0.004 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );   // out of the beam: nothing to draw
      }`,
    fragmentShader: /* glsl */`
      varying float bright;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float a = max( 0.0, 1.0 - dot( p, p ) );
        gl_FragColor = vec4( vec3( 1.0, 0.93, 0.8 ) * bright, a );
      }`,
  });

  const spots = new Float32Array(3 * COUNT);
  let seed = 4711;
  for (let i = 0; i < spots.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    spots[i] = seed / 2147483648 - 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(spots, 3));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    uniforms.pixels.value = target ? target.height : renderer.domElement.height;
  };

  function update(time, level) {
    points.visible = level > 0.02;
    uniforms.clock.value = time;
    uniforms.power.value = 0.48 * level;
    light.getWorldPosition(uniforms.origin.value);
    light.target.getWorldPosition(uniforms.aim.value).sub(uniforms.origin.value).normalize();
  }
  uniforms.rim.value = Math.cos(light.angle * 0.86);
  return { points, update };
}
