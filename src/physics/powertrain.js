// Approximate intervening torque points and ratios. Reference peaks are documented in docs/calibration.md.
export const engines = {
  porsche: {
    curve: [[900,200], [2500,330], [4500,430], [6300,470], [7500,430], [8500,355]],
    gears: [3.72, 2.4, 1.78, 1.4, 1.13, 0.95, 0.8, 0.68], reverse: 3.5, final: 3.25,
    shift: 8000, launch: 4500, shiftSeconds: 0.1, efficiency: 0.9,
  },
  g63: {
    curve: [[900,470], [2500,950], [3500,950], [5000,900], [6100,806], [6800,650]],
    gears: [5.35, 3.24, 2.25, 1.64, 1.21, 1, 0.86, 0.72, 0.60], reverse: 4.8, final: 3.27,
    shift: 6300, launch: 2500, shiftSeconds: 0.12, efficiency: 0.88,
  },
};

export function torqueAt(curve, rpm) {
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [end, b] = curve[i];
    const [start, a] = curve[i - 1];
    if (rpm <= end) return a + (b - a) * (rpm - start) / (end - start);
  }
  return 0;
}

export function powertrain(id, radius) {
  const e = engines[id];
  const state = { gear: 1, rpm: 900, shiftLeft: 0, torqueNm: 0 };
  function reset() {
    Object.assign(state, { gear: 1, rpm: 900, shiftLeft: 0, torqueNm: 0 });
  }
  function update(speed, pedal, dt) {
    const wheelRpm = Math.abs(speed) * 30 / (Math.PI * radius);
    const rpmFor = gear => wheelRpm * e.final * (gear < 0 ? e.reverse : e.gears[gear - 1]);
    const prior = state.gear;
    if (pedal < 0 || (!pedal && speed < -0.5)) state.gear = -1;
    else if (state.gear < 0) state.gear = 1;
    state.shiftLeft = Math.max(0, state.shiftLeft - dt);
    if (state.gear > 0 && !state.shiftLeft) {
      while (state.gear < e.gears.length && rpmFor(state.gear) > e.shift) state.gear++;
      while (state.gear > 1 && rpmFor(state.gear - 1) < e.shift * 0.78) state.gear--;
      if (prior > 0 && state.gear !== prior) state.shiftLeft = e.shiftSeconds;
    }
    // Slipping clutch at launch, locked to wheel speed above launch RPM.
    state.rpm = Math.max(900 + (e.launch - 900) * Math.abs(pedal), rpmFor(state.gear));
    const engagement = 1 - state.shiftLeft / e.shiftSeconds;
    state.torqueNm = torqueAt(e.curve, state.rpm) * pedal * engagement;
    const ratio = state.gear < 0 ? e.reverse : e.gears[state.gear - 1];
    return state.torqueNm * ratio * e.final * e.efficiency / radius;
  }
  return { state, reset, update };
}
