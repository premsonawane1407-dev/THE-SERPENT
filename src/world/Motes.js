import * as THREE from 'three';

/**
 * MOTES: the particles that make the void feel like a place. A few thousand soft discs live in a box that follows the camera and are
 * wrapped around it, so they hold still in the world while you fly through them (parallax is the strongest sense of travel there is).
 * Each act sets their colour, size, drift and flicker (fireflies, dust, embers, marine snow, gold sparks).
 *
 * They are lit by the key light's cone: a mote inside the pool of light glows, outside it only a trace remains - dust in a beam.
 * Out-of-focus motes are drawn as bigger, dimmer discs (bokeh), using the same focus and aperture as the post pass, so nothing
 * needs to be blurred afterwards and the alpha (inverse depth) channel of the scene is left untouched.
 */
const VERT = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uCam;
uniform float uTime;
uniform vec3 uBox;
uniform vec3 uWind;
uniform vec4 uStyle;      // size (px at 1 D), flicker, turbulence, density 0..1
uniform float uFocus;
uniform float uAperture;  // px at infinity
uniform float uPxScale;
uniform vec3 uKeyPos;
uniform vec3 uKeyDir;
uniform float uKeyCos;
varying float vA;
void main() {
  vec3 q = aSeed.xyz;
  vec3 p = (q * 2.0 - 1.0) * uBox;
  float ph = aSeed.w * 6.2831;
  p += uWind * uTime;
  p += uStyle.z * vec3(sin(uTime * 0.31 + ph), sin(uTime * 0.23 + ph * 1.7), cos(uTime * 0.27 + ph * 0.6)) * (0.6 + aSeed.x);
  vec3 rel = mod(p - uCam + uBox, 2.0 * uBox) - uBox;
  vec3 world = uCam + rel;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float z = max(-mv.z, 0.05);
  gl_Position = projectionMatrix * mv;
  float base = uStyle.x * (0.55 + aSeed.y) * uPxScale / z;
  float coc = uAperture * abs(1.0 - uFocus / z);
  float size = clamp(max(base, coc * 1.4), 1.0, 90.0);
  gl_PointSize = size;
  // brightness: lit by the key cone, a faint ambient, fading at the box edge and close to the lens, sparse by density
  vec3 toP = world - uKeyPos;
  float cone = smoothstep(uKeyCos, mix(uKeyCos, 1.0, 0.35), dot(normalize(toP), uKeyDir));
  float lit = 0.10 + 0.90 * cone;
  vec3 e = abs(rel) / uBox;
  float edge = 1.0 - smoothstep(0.78, 1.0, max(e.x, max(e.y, e.z)));
  float near = smoothstep(0.35, 1.6, z);
  float flick = mix(1.0, pow(0.5 + 0.5 * sin(uTime * (0.8 + aSeed.z * 1.6) + ph), 3.0), uStyle.y);
  float on = step(aSeed.z * 0.9 + 0.05, uStyle.w);
  float energy = clamp(base / size, 0.0, 1.0);          // a bokeh disc is the same light spread over a bigger area
  vA = lit * edge * near * flick * on * energy * energy * (0.4 + aSeed.y);
}
`;
const FRAG = /* glsl */ `
uniform vec3 uCol;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = (1.0 - smoothstep(0.55, 1.0, d));
  gl_FragColor = vec4(uCol * a * vA, 0.0);
}
`;

export function createMotes(count = 3200) {
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const uniforms = {
    uCam: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uBox: { value: new THREE.Vector3(34, 20, 34) },
    uWind: { value: new THREE.Vector3(0.1, 0.05, 0) },
    uStyle: { value: new THREE.Vector4(3, 0.5, 0.6, 1) },
    uFocus: { value: 10 },
    uAperture: { value: 0 },
    uPxScale: { value: 1 },
    uKeyPos: { value: new THREE.Vector3(0, 20, 0) },
    uKeyDir: { value: new THREE.Vector3(0, -1, 0) },
    uKeyCos: { value: Math.cos(0.4) },
    uCol: { value: new THREE.Color(1, 0.9, 0.6) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor, // leave the inverse depth in alpha alone
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 10;
  pts.name = 'Motes';
  return {
    points: pts,
    uniforms,
    /** per frame: follow the camera; `focus` and `aperture` are the post pass's (aperture in px at 1080 high) */
    update(time, camera, key, focus, aperture, heightPx) {
      uniforms.uTime.value = time;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uPxScale.value = heightPx / 1080 / Math.tan((camera.fov * Math.PI) / 360) * 0.9;
      uniforms.uFocus.value = focus;
      uniforms.uAperture.value = aperture * (heightPx / 1080);
      if (key) {
        uniforms.uKeyPos.value.copy(key.position);
        const d = uniforms.uKeyDir.value.copy(key.target.position).sub(key.position).normalize();
        uniforms.uKeyCos.value = Math.cos(key.angle * 1.15);
        void d;
      }
    },
  };
}
