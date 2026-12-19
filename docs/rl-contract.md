# RL interface contract

This contract freezes the interface between the headless Node environment, the
Python training bridge, and the observation, reward and termination code. Units
are metres, seconds and radians unless stated. Absolute yaw is measured about
+Y with zero facing +Z and positive yaw pointing left. Forward velocity is
positive forward. Lateral offset is positive left of the centreline, heading
error is positive left of the tangent, and curvature is positive for a left
turn. Steering control, steering angle, yaw rate and lateral velocity are
right-positive. The yaw-rate sensor reports right turns as positive, using
the negative of the physics angular velocity about +Y.

## Decision rate

- One decision = **4 physics ticks** (`4 / 60 s = 1 / 15 s`, about **15 Hz**).
- The same controls are held for all 4 physics ticks of a decision.
- A 120 s time limit is therefore **120 s x 15 decisions/s = 1,800 decisions**.

## Action

- One action is 2 continuous values in `[-1, 1]`: `[steer, throttleBrake]`.
- `steer`: `-1` full left to `+1` full right; `0` is straight.
- `throttleBrake`: `> 0` is throttle with magnitude `throttleBrake`; `< 0` is
  brake with magnitude `|throttleBrake|`; `0` is coasting.
- The action layer applies a steering rate limit:
  `|steer_t - steer_{t-1}| <= 0.25` per decision
  (config key `steerRateLimitPerDecision` in the action layer, owned by persons
  2 and 4). The rate limit is applied after clipping the requested action to
  `[-1, 1]`.

## Observation

The observation is a flat float vector of length **19**, with no absolute
position. Every element is divided by its scale and clipped to its clip range.
All elements use `[-1, 1]`, so `obsLow` is 19 copies of `-1` and `obsHigh` is 19
copies of `1`. Non-finite inputs are treated as `0` before normalisation.

Let `s` be `progressInfo.s`, `lastAction` be the previous decision's action
(`[steer, throttleBrake]`, zero on reset), `halfWidthsAt(a)` return
`{left, right}` (metres), and `curvatureAt(a)` return signed curvature in
`1/m` (positive left). Look-ahead arc lengths are evaluated at `s + d` using
the track API's wrapping.

| Index | Name | Raw quantity | Unit | Scale (divide raw by) | Clip |
| ---: | --- | --- | --- | --- | --- |
| 0 | `forwardSpeed` | `state.localVelocity.forward` | m/s | `80` m/s | `[-1, 1]` |
| 1 | `lateralSpeed` | `state.localVelocity.lateral` | m/s | `20` m/s | `[-1, 1]` |
| 2 | `yawRate` | `state.yawRate` | rad/s | `2` rad/s | `[-1, 1]` |
| 3 | `steeringAngle` | `state.steeringAngle` | rad | `0.6` rad | `[-1, 1]` |
| 4 | `lastSteer` | `lastAction[0]` | normalised action | `1` | `[-1, 1]` |
| 5 | `lastThrottleBrake` | `lastAction[1]` | normalised action | `1` | `[-1, 1]` |
| 6 | `lateralOffsetRatio` | `progressInfo.lateralOffset` | m | local road half-width at `s`, mean of left and right, minimum `1` m | `[-1, 1]` |
| 7 | `headingErrorSin` | `sin(progressInfo.headingError)` | dimensionless | `1` | `[-1, 1]` |
| 8 | `headingErrorCos` | `cos(progressInfo.headingError)` | dimensionless | `1` | `[-1, 1]` |
| 9 | `curvature10` | `curvatureAt(s + 10) * 10` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 10 | `curvature20` | `curvatureAt(s + 20) * 20` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 11 | `curvature40` | `curvatureAt(s + 40) * 40` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 12 | `curvature80` | `curvatureAt(s + 80) * 80` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 13 | `curvature160` | `curvatureAt(s + 160) * 160` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 14 | `curvature300` | `curvatureAt(s + 300) * 300` | rad (angle ahead) | `3` rad | `[-1, 1]` |
| 15 | `halfWidthLeft40` | `halfWidthsAt(s + 40).left` | m | `10` m | `[-1, 1]` |
| 16 | `halfWidthRight40` | `halfWidthsAt(s + 40).right` | m | `10` m | `[-1, 1]` |
| 17 | `offAsphaltFraction` | count of `state.surfaces` entries not equal to `'asphalt'` divided by the number of wheels (`4`) | fraction of wheels | `1` | `[-1, 1]` |
| 18 | `requiredCornerSpeed` | `min(80, sqrt(9 / maxAbsCurvatureAhead))`, with `maxAbsCurvatureAhead = max(|curvatureAt(s + d)|)` over the six look-ahead distances `10, 20, 40, 80, 160, 300` m; when that maximum is `0`, use `80` | m/s | `80` m/s | `[-1, 1]` |

