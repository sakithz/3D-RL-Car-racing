import { Group, Object3D, SpotLight, Vector3 } from 'three';
import { createHeadlightBeam } from './headlightBeam.js';

const COLOURS = Object.freeze({
  headlight: 0xfff6dd,
  // The beam is warmer than the lens so it does not wash the white body out.
  beam: 0xffc977,
  headlightGlow: 0xffe9b8,
  brakeOff: 0x920000,
  brakeOffGlow: 0x240000,
  brakeOn: 0xff2a2a,
  brakeGlow: 0xff0505,
  indicatorOn: 0xffa51f,
  indicatorGlow: 0xff8a00,
});

const HEADLIGHT_POSITIONS = Object.freeze({
  porsche: [
    [0.72, 0.55, 2.05],
    [-0.72, 0.55, 2.05],
  ],
  g63: [
    [0.655, 0.345, 2.102],
    [-0.639, 0.345, 2.101],
  ],
});

// Lamp meshes already modelled into each car, so the lights use the real lens
// shapes instead of boxes or discs sitting on the body.
const LAMP_PARTS = Object.freeze({
  g63: { headlights: 'Object_345', brake: 'Object_335' },
  // The rear glass strip spans the tail: its left and right halves are the brake lamps and indicators.
  porsche: { brake: 'Window_Geo_lodA_RED_GLASS_0' },
});

const BLINK_PERIOD = 0.7;
const TURN_HOLD_SECONDS = 0.45;
const TURN_YAW_RATE = 0.07;
const TURN_STEER = 0.3;
const TURN_SPEED = 0.5;

function lampMaterial(source) {
  const material = source.clone();
  material.transparent = false;
  material.opacity = 1;
  material.depthWrite = true;
  if (material.emissive) material.emissive.setHex(0x000000);
  if (material.emissiveIntensity !== undefined) material.emissiveIntensity = 0;
  return material;
}

function setLamp(material, colour, glow = 0x000000, intensity = 0) {
  material.color.setHex(colour);
  if (!material.emissive) return;
  material.emissive.setHex(glow);
  material.emissiveIntensity = intensity;
}

// Splits a lamp mesh into material groups without moving any vertices, so the
// original reflectors, lens curvature and body fit are preserved.
function setMaterialGroups(mesh, classify, materials) {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const index = geometry.index;
  const triangleCount = (index ? index.count : position.count) / 3;
  const buckets = materials.map(() => []);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const centre = new Vector3();

  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const ia = index ? index.getX(triangle * 3) : triangle * 3;
    const ib = index ? index.getX(triangle * 3 + 1) : triangle * 3 + 1;
    const ic = index ? index.getX(triangle * 3 + 2) : triangle * 3 + 2;
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    centre.copy(a).add(b).add(c).divideScalar(3).applyMatrix4(mesh.matrixWorld);
    const group = classify(centre);
    buckets[group].push(ia, ib, ic);
  }

  const split = geometry.clone();
  split.clearGroups();
  const indices = [];
  for (let group = 0; group < buckets.length; group++) {
    const start = indices.length;
    for (const value of buckets[group]) indices.push(value);
    if (indices.length > start) split.addGroup(start, indices.length - start, group);
  }
  split.setIndex(indices);
  mesh.geometry = split;
  mesh.material = materials;
}

function sideMaterials(source, left, right, off = COLOURS.brakeOff, glow = COLOURS.brakeOffGlow, intensity = 0.45) {
  left ??= lampMaterial(source);
  right ??= lampMaterial(source);
  setLamp(left, off, glow, intensity);
  setLamp(right, off, glow, intensity);
  return [left, right];
}

/**
 * Headlight beams plus switches for the lamp meshes that are already part of
 * the car model. The returned group is parented to the car.
 */
