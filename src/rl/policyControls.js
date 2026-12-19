import { PHYSICS } from '../config.js';
import { ACTION_MAPPER_CONFIG, createActionMapper } from './actionMapper.js';
import { build } from './obsBuilder.js';

export const TICKS_PER_DECISION = 1 / (PHYSICS.timeStepSeconds * ACTION_MAPPER_CONFIG.decisionRateHz);

// Last action in the observation is the policy request, before steering rate limiting.
export function createPolicyControls() {
  const mapper = createActionMapper();
  let lastAction = [0, 0];
  return {
    reset() {
      mapper.reset();
      lastAction = [0, 0];
    },
    observe(state, progress) {
      return build(state, progress, lastAction);
    },
    apply(state, action) {
      lastAction = [...action];
      return mapper.map(action, { forwardSpeedMps: state.localVelocity.forward });
    },
  };
}
