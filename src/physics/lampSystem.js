import R from '@dimforge/rapier3d-compat';
import { lampPost } from '../track/roadLamps.js';

export const LAMP_HEALTH = 100;
// Estimated mass of a hollow steel shaft. Only matters once a post breaks free.
const LAMP_DENSITY = 550;
const MAX_LEAN = 0.26;

const yawQuat = (yaw) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

function axisAngleQuat(x, y, z, angle) {
  const s = Math.sin(angle / 2);
  return { x: x * s, y: y * s, z: z * s, w: Math.cos(angle / 2) };
}

function multiply(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

// Glass and a thin steel pole give way much sooner than a barrier wall.
export function lampImpactDamage(speed) {
  return Math.min(LAMP_HEALTH, Math.max(0, Math.abs(speed) - 1) * 35);
}

/**
 * Fixed lamp bodies that can absorb damage, lean, and then break free as
 * dynamic rigid bodies when hit hard enough.
 */
export function addRoadLamps(world, places, walls) {
  const { width, height, depth, centreY } = lampPost.collider;
  const lamps = places.map(([x, y, z, yaw], index) => {
    const baseRotation = yawQuat(yaw);
    const body = world.createRigidBody(
      R.RigidBodyDesc.fixed()
        .setTranslation(x, y, z)
        .setRotation(baseRotation),
    );
    const collider = world.createCollider(
      R.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
        .setTranslation(0, centreY, 0)
        .setDensity(LAMP_DENSITY)
        .setFriction(0.55)
        .setRestitution(0.04),
      body,
    );
    walls.set(collider.handle, 'lamp');
    return {
      index,
      body,
      collider,
      base: { x, y, z, yaw },
      baseRotation,
      health: LAMP_HEALTH,
      broken: false,
    };
  });
  const byHandle = new Map(lamps.map((lamp) => [lamp.collider.handle, lamp]));

  function directionOf(velocity, car, lamp) {
    let dx = velocity?.x ?? 0;
    let dz = velocity?.z ?? 0;
    let length = Math.hypot(dx, dz);
    if (length < 0.1) {
      const centre = car.translation();
      const p = lamp.body.translation();
      dx = p.x - centre.x;
      dz = p.z - centre.z;
      length = Math.hypot(dx, dz);
    }
    return length > 1e-4 ? { x: dx / length, z: dz / length } : { x: 0, z: 1 };
  }

  function breakLamp(lamp, direction, speed) {
    lamp.broken = true;
    lamp.health = 0;
    const body = lamp.body;
    body.setBodyType(R.RigidBodyType.Dynamic, true);
    body.wakeUp();
    const omega = Math.min(2.2, Math.max(0.9, 0.75 + Math.abs(speed) * 0.06));
    // Angular velocity around the horizontal axis perpendicular to travel.
    body.setAngvel({ x: direction.z * omega, y: 0, z: -direction.x * omega }, true);
    // Start as a rotation about the base, then let contact and gravity finish the fall.
    const push = omega * centreY * 0.25;
    body.setLinvel({ x: direction.x * push, y: 0.35, z: direction.z * push }, true);
  }

  function leanLamp(lamp, direction, health) {
    const angle = (1 - health / LAMP_HEALTH) * MAX_LEAN;
    const axis = { x: direction.z, z: -direction.x };
    const lean = axisAngleQuat(axis.x, 0, axis.z, angle);
    lamp.body.setRotation(multiply(lean, lamp.baseRotation), true);
  }

  function hit(impact, car, velocity) {
    const lamp = byHandle.get(impact.target);
    if (!lamp || lamp.broken) return null;
    const amount = lampImpactDamage(impact.speed);
    if (amount <= 0) return null;
    const direction = directionOf(velocity, car, lamp);
    lamp.health = Math.max(0, lamp.health - amount);
    if (lamp.health <= 0) breakLamp(lamp, direction, impact.speed);
    else leanLamp(lamp, direction, lamp.health);
    return { index: lamp.index, amount, broken: lamp.broken, health: lamp.health };
  }

  function pose(index) {
    const lamp = lamps[index];
    const p = lamp.body.translation();
    const q = lamp.body.rotation();
    return {
      x: p.x, y: p.y, z: p.z,
      qx: q.x, qy: q.y, qz: q.z, qw: q.w,
      broken: lamp.broken, health: lamp.health,
    };
  }

  return {
    lamps,
    hit,
    pose,
    /** Off: the posts stay in the world and keep their state, but cars pass through them. */
    setCollidable(on) {
      for (const lamp of lamps) lamp.collider.setEnabled(Boolean(on));
    },
    get collidable() {
      return lamps.length === 0 || lamps[0].collider.isEnabled();
    },
    get brokenCount() {
      return lamps.filter((lamp) => lamp.broken).length;
    },
  };
}
