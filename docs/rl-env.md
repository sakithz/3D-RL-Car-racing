# Headless training environment

`src/rl/env.js` drives the Spa car with no rendering, audio or DOM. It uses the same Rapier world and
car code as the game, so the vehicle handling is the same. The browser app and the training
environment differ only in the run profile.

## Run profiles

A profile is a set of flags in `PROFILES` in `src/config.js`. The physics and the track build read them.

| Flag | `human` (the game) | `training` (the environment) |
| --- | --- | --- |
| `training` (training driving rules) | no | yes |
| `assists` (live-game driving aids) | yes | no |
| `lamps` (road lamp posts exist) | yes | no |
| `damage` (impacts add damage and damage tyres) | yes | no |
| `tyreWear` (tyres wear as they work) | yes | no |
| `fixedGrip` (grip is the surface ratio times the grip scale only) | no | yes |
| `timeStepSeconds` (fixed physics step) | 1/60 | 1/60 |

- `training` is the existing training driving rules: no automatic braking when the pedal is released,
  and the episode ends on a rollover or off-map. The game keeps its own rules.
- `assists` is the live-game driving aids: the parking/release interlock, automatic braking on pedal
  release, speed-based steering limits and joystick shaping, extra angular damping, and rollover
  checkpoint recovery. With `assists` off the fixed training handling is used. AI drive turns them
  off unless Realistic mode is on; it keeps only the `isLost` off-map respawn, counted as a failure.
- `fixedGrip` means tyre temperature, tyre wear, wetness and tyre damage do not change grip in
  training. The surface ratios in `GRIP` and the grip scale still apply.
- Impacts are still detected in training, so `wallHit` works. Nothing is applied to the car:
  no damage score and no tyre or suspension damage.
- The step is fixed at 1/60 s in both profiles. The environment advances exactly one step per tick.

## API

```js
import { createEnv } from './src/rl/env.js';

const env = await createEnv({ scene });        // scene: the loaded track-collision scene
const first = env.reset({ startS: 300, lateralOffset: 0, headingOffset: 0, speed: 0, seed: 1 });
const next = env.step({ steering: 0, throttle: 0.5, brake: 0 });   // one physics tick
const run = env.stepMany({ steering: 0, throttle: 0.5, brake: 0 }, 60);
env.dispose();
```

- `createEnv(config)` is async, because Rapier must be initialised first. Config keys and defaults
  are in `src/rl/defaults.js`: `profile` ('training'), `car` ('porsche' or 'g63'), `seed` (1),
  `timeLimitS` (120), `noProgressWindowS` (5), `noProgressMetres` (1), `progress` ('lap').
- `env.reset(options)` starts an episode and returns the first state. Options are `startS` (metres along
  the lap), `lateralOffset` (metres, positive left), `headingOffset` (radians, positive left), `speed` (m/s along the
  heading, negative for reverse) and `seed`. Defaults are 0, and `seed` falls back to the config's.
  A reset rebuilds the car on the existing world; it does not rebuild the track.
- `env.step(controls)` advances one tick with `{ steering, throttle, brake }` and returns the state.
  Steering and throttle are in [-1, 1], with positive steering turning right.
  Brake is in [0, 1]. Out-of-range values throw a `RangeError`.
- `env.stepMany(controls, ticks)` advances up to `ticks` ticks with the same controls. It stops early when
  the episode ends. It returns `{ state, terminated, truncated, ticks }`, where `state` is the last state,
  `terminated` and `truncated` say whether anything ended in between, and `ticks` is the number run.
- `env.state()` returns the most recent state without stepping.
- `env.snapshot()` returns the raw position, rotation (quaternion) and both velocities as numbers. It is
  for checks and debugging; the training state does not include it.
- `env.dispose()` frees the Rapier world. Calls after that throw.

After an episode ends (`terminated` or `truncated` is true), `step` throws until `reset` is called.

## State

`env.reset`, `env.step`, `env.stepMany` and `env.state` return a plain object. It holds numbers,
booleans, strings and arrays only.

