import cars from '../../assets/processed/car-measurements.json' with { type: 'json' };
import { ENV_DEFAULTS } from './defaults.js';
import { createEnv } from './env.js';
import { createPolicyControls, TICKS_PER_DECISION } from './policyControls.js';
import { compute } from './reward.js';
import { createTermination, isTruncatedReason, TERMINATION_CONFIG } from './termination.js';

/** Decision-level adapter over the single-tick training simulator. */
export async function createPolicyEnv(options) {
  const { car, timeLimitS, noProgressMetres, noProgressWindowS } = { ...ENV_DEFAULTS, ...options };
  const env = await createEnv({ ...options, profile: 'training', progress: 'lap' });
  const policy = createPolicyControls();
  const termination = createTermination({ config: {
    ...TERMINATION_CONFIG, timeLimitS, noProgressMetres, noProgressWindowS,
    wheelHalfBaseM: cars[car].wheelbase / 2,
    wheelHalfTrackM: cars[car].frontTrack / 2,
  } });
  let previous;
  let lapStart;
  let finished = true;

  function reset(options) {
    const state = env.reset(options);
    policy.reset();
    termination.reset();
    previous = { sMax: 0, laps: 0, action: [0, 0] };
    lapStart = 0;
    finished = false;
    return policy.observe(state, env.progressInfo);
  }

  function step(action) {
    if (finished) throw new Error('Reset before the next decision');
    const controls = policy.apply(env.state(), action);
    let state, reason;
    for (let tick = 0; tick < TICKS_PER_DECISION; tick++) {
      state = env.step(controls);
      reason = termination.update(state, env.progressInfo, env.timeStepSeconds) ?? state.reason;
      if (reason) break;
    }
    const { sMax, laps } = env.progressInfo;
    const lap = laps > previous.laps;
    const info = {
      sMax, laps, progress: sMax - previous.sMax, lapTime: state.simTime - lapStart, termination: reason,
      // Existing Python episode metrics use these names.
      progressM: sMax, simTime: state.simTime, reason, lap,
    };
    if (lap) lapStart = state.simTime;
    const reward = compute(previous, info, action, reason);
    previous = { sMax, laps, action: [...action] };
    finished = reason !== null;
    const truncated = isTruncatedReason(reason);
    return { obs: policy.observe(state, env.progressInfo), reward, info, truncated, terminated: finished && !truncated };
  }

  return { reset, step, dispose: env.dispose };
}
