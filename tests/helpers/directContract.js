/**
 * The contract wired by hand from its parts, the way the debug viewer does it
 * (src/debug/debugSession.js). It shares no code with src/rl/contractEnv.js apart from the parts
 * themselves, so a test that compares the two catches the bridge drifting from the contract.
 */
import carMeasurements from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { createPurePursuit, LAP_BOT } from '../../tools/lib/purePursuit.js';
import { createActionMapper } from '../../src/rl/actionMapper.js';
import { createEnv } from '../../src/rl/env.js';
import { OBSERVATION_CONFIG, createObsBuilder } from '../../src/rl/obsBuilder.js';
import { createReward } from '../../src/rl/reward.js';
import { createTermination } from '../../src/rl/termination.js';
import { curvatureAt, halfWidthsAt, loadCentreline, pointAt } from '../../src/track/centreline.js';
import { createLapProgress } from '../../src/track/lapProgress.js';

/** Physics ticks per decision, the contract's 4. */
export const DECISION_TICKS = 4;

/** The bot's target speed in these tests, m/s. */
export const BOT_TARGET_SPEED_MS = 20;

/** Drop -0 so a value survives a JSON round trip unchanged. */
export const viaJson = (value) => JSON.parse(JSON.stringify(value));

const sample = (state, dt) => ({
  x: state.position.x,
  z: state.position.z,
  headingRad: state.yaw,
  speed: state.localVelocity.forward,
  dt,
});

/**
 * Runs one episode by hand. `choose(state, progressInfo, decision)` returns the next action
 * [steer, throttleBrake]; return null to stop. Returns the first observation and one record per decision.
 */
export async function runDirect({ scene, start, choose, maxDecisions, timeLimitS }) {
  const env = await createEnv({ scene, seed: 0, ...(timeLimitS === undefined ? {} : { timeLimitS }) });
  try {
    const lap = createLapProgress(loadCentreline());
    const builder = createObsBuilder({ curvatureAt, halfWidthsAt }, OBSERVATION_CONFIG);
    const reward = createReward();
    const termination = createTermination({ track: { halfWidthsAt } });
    const mapper = createActionMapper();

    let state = env.reset(start);
    lap.reset(start.startS ?? 0);
    let progress = lap.update(sample(state, 0));
    const firstObs = builder.build(state, progress, [0, 0]);
    const baseSMax = progress.sMax;
    let previous = { sMax: 0, laps: progress.laps, action: [0, 0] };
    const records = [];
    for (let decision = 0; decision < maxDecisions; decision++) {
      const action = choose(state, progress, decision);
      if (!action) break;
      const run = env.stepMany(mapper.map(action, { forwardSpeedMps: state.localVelocity.forward }), DECISION_TICKS);
      state = run.state;
      progress = lap.update(sample(state, run.ticks * env.timeStepSeconds));
      const contractReason = termination.update(state, progress, run.ticks * env.timeStepSeconds);
      const reason = contractReason ?? (run.terminated || run.truncated ? state.reason : null);
      const info = { sMax: progress.sMax - baseSMax, laps: progress.laps, progress: progress.progressDelta, action: [...action] };
      const value = reward.compute(previous, info, action, reason);
      previous = info;
      const terminated = reason !== null && ['left-road', 'wall', 'flipped', 'wrong-way'].includes(reason);
      records.push({ action, obs: builder.build(state, progress, action), reward: value, terminated, truncated: reason !== null && !terminated, termination: reason, progress: progress.progressDelta, sMax: info.sMax, laps: progress.laps });
      if (reason !== null) break;
    }
    return { firstObs, records };
  } finally {
    env.dispose();
  }
}

/** A pure-pursuit bot that answers with contract actions [steer, throttleBrake]. */
export function createBotChooser(targetSpeedMps = BOT_TARGET_SPEED_MS) {
  const drive = createPurePursuit({ pointAt }, { wheelbaseM: carMeasurements.porsche.wheelbase, config: LAP_BOT });
  return (state, progress) => {
    const controls = drive({
      x: state.position.x,
      z: state.position.z,
      headingRad: state.yaw,
      speed: state.localVelocity.forward,
      s: progress.s,
    }, targetSpeedMps);
    return [controls.steering, controls.throttle - controls.brake];
  };
}
