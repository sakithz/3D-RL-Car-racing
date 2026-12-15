import { Box3, Vector3 } from 'three';
import { classifySurface } from './surfaceClassifier.js';
import { SURFACE } from './surfaceTypes.js';

const AXIS_NAMES = ['X', 'Y', 'Z'];

/** Area-weighted average normal of all road triangles, in world space. */
function averageRoadNormal(root) {
  const sum = new Vector3();
  const [a, b, c, u, v] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh || classifySurface(object.material.name) !== SURFACE.ROAD) return;
    const position = object.geometry.attributes.position;
    const index = object.geometry.index;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i)).applyMatrix4(object.matrixWorld);
      b.fromBufferAttribute(position, index.getX(i + 1)).applyMatrix4(object.matrixWorld);
      c.fromBufferAttribute(position, index.getX(i + 2)).applyMatrix4(object.matrixWorld);
      sum.add(u.subVectors(b, a).cross(v.subVectors(c, a)));
    }
  });
  return sum.normalize();
}

/** Logs the loaded track's size and up axis, next to the numbers measured by the tool. */
export function logTrackFacts(root, measurements) {
  const bounds = new Box3().setFromObject(root);
  const size = bounds.getSize(new Vector3());
  const normal = averageRoadNormal(root);
  const components = normal.toArray();
  const dominant = components.reduce((best, value, axis) => (Math.abs(value) > Math.abs(components[best]) ? axis : best), 0);

  console.group('Track facts');
  console.log('Size in source units (x, y, z):', size.toArray().map(Math.round));
  console.log('Average road normal:', components.map((value) => Number(value.toFixed(3))));
  console.log('Up axis:', `${components[dominant] >= 0 ? '+' : '-'}${AXIS_NAMES[dominant]}`);
  console.log('Measured by tools/inspectTrack.js:', measurements);
  console.groupEnd();
}
