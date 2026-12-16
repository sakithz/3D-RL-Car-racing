import { ENV_DEFAULTS } from './defaults.js';
import { PROFILES } from '../config.js';

// Deterministic toy dynamics for transport tests only.
export async function createEnv(config = {}) {
  const { timeLimitS } = { ...ENV_DEFAULTS, ...config };
  const dt = PROFILES.training.timeStepSeconds;
  const acceleration = 5;
  let state, ticks;
  return {
    reset({ speed = 0, headingOffset = 0 } = {}) {
      ticks = 0;
      state = { simTime: 0, position: { x: 0, z: 0 }, yaw: headingOffset,
        localVelocity: { forward: speed, lateral: 0 }, yawRate: 0, steeringAngle: 0,
        progressM: 0, terminated: false, truncated: false, reason: null };
      return state;
    },
    step({ steering, throttle, brake }) {
      const forward = state.localVelocity.forward + acceleration * (throttle - brake) * dt;
      const simTime = ++ticks * dt;
      const truncated = simTime >= timeLimitS;
      state = { ...state, simTime, truncated, reason: truncated ? 'time-limit' : null,
        yaw: state.yaw + steering * dt, yawRate: steering, steeringAngle: steering,
        localVelocity: { forward, lateral: 0 }, progressM: state.progressM + Math.max(0, forward) * dt };
      return state;
    },
    dispose() {},
  };
}
