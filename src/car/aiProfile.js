/**
 * Run profile for AI drive. The policy was trained under the training profile (src/config.js), so by
 * default AI drive runs under it: no lamp collisions, no damage, no tyre wear and fixed grip, in clear
 * weather. Realistic mode runs the AI under the player's own settings instead. The policy was not
 * trained for that. Taking over restores the player's settings exactly (see physics.snapshot()).
 */

/** The training profile's physics flags, as setRunProfile takes them. Matches PROFILES.training. */
export const AI_RUN_PROFILE = Object.freeze({
  lamps: false,
  damage: false,
  tyreWear: false,
  fixedGrip: true,
  assists: false,
});

/** Conditions of the headless training environment: createEnv starts clear and dry at 20 °C. */
export const AI_CONDITIONS = Object.freeze({ ambientC: 20, wetness: 0 });

/**
 * @param {{ snapshot(): object, restore(s: object): void, setRunProfile(p: object): void, setWeather(c: object): void }} physics
 * @param {{ setForcedClear(on: boolean): void }} weather
 */
export function createAiProfile(physics, weather) {
  let saved = null;
  let realistic = false;

  function apply() {
    if (realistic) {
      // Realistic mode: the player's own settings, as they were when AI drive started.
      physics.restore(saved);
      weather.setForcedClear(false);
      return;
    }
    physics.setRunProfile(AI_RUN_PROFILE);
    physics.setWeather(AI_CONDITIONS);
    weather.setForcedClear(true);
  }

  return {
    get active() { return saved !== null; },
    get realistic() { return realistic; },
    /** Starts AI drive. Saves the player's settings the first time; later calls only re-apply the profile. */
    enter() {
      if (!saved) saved = physics.snapshot();
      apply();
    },
    /** Takeover: puts back the player's settings exactly. */
    leave() {
      if (!saved) return;
      physics.restore(saved);
      weather.setForcedClear(false);
      saved = null;
    },
    /** Switching during a run applies the new profile at once. Turning Realistic on restores the player's settings. */
    setRealistic(on) {
      realistic = Boolean(on);
      if (saved) apply();
    },
  };
}
