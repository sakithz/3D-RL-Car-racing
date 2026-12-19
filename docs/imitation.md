# Imitation track: a full lap from the speed-profile bot

Goal: a policy of the 19 contract observations that drives a whole standing lap of Spa. Reinforcement learning on segments
(E1 to E6, [experiments.md](experiments.md)) learned two stretches but not a lap. Here the speed-profile lap bot
(standing lap **169.87 s**) is the teacher.

Code is in `python/imitation/` (run from `python/` as `python -m imitation.<module>`):

| Module | What it does |
| --- | --- |
| `config.py` | Every number of the track, with units: `RECORDING`, `PRETRAIN`, `LAP`, `DAGGER`. |
| `record.py` | 3.1: records (observation, bot action) pairs through the real contract environment, with noise bursts. |
| `dataset.py` | The `.npz` file, split by whole episodes. |
| `pretrain.py` | 3.2: regression of the 2x256 MLP on the bot's actions (MSE and Huber). |
| `evaluate.py` | One evaluation of a checkpoint: Kemmel and Les Combes (50 perturbed starts each), 20 random laps, 20 standing laps. |
| `dagger.py` | 3.3: DAgger iterations with evaluation after each. |
| `quality.py` | Part 4: quality report of a lap policy. |
| `lap_eval.py`, `starts.py` | Whole-lap starts and summaries. |

The teacher is `tools/lib/referenceTeacher.js`. It reads the same track data as the environment, not the 19 observations, so it
can label any state a learner reaches. The worker setting `teacher: true` returns that label in `info.teacherAction`
(`info.nextTeacherAction` on the row where an episode auto-resets).

Definitions used below:

- **Standing start**: the real start line, speed 0, with a seeded lateral offset (up to 0.5 m) and heading offset (up to 1 degree), so 20 runs are 20 different starts.
  A lap episode ends as `segmentDone` one lap length (6,698 m) after its start, time limit 400 s.
- **Random lap start**: a random place on the lap, speed 0 to 25 m/s, perturbed pose, one lap long.
- Seeds: lap tests use `EVALUATION.lap_test_seeds` (20270401 standing, 20270402 random). "Fresh" starts add 1000 to them. The held-out seed of the fine-tune (20270201) is another one.
- A policy is **deterministic** in every evaluation, with the observation normalisation of its own checkpoint.

## Which code each run used

The runs were launched from the working tree on top of `1e91380`, before the files were committed one by one; the committed files below have the content the runs used (later edits to them are tests, docstrings and the `--lap-episodes`/`--seed-shift`/observer additions).

| Run | Commits |
| --- | --- |
| Recording (3.1) | `0542984` (config), `1ebde54` (record) |
| Pretraining (3.2) | the `1e91380` series (`pretrain.py`, `dataset.py`) |
| Evaluation of every checkpoint | `1c376c8` (`evaluate.py`) on `1e91380` |
| DAgger (3.3) | `5e12768` |
| E6 fine-tune (3.4) | `19c8a29` (`train.py`, held-out laps), `420839a` (config) |
| Quality report (Part 4) | `fbc25dd`; the observer hook is in `python/racing_env/heldout.py` of this series |

## 3.1 Recording

`python -m imitation.record` (config `RECORDING`). The bot drives the real contract environment from random starts (anywhere on the lap, 0 to 35 m/s),
and the action given to the environment gets noise **bursts**: with probability 1/90 per decision, a burst of 5 to 15 decisions with one steering offset of the episode's
level (standard deviation 0, 0.002, 0.005 or 0.01 in action units, throttle/brake noise 10 times that). The recorded label is always the **clean** bot action for the
state reached, so the data contains the recoveries from the noise with the right answer. Only episodes that end by the 120 s time limit are kept ("clean").

Continuous noise was tried first and rejected: the bot is only marginally stable (its own recorder uses a standard deviation of 0.001), and correlated or white noise at 0.005 or more
crashed 96 to 100% of the 120 s episodes, which leaves no data. Short bursts at these tiny levels keep 55% of the episodes.

