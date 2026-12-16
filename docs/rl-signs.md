# RL sign-convention audit

This audit lists every signed quantity used by the RL environment state
(`src/rl/state.js`), the observation builder (`src/rl/obsBuilder.js`), lap
progress (`src/track/lapProgress.js`, wrapped by `src/rl/progress.js`) and the
action mapper (`src/rl/actionMapper.js`). It follows
[docs/rl-contract.md](rl-contract.md).

## Contract frame and conventions

The world is right-handed with +Y up. Angles are yaw about +Y with 0 facing +Z
(contract lines 5-6). At yaw 0 the car faces +Z and its left is +X:

- **Track/geometric quantities:** forward speed is positive forward, and left
  lateral offset, heading error, curvature and yaw are positive to the left
  (contract line 6 and line 37). Equivalently, a positive yaw about +Y turns
  the car left in this frame.
- **Steering quantities:** steering action (`steer` in `[steer, throttleBrake]`)
  and `steeringAngle` are positive to the right (contract lines 6-7, 18).
- **Throttle/brake:** `throttleBrake > 0` is throttle, `< 0` is brake, `0` is
  coasting (contract lines 19-20).

The two steering signs are deliberately opposite to yaw/heading/curvature:
a positive (right) steering action decreases yaw, so a right turn has
**negative** `yawRate`, `headingError` and `lateralOffset` in the contract frame.

## Consistency check

The frozen contract is internally consistent:

- "Angles are yaw about +Y with 0 facing +Z" fixes positive yaw, `yawRate`
  and `headingError` as positive-left in the project frame (centreline, lap
  progress and yaw tests all use this same frame).
- The separate sentence "steering action and steering angle are positive to
  the right" explicitly sets the steering convention positive-right; a right
  steer therefore decreases yaw. That is a steering convention, not a second
  definition of yaw.
- Curvature is positive-left (contract line 37), matching the centreline.
- Lateral offset is positive-left (contract line 6, `docs/rl-env.md` reset
  options and start-pose tests). Lateral velocity uses the same car-left axis
  (contract's left-positive direction; `docs/rl-env.md`), and physics
  `longitudinal()` already returns it positive-left.

The only mismatch found was `state.steeringAngle`: the raw Rapier controller
wheel angle is positive-left (input `+0.5`, a right steer, gave about `-0.26`),
while the contract requires steering angle positive-right. It is negated once
at the state boundary in `src/rl/state.js`; no downstream module applies a
second negation. If a right-positive `yawRate` or lateral velocity were wanted
instead, that would require changing the contract's yaw/lateral frame rather
than a code bug; the implementation follows the contract as written.

## Audit table

`Before` is the implementation before this fix; `After` is this tree.
`Forward` and steering-angle positive-right are the only convention choices
that differ from raw Rapier axes.

| Quantity | Location | Contract sign / convention | Before | After | Conversion (single place) |
| --- | --- | --- | --- | --- | --- |
| `yaw` | `state` (`yawOf(q)`) | Yaw about +Y, 0 facing +Z; positive left | Positive left | Positive left | `atan2(2(xz + wy), 1 - 2(xx + yy))`, unchanged |
| `localVelocity.forward` | `state` (`longitudinal`) | Positive forward; negative reverse | Positive forward | Positive forward | Project velocity on heading forward axis, unchanged |
| `localVelocity.lateral` | `state`, obs index 1 `lateralSpeed` | Positive left (docs/rl-env.md; contract left-positive direction) | Positive left | Positive left | `cos(h) vx - sin(h) vz` is the car-left component; obs passes it through unchanged |
| `yawRate` | `state`, obs index 2 `yawRate` | Derivative of yaw about +Y; positive left (right turn negative) | Positive left (`body.angvel().y`) | Positive left | Raw +Y angular velocity already contract sign; obs passes through unchanged |
| `steeringAngle` | `state`, obs index 3 `steeringAngle` | Positive right, same sign as steering action | **Positive left** (raw `controller.wheelSteering` mean; right steer gave negative) | Positive right | Negated once in `readState` (`src/rl/state.js`); obs passes through unchanged |
| `steering` action (`action[0]` / `lastSteer`) | `actionMapper`, `state` last action via obs index 4 `lastSteer` | `-1` full left to `+1` full right; positive right | Positive right | Positive right | Mapper keeps sign; physics `steering` control is also positive-right (vehicle negates wheel target internally); obs passes `lastAction[0]` through unchanged |
| `throttleBrake` action (`action[1]`) | `actionMapper`, obs index 5 `lastThrottleBrake` | Positive throttle, negative brake, zero coast | Contract split into unsigned `throttle`/`brake` | Same | `throttle = max(throttleBrake,0)`, `brake = max(-throttleBrake,0)`; no sign flip |
| `steering` physics control (mapper output) | `actionMapper` → `env.step({steering})` | Positive right (vehicle "positive steering turns right") | Positive right | Positive right | No sign flip; rate limit preserves sign |
| `throttle`, `brake` physics controls | `actionMapper` output | Non-negative magnitudes | Non-negative | Non-negative | No sign flip |
| `lateralOffset` | `lapProgress.update`, obs index 6 `lateralOffsetRatio`, reset option | Positive left of centreline (car right is negative) | Positive left | Positive left | Dot offset with centreline left normal `(cos h, -sin h)`; obs ratio preserves sign |
| `headingError` | `lapProgress.update`, obs indices 7 `sin` / 8 `cos` | Positive car pointing left of tangent (right is negative) | Positive left | Positive left | `wrap(carHeading - trackHeading)`; sin/cos preserve the sign relationship |
| `curvature` | `centreline.curvatureAt`, obs indices 9-14 | Positive left turn | Positive left | Positive left | Stored centreline curvature; obs uses same sign for `curvature * lookahead` |
| `wrongWay` | `lapProgress.update` | Boolean, no sign | Boolean | Boolean | `abs(headingError) > pi/2`; no sign change |
| `wheelSlip[].ratio`, `wheelSlip[].angleRad` | `state` diagnostics | Not defined in contract; raw physics wheel diagnostics | Raw | Raw | Passed through; not used by observation/reward/termination signs |
| `position.{x,y,z}` | `state` | World coordinates, no sign convention | Direct world | Direct world | Passed through |
| `progressM`, `s`, `sMax`, `laps` | `env`, `lapProgress` | Non-negative progress/counts | Non-negative | Non-negative | Clamped/monotonic, no sign flip |

## Full steering sign check

Driving the training environment with full throttle and held steering for one
second from `startS = 300` (right = physics control `steering = +1`, left =
`-1`) produces the expected contract signs:

| Signal | Right steer | Left steer |
| --- | --- | --- |
| `yaw` | negative (turns right) | positive (turns left) |
| `yawRate` (obs 2) | negative | positive |
| `steeringAngle` (obs 3) | positive (right) | negative (left) |
| `localVelocity.lateral` (obs 1) | negative (slides right) | positive (slides left) |
| `lateralOffsetRatio` (obs 6) | negative (right of centreline) | positive (left of centreline) |
| `headingError` sin (obs 7) | negative (points right of tangent) | positive (points left of tangent) |

These signs are checked end-to-end in `tests/rlSigns.test.js`.
