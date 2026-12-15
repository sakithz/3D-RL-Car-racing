import { BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, Vector3 } from 'three';

const capacity = 1800;
export function createTyreSpray(scene) {
  const geometry = new BufferGeometry();
  const positions = new Float32BufferAttribute(new Float32Array(capacity * 3), 3);
  const appearance = new Float32BufferAttribute(new Float32Array(capacity * 2), 2);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('appearance', appearance);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { scale: { value: 1 } },
    vertexShader: `
      attribute vec2 appearance;
      uniform float scale;
      varying float opacity;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(appearance.x * scale / max(0.1, -eye.z), 1., 110.);
        opacity = appearance.y * smoothstep(.35, 1.5, -eye.z);
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        float radius = length(gl_PointCoord - .5);
        gl_FragColor = vec4(.65, .78, .89, opacity * (1. - smoothstep(.04,.5,radius)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geometry, material);
  points.name = 'tyre-spray';
  points.frustumCulled = false;
  points.renderOrder = 3;
  scene.add(points);
  const particles = Array.from({ length: capacity }, () => ({
    p: new Vector3(), v: new Vector3(), life: 0, age: 0, mist: false,
  }));
  const previous = Array(4).fill(null);
  const carry = new Float32Array(4);
  const normal = new Vector3(), side = new Vector3(), travel = new Vector3(), right = new Vector3();
  let count = 0;

  function clear() {
    count = 0;
    carry.fill(0);
    previous.fill(null);
    geometry.setDrawRange(0, 0);
    points.visible = false;
  }
  clear();

  function update(dt, car, water, pixelScale) {
    if (!water) return clear();
    material.uniforms.scale.value = pixelScale;
    for (let i = count - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.age += dt;
      if (particle.age >= particle.life) {
        particles[i] = particles[--count];
        particles[count] = particle;
        continue;
      }
      particle.v.multiplyScalar(Math.exp(-(particle.mist ? 4 : 1.4) * dt));
      particle.v.y -= (particle.mist ? 0.7 : 9.81) * dt;
      particle.p.addScaledVector(particle.v, dt);
    }
    const velocity = car.body.linvel();
    right.set(1, 0, 0).applyQuaternion(car.body.rotation());
    car.surfaces.forEach((surface, i) => {
      if (!surface || !car.controller.wheelIsInContact(i)) {
        previous[i] = null;
        carry[i] = 0;
        return;
      }
      const contact = car.controller.wheelContactPoint(i);
      normal.copy(car.controller.wheelContactNormal(i)).normalize();
      travel.copy(velocity).projectOnPlane(normal);
      const speed = travel.length();
      const intensity = Math.min(1, Math.max(0, (speed - 1) / 32));
      travel.normalize();
      side.crossVectors(normal, travel);
      if (side.dot(right) < 0) side.negate();
      const wheel = car.spec.wheels[i];
      const out = Math.sign(wheel.centre[0]);
      const last = previous[i] ??= new Vector3().copy(contact);
      if (last.distanceTo(contact) > 12) last.copy(contact);
      const volume = surface === 'asphalt' || surface === 'kerb' ? 1 : 0.38;
      carry[i] += dt * water * intensity * volume * 1000;
      const births = Math.floor(carry[i]);
      carry[i] -= births;
      for (let j = 0; j < births && count < capacity; j++) {
        const particle = particles[count++];
        particle.mist = Math.random() < 0.31;
        particle.age = 0;
        const lift = (0.8 + 3.7 * intensity) * (0.4 + 0.6 * Math.random());
        particle.life = particle.mist ? 0.34 + intensity * 0.28 : lift * 0.16;
        particle.p.lerpVectors(last, contact, (j + Math.random()) / births)
          .addScaledVector(normal, 0.035).addScaledVector(side, (Math.random() - .5) * wheel.width);
        particle.v.copy(travel).multiplyScalar(speed * (0.16 + Math.random() * 0.44))
          .addScaledVector(side, out * (0.7 + 4 * Math.random()) * intensity)
          .addScaledVector(normal, lift);
      }
      last.copy(contact);
    });
    for (let i = 0; i < count; i++) {
      const { p, age, life, mist } = particles[i];
      const t = age / life;
      positions.setXYZ(i, p.x, p.y, p.z);
      appearance.setXY(i, mist ? .28 + 1.6 * t : .032, (1 - t) * (mist ? .105 : .75));
    }
    points.visible = count > 0;
    geometry.setDrawRange(0, count);
    positions.needsUpdate = appearance.needsUpdate = true;
  }
  return { update, clear, points };
}
