import test from 'node:test';
import assert from 'node:assert/strict';
import { VOID_BARRIER, addVoidBarriers, boundaryEdges, edgesNeedingBarrier } from '../src/physics/voidBarriers.js';
import { COLLISION_GROUP } from '../src/track/collisionGroups.js';

// One flat triangle in the XZ plane, with its third corner on the +Z side.
const TRIANGLE = [[0, 0, 0], [10, 0, 0], [5, 0, 10]];
// Two triangles sharing the edge from (0,0,0) to (10,0,0); the second lies on the -Z side.
const PAIR = [TRIANGLE, [[0, 0, 0], [5, 0, -10], [10, 0, 0]]];

test('a lone triangle has three boundary edges', () => {
  assert.equal(boundaryEdges([TRIANGLE]).length, 3);
});

test('a shared edge is not a boundary: two triangles leave four boundary edges', () => {
  assert.equal(boundaryEdges(PAIR).length, 4);
});

test('the outward normal points away from its triangle', () => {
  const bottom = boundaryEdges([TRIANGLE]).find((edge) => edge.a[2] === 0 && edge.b[2] === 0);
  // The bottom edge sits at z = 0 and the triangle lies on +Z, so outward is -Z.
  assert.ok(bottom.outward.z < 0);
  assert.ok(Math.abs(bottom.outward.x) < 1e-9);
  assert.ok(Math.abs(Math.hypot(bottom.outward.x, bottom.outward.z) - 1) < 1e-9);
});

test('edges shorter than the minimum length are ignored', () => {
  const tiny = [[0, 0, 0], [VOID_BARRIER.minLengthMetres / 2, 0, 0], [0, 0, 10]];
  const lengths = boundaryEdges([tiny]).map((edge) => edge.length);
  assert.ok(lengths.every((length) => length >= VOID_BARRIER.minLengthMetres));
});

test('only edges whose outer side has no ground need a barrier', () => {
  const edges = boundaryEdges([TRIANGLE]);
  const bottom = edges.find((edge) => edge.a[2] === 0 && edge.b[2] === 0);
  // Ground everywhere except just past the bottom edge: only that edge needs a barrier.
  const hasGroundAt = (x, z) => !(z < 0 && z > -VOID_BARRIER.probeMetres - 0.01);
  const needed = edgesNeedingBarrier(edges, hasGroundAt);
  assert.deepEqual(needed, [bottom]);
});

test('no barrier is needed where ground continues past every edge', () => {
  assert.deepEqual(edgesNeedingBarrier(boundaryEdges([TRIANGLE]), () => true), []);
});

test('addVoidBarriers creates one collider per edge, with the given height and depth, and registers it as a wall', () => {
  const created = [];
  const cuboidCalls = [];
  const fakeR = {
    ColliderDesc: {
      cuboid(halfX, halfY, halfZ) {
        cuboidCalls.push({ halfX, halfY, halfZ });
        const desc = {
          setTranslation() { return desc; },
          setRotation() { return desc; },
        };
        return desc;
      },
    },
  };
  const fakeWorld = {
    createCollider: (desc) => {
      const collider = { handle: created.length + 100 };
      created.push({ desc, collider });
      return collider;
    },
  };
  const walls = new Map();
  const edges = boundaryEdges([TRIANGLE]);
  addVoidBarriers(fakeR, fakeWorld, edges, walls);
  assert.equal(created.length, edges.length);
  assert.equal(walls.size, edges.length);
  for (const { collider } of created) {
    assert.equal(walls.get(collider.handle), COLLISION_GROUP.WALL);
  }
  for (const { halfY, halfZ } of cuboidCalls) {
    assert.ok(Math.abs(halfY - (VOID_BARRIER.heightMetres + VOID_BARRIER.belowMetres) / 2) < 1e-9);
    assert.ok(Math.abs(halfZ - VOID_BARRIER.depthMetres / 2) < 1e-9);
  }
});
