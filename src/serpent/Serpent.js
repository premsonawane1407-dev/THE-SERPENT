import * as THREE from 'three';
import { buildBodyGeometry } from './BodyGeometry.js';
import { createSkinMaterial, createDepthMaterial, createSpineUniforms } from './SkinMaterial.js';
import { Animator } from './Animation.js';
import { createTongue } from './Tongue.js';

/**
 * The serpent: ONE continuous body, extruded on the GPU from the baked spine.
 * Head, neck and tail (Gate 2), scales (Gate 3) and the lit look (Stage 4) live in SkinMaterial.js; Stage 5 adds the living motion
 * (Animation.js: breathing, ripples, head/neck, eyes, jaw) and the tongue (Tongue.js), all driven by uniforms, so there is still
 * exactly one body mesh and no CPU vertex work.
 */
export class Serpent {
  constructor(spine, opts = {}) {
    this.spine = spine;
    this.uniforms = createSpineUniforms(spine, opts);
    this.geometry = buildBodyGeometry(spine, 96);
    this.material = createSkinMaterial(this.uniforms, opts);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Serpent';
    this.mesh.frustumCulled = false; // vertices are displaced in the shader; the sphere is set manually anyway
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = createDepthMaterial(this.uniforms);
    this.time = 0;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.anim = new Animator(spine, this.uniforms, { reducedMotion: this.reducedMotion, seed: opts.seed });
    this.tongue = createTongue(spine, this.uniforms);
    this.mesh.add(this.tongue.mesh);
  }

  /** a snake whose spine changes every frame: re-seat the head pivot and the tongue on the new frames */
  rebase() {
    this.anim.rebase(this.spine);
    this.tongue.rebase(this.spine);
  }

  /** dt in seconds; clamped so a stalled tab never jumps the animation. */
  update(dt) {
    const d = Math.min(dt, 0.1);
    this.time += d;
    this.uniforms.uTime.value = this.time;
    this.anim.update(d);
    this.tongue.set(this.anim.tongue);
  }

  setDebug(on) {
    this.uniforms.uDebug.value = on ? 1 : 0;
  }
}
