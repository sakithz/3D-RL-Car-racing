import { PHYSICS } from '../config.js';
import { createPolicyControls, TICKS_PER_DECISION } from '../rl/policyControls.js';

const STEP = PHYSICS.timeStepSeconds;
const ROUNDING_EPSILON = 1e-9;
const RELEASE = Object.freeze({ steering: 0, throttle: 0, brake: 0 });

/** The viewer serializes frames. A pending inference never advances the world. */
export function createDriveClock({ sample, tick, onError }) {
  const controls = createPolicyControls();
  let accumulator = 0;
  let policy = null;
  let held = null;
  let remaining = 0;
  let generation = 0;
  let release = false;

  function clearDecision() {
    generation++;
    controls.reset();
    remaining = 0;
    held = null;
  }

  function setPolicy(next) {
    policy = next;
    clearDecision();
  }

  function recover() {
    clearDecision();
    accumulator = 0;
    // Interactive recovery requires a pedal release before it will accept throttle.
    release = true;
  }

  async function advance(seconds, locked) {
    accumulator += seconds;
    while (accumulator + ROUNDING_EPSILON >= STEP) {
      if (policy && !locked && !release && !remaining) {
        const version = generation;
        const { state, progress } = sample();
        const obs = controls.observe(state, progress);
        try {
          const action = await policy.predict(obs);
          if (version !== generation) continue;
          held = controls.apply(state, action);
          remaining = TICKS_PER_DECISION;
        } catch (error) {
          if (version !== generation) continue;
          setPolicy(null);
          onError(error);
        }
      }
      const ai = policy && !locked;
      const input = ai ? (release ? RELEASE : held) : null;
      if (ai && !release) remaining--;
      if (ai) release = false;
      accumulator = Math.max(0, accumulator - STEP);
      tick(input);
    }
    return accumulator / STEP;
  }

  return { advance, recover, setPolicy, clearDecision, get active() { return Boolean(policy); } };
}
