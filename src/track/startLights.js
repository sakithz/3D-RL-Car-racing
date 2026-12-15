import {
  BoxGeometry,
  CircleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
} from 'three';
import { START_LIGHT_COUNT } from './startSequence.js';

const COLOURS = Object.freeze({
  structure: 0x2a2f36,
  housing: 0x14171b,
  lampOff: 0x1c0505,
  lampOffEmissive: 0x000000,
  red: 0xff1a1a,
  redEmissive: 0xff0a0a,
  green: 0x24ff6a,
  greenEmissive: 0x10ff4a,
  accentLeft: 0x00e5ff,
  accentLeftEmissive: 0x00b8d4,
  accentRight: 0xff2bd6,
  accentRightEmissive: 0xd400b0,
});

const DEFAULTS = Object.freeze({
  halfWidth: 6.4,
  height: 5.6,
  postThickness: 0.35,
  lampSpacing: 1.05,
  lampRadius: 0.24,
  lampGlowIntensity: 22,
  lampGlowDistance: 14,
  accentGlowIntensity: 18,
  accentGlowDistance: 18,
});

function setLamp(lamp, colour, glow, intensity) {
  lamp.material.color.setHex(colour);
  lamp.material.emissive.setHex(glow);
  lamp.material.emissiveIntensity = intensity;
  lamp.light.color.setHex(colour);
  lamp.light.intensity = intensity > 0 ? DEFAULTS.lampGlowIntensity : 0;
}

/**
 * F1-style starting-light gantry over the start line: two posts, a crossbar
 * and five lamp pods, each with a red/green lens on both faces and a point
 * light that tints the road and car when lit. Always-on cyan and magenta neon
 * strips on the posts keep the start line lit in colour between countdowns.
 *
 * @param {import('three').Object3D} scene
 * @param {{ position: [number, number, number], yaw: number, lights?: number }} options
 */
export function createStartLightGantry(scene, { position, yaw, lights = START_LIGHT_COUNT }) {
  const { halfWidth, height, postThickness, lampSpacing, lampRadius } = DEFAULTS;
  const group = new Group();
  group.name = 'start-lights';
  group.position.set(position[0], position[1], position[2]);
  group.rotation.y = yaw;

  const structureMaterial = new MeshStandardMaterial({
    color: COLOURS.structure,
    metalness: 0.6,
    roughness: 0.4,
  });
  const housingMaterial = new MeshStandardMaterial({
    color: COLOURS.housing,
    metalness: 0.3,
    roughness: 0.55,
  });

  const postGeometry = new BoxGeometry(postThickness, height + 1, postThickness);
  for (const side of [-1, 1]) {
    const post = new Mesh(postGeometry, structureMaterial);
    post.position.set(side * halfWidth, (height - 1) / 2, 0);
    group.add(post);
  }

  const bar = new Mesh(new BoxGeometry(halfWidth * 2 + postThickness, 0.45, 0.45), structureMaterial);
  bar.position.set(0, height, 0);
  group.add(bar);

  // Always-on neon accent strips down the inside of each post: cyan on the
  // left, magenta on the right, tinting the start line between countdowns.
  const stripGeometry = new BoxGeometry(0.08, height - 0.8, 0.08);
  const accents = [];
  for (const side of [-1, 1]) {
    const colour = side < 0 ? COLOURS.accentLeft : COLOURS.accentRight;
    const emissive = side < 0 ? COLOURS.accentLeftEmissive : COLOURS.accentRightEmissive;
    const material = new MeshStandardMaterial({
      color: colour,
      emissive,
      emissiveIntensity: 2.2,
      roughness: 0.3,
    });
    const stripX = side * (halfWidth - postThickness / 2 - 0.05);
    for (const face of [-1, 1]) {
      const strip = new Mesh(stripGeometry, material);
      strip.position.set(stripX, (height - 0.8) / 2 + 0.2, face * (postThickness / 2 + 0.04));
      group.add(strip);
    }

    const light = new PointLight(colour, DEFAULTS.accentGlowIntensity, DEFAULTS.accentGlowDistance, 2);
    light.position.set(side * (halfWidth - 0.6), height * 0.5, 0.6);
    group.add(light);
    accents.push({ side, material, light });
  }

  const podGeometry = new BoxGeometry(0.64, 0.64, 0.32);
  const lensGeometry = new CircleGeometry(lampRadius, 24);
  const lampY = height - 0.5;
  const lamps = [];
  const startX = -((lights - 1) * lampSpacing) / 2;

  for (let i = 0; i < lights; i++) {
    const x = startX + i * lampSpacing;
    const pod = new Mesh(podGeometry, housingMaterial);
    pod.position.set(x, lampY, 0);
    group.add(pod);

    const material = new MeshStandardMaterial({
      color: COLOURS.lampOff,
      emissive: COLOURS.lampOffEmissive,
      emissiveIntensity: 0,
      roughness: 0.25,
    });
    const front = new Mesh(lensGeometry, material);
    front.position.set(x, lampY, 0.17);
    const back = new Mesh(lensGeometry, material);
    back.position.set(x, lampY, -0.17);
    back.rotation.y = Math.PI;

    const light = new PointLight(COLOURS.red, 0, DEFAULTS.lampGlowDistance, 2);
    light.position.set(x, lampY, -0.4);
    group.add(front, back, light);

    lamps.push({ material, light });
  }

  scene.add(group);

  /** @param {{ phase: 'red' | 'green' | 'done', lit: number }} state */
  function update({ phase, lit }) {
    for (let i = 0; i < lamps.length; i++) {
      if (phase === 'green') setLamp(lamps[i], COLOURS.green, COLOURS.greenEmissive, 3);
      else if (phase === 'red' && i < lit) setLamp(lamps[i], COLOURS.red, COLOURS.redEmissive, 3);
      else setLamp(lamps[i], COLOURS.lampOff, COLOURS.lampOffEmissive, 0);
    }
  }

  update({ phase: 'done', lit: 0 });

  return { group, lamps, accents, update };
}
