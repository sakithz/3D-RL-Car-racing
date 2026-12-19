/**
 * One lifetime owner for a Rapier world.
 *
 * `world` is a guarded view of the Rapier world: it tracks every step or query in progress,
 * refuses all use after disposal, and frees the underlying world at most once. `dispose()` (also
 * available as `world.free()` for callers that used Rapier's API directly) will not free while a
 * step or query is running, and calling it again is a no-op. Callers should never free the raw
 * Rapier world themselves.
 */
export function createWorldOwner(R, gravity, { timeStepSeconds } = {}) {
  const raw = new R.World(gravity);
  if (timeStepSeconds !== undefined) raw.timestep = timeStepSeconds;
  let disposed = false;
  let active = 0;
  const methods = new Map();

  function assertLive() {
    if (disposed) throw new Error('The physics world has been disposed');
  }

  function dispose() {
    if (disposed) return false;
    if (active > 0) throw new Error('Cannot free the physics world during a step or query');
    disposed = true;
    raw.free();
    return true;
  }

  const world = new Proxy(raw, {
    get(target, property) {
      if (property === 'free') return dispose;
      assertLive();
      const value = target[property];
      if (typeof value !== 'function') return value;
      let guarded = methods.get(property);
      if (!guarded) {
        guarded = (...args) => {
          assertLive();
          active += 1;
          try {
            return value.apply(target, args);
          } finally {
            active -= 1;
          }
        };
        methods.set(property, guarded);
      }
      return guarded;
    },
    set(target, property, value) {
      assertLive();
      target[property] = value;
      return true;
    },
  });

  return {
    world,
    dispose,
    get disposed() { return disposed; },
    get busy() { return active > 0; },
  };
}
