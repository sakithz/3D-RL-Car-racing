/**
 * The demo/parity view of the canonical contract environment (src/rl/contractEnv.js).
 *
 * This used to join the pieces a second way and check termination on every physics tick.
 * It is now a thin adapter: reset, step, reward and termination all come from contractEnv.
 * The extra info keys (`progressM`, `simTime`, `reason`, `lap`) remain for existing callers.
 */
import { createContractEnv } from './contractEnv.js';

/** Decision-level adapter over the single canonical contract environment. */
export async function createPolicyEnv(options) {
  const contract = await createContractEnv(options);
  let previousLaps = 0;
  let completedLapTimeS = 0;

  function reset(resetOptions = {}, seed) {
    let start = resetOptions;
    let resetSeed = seed;
    if (resetOptions && Object.prototype.hasOwnProperty.call(resetOptions, 'seed')) {
      const { seed: optionSeed, ...rest } = resetOptions;
      start = rest;
      resetSeed ??= optionSeed;
    }
    const result = contract.reset(start, resetSeed);
    previousLaps = 0;
    completedLapTimeS = 0;
    return result.obs;
  }

  function step(action) {
    const result = contract.step(action);
    const { info } = result;
    const lap = info.laps > previousLaps;
    if (lap) completedLapTimeS += info.lapTime;
    previousLaps = info.laps;
    const simTime = completedLapTimeS + (lap ? 0 : info.lapTime);
    return {
      obs: result.obs,
      reward: result.reward,
      terminated: result.terminated,
      truncated: result.truncated,
      info: {
        ...info,
        progressM: info.sMax,
        simTime,
        reason: info.termination,
        lap,
      },
    };
  }

  function dispose() {
    contract.dispose();
  }

  return Object.freeze({
    reset,
    step,
    dispose,
    obsSize: contract.obsSize,
  });
}