| | |
| --- | --- |
| Samples | **300,600** from **167 clean whole episodes** (304 episodes started) |
| Clean share | 55.0% overall: noise 0: 88.7%, 0.002: 65.7%, 0.005: 49.4%, 0.01: 28.6% |
| Other endings | `left-road` 124, `wall` 13, none by `no-progress`/`wrong-way` |
| Samples by noise level | 0: 99,000, 0.002: 82,800, 0.005: 72,000, 0.01: 46,800 |
| Steer (action) | mean 0.011, standard deviation 0.071, range -0.59 to 0.56 |
| throttleBrake (action) | mean 0.381, standard deviation 0.604, range -1 to 1 |
| Braking zones (throttleBrake below -0.3) | **21.3%** of samples |

The bot's "completion rate" here is the clean share: the recording episodes are 120 s long, shorter than its 169.87 s lap, so none of them completes a lap.
The file is `runs/imitation/data.npz` (git-ignored, 21 MB; README beside it).

## 3.2 Pretraining

The same 2x256 tanh network as PPO, regression of the action mean, 60 epochs, batch 1,024, Adam 1e-3 decayed to 1e-5, observation statistics (VecNormalize) from the recorded observations.
Validation is 17 whole held-out episodes (30,600 pairs); training is 270,000 pairs.

| Loss trained on | Validation MSE | Validation Huber (delta 0.1) | Training MSE |
| --- | ---: | ---: | ---: |
| MSE | 0.00027 | 0.00012 | 0.00025 |
| Huber | 0.00028 | 0.00012 | 0.00030 |

Pretrained policy alone, deterministic (`runs/imitation/pretrain/{mse,huber}`):

| Policy | Kemmel (50) | Les Combes (50) | 20 random laps | 20 standing laps |
| --- | --- | --- | --- | --- |
| MSE | 50/50, 21.86 s (bot 21.78) | **25/50**, 20.48 s (bot 20.40) | 0/20 | 0/20 |
| Huber | 50/50, 21.83 s | 1/50 | 0/20 | 0/20 |

Where they fail: Combes at s about 2,210 m (the exit of the chicane sequence), 7 to 9 s after the start, `left-road` and `wall`; the standing laps of the MSE policy at s 3,589 m
(14 of 20; after 97.5 s) or 3,042 m; the Huber policy's standing laps at s 921 m (29 s). A regression policy that is accurate on the bot's own states (validation MSE 0.0003) still leaves the
road, because errors compound: it never saw the states after its own mistakes. That is what DAgger addresses.

## 3.3 DAgger

Three iterations from the MSE policy (`python -m imitation.dagger`). Each iteration drives the **current** policy for 100,000 decisions (25% standing starts, 75% random
starts; the bot's action is executed instead of the policy's with probability beta = 0.5, 0.25, 0.125), labels every visited state with the bot's clean action, adds them to the pool
(the recording plus all iterations) and retrains 30 epochs from the current weights at learning rate 3e-4 (decayed to 1e-5). After each iteration the policy alone is evaluated on all four tasks.
The observation normalisation of the starting policy is kept.

| After iteration | Pool | Kemmel | Combes | 20 random laps | 20 standing laps |
| ---: | ---: | --- | --- | --- | --- |
| 1 | 400,600 | 50/50, 21.77 s | 7/50 | 0/20 | 0/20 (19 fail at s 4,100 to 4,199) |
| **2** | 500,600 | 50/50, 21.79 s | **49/50**, 20.54 s | **7/20**, 169.31 s | **14/20**, 170.04 s (best 169.87 s) |
| 3 | 600,600 | 50/50, 21.83 s | 49/50, 20.55 s | 0/20 | 0/20 (16 fail at s 3,500 to 3,599) |

**It took 2 iterations to complete a full standing lap** (14 of 20 at iteration 2). Iteration 3 is worse again: 0 laps. I do not know why; it is one seed, and a retrain that continues
from the previous weights can lose a corner it had. The three iterations are all that was asked for, so this was not investigated further.

**Selection caveat.** Iteration 2 is chosen by the lap tests that are also reported above. To check it on starts it was not chosen on, it was run on **50 fresh standing starts and 50 fresh random laps**
(seeds + 1000):

| Fresh starts | Completed | Mean time | Best | Ends |
| --- | --- | --- | --- | --- |
| 50 standing laps | **32/50 = 64%** | 170.02 s (bot 169.87) | 169.87 s | the 18 failures are all `wall` at s 6,450 to 6,549 m |
| 50 random laps | 31/50 = 62% | 169.25 s | 166.99 s | 11 of 19 failures at s 6,500; others at 250, 850, 2,750, 3,050, 4,200 m |

