// World-space shading keeps the water fixed to sloping road meshes and the test plane.
const waterFunctions = `
varying vec3 waterPosition;
uniform float rainTime;
uniform float rainAmount;
uniform vec3 skyTint;
uniform sampler2D tyreWater;
uniform vec2 waterOrigin;
uniform float waterExtent;

float rainHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float waterNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rainHash(cell), rainHash(cell + vec2(1,0)), f.x),
             mix(rainHash(cell + vec2(0,1)), rainHash(cell + vec2(1,1)), f.x), f.y);
}

// A bright impact followed by an expanding, fading ring. Each cell has its own clock.
float dropRing(vec2 p, float time) {
  vec2 cell = floor(p);
  float seed = rainHash(cell);
  float age = fract(time * (0.85 + seed) + seed * 73.0) * 1.45;
  vec2 centre = .32 + .36 * vec2(rainHash(cell + 18.0), rainHash(cell - 13.0));
  float r = length(fract(p) - centre);
  float width = min(.08, .014 + fwidth(r));
  float rim = 1.0 - smoothstep(.0, width, abs(r - (.13 + .14 * seed) * age));
  float hit = (1.0 - smoothstep(.0, .07, r)) * (1.0 - smoothstep(.0, .16, age));
  return (rim * .65 + hit) * max(0.0, 1.0 - age) * .018 / width;
}
`;

export function roadWater(scene, tracks) {
  const uniforms = {
    tyreWater: { value: tracks.texture }, waterOrigin: { value: tracks.origin },
    waterExtent: { value: tracks.extent },
    rainTime: { value: 0 }, rainAmount: { value: 0 }, skyTint: { value: scene.background },
  };
  const surfaces = new Set();
  scene.traverse(node => {
    const m = node.material;
    if (!m?.isMeshStandardMaterial || surfaces.has(m)) return;
    if (!/^Meshesroad/.test(m.name) && node.name !== 'test-ground') return;
    surfaces.add(m);
    // The track exports mirror-smooth asphalt. Rain lowers this dry baseline below.
    m.roughness = Math.max(m.roughness, 0.85);
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = 'varying vec3 waterPosition;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        'waterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>',
      );
      shader.fragmentShader = waterFunctions + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          float pool = 0.0;
          float cleared = 0.0;
          float crest = 0.0;
          vec2 ground = waterPosition.xz;
          if (rainAmount > 0.0) {
            vec2 uvWater = (ground - waterOrigin) / waterExtent;
            vec2 edge = abs(uvWater - .5);
            vec2 wake = texture2D(tyreWater, uvWater).rg * (1.0 - smoothstep(.43, .5, max(edge.x, edge.y)));
            cleared = wake.r;
            crest = wake.g * (1.0 - cleared);
            float level = waterNoise(ground * .43) * .63 + waterNoise(ground * 1.7) * .27
                        + waterNoise(ground * 6.0) * .1;
            pool = smoothstep(.68 - rainAmount * .24, .82 - rainAmount * .24, level);
            pool = clamp(pool * (1.0 - cleared) + crest * .7, 0.0, 1.0);
            roughnessFactor = mix(roughnessFactor, mix(.38, .13, pool), rainAmount * (1.0 - cleared));
            diffuseColor.rgb *= 1.0 - rainAmount * (.25 + .34 * pool + .32 * cleared);
          }
        `)
        .replace('#include <opaque_fragment>', `
          if (rainAmount > 0.0) {
            vec3 eye = cameraPosition - waterPosition;
            float grazing = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
            float nearRoad = 1.0 - smoothstep(9.0, 32.0, length(eye));
            float rings = dropRing(ground * 2.1, rainTime) + dropRing(ground * 3.1 + 7.0, rainTime * 1.3);
            outgoingLight += skyTint * grazing * (.09 + .54 * pool) * rainAmount * (1.0 - cleared);
            outgoingLight += vec3(.67,.85,1.0) * nearRoad * rings * rainAmount * (.36 + .65 * pool) * (1.0 - cleared);
            outgoingLight += vec3(.56, .75, .86) * rainAmount * crest * (.045 + .12 * pool)
              * (.4 + waterNoise(ground * 11.0 + rainTime * 1.4));
          }
          #include <opaque_fragment>
        `);
    };
    m.needsUpdate = true;
  });
  return (dt, amount) => {
    uniforms.rainTime.value += dt;
    uniforms.rainAmount.value = amount;
  };
}