export function createCarLights(id, spec, com, root, model) {
  const group = new Group();
  group.name = 'car-headlight-beams';
  const positions = HEADLIGHT_POSITIONS[id] ?? [[spec.width * 0.3, spec.height * 0.45, spec.length / 2 - 0.15], [-spec.width * 0.3, spec.height * 0.45, spec.length / 2 - 0.15]];
  positions.forEach(([x, y, z], index) => {
    const beam = new SpotLight(0xfff1c1, 45, 40, 0.42, 0.65, 1.3);
    beam.name = `headlight-beam-${index}`;
    beam.position.set(x, y, z);
    const target = new Object3D();
    // Model space: the road is at y = 0, so the beam is aimed at the ground ahead of the nose.
    target.position.set(x, 0, z + 18);
    beam.target = target;
    const cone = createHeadlightBeam(COLOURS.beam);
    cone.position.set(x, y, z);
    group.add(beam, target, cone);
  });
  // Added to the model, not the root: the lamp positions are in model space, which is offset by the centre of mass.
  model.add(group);

  const names = LAMP_PARTS[id];
  if (!model || !names) return { group, update() {} };
  root.updateMatrixWorld(true);

  const find = (name) => {
    const part = model.getObjectByName(name);
    if (!part) throw new Error('Missing lamp mesh ' + name);
    return part;
  };

  let brakeMaterial = null;
  const rearLamps = [];

  const brake = names.brake ? find(names.brake) : null;
  const headlights = names.headlights ? find(names.headlights) : null;
  if (names.sidelights) find(names.sidelights).visible = false;

  if (brake) {
    const [left, right] = sideMaterials(brake.material);
    rearLamps.push(left, right);
    setMaterialGroups(brake, (p) => (p.x < 0 ? 0 : 1), [left, right]);
  }
  if (headlights) {
    const head = lampMaterial(headlights.material);
    setLamp(head, COLOURS.headlight, COLOURS.headlightGlow, 1.6);
    headlights.material = head;
  }

  let braking = false;
  let turning = 0; // -1 left, 0 none, +1 right
  let heldFor = 0;
  let blinkTime = 0;

  function update({ brake: pedal = false, handbrake = false, steer = 0, speed = 0, yawRate = 0 } = {}, dt = 0) {
    braking = Boolean(pedal) || Boolean(handbrake);
    if (brakeMaterial) {
      if (braking) setLamp(brakeMaterial, COLOURS.brakeOn, COLOURS.brakeGlow, 2.4);
      else setLamp(brakeMaterial, COLOURS.brakeOff, COLOURS.brakeOffGlow, 0.45);
    }

    let requested = 0;
    if (Math.abs(speed) > TURN_SPEED) {
      if (Math.abs(yawRate) > TURN_YAW_RATE) requested = yawRate > 0 ? -1 : 1;
      else if (Math.abs(steer) > TURN_STEER) requested = Math.sign(steer);
    }
    if (requested !== 0) {
      if (requested !== turning) blinkTime = 0;
      turning = requested;
      heldFor = 0;
    } else {
      heldFor += dt;
      if (heldFor > TURN_HOLD_SECONDS) turning = 0;
    }

    if (turning === 0) blinkTime = 0;
    else blinkTime += dt;
    const blinkOn = turning !== 0 && blinkTime % BLINK_PERIOD < BLINK_PERIOD / 2;
    const leftBlinks = turning < 0 && blinkOn;
    const rightBlinks = turning > 0 && blinkOn;

    for (let side = 0; side < rearLamps.length; side++) {
      const blinking = side === 0 ? leftBlinks : rightBlinks;
      if (blinking) setLamp(rearLamps[side], COLOURS.indicatorOn, COLOURS.indicatorGlow, 2.8);
      else if (braking) setLamp(rearLamps[side], COLOURS.brakeOn, COLOURS.brakeGlow, 2.4);
      else setLamp(rearLamps[side], COLOURS.brakeOff, COLOURS.brakeOffGlow, 0.45);
    }
  }

  return { group, update };
}
