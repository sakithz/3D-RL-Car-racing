import { AdditiveBlending, Color, CylinderGeometry, Mesh, ShaderMaterial } from 'three';

// Visible headlight beam: a soft, additive light cone that starts at the lamp and widens ahead.
// Lengths and radii are metres in the car's chassis space, with +z pointing forward.
export const BEAM = Object.freeze({
  lengthMetres: 26,
  nearRadiusMetres: 0.14,
  farRadiusMetres: 2.6,
  opacity: 0.42,
  // Fade falls off along the beam; higher values keep the near part brighter.
  falloff: 1.6,
  // Soft edges: how quickly the cone fades toward its rim as seen from the camera.
  rimSoftness: 0.5,
  segments: 28,
});

const VERTEX = /* glsl */ `
  varying float vAlong;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vAlong = clamp(position.z / ${BEAM.lengthMetres.toFixed(3)}, 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 colour;
  uniform float opacity;
  varying float vAlong;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float along = pow(1.0 - vAlong, ${BEAM.falloff.toFixed(3)});
    float rim = pow(abs(dot(normalize(vNormal), normalize(vView))), ${BEAM.rimSoftness.toFixed(3)});
    gl_FragColor = vec4(colour, opacity * along * rim);
  }
`;

/** One beam cone, built once and shared by the car's view. */
export function createHeadlightBeam(colour) {
  // Open-ended cylinder: the narrow end sits at the lamp, the wide end lies ahead.
  const geometry = new CylinderGeometry(
    BEAM.farRadiusMetres,
    BEAM.nearRadiusMetres,
    BEAM.lengthMetres,
    BEAM.segments,
    1,
    true,
  );
  // Stand the cone along +z with the lamp at z = 0 and the far end at z = length.
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, BEAM.lengthMetres / 2);
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { colour: { value: new Color(colour) }, opacity: { value: BEAM.opacity } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'headlight-cone';
  mesh.renderOrder = 2;
  return mesh;
}
