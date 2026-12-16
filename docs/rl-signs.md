# RL sign-convention audit

Before refers to the pulled baseline. After describes this change. See the
[RL interface contract](rl-contract.md) for the observation order and scales.

| Value | Before | After | Where the sign is set |
| --- | --- | --- | --- |
| State `position.x/y/z`, progress sample `x/z` | Signed world coordinates, +Y up | Same | Raw body translation |
| State `yaw`, progress sample `headingRad`, reset `headingOffset` | Positive rotation toward the left, with zero yaw facing +Z | Same | `yawOf()` extracts yaw about +Y. Reset adds the heading offset to the track yaw. |
| State `localVelocity.forward`, obs 0, progress sample `speed`, mapper `forwardSpeedMps`, reset `speed` | Positive forward, negative reverse | Same | `longitudinal()` projects onto the car's forward axis. Observation scaling and conversion to km/h preserve sign. |
| State `localVelocity.lateral`, obs 1 | Positive toward the car's left | Positive toward the car's right | `readState()` negates the car-left projection from `longitudinal()`. Observation scaling preserves sign. |
| State `yawRate`, obs 2 | Positive turning left | Positive turning right | `readState()` negates the body angular velocity about +Y. Observation scaling preserves sign. |
| State `steeringAngle`, obs 3 | Positive right | Positive right | `readState()` already negates the mean of the two front wheels' Rapier steering angles. Observation scaling preserves sign. |
| Action `steer`, mapper `lastSteer` and output `steering`, obs 4 `lastSteer` | Positive right | Same | Mapper clips and rate-limits in the action convention. The vehicle converts the command to its Rapier wheel target internally. Obs 4 reads the supplied previous action. |
| Mapper steering change | Positive when the requested steer is further right than the previous applied steer | Same | Requested steer minus previous applied steer, clipped symmetrically |
| Action `throttleBrake`, obs 5 | Positive throttle, negative brake | Same | Mapper clips the combined request and splits it into magnitudes. A negative request gives positive brake magnitude. Obs 5 reads the signed previous action. |
| State `wheelSlip[].ratio` | Positive for positive longitudinal force demand, negative for negative demand | Same | Raw tyre diagnostic from `physics/tyres.js` |
| State `wheelSlip[].angleRad` | Positive wheel-local velocity toward the left | Same | Raw tyre diagnostic from `physics/tyres.js` |
| Progress signed arc-length delta and unwrapped travel | Positive in the lap direction, negative in reverse | Same | `lapProgress.update()` unwraps the projected difference across the lap seam, then clamps the signed step. |
| Progress `lateralOffset`, obs 6, reset `lateralOffset` | Positive left of the centreline | Same | `lapProgress.update()` projects onto the track's left normal. Reset uses the same normal to place the car. Obs 6 divides by a positive half-width. |
| Progress `headingError`, obs 7 `headingErrorSin` | Positive when the car points left of the tangent | Same | `lapProgress.update()` wraps car yaw minus tangent yaw. Obs 7 takes its sine. |
| Obs 8 `headingErrorCos` | Positive when facing within 90° of the tangent, negative when facing more than 90° away | Same | Cosine of heading error, with equal values for equal errors to either side |
| Centreline `curvatureAt()`, obs 9–14 | Positive left curve | Same | Observation builder multiplies by positive look-ahead distances and divides by a positive scale. |

State time and progress, the lap position and progress outputs, the mapper's
throttle and brake magnitudes, and obs 15–18 are non-negative. The observation
builder uses positive divisors and symmetric clipping for the signed values.
The progress adapter forwards the state sample and reads the high-water mark
`sMax`. The observation builder, progress adapter and action mapper have no
compensating negations to remove.

The full-steer regression in `tests/rlSigns.test.js` holds each command for one
second after starting at rest on the straight. It checks steering angle, yaw
rate and lateral velocity for positive right and negative left, and checks
lateral offset and heading error for positive left and negative right.
