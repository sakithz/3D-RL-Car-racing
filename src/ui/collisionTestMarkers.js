import { Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';

const MARKER_RADIUS = 0.8;
/** Markers sit this far above the road so they are not hidden inside it. */
const MARKER_LIFT = 1.5;
const PASS_COLOUR = 0x3ddc84;
const FAIL_COLOUR = 0xff1744;

/**
 * One marker per drop point: green where the drop passed, red where it failed.
 * The caller adds the group to the scene.
 */
export function createResultMarkers(drops) {
  const group = new Group();
  group.name = 'collision-test-markers';
  const geometry = new SphereGeometry(MARKER_RADIUS, 12, 8);
  const materials = {
    pass: new MeshBasicMaterial({ color: PASS_COLOUR, depthTest: false }),
    fail: new MeshBasicMaterial({ color: FAIL_COLOUR, depthTest: false }),
  };
  for (const row of drops) {
    const marker = new Mesh(geometry, row.pass ? materials.pass : materials.fail);
    marker.position.set(row.x, row.y + MARKER_LIFT, row.z);
    marker.renderOrder = 20;
    marker.name = `${row.point} ${row.shape}`;
    group.add(marker);
  }
  return group;
}