Element 18 is included as the optional required-speed-for-the-next-corner extra:
it is derived cleanly from the same curvature look-aheads with a lateral
acceleration limit of `9 m/s^2` (`maxLateralAccelMps2`) and a speed cap of
`80 m/s` (`requiredSpeedMaxMps`). It is the speed at which the largest curvature
ahead can be taken at that lateral acceleration limit.

Total observation length: **19**.

The observation builder config holds every number above with units in
`src/rl/obsBuilder.js` (`OBSERVATION_CONFIG`). The vector order and handshake
`obsLow`/`obsHigh` must match this table.

## Reward

Reward is computed in Node by `src/rl/reward.js`; all weights live in one config
object, `REWARD_CONFIG`, with units. On each decision:

| Term | Config key | Value | Applied as |
| --- | --- | --- | --- |
| New best progress | `progressScale` | `0.01` reward/m | `+0.01 * progressDeltaM` |
| Time | `timePenaltyPerDecision` | `0.001` reward/decision | `-0.001` every decision |
| Steering change | `steerChangePenalty` | `0.005` reward per unit steering change | `-0.005 * |steer_t - steer_{t-1}|` |
| Crash | `crashPenalty` | `25` reward per crash | `-25` once when the episode terminates for `left-road`, `wall`, `flipped`, `wrong-way` or `no-progress` |
| Lap | `lapBonus` | `5` reward/lap | `+5` per lap completed on the transition |

`progressDeltaM` is the metres of new best progress only (`progressInfo.progressDelta`
from the lap tracker; old ground driven again gives 0). A time-limit truncation does
not take the crash penalty. A no-progress timeout does (see Termination): a stall must never cost less than a crash.

### Crash penalty arithmetic

A typical episode lasts the 120 s time limit, which is
`120 s x 15 decisions/s = 1,800 decisions`.

- Worst-case time penalty over a whole episode: `1,800 x 0.001 = 1.8`.
- Maximum steering change in one decision is `|-1 - 1| = 2`, so worst-case
  steering penalty over a whole episode: `1,800 x 0.005 x 2 = 18.0`.
- Worst-case sum of time and steering penalties: `1.8 + 18.0 = 19.8`.
- Crash penalty: `25.0`.

`25.0 > 19.8` by `5.2`, so even a car that changes steering by the maximum
amount every single decision for the rest of a full episode loses less by
seeing out the episode than by crashing. With normal steering changes the gap
is larger, and the car also forgoes any future progress and lap bonuses when it
crashes.

## Termination

`src/rl/termination.js` names every reason; the reason name goes into
`info.termination` and is `null` while the episode runs. Terminated reasons take
precedence over truncated reasons.

**Terminated** (`terminated = true`, reason in `TERMINATION_CONFIG`):

