# Full-lap RL verification

Method: pure PPO RL on the real contract environment, **staged curriculum with warm starts** (no demonstrations; see `docs/decisions-full-lap-rl.md`). The fixed policy is `runs/lap-polish2/final`.

## Lineage

Training code commit: `2feea9224034d104def5e99f324731a2ba0df1e1` (relevant paths unchanged through `12da688`). Config paths and full parent paths are in `docs/decisions-full-lap-rl.md`.

| Run | Parent (warm start) | Steps |
|---|---|---:|
| `post-e2/e2` | — | 1,000,000 |
| `lap-combes-2` | `post-e2/e2/final` | 1,000,000 |
| `lap-chain2600` | `lap-combes-2/final` | 1,000,000 |
| `lap-chain4500` | `lap-chain2600/final` | 1,000,000 |
| `lap-recovery` | `lap-chain4500/final` | 1,000,000 |
| `lap-approach` | `lap-recovery/final` | 1,000,000 |
| `lap-retain` | `lap-approach/96000` | 480,000 |
| `lap-stability` | `lap-retain/240000` | 2,000,000 |
| `lap-fine` | `lap-stability/1872000` | 192,000 |
| `lap-finish` | `lap-fine/final` | 1,000,000 |
| `lap-standing` | `lap-finish/528000` | 1,000,000 |
| `lap-combes-replay` | `lap-standing/144000` | 480,000 |
| `lap-refine` | `lap-combes-replay/final` | 96,000 |
| `lap-exit` | `lap-refine/48000` | 288,000 |
| `lap-balance` | `lap-combes-replay/final` | 1,000,000 |
| `lap-corner` | `lap-combes-replay/final` | 96,000 |
| `lap-corner2` | `lap-combes-replay/final` | 288,000 |
| `lap-corner-bus` | `lap-combes-replay/final` | 288,000 |
| `lap-corner-bus-slow` | `lap-combes-replay/final` | 384,000 |
| `lap-busstop` | `lap-corner-bus-slow/336000` | 192,000 |
| `lap-robust` | `lap-combes-replay/final` | 384,000 |
| `lap-polish` | `lap-corner-bus-slow/336000` | 288,000 |
| `lap-polish2` | `lap-corner-bus-slow/336000` | 288,000 |

## Results

Frozen verification config: `python/experiments/verify-fulllap.json` (committed before running). Normalization loaded with `training=False`; deterministic actions; 400 s limit.

| Test | Seeds | Completed | 95% Wilson | Mean (s) | Best (s) | Max (s) | Notes |
|---|---|---:|---|---:|---:|---:|---|
| Gate seed 20270401 (tuning-biased) | 20270401 | 50/50 | — | 190.061 | 188.867 | 191.133 | used for checkpoint selection; not independent |
| Fresh seed 20270402 | 20270402 | 50/50 | — | 189.960 | 188.600 | 191.267 | pre-verification fresh 50 |
| Set A standing | 20270511 | 199/200 | 97.22–99.91% | 190.021 | 188.467 | 191.400 | **PASS** (≥197); one `left-road` at s=4375.0 |
| Set B 2× standing perturbation | 20270512 | 49/50 | 89.50–99.65% | 190.050 | 188.467 | 191.400 | report-only; one `left-road` at s=4374.5 |
| Set C mid-lap every 1,000 m | 20270520+ | 9/35 | 14.16–42.07% | 187.548 | 186.533 | 189.333 | report-only; `wall` 17, `left-road` 7, `wrong-way` 2 |
| Set D two consecutive laps | 20270518 | 5/20 | 11.19–46.87% | 376.920 | 376.133 | 378.000 | report-only; both-lap completion; lap counter OK all 20 (lap 1 mean 189.733, lap 2 mean 187.187) |
| In-game 2-lap run, lap 1 | — | 1/1 | — | 203.950 | 203.950 | 203.950 | HUD 3:23.950; standing start, lights green, AI drive in headless Chrome |
| In-game 2-lap run, lap 2 | — | 0/1 | — | — | — | — | guardrail impact at 129 km/h ~1 s after lap wrap (s≈37 m); lap counter advanced to 2 correctly |
| In-game second standing start | — | 1/1 | — | 213.500 | 213.500 | 213.500 | HUD 3:33.500; standing start, lights green, lap 1 completed |

Set A early stop was not triggered. All 43 verification failures are in the packaged `failures.csv`; the summary CSV is `docs/full-lap-rl-results.csv`.

Set C per start distance completed / 5: 0 m → 2/5, 1000 m → 1/5, 2000 m → 3/5, 3000 m → 1/5, 4000 m → 2/5, 5000 m → 0/5, 6000 m → 0/5. Failures cluster just after the lap wrap (s≈37 m walls, s≈220 m left-road) and at the high-speed 6000 m start (crash within 1.5–18.4 s). Set D failures are all in lap 2 (12 walls at s≈37 m, 3 left-road at s≈220 m), while every run that finished lap 1 recorded the lap event correctly; the lap wrap and counter work, but the policy is not reliable on the second lap or on arbitrary mid-lap starts.

In-game comparison: both completed in-game standing-start laps recorded HUD times of 203.950 s and 213.500 s versus the simulator's ~190 s mean. Each run made 2,865 ONNX predictions; at 15 Hz (4 physics ticks per decision) that is **191.0 s** of driving decisions, matching the simulator (~190 s). The extra HUD time is the pre-green start-light period: the headless software renderer advances the light sequence with visual `dt` capped at 0.1 s while the fixed physics clock consumes full elapsed time, stretching the locked countdown that the HUD lap timer includes. The second run's consecutive lap crashed at the same lap-wrap guardrail location as Set D; no game code was changed for the measurement.

Lap time vs bot: the PPO policy completes the simulator lap in ~190 s versus the speed-profile bot's standing lap of 169.87 s (2:49.9), about **11.9% slower**.

## Not claimed / unmeasured

- Not bot-level speed (~12% slower).
- Not trained from scratch without guidance: every run uses curriculum warm starts.
- Gate-seed 20270401 results are tuning-biased; only fresh seed 20270402 and Sets A–D are independent.
- No reproducibility claim: training was not rerun.
- No physics-noise stress test (skipped) and no lap-time improvement claim.
- No generalisation beyond the tested starts: Set C mid-lap starts (25.7%) and Set D two-lap runs (25.0%) are poor despite the Set A standing-start pass.
- In-game reliability beyond one standalone standing-start lap is not claimed: the two-lap in-game run failed on lap 2. A third in-game lap or faster-than-real-time lap could not be run because the game clock advances real elapsed time with fixed 60 Hz physics and 4 ticks per decision; accelerating it would require changing the game loop.
