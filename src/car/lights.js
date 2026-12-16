import {
  AdditiveBlending, DataTexture, Group, LinearFilter, Object3D, SpotLight, Sprite, SpriteMaterial, Vector3,
} from 'three';

const COLOURS = Object.freeze({
  headlight: 0xfff6dd,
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
    [0.695, 0.695, 1.79],
    [-0.695, 0.695, 1.79],
  ],
  g63: [
    [0.655, 0.985, 2.145],
    [-0.639, 0.985, 2.145],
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

// A compact bright core with a soft optical halo around the projector.
// Both lamps share the same radial texture, including across car swaps.
let haloMap;
function projectorGlow() {
  if (!haloMap) {
    const size = 128;
    const pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const x = (i % size + 0.5) * 2 / size - 1;
      const y = (Math.floor(i / size) + 0.5) * 2 / size - 1;
      const r = Math.hypot(x, y);
      const light = 1.3 * Math.exp(-85 * r * r) + 0.85 * Math.exp(-4.5 * r);
      pixels.set([255, 255, 255, Math.round(255 * Math.min(1, light) * Math.max(0, 1 - r * r))], i * 4);
    }
    haloMap = new DataTexture(pixels, size, size);
    haloMap.minFilter = haloMap.magFilter = LinearFilter;
    haloMap.needsUpdate = true;
  }
  const glow = new Sprite(new SpriteMaterial({
    map: haloMap, color: 0xfff7ec, blending: AdditiveBlending, depthWrite: false, opacity: 0,
  }));
  glow.scale.setScalar(1.22);
  glow.renderOrder = 3;
  return glow;
}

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
  const lamps = [];
  positions.forEach(([x, y, z], index) => {
    const beam = new SpotLight(0xfff7ec, 0, 72, 0.32, 0.85, 0.8);
    beam.name = `headlight-beam-${index}`;
    beam.position.set(x, y, z);
    const target = new Object3D();
    // Slight outward spread leaves the two soft pools overlapping ahead.
    target.position.set(x * 2, 0, z + 24);
    beam.target = target;
    const glow = projectorGlow();
    glow.position.copy(beam.position);
    // Clear the curved glass, keeping depth testing against other objects.
    glow.position.z += 0.065;
    group.add(beam, target, glow);
    lamps.push({ beam, glow });
  });
  // Lens centres are measured in metres above the road, after GLB scaling.
  group.position.y = -com;
  root.add(group);

  const eye = new Vector3();
  const direction = new Vector3();
  let lens;
  function setHeadlights(lit, cameraPosition) {
    group.worldToLocal(eye.copy(cameraPosition));
    if (lens) lens.emissiveIntensity = lit ? 4 : 0.28;
    for (const { beam, glow } of lamps) {
      beam.intensity = lit ? 190 : 0;
      // Looking into the projector gives glare. Fade quickly toward side views.
      direction.subVectors(eye, beam.position).normalize();
      glow.material.opacity = lit ? Math.max(0, direction.z) ** 6 : 0;
      glow.visible = glow.material.opacity > 0.002;
    }
  }

  const names = LAMP_PARTS[id];
  if (!model || !names) return { group, setHeadlights, update() {} };
  root.updateMatrixWorld(true);

  const find = (name) => {
    const part = model.getObjectByName(name);
    if (!part) throw new Error('Missing lamp mesh ' + name);
    return part;
  };

  // The Porsche combines front projectors and rear reflectors in one mesh.
  const optics = model.children.find(part => part.name.startsWith('Light_Geo_lodA_'));
  if (optics) {
    lens = lampMaterial(optics.material);
    setLamp(lens, COLOURS.headlight, COLOURS.headlightGlow, 1.6);
    setMaterialGroups(optics, p => {
      const dx = Math.abs(p.x) - 0.695;
      const dy = p.y + com - 0.695;
      return p.z > 1.66 && dx * dx + dy * dy < 0.043 ** 2 ? 1 : 0;
    }, [optics.material, lens]);
  }
  const rearLamps = [];

  const brake = names.brake ? find(names.brake) : null;
  const headlights = names.headlights ? find(names.headlights) : null;
  if (names.sidelights) find(names.sidelights).visible = false;

  if (brake) {
    const [left, right] = sideMaterials(brake.material);
    rearLamps.push(left, right);
    // Facing +Z, the driver's left is chassis +X.
    setMaterialGroups(brake, (p) => (p.x > 0 ? 0 : 1), [left, right]);
  }
  if (headlights) {
    lens = lampMaterial(headlights.material);
    setLamp(lens, COLOURS.headlight, COLOURS.headlightGlow, 1.6);
    headlights.material = lens;
  }

  let braking = false;
  let turning = 0; // -1 left, 0 none, +1 right
  let heldFor = 0;
  let blinkTime = 0;

  function update({ brake: pedal = false, handbrake = false, steer = 0, speed = 0, yawRate = 0 } = {}, dt = 0) {
    braking = Boolean(pedal) || Boolean(handbrake);
    let requested = 0;
    if (Math.abs(speed) > TURN_SPEED) {
      if (Math.abs(steer) > TURN_STEER) requested = Math.sign(steer);
      else if (Math.abs(yawRate) > TURN_YAW_RATE) requested = yawRate > 0 ? -1 : 1;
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

  return { group, update, setHeadlights };
}
