import { DoubleSide, Vector3 } from 'three';

export function prepareScenery(track) {
  track.updateMatrixWorld(true);
  const point = new Vector3();
  let grass;
  track.traverse(mesh => {
    if (/grassxgrass/.test(mesh.material?.name)) grass = mesh.material.map;
  });
  track.traverse(mesh => {
    const material = mesh.material;
    if (!material?.map) return;
    material.map.anisotropy = 8;
    // Tree cards intersect each other. Depth-tested cutouts avoid sorting
    // whole forest strips in front of nearer trees and terrain.
    if (/pine|segwide/.test(material.name)) {
      material.transparent = false;
      material.depthWrite = true;
      material.alphaTest = 0.43;

      material.side = DoubleSide;
    }
    if (!/rdgrass|grassfld|grassxgrass/.test(material.name)) return;
    material.transparent = false;
    material.depthWrite = true;
    // The exported bank UVs stretch a narrow strip over the whole slope.
    // Project in metres so adjacent triangles sample the same grass scale.
    const { position, uv } = mesh.geometry.attributes;
    if (grass) material.map = grass;
    const tile = 10;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      uv.setXY(i, point.x / tile, point.z / tile);
    }
    uv.needsUpdate = true;
  });
}