| Field | Type | Meaning |
| --- | --- | --- |
| `simTime` | number, s | Simulated time since reset (ticks × 1/60). |
| `position` | `{x, y, z}`, m | Body origin, which is the car's centre of mass, in world coordinates. |
| `yaw` | number, rad | Heading about +Y, with 0 facing +Z. Same convention as the centreline. |
| `localVelocity` | `{forward, lateral}`, m/s | Velocity in the car's frame. Positive forward and positive right. |
| `yawRate` | number, rad/s | Turn rate, positive for right turns. |
| `steeringAngle` | number, rad | Mean steer angle of the two front wheels. Positive to the right, the same sign as the steering input (docs/rl-contract.md): at 10 m/s, input +0.5 gave about +0.26. The lock depends on speed. |
| `wheelSlip` | array of 4 `{ratio, angleRad}` | Longitudinal slip ratio and slip angle, per wheel (front left, front right, rear left, rear right). |
| `surfaces` | array of 4 strings | Surface under each wheel: `asphalt`, `kerb`, `grass`, `gravel`, or `air` with no contact. |
| `flipped` | boolean | True when the car is upside down (the upright component of its up vector is below `ROLLOVER.uprightMin`). |
| `isLost` | boolean | True when the car is off the map (the physics ended the episode for off-map). |
| `wallHit` | boolean | True when this tick had an impact with a wall, guardrail, road closure, tyre stack, tree or lamp post. The RL termination evaluator reports `wall`. |
| `progressM` | number, m | Progress since reset, from the progress source. Not in the original list; added for reward design. |
| `terminated` | boolean | The episode ended because of the car: `isLost`, `flipped`, or damage (not possible in training). |
| `truncated` | boolean | The episode ended because of a limit: time limit or no progress. |
| `reason` | string or null | Why it ended: `off-map`, `rollover`, `damage`, `time-limit` or `no-progress`. Null while the episode runs. |

## Truncation

Two limits truncate an episode. Both are counted in whole physics ticks, so they are exact.

- **Time limit:** `timeLimitS` of simulated time (default 120 s, which is 7,200 ticks).
- **No progress:** no new best progress of `noProgressMetres` (default 1 m) in `noProgressWindowS` (default
  5 s, which is 300 ticks). A gain counts only when progress passes the previous best by that amount, so
  creeping forward by less than 1 m does not reset the window.

A terminal event from the car (off-map, rollover) is reported as `terminated`, and takes priority over
truncation on the same tick.

## Progress sources

The progress source sets `progressM` and feeds the no-progress limit. It is an object with two methods:

- `reset(startS, start)`: start a new episode. `start` is `{x, z}`.
- `getProgress(sample)`: metres of progress since reset, from `{x, z, headingRad, speed, dt}`. It never decreases.

Two are built in (`src/rl/progress.js`):

- `'lap'` (the default): the lap progress module, `src/track/lapProgress.js`, through `fromLapProgress`.
  Progress is the metres gained along the centreline.
- `'distance'`: the distance travelled, the sum of planar distance moved since reset.

## Start pose

`reset` places the car on the road with `src/track/centreline.js`. `startS` gives the centreline
position and heading at that distance along the lap. `lateralOffset` moves the car left of the
centreline. The height comes from a ray down onto the asphalt, so the wheels sit on the road.
`headingOffset` and `speed` set the yaw and the velocity. A position with no road beneath it throws
`No road ...` and the car is not moved.

## Reset and reproducibility

`reset` rebuilds the car on the existing Rapier world: its bodies, vehicle controller, tyres,
suspension, gearbox, damage and sensors. The track colliders are static and are kept. After a reset,
the car is in the same state as in a fresh world, so the same options and the same controls give
the same trajectory. `tests/rlReset.test.js` checks this: five resets in a row match a fresh world
at step 0 and after 1,000 steps, and so does a reset after a hard episode.

Rebuilding the whole world instead costs about 67 ms per reset on the machine used for
`npm run env:benchmark`; a car rebuild costs about 7 ms.

## Tests and benchmark

- `npm test` runs the `tests/rl*.test.js` and `tests/trainingProfile.test.js` files in CI.
- `npm run env:benchmark` prints steps per second for the physics and the environment, ms per reset,
  and ms per whole-world rebuild.
