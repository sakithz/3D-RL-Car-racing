import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { writeFile } from 'node:fs/promises';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// Calibration targets in metres. Mesh groups are front left/right, rear left/right.
const models = {
  // Porsche wheel groups are the named corners written by tools/preparePorsche.js.
  porsche: { wheelbase: 2.452, groups: [['Wheel_FL'], ['Wheel_FR'], ['Wheel_RL'], ['Wheel_RR']] },
  g63: {
    wheelbase: 2.89,
    groups: [
      [521, 513, 515, 517, 519],
      [543, 549, 551],
      [523, 529, 531],
      [533, 539, 541],
    ],
  },
};
const measurements = {};
for (const [id, { wheelbase, groups }] of Object.entries(models)) {
  const root = (await io.read('assets/cars/' + id + '.glb')).getRoot();
  const nodes = root.listNodes();
  const indexOf = (group) => group.map((g) => (typeof g === 'string' ? nodes.findIndex((n) => n.getName() === g) : g));
  const align = ([x, y, z]) => [x, y, z];
  function box(node) {
    const { min, max } = getBounds(node);
    const a = align(min),
      b = align(max);
    return {
      centre: a.map((v, i) => (v + b[i]) / 2),
      size: a.map((v, i) => Math.abs(v - b[i])),
    };
  }
  const bounds = box(root.listScenes()[0]);
  const tyres = groups.map((group) => box(nodes[indexOf(group)[0]]));
  const [fl, fr, rl, rr] = tyres.map((t) => t.centre);
  const scale = (2 * wheelbase) / (fl[2] + fr[2] - rl[2] - rr[2]);
  const origin = [0, 1, 2].map((i) => tyres.reduce((sum, t) => sum + t.centre[i] / 4, 0));
  origin[1] = bounds.centre[1] - bounds.size[1] / 2;
  const local = (point) => point.map((v, i) => (v - origin[i]) * scale);
  const [width, height, length] = bounds.size.map((v) => v * scale);
  const wheels = tyres.map(({ centre, size }, i) => ({
    centre: local(centre),
    radius: (size[1] * scale) / 2,
    width: size[0] * scale,
    meshes: indexOf(groups[i]).map((index) => nodes[index].getName()),
  }));
  const body = nodes.filter((n) => n.getMesh() && !wheels.some((w) => w.meshes.includes(n.getName())));
  const clearance = Math.min(...body.map((n) => local(align(getBounds(n).min))[1]));
  measurements[id] = {
    scale,
    origin,
    rotateX: 0,
    width,
    height,
    length,
    clearance,
    centre: local(bounds.centre),
    wheelbase,
    frontTrack: (fl[0] - fr[0]) * scale,
    rearTrack: (rl[0] - rr[0]) * scale,
    wheels,
  };
  console.log(id, { width, height, length, clearance, scale });
}
await writeFile(
  'assets/processed/car-measurements.json',
  JSON.stringify(measurements, (_, v) => (typeof v === 'number' ? +v.toFixed(7) : v), 2) + '\n',
);
