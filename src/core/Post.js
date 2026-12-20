import * as THREE from 'three';

/**
 * Render path: scene -> multisampled half-float target (linear HDR, alpha = inverse depth 1/(1+z)) -> ONE full-screen pass that
 * does the controlled depth of field, ACES tone mapping, sRGB encoding and a hair of dither (so the slow gradients into the
 * black do not band). One scene render, one cheap gather pass: depth of field costs almost nothing here.
 *
 * The skin and tongue materials write 1/(1+viewDepth) into the alpha channel (see SkinMaterial.js / Tongue.js); the void is
 * cleared to alpha 0 which reads as infinitely far.
 */
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uPx;          // size of one pixel in uv
uniform float uFocus;      // world distance that is in focus
uniform float uAperture;   // blur radius in pixels at infinity (0 = off)
uniform float uMaxR;       // clamp of the blur radius, pixels
uniform float uTime;
uniform float uFade;       // 1 = normal, 0 = black (the very start and end of the experience)
uniform vec3 uFogCol;      // the air (or water) of the current act: far things and the void turn this colour
uniform float uFogK;       // density, per D of distance
uniform float uVig;
varying vec2 vUv;

float distOf(float q) { return q > 1e-5 ? 1.0 / q - 1.0 : 1e5; }
float cocOf(float z) { return min(uMaxR, uAperture * abs(1.0 - uFocus / max(z, 1e-3))); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec4 c0 = texture2D(tScene, vUv);
  vec3 col = c0.rgb;
  if (uAperture > 0.02) {
    float z0 = distOf(c0.a);
    float coc0 = cocOf(z0);
    if (coc0 > 0.4) {
      const int N = 36;
      float a0 = ign(gl_FragCoord.xy) * 6.2831853;
      vec3 acc = c0.rgb;
      float ws = 1.0;
      for (int i = 0; i < N; i++) {
        float fi = float(i);
        float r = coc0 * sqrt((fi + 0.5) / float(N));
        float a = a0 + fi * 2.399963;
        vec4 s = texture2D(tScene, vUv + vec2(cos(a), sin(a)) * r * uPx);
        float zs = distOf(s.a);
        float cs = cocOf(zs);
        float ce = zs > z0 ? min(cs, coc0) : cs;          // a sample behind this pixel never smears over it
        float w = clamp(ce - r + 1.0, 0.0, 1.0);
        acc += s.rgb * w;
        ws += w;
      }
      col = acc / ws;
    }
  }
  if (uFogK > 0.0) {
    float f = 1.0 - exp(-uFogK * distOf(c0.a));
    // the void is not a surface: light drawn there (motes, shafts, the corona) stays, and the air colour is laid under it
    col = c0.a > 1e-5 ? mix(col, uFogCol, f) : col + uFogCol;
  }
  vec2 dv = vUv - 0.5;
  col *= 1.0 - uVig * dot(dv, dv) * 2.4;
  gl_FragColor = vec4(col * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (ign(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) / 255.0;
}
`;

export function createPost(renderer) {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const ok = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    samples: renderer.getPixelRatio() > 1.5 ? 2 : 4, // 4x MSAA of a half-float target is heavy at a pixel ratio of 2
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  rt.texture.generateMipmaps = false;

  const uniforms = {
    tScene: { value: rt.texture },
    uPx: { value: new THREE.Vector2(1 / size.x, 1 / size.y) },
    uFocus: { value: 10 },
    uAperture: { value: 0 },
    uMaxR: { value: 18 },
    uTime: { value: 0 },
    uFade: { value: 1 },
    uFogCol: { value: new THREE.Color(0, 0, 0) },
    uFogK: { value: 0 },
    uVig: { value: 0.2 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  renderer.info.autoReset = false;
  const resize = () => {
    renderer.getDrawingBufferSize(size);
    rt.setSize(Math.max(1, size.x), Math.max(1, size.y));
    uniforms.uPx.value.set(1 / size.x, 1 / size.y);
  };
  window.addEventListener('resize', resize);

  let time = 0;
  const post = {
    enabled: ok,
    rt,
    uniforms,
    resize,
    setFade(f) {
      uniforms.uFade.value = f;
    },
    /** the air of the current act */
    setAtmosphere(col, k, vig = 0.2) {
      uniforms.uFogCol.value.setRGB(col[0], col[1], col[2]);
      uniforms.uFogK.value = k;
      uniforms.uVig.value = vig;
    },
    /** depth of field: `focus` = world distance in focus; `aperture` = blur radius in px (at the display's pixel ratio of 1) at infinity */
    setFocus(focus, aperture) {
      uniforms.uFocus.value = focus;
      const px = size.y / 1080; // keep the look the same at any resolution
      uniforms.uAperture.value = aperture * px;
      uniforms.uMaxR.value = Math.max(4, 18 * px);
    },
    render(scene, camera) {
      renderer.info.reset();
      if (!post.enabled) {
        renderer.render(scene, camera);
        return;
      }
      time += 1 / 60;
      uniforms.uTime.value = time;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 1);
      renderer.render(quadScene, quadCam);
    },
  };
  return post;
}

/** GLSL for materials rendering into the target: write inverse depth into alpha (after the standard output chunk). */
export const WRITE_DEPTH_ALPHA = 'gl_FragColor.a = 1.0 / (1.0 + vViewPosition.z);';
