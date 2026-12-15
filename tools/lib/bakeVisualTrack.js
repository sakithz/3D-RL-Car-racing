import { flatten, prune, dedup, textureCompress, transformMesh } from '@gltf-transform/functions';
import sharp from 'sharp';

/** WebP quality for the baked textures (1 to 100). */
const TEXTURE_QUALITY = 80;
const IDENTITY_ROTATION = [0, 0, 0, 1];

/** Multiplies the position part of a column-major 4x4 matrix by a uniform scale. */
function withUniformScale(matrix, scale) {
  const scaled = [...matrix];
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 3; row++) scaled[column * 4 + row] *= scale;
  }
  return scaled;
}

/**
 * Turns the raw model into the visual track: node transforms and the scale
 * are baked into the vertices, so every node ends up with an identity
 * transform, and the textures are recompressed to WebP.
 *
 * Vertices are baked directly, so no code in the app needs to scale or
 * rotate the track.
 */
export async function bakeVisualTrack(document, metresPerSourceUnit) {
  await document.transform(flatten());

  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    transformMesh(mesh, withUniformScale(node.getMatrix(), metresPerSourceUnit));
    node.setTranslation([0, 0, 0]).setRotation(IDENTITY_ROTATION).setScale([1, 1, 1]);
  }

  await document.transform(
    prune(),
    dedup(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: TEXTURE_QUALITY }),
  );
  return document;
}
