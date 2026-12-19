/**
 * A toy stand-in with the same interface as createContractEnv, for testing the transport only: no
 * physics and no track. The numbers mean nothing for training. Every result is deterministic.
 */
import { CONTRACT_ENV_CONFIG } from './contractEnv.js';
import { OBSERVATION_CONFIG, OBSERVATION_SIZE } from './obsBuilder.js';
import { PROFILES } from '../config.js';

/** Settings of the toy dynamics. */
export const STUB_CONFIG = Object.freeze({
  /** Acceleration at full throttleBrake, m/s^2. */
  accelerationMps2: 5,
  /** Reward per metre gained, reward/m. */
  rewardPerMetre: 0.01,
  /** Index in the observation that carries the forward speed. */
  speedIndex: 0,
  /** Index in the observation that carries the last steer. */
  steerIndex: 4,
});

export async function createStubEnv({ timeLimitS }) {
  const dtDecision = CONTRACT_ENV_CONFIG.decisionTicks * PROFILES.training.timeStepSeconds;
  let speed = 0;
  let progress = 0;
  let time = 0;
  let steer = 0;
  let ended = true;

  const observe = () => {
    const obs = new Array(OBSERVATION_SIZE).fill(0);
    obs[STUB_CONFIG.speedIndex] = Math.min(1, speed / OBSERVATION_CONFIG.forwardSpeedScaleMps);
    obs[STUB_CONFIG.steerIndex] = steer;
    return obs;
  };

  return Object.freeze({
    obsSize: OBSERVATION_SIZE,
    reset(options = {}) {
      speed = options.speed ?? 0;
      progress = 0;
      time = 0;
      steer = 0;
      ended = false;
      return { obs: observe(), info: { termination: null, progress: 0, sMax: 0, laps: 0, lapTime: 0 } };
    },
    step([steerAction, throttleBrake]) {
      if (ended) throw new Error('The episode has ended. Call reset() before step().');
      steer = steerAction;
      speed = Math.max(0, speed + STUB_CONFIG.accelerationMps2 * throttleBrake * dtDecision);
      const gained = speed * dtDecision;
      progress += gained;
      time += dtDecision;
      const truncated = time >= timeLimitS;
      ended = truncated;
      return {
        obs: observe(),
        reward: gained * STUB_CONFIG.rewardPerMetre,
        terminated: false,
        truncated,
        info: { termination: truncated ? 'time-limit' : null, progress: gained, sMax: progress, laps: 0, lapTime: time },
      };
    },
    dispose() {},
  });
}
