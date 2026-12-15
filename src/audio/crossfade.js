/**
 * Equal-power gains for a position t from 0 (all `from`) to 1 (all `to`).
 * from² + to² = 1 at every t, so the loudness stays steady through the crossfade.
 */
export function equalPowerGains(t) {
  const clamped = Math.min(1, Math.max(0, t));
  const angle = (clamped * Math.PI) / 2;
  return { from: Math.cos(angle), to: Math.sin(angle) };
}

/**
 * Gains and playback rates for each engine loop at one RPM.
 * Loops are sorted by their reference RPM, so the mix stays in RPM order for any set of takes.
 * Only the two loops either side of the RPM are audible; the rest get gain 0.
 * @param {number} rpm
 * @param {{ id: string, referenceRpm: number }[]} loops
 * @param {{ rateMin: number, rateMax: number }} limits
 * @returns {{ id: string, gain: number, rate: number }[]} in the order of `loops`
 */
export function engineMix(rpm, loops, limits) {
  const sorted = [...loops].sort((a, b) => a.referenceRpm - b.referenceRpm);
  const gains = new Map(sorted.map((loop) => [loop.id, 0]));
  const last = sorted.length - 1;
  if (rpm <= sorted[0].referenceRpm) {
    gains.set(sorted[0].id, 1);
  } else if (rpm >= sorted[last].referenceRpm) {
    gains.set(sorted[last].id, 1);
  } else {
    for (let i = 0; i < last; i++) {
      const lo = sorted[i];
      const hi = sorted[i + 1];
      if (rpm < lo.referenceRpm || rpm > hi.referenceRpm) continue;
      const span = hi.referenceRpm - lo.referenceRpm;
      const { from, to } = equalPowerGains(span > 0 ? (rpm - lo.referenceRpm) / span : 0);
      gains.set(lo.id, from);
      gains.set(hi.id, to);
      break;
    }
  }
  return loops.map((loop) => ({
    id: loop.id,
    gain: gains.get(loop.id) ?? 0,
    rate: Math.min(limits.rateMax, Math.max(limits.rateMin, rpm / loop.referenceRpm)),
  }));
}
