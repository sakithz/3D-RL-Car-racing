import { Group, Object3D, SpotLight, Vector3 } from 'three';

const COLOURS = Object.freeze({
  headlight: 0xfff6dd,
  headlightGlow: 0xffe9b8,
  brakeOff: 0x920000,
  brakeOffGlow: 0x240000,
  brakeOn: 0xff2a2a,
  brakeGlow: 0xff0505,
  indicatorOff: 0x3a2400,
  indicatorOn: 0xffa51f,
  indicatorGlow: 0xff8a00,
});

const HEADLIGHT_POSITIONS = Object.freeze({
  r34: [
    [0.574, 0.184, 2.03],
    [-0.574, 0.184, 2.03],
  ],
  g63: [
    [0.655, 0.345, 2.102],
    [-0.639, 0.345, 2.101],
  ],
});

// Lamp meshes already modelled into each car, so the lights use the real lens
// shapes instead of boxes or discs sitting on the body.
const LAMP_PARTS = Object.freeze({
  r34: { headlights: 'Object_51', brake: 'Object_36', frontIndicators: 'Object_38' },
  g63: { headlights: 'Object_345', brake: 'Object_335' },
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
    target.position.set(x, -com, z + 18);
    beam.target = target;
    group.add(beam, target);
  });
  root.add(group);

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
  const frontIndicators = [];

  const brake = names.brake ? find(names.brake) : null;
  const headlights = names.headlights ? find(names.headlights) : null;
  const front = names.frontIndicators ? find(names.frontIndicators) : null;

  if (id === 'r34') {
    const stock = brake.material;
    brakeMaterial = lampMaterial(stock);
    setLamp(brakeMaterial, COLOURS.brakeOff, COLOURS.brakeOffGlow, 0.45);
    const [innerLeft, innerRight] = sideMaterials(stock);
    rearLamps.push(innerLeft, innerRight);
    setMaterialGroups(brake, (p) => {
      if (Math.abs(p.x) < 0.55) return p.x < 0 ? 1 : 2;
      return 0;
    }, [brakeMaterial, innerLeft, innerRight]);

    const head = lampMaterial(headlights.material);
    setLamp(head, COLOURS.headlight, COLOURS.headlightGlow, 1.6);
    setMaterialGroups(headlights, (p) => (p.z > 0.5 ? 0 : 1), [head, lampMaterial(headlights.material)]);

    const [leftAmber, rightAmber] = sideMaterials(front.material, null, null, COLOURS.indicatorOff, 0x000000, 0);
    frontIndicators.push(leftAmber, rightAmber);
    setMaterialGroups(front, (p) => (p.x < 0 ? 0 : 1), [leftAmber, rightAmber]);
  } else if (id === 'g63') {
    const [left, right] = sideMaterials(brake.material);
    rearLamps.push(left, right);
    setMaterialGroups(brake, (p) => (p.x < 0 ? 0 : 1), [left, right]);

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
    for (let side = 0; side < frontIndicators.length; side++) {
      const blinking = side === 0 ? leftBlinks : rightBlinks;
      if (blinking) setLamp(frontIndicators[side], COLOURS.indicatorOn, COLOURS.indicatorGlow, 2.8);
      else setLamp(frontIndicators[side], COLOURS.indicatorOff);
    }
  }

  return { group, update };
}
