import * as ort from 'onnxruntime-web/wasm';
import { OBSERVATION_SIZE } from '../rl/obsBuilder.js';

const ACTION_SIZE = 2;

/** export_onnx.py embeds VecNormalize, the deterministic actor and action clipping. */
export async function loadPolicy(url, { wasmUrl } = {}) {
  ort.env.wasm.numThreads = 1;
  if (wasmUrl) ort.env.wasm.wasmPaths = { wasm: wasmUrl };
  const session = await ort.InferenceSession.create(url, { executionProviders: ['wasm'] });
  const [input] = session.inputNames;
  const [output] = session.outputNames;

  async function predict(observation) {
    if (observation.length !== OBSERVATION_SIZE) throw new RangeError('Invalid observation size');
    const tensor = new ort.Tensor('float32', Float32Array.from(observation), [1, OBSERVATION_SIZE]);
    const results = await session.run({ [input]: tensor });
    const action = Array.from(results[output].data);
    if (action.length !== ACTION_SIZE || !action.every(Number.isFinite)) throw new Error('Invalid policy action');
    return action;
  }

  return { predict, dispose: () => session.release() };
}
