/** Collects triangles into shared-vertex arrays, merging identical points. */
export function createIndexedMesh() {
  const positions = [];
  const indices = [];
  const indexOfPoint = new Map();

  function indexFor(point) {
    const key = `${point[0]},${point[1]},${point[2]}`;
    let index = indexOfPoint.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      indexOfPoint.set(key, index);
      positions.push(point[0], point[1], point[2]);
    }
    return index;
  }

  return {
    addTriangle(a, b, c) {
      indices.push(indexFor(a), indexFor(b), indexFor(c));
    },
    get triangleCount() {
      return indices.length / 3;
    },
    toArrays() {
      return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
    },
  };
}
