/**
 * Effect levels from what the car is doing. Pure functions, so they can be tested without a browser.
 * Surfaces come from car.surfaces (one per wheel: 'asphalt', 'kerb', 'grass', 'gravel' or null),
 * the same lookup the HUD and tyre tracks use.
 */

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Tyre squeal level from the largest side impulse across the wheels. Null impulses count as zero. */
export function squealLevel(sideImpulses, fullImpulse) {
  const peak = Math.max(0, ...sideImpulses.map((v) => Math.abs(v ?? 0)));
  return clamp01(peak / fullImpulse);
}

/**
 * Share of wheels on each surface, 0 to 1, for the skid and kerb voices.
 * Skid is scaled by slip so a wheel that is rolling freely on gravel stays quiet.
 */
export function surfaceShares(surfaces) {
  const count = surfaces.length || 1;
  const share = (name) => surfaces.filter((s) => s === name).length / count;
  return { grass: share('grass'), gravel: share('gravel'), kerb: share('kerb') };
}

/** Wind level from road speed: silent below windStartKmh, full at windFullKmh. */
export function windLevel(speedKmh, startKmh, fullKmh) {
  const speed = Math.abs(speedKmh);
  return clamp01((speed - startKmh) / (fullKmh - startKmh));
}

/** Which impact voice plays: a scrape for slow contact with walls or barriers, a thump otherwise. */
export function impactVoice(type, speedKmh, scrapeMaxKmh) {
  const sideswipe = type === 'lamp' || type === 'wall' || type === 'guardrail' || type === 'tyres';
  return sideswipe && speedKmh <= scrapeMaxKmh ? 'scrape' : 'thump';
}
