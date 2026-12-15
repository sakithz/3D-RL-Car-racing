// Estimated severity factors for fixed obstacles. These require calibration.
const severity = { lamp: 1, wall: 1, guardrail: 0.75, tyres: 0.4, trees: 0.85, landing: 0.55 };

// Translational energy lost along the contact normal, in joules.
// Excludes tangential motion, wheel spin and rotation of the chassis.
export function normalEnergyLoss(mass, incoming, outgoing) {
  return 0.5 * mass * Math.max(0, Math.max(0, incoming) ** 2 - outgoing ** 2);
}

export function impactDamage(type, speed) {
  const excess = Math.max(0, speed - (type === 'landing' ? 6 : 2));
  return Math.min(100, excess ** 2 * 0.16 * severity[type]);
}

export function detectImpact(world, car, spawn, velocity) {
  const after = car.body.linvel();
  // CCD may already have cleared the solver contacts after bouncing off a
  // triangle. Require an actual velocity loss along its contact normal.
  if (Math.hypot(velocity.x - after.x, velocity.y - after.y, velocity.z - after.z) < 1) return null;
  let worst = null;
  world.contactPairsWith(car.collider, (other) => {
    const wall = spawn.walls?.get(other.handle);
    const ground = spawn.groundSurfaces.has(other.handle);
    if (!wall && !ground) return;
    world.contactPair(car.collider, other, (manifold, flipped) => {
      const normal = manifold.normal();
      const speed =
        (flipped ? -1 : 1) * (velocity.x * normal.x + velocity.y * normal.y + velocity.z * normal.z);
      const outgoing = (flipped ? -1 : 1) * (after.x * normal.x + after.y * normal.y + after.z * normal.z);
      if (speed - outgoing < 1) return;
      const type = wall ?? 'landing';
      const mass = car.body.mass();
      const energyLostJ = normalEnergyLoss(mass, speed, outgoing);
      // Normalize by mass so equal energy loss per kg scores equally.
      const amount = impactDamage(type, Math.sqrt(2 * energyLostJ / mass));
      if (amount > (worst?.amount ?? 0)) {
        const outward = flipped ? manifold.localNormal2() : manifold.localNormal1();
        const centre = car.collider.translationWrtParent();
        const half = car.collider.halfExtents();
        const count = manifold.numContacts();
        const point = { ...centre };
        for (let i = 0; i < count; i++) {
          const local = flipped ? manifold.localContactPoint2(i) : manifold.localContactPoint1(i);
          for (const axis of ['x', 'y', 'z']) point[axis] += local[axis] / count;
        }
        if (!count) {
          // A CCD bounce may retain the separating plane without individual points.
          for (const axis of ['x', 'y', 'z']) {
            if (Math.abs(outward[axis]) > 0.18) point[axis] += Math.sign(outward[axis]) * half[axis];
          }
        }
        worst = { type, speed, energyLostJ, amount, point, outward, target: other.handle };
      }
    });
  });
  return worst;
}
