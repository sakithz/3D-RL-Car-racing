// All tuning for the car audio. Browser-only: the physics and training paths never import this.
// Every value has its unit in its name. Reference RPMs come from the take analysis
// (assets/audio/selection.json, referenceRpm) and are starting points to tune by ear.
import { ENGINE, GEAR_TOP_KMH } from '../car/gearbox.js';

export const AUDIO = Object.freeze({
  storageKey: 'race-audio-settings',
  defaultVolume: 0.8,
  muteKeyCode: 'KeyM',
  debugKeyCode: 'KeyU',
  /** Length of the crossfade that hides each loop's seam. */
  loopCrossfadeSec: 0.1,
  /** Time constant for gain and pitch changes, so nothing steps. */
  smoothingSec: 0.08,
});

/**
 * Per-car gearing for the RPM estimate. Same gearing as the dashboard until measured per car.
 * gearTopKmh: speed at which each gear hands over to the next.
 */
const dashboardGearing = Object.freeze({
  idleRpm: ENGINE.idleRpm,
  redlineRpm: ENGINE.redlineRpm,
  gearTopKmh: GEAR_TOP_KMH,
  /** Share of the rev range that throttle alone reaches in first gear. */
  firstGearRevShare: 0.45,
  /** Where the upshift lands on the rev range (for the sound only). */
  shiftPointShare: 0.4,
});

export const CAR_GEARS = Object.freeze({
  r34: dashboardGearing,
  g63: dashboardGearing,
});

/** Engine loops per car. referenceRpm is the RPM the loop is recorded at, from the analysis. */
export const ENGINE_LOOPS = Object.freeze({
  r34: Object.freeze({
    idle: Object.freeze({ clip: 'r34/engine_idle', referenceRpm: 2524 }),
    low: Object.freeze({ clip: 'r34/engine_low', referenceRpm: 760 }),
    mid: Object.freeze({ clip: 'r34/engine_mid', referenceRpm: 1344 }),
    high: Object.freeze({ clip: 'r34/engine_high', referenceRpm: 837 }),
  }),
  g63: Object.freeze({
    idle: Object.freeze({ clip: 'g63/engine_idle', referenceRpm: 445 }),
    low: Object.freeze({ clip: 'g63/engine_low', referenceRpm: 489 }),
    mid: Object.freeze({ clip: 'g63/engine_mid', referenceRpm: 636 }),
    high: Object.freeze({ clip: 'g63/engine_high', referenceRpm: 1967 }),
  }),
});

/** Turbo blow-off one-shot per car. Only cars with a blow-off take appear here. */
export const BLOWOFF_CLIPS = Object.freeze({
  r34: 'r34/turbo_blowoff',
});

export const ENGINE_MIX = Object.freeze({
  /** Loop playback speed is RPM / referenceRpm, clamped to this range. */
  rateMin: 0.25,
  rateMax: 4,
  onThrottleGain: 0.7,
  liftOffGain: 0.3,
  /** Throttle at or above this counts as on throttle. */
  onThrottleLevel: 0.5,
  blowoffRpm: 4000,
  /** Throttle must drop by at least this much in one frame to trigger a blow-off. */
  blowoffThrottleDrop: 0.5,
  blowoffGain: 0.6,
  blowoffCooldownSec: 1,
});

export const EFFECTS = Object.freeze({
  /** Side impulse per wheel (N·s per step) that counts as full squeal. Tune by ear. */
  slipImpulseFull: 200,
  squealGain: 0.6,
  gravelGain: 0.6,
  grassGain: 0.5,
  kerbGain: 0.5,
  /** Kerb rumble reaches full level at this speed. */
  kerbFullKmh: 30,
  windStartKmh: 60,
  windFullKmh: 200,
  windGain: 0.35,
  thumpGain: 0.9,
  scrapeGain: 0.7,
  /** Wall or guardrail hits below this speed play the scrape; above it, the thump. */
  scrapeMaxKmh: 60,
});
