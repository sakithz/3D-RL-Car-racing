import assert from 'node:assert/strict';
import test from 'node:test';
import { createEnv } from '../src/rl/env.js';
import { loadCollisionScene } from './helpers/loadCollisionScene.js';

const scene = await loadCollisionScene();

/** Full throttle straight from the start line hits the pit wall about 47 m on. */
const WALL_RUN = Object.freeze({
  controls: { steering: 0, throttle: 1, brake: 0 },
  decisionTicks: 4,
  decisions: 70,
  timeLimitS: 1000,
});

test('a decision reports a wall hit that happened on any of its ticks, not only the last', async (t) => {
  const { controls, decisionTicks, decisions, timeLimitS } = WALL_RUN;
  const perTick = await createEnv({ scene, timeLimitS, noProgressWindowS: timeLimitS });
  const perDecision = await createEnv({ scene, timeLimitS, noProgressWindowS: timeLimitS });
  t.after(() => { perTick.dispose(); perDecision.dispose(); });
  perTick.reset({});
  perDecision.reset({});

  const hitTicks = [];
  for (let tick = 0; tick < decisions * decisionTicks; tick++) hitTicks.push(perTick.step(controls).wallHit);
  const expected = Array.from({ length: decisions }, (_, k) => hitTicks.slice(k * decisionTicks, (k + 1) * decisionTicks).some(Boolean));
  const reported = Array.from({ length: decisions }, () => perDecision.stepMany(controls, decisionTicks).state.wallHit);

  assert.ok(expected.some(Boolean), 'the run must hit the wall');
  // The case that used to be lost: an impact that is not on the decision's last tick.
  const midDecision = hitTicks.findIndex((hit, tick) => hit && (tick + 1) % decisionTicks !== 0);
  assert.ok(midDecision >= 0, 'an impact must fall inside a decision, not on its last tick');
  assert.deepEqual(reported, expected);
});
