import { BufferAttribute } from 'three';

/**
 * Converts every vertex attribute in the scene to plain floats. The compressed car files store
 * vertices as integers, and body damage needs to move vertices outside that integer range.
 */
export function dequantizeScene(scene) {
  const done = new Set();
  scene.traverse((node) => {
    if (!node.isMesh || done.has(node.geometry)) return;
    const { geometry } = node;
    done.add(geometry);
    for (const [name, source] of Object.entries(geometry.attributes)) {
      if (source.array instanceof Float32Array && !source.isInterleavedBufferAttribute) continue;
      const array = new Float32Array(source.count * source.itemSize);
      for (let i = 0; i < source.count; i++) {
        for (let c = 0; c < source.itemSize; c++) array[i * source.itemSize + c] = source.getComponent(i, c);
      }
      geometry.setAttribute(name, new BufferAttribute(array, source.itemSize));
    }
  });
  return scene;
}
