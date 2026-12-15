import { Group, Mesh, MeshBasicMaterial } from 'three';

const GROUP_COLOURS = Object.freeze({
  road: 0x00e5ff,
  'pit-lane': 0xff9f1c,
});
const DEFAULT_COLOUR = 0xffffff;

function colliderGroupName(mesh) {
  const name = mesh.name || '';
  const slash = name.indexOf('/');
  return slash === -1 ? '' : name.slice(0, slash);
}

/**
 * Wireframe overlay of the collision GLB, toggled when checking what the car
 * can actually hit.
 */
export function createColliderDebugView(collisionRoot) {
  const object = new Group();
  object.name = 'collider-debug-view';
  object.visible = false;

  collisionRoot.updateMatrixWorld(true);
  const materials = new Map();
  const materialFor = (group) => {
    if (!materials.has(group)) {
      materials.set(
        group,
        new MeshBasicMaterial({
          color: GROUP_COLOURS[group] ?? DEFAULT_COLOUR,
          wireframe: true,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
          depthWrite: false,
        }),
      );
    }
    return materials.get(group);
  };

  collisionRoot.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const wire = new Mesh(mesh.geometry, materialFor(colliderGroupName(mesh)));
    wire.name = mesh.name;
    mesh.matrixWorld.decompose(wire.position, wire.quaternion, wire.scale);
    wire.renderOrder = 10;
    object.add(wire);
  });

  return {
    object,
    setEnabled(enabled) {
      object.visible = Boolean(enabled);
    },
  };
}