The best policy is `models/imitation-dagger2/` (checkpoint, normalisation and ONNX). It matches the bot's standing lap time to within 0.15 s on the laps it completes.
All of its standing-start failures are at one place, s about 6,500 m (the last corner before the start line); Part 4 below maps it.

## 3.4 PPO fine-tune from the imitation policy: it does not work

`python/experiments/e6-lap-finetune.json`, warm start from DAgger iteration 2: 1,000,000 steps (8 envs x 500), learning rate 1e-4 decayed to 1e-5, `ent_coef` 0.001, `log_std` set to -1.5
(standard deviation 0.22), `noProgressIsFailure` on, full-lap random starts (20% standing, speed 0 to 25 m/s, 200 s limit), held-out callback with whole laps (8 standing and 8 random starts,
every 100,000 steps, early stop as before). Run at the commit that adds `e6-lap-finetune.json` and the lap held-out mode; 55 minutes.

| | |
| --- | --- |
| Held-out completion (min of standing and random) | **0% at every one of 10 evaluations**, from 100k to 1M steps |
| Standing starts, held-out | 8/8 end `no-progress` at every evaluation: the car does not leave the start line |
| Training | mean episode progress 497 m (60k) to 1,032 m (720k), best 2,580 m; 2,451 episodes ended `left-road` 1,533, `wall` 383, `no-progress` 364, `wrong-way` 171; 0 laps |
| Final test of the `best` (100k) and `final` checkpoints, 20 standing laps | **0/20 each**, all `no-progress` at s 150 to 250 m |
| Final test, 20 random laps | 0/20 each (`left-road` mostly, at Les Combes s 2,150 to 2,250 and s 3,500 to 4,650) |

