import * as THREE from 'three';

/**
 * Two cheap pieces of atmosphere that need no volume rendering:
 *   SHAFTS  - a cone of additive light along the key light, brightest at its source and fading at its edges (an edge-on cone is
 *             transparent, a face-on one is bright, so it reads as haze lit from within)
 *   HALO    - a camera-facing disc of soft gold, the corona behind the ring
 * Both leave the scene's alpha (inverse depth) untouched, like the motes.
 */
const additive = (m) => {
  m.transparent = true;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
};

export function createShafts() {
  const g = new THREE.CylinderGeometry(0.4, 1, 1, 40, 1, true);
  g.translate(0, -0.5, 0); // apex at the origin, opening along -y
  const uniforms = { uCol: { value: new THREE.Color(0.5, 0.8, 1.0) }, uK: { value: 0 }, uTime: { value: 0 } };
  const mat = additive(
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying float vH; varying float vAng;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          vH = -position.y;
          vAng = atan(position.z, position.x);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform vec3 uCol; uniform float uK; uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying float vH; varying float vAng;
        void main() {
          float face = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          float along = smoothstep(0.0, 0.12, vH) * (1.0 - smoothstep(0.55, 1.0, vH));
          float streak = 0.55 + 0.45 * sin(vAng * 9.0 + uTime * 0.07 + sin(vAng * 3.0 + vH * 4.0) * 1.3) * sin(vAng * 5.0 - uTime * 0.05);
          gl_FragColor = vec4(uCol * face * along * streak * uK * 0.05, 0.0);
        }`,
    })
  );
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  mesh.visible = false;
  const up = new THREE.Vector3(0, -1, 0);
  const d = new THREE.Vector3();
  return {
    mesh,
    /** from the key light's position towards its target, `length` long and `width` wide at the far end */
    set(key, k, col, time, length = 60, width = 18) {
      uniforms.uK.value = k;
      uniforms.uTime.value = time;
      uniforms.uCol.value.setRGB(col[0], col[1], col[2]);
      mesh.visible = k > 0.002;
      if (!mesh.visible) return;
      mesh.position.copy(key.position);
      d.copy(key.target.position).sub(key.position).normalize();
      mesh.quaternion.setFromUnitVectors(up, d);
      mesh.scale.set(width, length, width);
    },
  };
}

export function createHalo() {
  const uniforms = { uCol: { value: new THREE.Color(1, 0.72, 0.3) }, uK: { value: 0 }, uR: { value: 12 } };
  const mat = additive(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uCol; uniform float uK; uniform float uR; varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;          // -1..1 across the plane; the plane is 5 R wide, so R is at 0.4
          float r = length(p) * 2.5;           // in units of R
          float ring = exp(-pow((r - 1.07) / 0.17, 2.0));
          float wide = exp(-pow((r - 1.0) / 0.55, 2.0));
          float core = 1.0 - smoothstep(0.0, 0.85, r);
          float a = ring * 0.5 + wide * 0.03 - core * 0.1;
          gl_FragColor = vec4(uCol * max(a, 0.0) * uK * 0.8, 0.0);
        }`,
    })
  );
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.visible = false;
  return {
    mesh,
    uniforms,
    set(k, R, camera, centre, behind = 4) {
      uniforms.uK.value = k;
      mesh.visible = k > 0.002;
      if (!mesh.visible) return;
      mesh.scale.setScalar(R * 5);
      // behind the ring as seen from the camera
      mesh.position.copy(centre).addScaledVector(camera.position.clone().sub(centre).normalize(), -behind);
      mesh.quaternion.copy(camera.quaternion);
    },
  };
}
