import { createActionMapper } from '../rl/actionMapper.js';
import { createEnv } from '../rl/env.js';

/**
 * A ghost: a recorded episode (src/debug/episodeReplay.js) replayed in its own headless world, so it follows exactly the
 * path the recorded actions made in training. It runs on the live game's physics ticks: every `decisionTicks` ticks it
 * applies the next recorded action. Between two decisions the pose is blended, so the ghost moves smoothly.
 *
 * @param {object} settings
 * @param {object} settings.scene the loaded track-collision scene (the live game's)
 * @param {ReturnType<import('../debug/episodeReplay.js').parseEpisode>} settings.episode
 */
export async function createGhostRunner({ scene, episode }) {
  const env = await createEnv({ scene, car: episode.car, profile: 'training', progress: 'lap' });
  const mapper = createActionMapper();
  const { decisionTicks, actions } = episode;
  let before = null;
  let after = null;
  let decision = 0;
  let tick = 0;
  let reason = null;

  const poseOf = (state) => ({ x: state.position.x, y: state.position.y, z: state.position.z, yaw: state.yaw });

  function reset() {
    const state = env.reset(episode.startOptions);
    mapper.reset();
    before = after = poseOf(state);
    decision = 0;
    tick = 0;
    reason = null;
    return after;
  }

  function applyNextDecision() {
    const state = env.state();
    const controls = mapper.map(actions[decision], { forwardSpeedMps: state.localVelocity.forward });
    const run = env.stepMany(controls, decisionTicks);
    decision += 1;
    before = after;
    after = poseOf(run.state);
    if (run.terminated || run.truncated) reason = run.state.reason ?? 'ended';
    else if (decision >= actions.length) reason = 'end of recording';
  }

  /** Advances by one live physics tick. Returns false, doing nothing, if the recording was already over. */
  function advanceTick() {
    if (reason) return false;
    if (tick === 0) applyNextDecision();
    tick = (tick + 1) % decisionTicks;
    return true;
  }

  /** The ghost's pose now: the last two decision poses blended by how far into the decision the live game is. */
  function pose() {
    const t = reason ? 1 : (tick === 0 ? 1 : tick / decisionTicks);
    const turn = Math.atan2(Math.sin(after.yaw - before.yaw), Math.cos(after.yaw - before.yaw));
    return {
      x: before.x + (after.x - before.x) * t,
      y: before.y + (after.y - before.y) * t,
      z: before.z + (after.z - before.z) * t,
      yaw: before.yaw + turn * t,
    };
  }

  return Object.freeze({
    reset,
    advanceTick,
    pose,
    get decisions() { return decision; },
    get total() { return actions.length; },
    get finished() { return reason !== null; },
    get reason() { return reason; },
    dispose: () => env.dispose(),
  });
}
