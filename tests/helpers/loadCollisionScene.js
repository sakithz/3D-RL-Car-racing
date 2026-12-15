import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS } from '../../src/config.js';

/**
 * Loads track-collision.glb as a Three.js scene in Node. The file has no
 * textures or materials, so the loader needs no browser APIs.
 */
export async function loadCollisionScene(path = ASSET_PATHS.processedCollision) {
  const bytes = await readFile(path);
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return gltf.scene;
}
