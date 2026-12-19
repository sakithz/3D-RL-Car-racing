/**
 * Owns the environments of one bridge worker. Each slot keeps the settings needed to rebuild its
 * environment; when an environment throws, restart(index) disposes the broken one and creates a
 * fresh environment, so a failed physics world is never stepped again and the worker stays alive.
 */
export function createWorkerEnvs({ count, settingsFor, create, onDisposeError = () => {} }) {
  const slots = Array.from({ length: count }, (_, index) => ({
    index,
    settings: settingsFor(index),
    env: null,
  }));

  function disposeEnv(env) {
    if (!env) return;
    try {
      env.dispose();
    } catch (error) {
      onDisposeError(error);
    }
  }

  async function open(slot) {
    slot.env = await create(slot.settings);
    return slot.env;
  }

  async function ensure(index) {
    const slot = slots[index];
    if (!slot) throw new RangeError(`No environment slot ${index}`);
    if (!slot.env) return open(slot);
    return slot.env;
  }

  async function createAll() {
    for (const slot of slots) await ensure(slot.index);
    return slots.map((slot) => slot.env);
  }

  async function restart(index) {
    const slot = slots[index];
    if (!slot) throw new RangeError(`No environment slot ${index}`);
    const old = slot.env;
    slot.env = null;
    disposeEnv(old);
    return open(slot);
  }

  function dispose() {
    for (const slot of slots) {
      const env = slot.env;
      slot.env = null;
      disposeEnv(env);
    }
  }

  return { count, createAll, ensure, restart, dispose };
}