So PPO did not keep the imitation policy and did not improve it: within the first 100,000 steps the policy stopped leaving the line, and nothing in the following 900,000 recovered it.
The held-out score could not select anything better than the first evaluation (also 0%), so **the best checkpoint of the track stays DAgger iteration 2**. I did not tune the fine-tune to rescue it
(the settings are the ones asked for). Likely causes, not tested: the exploration noise (standard deviation 0.22 is about 3 times the validation error scale of the policy and 30 times the bot's own tolerance of 0.001 to 0.01),
the value function starting from nothing, and the 4,000-step rollouts being dominated by short failed episodes. A fine-tune would need a much smaller `log_std` (for example -3.5) and a value-function warm-up first.

## 3.5 Export and parity

`python/export_onnx.py models/imitation-dagger2` writes `policy.onnx` (observation normalisation baked in; 1,000 samples agree with SB3 to 9.5e-7). It is copied to `public/policies/imitation-dagger2.onnx`
and listed in `src/ai/policyCatalog.js`. `tests/policyParity.trained.test.js` runs the WASM runtime against fixtures made by `python/parity_fixture.py`:

| Policy | 1,000 observations, max action error | Closed loop, 500 decisions: peak action error | Peak progress drift |
| --- | ---: | ---: | ---: |
| `e3b-combes` (2 episodes from Combes and Kemmel starts) | within 1e-4 (limit) | 1.6e-4 | 2.6 mm |
| `imitation-dagger2` (a standing start) | within 1e-4 (limit) | 3.1e-3 (in a braking zone) | 2.2 mm |

The closed-loop limits are 1e-2 in action and 1e-2 m in progress (the demo policy's 1e-3 does not hold for a trained policy, whose tiny floating-point differences are fed back through the physics for 500 decisions);
terminations must match exactly.

## Browser

See "Part 2" in [experiments.md](experiments.md): policy choice (`?policy=`), "Start at segment", the HUD line, the ghost replay and the 10 production-build runs.

## Part 4: quality of the best full-lap policy

`python -m imitation.quality ../models/imitation-dagger2 --out ../runs/imitation/quality`: 20 standing and 100 random-start laps from seeds nobody picked the policy on (lap seeds + 2000),
every decision recorded. Data: `docs/experiments/part3/quality.json`, plot `docs/experiments/part3/speed-vs-s.png`.

| | 20 standing laps | 100 random laps |
| --- | --- | --- |
| Completed | **15/20 = 75%** | 55/100 = 55% |
| Mean lap time (completed) | 170.05 s, best 169.93 s; **+0.18 s vs the bot's 169.87 s** | 169.21 s (random starts carry speed), best 167.53 s |
| Endings | 5 `wall` | 32 `wall`, 13 `left-road` |
| Decisions with a wheel off asphalt | **0.34%** (50,742 decisions) | 0.47% (179,585 decisions) |
| Mean absolute lateral offset (share of the half-width) | 0.025 | 0.028 |
| Largest absolute lateral offset | 1.0 (the observation is clipped there) | 1.0 |
| Decisions at or beyond the road edge | 0.02% | 0.06% |

The policy drives like the bot: on the road, on the centre line, at the same lap time. (E3b, the fastest RL policy, had 35.6% of its decisions off asphalt on Kemmel.)

### Failure map (the 120 laps)

Where an episode ended (lap distance s, 100 m bins; the lap is 6,698 m):

| s of the failure (m) | Standing | Random | Reason |
| --- | ---: | ---: | --- |
| 6,500 to 6,599 | **5** | **32** | `wall` (the last corner before the start line) |
| 2,100 to 2,299 | 0 | 4 | `left-road` (the exit of the Les Combes sequence) |
| 4,200 to 4,399 | 0 | 4 | `left-road` |
| 2,700 to 2,799 | 0 | 2 | `left-road` |
| 200 to 299, 3,000 to 3,099, 4,800 to 4,899 | 0 | 1 each | `left-road` |

32 of the 45 random-lap failures and all 5 standing failures (and all 18 of the earlier 50 fresh standing starts) are `wall` at s 6,500 to 6,599. At that place, failed and completed laps
are not different in speed (46.2 and 46.1 m/s in the 50 m before it, the bot's target 44.9) but in line: the laps that fail are **0.37 of the half-width to the left** at s 6,500 (0.33 at 6,550), the laps that complete
are 0.01 (`approach_speed_by_outcome` in `quality.json`). So the policy enters the chicane with a position error and hits the wall: a steering error, not an overspeed. (The failed laps are also slower
before 6,350, 44 to 51 m/s against 53, but that group contains random starts that began shortly before, still accelerating.)

![speed against s](experiments/part3/speed-vs-s.png)

The grey line is the bot's target speed profile (a standing start begins at zero, so the first 300 m differ), the green line is the policy's mean speed per 100 m over the completed standing laps.
It follows the profile through every braking zone and top-speed stretch; the bins are 100 m, so narrow peaks of the profile (for example at s 250, 2,200, 2,900, 4,250) are averaged flat.

### Three changes worth trying (proposed, not implemented)

1. **Targeted DAgger with a held-out selection.** 71% of random-lap failures and 100% of standing failures are in one 100 m bin, and iteration 3 of DAgger lost the whole lap that iteration 2 had.
   Start a share of the DAgger episodes 200 to 500 m before s 6,500 (and before the other failure places: 2,100, 4,200), add at least 5 iterations, and pick the iteration by a held-out lap score on seeds
   that are not reported. Expected: the chicane stops being the one place that ends 75% of the laps.
2. **Before any PPO fine-tune, warm up the critic and cut the exploration noise.** E6 collapsed to standing still within 100,000 steps at `log_std` -1.5 with a critic that had never seen a return.
   The failure map says the imitation policy needs a few small corrections, not a new policy. Fit the value function on returns from the imitation policy's own laps first (policy frozen), then
   fine-tune with `log_std` around -3.5 and a 20 to 40 point early stop against the imitation score (so it can only keep or improve it).
3. **A small off-asphalt penalty, for the reinforcement-learning runs only.** The imitation policy is already at 0.3 to 0.5% off asphalt, so it does not need one. E3b (RL, crash penalty 5) ran 35.6% off asphalt on Kemmel,
   and any RL fine-tune that starts to drift from the bot's line will do the same; a penalty of the size of one decision's progress reward on every decision with a wheel off asphalt keeps it near the bot's behaviour.

Not supported by this failure map: **speed-above-safe-limit shaping** with the required-speed observation (failures are not faster than completions at the failure place; the line is the problem) and
**a longer horizon** (the failure is a steering error 50 to 100 m before the wall, well inside a discount horizon of 100 decisions, 6.7 s, at gamma 0.99).
