/**
 * Three.js view for the RL debug overlay: centreline and both road edges,
 * projected point marker, car-to-projection line and look-ahead markers.
 */
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from 'three';
import { DEBUG_OVERLAY_CONFIG, buildCarOverlay, buildTrackPolylines } from './overlayGeometry.js';

function makePolyline(points, material, closed = false) {
  const geometry = new BufferGeometry().setFromPoints(points);
  const line = closed ? new LineLoop(geometry, material) : new Line(geometry, material);
  // Debug lines sit on top of the road mesh regardless of depth.
  line.renderOrder = 10;
  return line;
}

function makeMarker(radius, material) {
  const marker = new Mesh(new SphereGeometry(1, 12, 8), material);
  marker.scale.setScalar(radius);
  marker.renderOrder = 11;
  return marker;
}

/**
 * @param {import('three').Scene} scene
 * @param {{ centreline: object, pointAt: Function, halfWidthsAt: Function }} deps
 * @param {typeof DEBUG_OVERLAY_CONFIG} [config]
 */
export function createDebugOverlayView(scene, deps, config = DEBUG_OVERLAY_CONFIG) {
  const group = new Group();
  group.name = 'rl-debug-overlay';
  scene.add(group);

  const lines = buildTrackPolylines(deps, config);
  const lineMaterial = new LineBasicMaterial({ color: config.onAsphaltColour, depthTest: false, transparent: true, opacity: 0.95 });
  const lineObjects = [
    makePolyline(lines.centreline, lineMaterial, true),
    makePolyline(lines.leftEdge, lineMaterial, true),
    makePolyline(lines.rightEdge, lineMaterial, true),
  ];
  for (const line of lineObjects) group.add(line);

  const projectedMaterial = new MeshBasicMaterial({ color: config.projectedMarkerColour, depthTest: false });
  const projectedMarker = makeMarker(config.projectedMarkerRadiusM, projectedMaterial);
  group.add(projectedMarker);

  const lookAheadMaterial = new MeshBasicMaterial({ color: config.lookAheadMarkerColour, depthTest: false });
  const lookAheadMarkers = config.lookAheadDistancesM.map(() => {
    const marker = makeMarker(config.lookAheadMarkerRadiusM, lookAheadMaterial);
    group.add(marker);
    return marker;
  });

  const connectorGeometry = new BufferGeometry();
  connectorGeometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3));
  const connectorMaterial = new LineBasicMaterial({ color: config.carConnectorColour, depthTest: false, transparent: true, opacity: 0.9 });
  const connector = new Line(connectorGeometry, connectorMaterial);
  connector.renderOrder = 10;
  group.add(connector);

  const colour = new Color();
  let visible = true;

  function setPoint(object, point) {
    object.position.set(point.x, point.y, point.z);
  }

  function update(state, progressInfo) {
    const live = buildCarOverlay({ pointAt: deps.pointAt, state, progressInfo }, config);
    colour.setHex(live.colourHex);
    lineMaterial.color.copy(colour);
    setPoint(projectedMarker, live.projectedPoint);
    live.lookAheadMarkers.forEach((marker, index) => {
      if (lookAheadMarkers[index]) setPoint(lookAheadMarkers[index], marker.position);
    });
    const positions = connectorGeometry.attributes.position;
    const [from, to] = live.carToProjected;
    positions.setXYZ(0, from.x, from.y, from.z);
    positions.setXYZ(1, to.x, to.y, to.z);
    positions.needsUpdate = true;
    connectorGeometry.computeBoundingSphere();
  }

  function dispose() {
    scene.remove(group);
    for (const line of [...lineObjects, connector]) line.geometry.dispose();
    for (const line of [...lineObjects, connector]) line.material.dispose();
    for (const marker of [projectedMarker, ...lookAheadMarkers]) marker.geometry.dispose();
    projectedMaterial.dispose();
    lookAheadMaterial.dispose();
  }

  return {
    group,
    config,
    update,
    dispose,
    setVisible(value) {
      visible = Boolean(value);
      group.visible = visible;
    },
    get visible() {
      return visible;
    },
  };
}
