import * as THREE from 'three';
import { createLighting } from './Lighting.js';
import { Serpent } from '../serpent/Serpent.js';

export function createScene(spine) {
  const scene = new THREE.Scene();
  scene.background = null; // infinite black void: no floor, walls or environment (the renderer clears to black; alpha 0 = infinitely far for the DoF pass)
  const serpent = new Serpent(spine);
  scene.add(serpent.mesh);
  const lights = createLighting(scene, spine, serpent.uniforms);
  return { scene, serpent, lights };
}
