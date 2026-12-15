import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';

// A steering wheel built from primitives, for cars whose model has no separate wheel mesh.
// Sizes are metres. The rim lies in the car's X-Y plane, so it spins about the car's Z axis,
// the same axis the modelled wheels use.
export const WHEEL_SHAPE = Object.freeze({
  rimRadiusMetres: 0.19,
  rimTubeMetres: 0.016,
  rimSegments: 14,
  rimSides: 36,
  spokeCount: 3,
  spokeWidthMetres: 0.035,
  spokeDepthMetres: 0.02,
  hubRadiusMetres: 0.05,
  hubDepthMetres: 0.04,
  colour: 0x161616,
  hubColour: 0x2a2a2a,
  roughness: 0.55,
});

/**
 * Builds the wheel as a group whose origin is the hub. `position` is the hub in the car's
 * root space. The returned group is meant to be spun by its quaternion.
 */
export function createSteeringWheel(position) {
  const shape = WHEEL_SHAPE;
  const wheel = new Group();
  wheel.name = 'steering-wheel';
  const rimMaterial = new MeshStandardMaterial({ color: shape.colour, roughness: shape.roughness });
  const hubMaterial = new MeshStandardMaterial({ color: shape.hubColour, roughness: shape.roughness });

  const rim = new Mesh(
    new TorusGeometry(shape.rimRadiusMetres, shape.rimTubeMetres, shape.rimSegments, shape.rimSides),
    rimMaterial,
  );
  rim.name = 'steering-wheel-rim';
  wheel.add(rim);

  const spokeLength = shape.rimRadiusMetres * 2;
  for (let i = 0; i < shape.spokeCount; i++) {
    const spoke = new Mesh(
      new BoxGeometry(spokeLength, shape.spokeWidthMetres, shape.spokeDepthMetres),
      rimMaterial,
    );
    spoke.rotation.z = (i * Math.PI * 2) / shape.spokeCount;
    spoke.name = 'steering-wheel-spoke';
    wheel.add(spoke);
  }

  // The hub cylinder's axis is the car's Z axis, so it is turned to lie along Z.
  const hub = new Mesh(
    new CylinderGeometry(shape.hubRadiusMetres, shape.hubRadiusMetres, shape.hubDepthMetres, 16),
    hubMaterial,
  );
  hub.rotation.x = Math.PI / 2;
  hub.name = 'steering-wheel-hub';
  wheel.add(hub);

  wheel.position.copy(new Vector3(...position));
  return wheel;
}