| Reason | Rule |
| --- | --- |
| `left-road` | All 4 wheel contact points are beyond the road edge plus `offRoadMarginM = 0.5 m` on the same side (all beyond the left half-width plus margin, or all beyond the right half-width plus margin), or `state.isLost` is true. Wheel lateral offsets are derived from `progressInfo.lateralOffset`, `progressInfo.headingError` and the car wheel geometry (`wheelHalfBaseM = 1.226 m`, `wheelHalfTrackM = 0.804 m` for the default Porsche; the env supplies the car's geometry). |
| `wall` | `state.wallHit` is true on this decision after an impact with a wall, guardrail, invisible edge barrier, tyre stack, tree or lamp post. Landings have a separate impact type. |
| `flipped` | `state.flipped` is true (car upside down past the rollover limit). |
| `wrong-way` | `progressInfo.wrongWay` is true continuously for more than `wrongWayThresholdS = 1.0 s`; the timer resets when the car points the right way again. |
| `no-progress` | No new best progress of at least `noProgressMetres = 1.0 m` has been made in `noProgressWindowS = 5.0 s`. Creeping forward by less than 1 m does not reset the window. It is a terminated reason with the crash penalty and keeps the name `no-progress`. Rationale: a stall must never cost less than a crash, or a policy can learn to park before a corner. The contract's first version made it a free truncation (`noProgressIsFailure = false`); the worker setting still restores that. |

**Truncated** (`truncated = true`):

| Reason | Rule |
| --- | --- |
| `time-limit` | Elapsed simulated time reaches `timeLimitS = 120 s`. |

`tickSeconds = 1 / 60 s` for all tick-based counters. A symmetric race is
avoided by checking terminated rules before truncated rules.

## Bridge protocol

Newline-delimited JSON, one request and one response per line, over the worker's
stdin/stdout. Diagnostics go to stderr. `obs` is an array of observations (one
per env, each a length-19 array). `nEnvs` is the number of parallel envs in the
worker.

- Handshake:
  - request: `{"type":"hello"}`
  - response: `{"type":"ready","nEnvs":N,"obsSize":19,"actionSize":2,"obsLow":[...],"obsHigh":[...]}`
    where `obsLow` is 19 values of `-1` and `obsHigh` is 19 values of `1`.
- Reset:
  - request: `{"type":"reset","seeds":[...],"options":[...]}` (`seeds` and
    `options` optional; `seeds` and `options` are per-env arrays of length
    `nEnvs`). A seed is passed to the env's RNG; options are the env reset
    options (`startS`, `lateralOffset`, `headingOffset`, `speed`).
  - response: `{"type":"reset","obs":[[...]],"info":[...]}`. Each info entry is
    `{"termination":null,"progress":0,"sMax":0,"laps":0,"lapTime":0}`.
- Step:
  - request: `{"type":"step","actions":[[steer,throttleBrake],...]}` with one
    action per env, each clipped/validated to `[-1, 1]`.
  - response: `{"type":"step","obs":[[...]],"reward":[...],"terminated":[...],"truncated":[...],"info":[{...}]}`.
  - Each info entry is
    `{"termination": reasonOrNull, "progress": progressDeltaM, "sMax": metres, "laps": completedLaps, "lapTime": currentLapSeconds}`.
    `progress` is the new-best progress gained on that decision in metres;
    `sMax` is cumulative new-best progress since reset; `laps` is completed laps
    since reset; `lapTime` is the current lap's elapsed simulated seconds (0 on
    reset, resets when a lap completes, and on the completing step reports the
    completed lap's time).
  - Auto-reset happens inside the worker for finished envs: `obs` for that env
    is the new episode's initial observation, and the finished episode's last
    observation is placed in `info.terminalObs`. `terminated[i]` and
    `truncated[i]` describe the transition that just finished; `reward[i]` and
    `info[i]` describe that finished transition, not the new episode. For an
    env that did not finish, `info.terminalObs` is omitted.
- Close: `{"type":"close"}` disposes all envs and exits the worker with code 0
  (no response is required).
- If an environment throws during reset or step, the worker disposes that
  environment, creates a fresh one in its slot, and replies
  `{"type":"error","message":"Environment i failed and was restarted: ..."}`. The
  worker keeps serving; reset is required before the next step.
- Python reports a crashed worker as a `RuntimeError` with its pid, exit code and
  stderr tail. A worker that stops answering is killed and reported after the
  read timeout instead of hanging.

## Ownership and track API

- `src/track/*` (centreline, lapProgress) is person 6.
- `src/rl/env.js` (`createEnv`, reset, step, stepMany, state object) is person 3.
- `src/rl/worker.js` and `python/` is person 1.
- This contract, `src/rl/obs*.js` and `src/rl/reward*.js` are the observation /
  reward owner.
- `src/debug/` and `src/rl/actionMapper.js` are persons 2 and 4.

The track API relied on here (person 6):

- `loadCentreline()` returning the centreline data (`lapLength`, samples).
- `lapLength` in metres.
- `pointAt(s)` returning `{x, y, z, headingRad}`.
- `curvatureAt(s)` returning signed curvature in `1/m`.
- `halfWidthsAt(s)` returning `{left, right}` in metres.
- `edgeDistances(s, lateralOffset)` returning distance to each road edge in
  metres (negative means beyond that edge).
- `createLapProgress(centreline).update({x, z, headingRad, speed, dt})`
  returning `{s, sMax, progressDelta, laps, wrongWay, lateralOffset, headingError}`
  (plus `reset(startS)` for a new episode).

`src/rl/env.js` owns the step loop and state; the observation builder is a pure
function of `(state, progressInfo, lastAction)`, the reward is a pure function
of `(prevInfo, info, action, terminationReason)`, and the termination rules
take `(state, progressInfo)` plus the decision time step.
