import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Loads a track GLB and returns its scene graph.
 * @param {string} url
 * @returns {Promise<import('three').Object3D>}
 */
export async function loadTrackModel(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
}
