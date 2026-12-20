# Training experiments

Every training run, with the commit it ran on, exactly what changed and what came out. One change per
experiment, so the differences between results can be put down to that change.

The follow-up work (environment unification, a rerun of the same configs on merged `main`, shortcut checks, fixed-start
evaluation) is in [post-e2-report.md](post-e2-report.md).

Reproduce a run: `python python/train.py --config python/experiments/<name>.json --out runs/<name>`.
Summarise it: `python python/summarise_run.py runs/<name>`. The `runs/` folder is git-ignored; it holds
`progress.csv` (a line per 20,000 steps), `episodes.csv` (a line per episode), a checkpoint every 100,000
steps with `best-episode.json`, and TensorBoard logs.

## Setup common to E1, E1b and E2

| | |
| --- | --- |
| Date | 19 Dec 2026 |
| Git commit | `ae290c0` (before the merge of the teammates' work and their track-wall change) |
| Machine | AMD Ryzen 3 7320U, 4 cores, 7.2 GB RAM, Windows 11, CPU only |
| Simulation | 4 Node workers x 2 cars = 8 environments, `timeLimitS` 120, no-progress window 5 s / 1 m |
| PPO | seed 42, `n_steps` 500, batch 250, 4 epochs, learning rate 0.0003, SB3 defaults otherwise, MLP 256x256, observation normalisation |
| Steps | 1,000,000 per run, checkpoints every 100,000, log every 20,000 |
| Reward | `REWARD_CONFIG` from the contract (unchanged): 0.01/m progress, -0.001/decision, -0.005 x steering change, -25 crash, +5 lap |
| Starts | Segment mode on the Kemmel straight (below): start anywhere in the segment, 15 to 25 m/s, offset up to 30% of the half-width, heading up to 5 degrees |
| End of segment | Reaching s = 2121 ends the episode as `segmentDone`: a truncation, no crash penalty |
| Speed | 21 to 24 minutes per 1M steps, about 700 to 790 decisions per second |

### The training segment

`npm run track:segments` lists the straights. The longest stretch with a radius above 250 m (smoothed over
40 m) is **s 1108 to 2121, 1,013 m**: the Kemmel straight. It ends 60 m before an 18 m radius right-hand corner at s 2181
(Les Combes), the first braking zone after it. The only other stretch that ends at a corner is 442 m. The
choice is in `src/rl/trainingSegment.js` and a test checks it against the centreline.

Driving dead straight along it leaves the road after about 183 m, because even a 250 m radius needs steering.

### Reward arithmetic, measured before E1

| Policy on the segment | Decisions | Return | Progress | Ends by |
| --- | ---: | ---: | ---: | --- |
| Idle at the start line, standing | 75 | -0.075 | 0 m | no-progress |
| Brake to a stop from 20 m/s | 93 | +0.059 | 15 m | no-progress |
| Drive straight (coast, half or full throttle) | 81 to 184 | about -23.3 | 183 to 188 m | left-road |
| Full right lock | 15 | -24.8 | 18 m | left-road |

A crash after `d` metres is worth about 0.01 d - 25, so it only beats stopping (+0.06) beyond **d about 2,500 m**.
The segment is 1,013 m, worth at most +10.1, so on it **no crash can ever beat stopping**. Finishing it is worth
about +4 in the runs below (returns include the time and steering costs and the shorter starts).

## Results

### Curves

Mean episode progress (m) / share of episodes that ended `segmentDone`, in the 20,000-step window ending at each step.
Full curves are in each run's `progress.csv`.

| Step | E1 baseline | E1b crash penalty 2 | E2 exploration fixes |
| ---: | --- | --- | --- |
| 20k | 32 m / 3% | 30 m / 4% | 68 m / 9% |
| 100k | 55 m / 3% | 256 m / 0% | 514 m / 99% |
| 200k | 195 m / 2% | 449 m / 4% | 471 m / 100% |
| 300k | 255 m / 2% | 499 m / 7% | 441 m / 100% |
| 400k | 329 m / 0% | 448 m / 16% | 504 m / 74% |
| 500k | 508 m / 13% | 475 m / 45% | 515 m / 100% |
| 600k | 471 m / 59% | 518 m / 80% | 483 m / 98% |
| 700k | 529 m / 95% | 541 m / 94% | 502 m / 100% |
| 800k | 530 m / 100% | 490 m / 97% | 517 m / 100% |
| 900k | 426 m / 99% | 478 m / 96% | 442 m / 100% |
| 1,000k | 535 m / 99% | 465 m / 98% | 469 m / 100% |

How early each got going: the first window from which at least half the episodes stay `segmentDone` in every later window / the
first of five windows in a row at 90% or more: E1 580k / 660k, E1b 560k / 700k, E2 **40k / 60k**. (E1b had one early window at 58% at 340k that fell
back, so the first-window-at-50% figure of 340k is not the right one to read.)

### Termination counts, whole run

| Reason | E1 | E1b | E2 |
| --- | ---: | ---: | ---: |
| `segmentDone` (finished the segment) | 1,850 | 2,109 | 3,219 |
| `left-road` | 284 | 337 | 432 |
| `wall` | 32 | 31 | 34 |
| `no-progress` | 1,650 | 1,289 | 42 |
| `wrong-way` | 7 | 14 | 0 |
| `time-limit` | 5 | 7 | 0 |
| Episodes | 3,828 | 3,787 | 3,727 |

The last 300 episodes of each run: E1 296 `segmentDone`, 2 `left-road`, 1 `wrong-way`, 1 `no-progress`;
E1b 290 / 1 / 3 / 6; E2 **299 `segmentDone`, 1 `left-road`**. Mean return over the last five windows is about 3.4 to 5.3 in all three.

### Did E1 learn to idle?

It learned to **stop, not to idle**. In E1, `no-progress` was the majority ending in 26 of the 50 windows (from 40k to 560k),
and E1b in 23 (40k to 540k). E2 never had such a window. But none of the 1,650 (E1), 1,289 (E1b) or 42 (E2)
`no-progress` episodes made under 5 m of progress. They start at 15 to 25 m/s and braking alone rolls 15 m or more. The median
progress of a `no-progress` episode was **105 m in E1, 277 m in E1b and 477 m in E2**: the car drives part of the segment and then
stops where it cannot see how to continue, which is the stopping policy the arithmetic above predicts. E1 stayed in that
phase until about 560k steps. E1b, with a crash penalty of 2, left it at about the same time (560k). E2 skipped it.

### Gate A

**Passed.** The rule was mean progress clearly above 500 m by 1M steps, or `segmentDone` episodes appearing. `segmentDone`
episodes appeared in all three runs, in the first 20,000 steps, and made up 99% to 100% of the episodes by the end.

The 500 m figure is a poor yardstick here. Starts are uniform over the 1,013 m segment, so a perfect driver averages
**about 506 m** (half the segment), and all three runs sit at that ceiling (about 470 to 535 m in the last windows). It cannot be
exceeded, so the share of `segmentDone` is the number to read.

## The three experiments

### E1: baseline

Config `python/experiments/e1.json`, seed 42, 1,000,000 steps, 24 minutes. Short-segment starts only, nothing else changed: action
noise at SB3's default (log std 0, so std 1), entropy coefficient 0, no throttle bias.
Result: stops instead of crashing for the first 560k steps, then learns the segment. 1,850 of 3,828 episodes
finished it; 296 of the last 300.

### E1b: crash penalty 2

Config `python/experiments/e1b.json`, seed 42, 1,000,000 steps, 23 minutes. E1 with `crashPenalty` set to 2 in the worker settings
(`reward.crashPenalty`). The contract file is not changed. Break-even against stopping moves to about 205 m.
Result: **no clear effect**. It settles at 560k steps against E1's 580k, reaches 90% at 700k against 660k, and ends the same.
2,109 episodes finished the segment against E1's 1,850, and 290 of the last 300 against 296.

### E2: exploration fixes

Config `python/experiments/e2.json`, seed 42, 1,000,000 steps, 21 minutes. E1 plus `log_std_init` -1.0 (std 0.37), entropy
coefficient 0.001, and the action head's bias set so the starting mean throttleBrake is +0.5. Crash penalty back at the
contract's 25. Result: **learns the segment within 60,000 steps**. 3,219 of 3,727 finished; 299 of the last 300.

## Notes and cautions

- **One seed each.** E2's lead is large (60k against 660k steps to reach 90%), but a single seed per experiment cannot say how much of the
  rest is luck. The small E1 against E1b difference is within what a second seed could change.
- **Early `segmentDone` can be trivial.** A start within a few metres of s 2121 finishes at once, so a few percent of
  the early `segmentDone` episodes (the 20k windows) say little. Late in the run the share is 99% to 100%, which cannot be explained that way.
- **Training behaviour, not a deterministic test.** All numbers come from the stochastic training policy. The
  evaluation script starts from the real start line and not in the segment, so it was not used. A deterministic
  evaluation on the segment is still to be done.
- **The crash penalty.** The contract's 25 held up on this segment (E2 learned it fastest), but it is what keeps E1 parked for
  560k steps, and lowering it to 2 (E1b) did not change that, and its break-even distance of about 2,500 m is longer than the segment. It matters when the segment widens towards
  the whole 6,698 m lap. The contract is unchanged.
- **Walls.** The runs use the fixed wall detection (a hit on any tick of a decision counts), and the track collision of commit `ae290c0`. A later
  upstream change replaced the invisible edge walls with a visible La Source closure, so a rerun on the newest `main` can differ.
- **Replay.** `docs/replays/e2-900k-best-episode.json` is the furthest episode before the 900k checkpoint of E2: 505 decisions, from s 1116 at
  15.7 m/s the whole way to the end of the segment. Open the game with `?debug` and load the file in the debug panel. It reproduces in Node to
  1,006.6 m.

## Next

Gate A passed, so the next step is widening the segment in two steps (E4 and E5, 1M steps each, resuming from the previous
checkpoint), starting from E2's settings. The first step would add Les Combes and the next section, the braking zone this segment stops short of.
---

## Robustness, seed check and the widening attempt (Stage 1)

**Code:** every run in this section used commit `0786fd2` (pushed to `origin/main`), checked out in a worktree.
Runs were started with `python/train.py` and evaluated with `python/evaluate.py --perturbed`. Environment:
PyTorch 2.7.1, Stable-Baselines3 2.7.0, Node 26.1.0. The E2 training settings are unchanged
(`python/experiments/e2.json`).

**Checkpoint availability:** no `runs/` directory or `policy.zip` existed on this machine, so the E2 checkpoints
used below are new. `e2-s42` is the E2 configuration with seed 42 retrained for 1,000,000 steps on `0786fd2`. It is
not bit-identical to the E2 run in `docs/post-e2-report.md` (Section 2), which was produced before the merge and whose checkpoints are not present.

### What changed in the code

- **Perturbed evaluation** (`python/evaluate.py --perturbed`): 50 deterministic-policy episodes per checkpoint, from
  the same seeded list (`seed 20261219`). Each start is at the segment entrance with lateral offset within ±30% of
  the half-width on the drawn side, heading offset within ±3°, and speed 10 to 25 m/s. The draws come from
  `tools/lib/perturbedStarts.js`, which reuses the training sampler's generator. `--segment NAME` evaluates a
  checkpoint on another named segment.
- **Off-asphalt fraction**: the environment's info now includes the four wheel surfaces. A decision counts as off
  asphalt when any wheel reports a surface other than `asphalt`. Kerbs are counted. The fraction is taken over the
  decisions of completed episodes only.
- **Start mixture** (`start.mixture`): weighted segments for the start draw. Training uses 0.7 Combes and 0.3 Kemmel.
- **Warm start** (`train.py --warm-start`): loads the policy and VecNormalize statistics from a checkpoint, with the
  step count reset to zero.
- **Reference-time tool** (`tools/segmentBotTimes.js`): runs the speed-profile bot from the same 50 perturbed starts.

### 1. Robust evaluation of E2 (Kemmel, 50 perturbed starts)

| Checkpoint | Completion | Mean time (s) | Terminations | Off-asphalt decisions (completed episodes) |
|---|---:|---:|---|---:|
| `e2-s42` 700k | 50/50 | 21.264 | `segmentDone` 50 | 0 of 15,948 (0.00%) |
| `e2-s42` final (1M) | 50/50 | 21.005 | `segmentDone` 50 | 125 of 15,754 (0.79%) |

Raw files: `docs/experiments/robustness/e2-s42-700k-kemmel.json`, `e2-s42-final-kemmel.json`, and the per-episode
rows in the matching `-episodes.json` files.

### 2. Seed check (E2 configuration, perturbed starts)

| Run | Steps | Completion | Mean time (s) | Terminations | Off-asphalt decisions |
|---|---:|---:|---:|---|---:|
| `e2-s42` | 500k | 50/50 | 22.016 | `segmentDone` 50 | 197 of 16,512 (1.19%) |
| `e2-s7` | 500k | 50/50 | 22.095 | `segmentDone` 50 | 0 of 16,571 (0.00%) |
| `e2-s123` | 500k | 50/50 | 20.992 | `segmentDone` 50 | 0 of 15,744 (0.00%) |

**Reproduction:** completion reproduces across all three seeds (50/50 each). Mean time agrees to about 1.1 s
(20.99 to 22.10 s). Off-asphalt use varies: 0% for seeds 7 and 123 and 1.2% for seed 42 at 500k.
The seed-42 number at 1M (0.79%) is listed in Section 1.

Seeds 7 and 123 ran 500k steps, as specified.

### 3. Widening: Stage 1 (Les Combes)

**Segment choice.** The new segment is `combes`: **s 2,000 to 2,600 m** (600 m). The reasons come from the bot's
speed profile (`tools/lib/speedProfile.js`, the lap bot's time is 169.867 s):

- It starts at 2,000 m, inside the Kemmel range and before its end at 2,121 m. The bot's target speed starts
  falling at about 2,000 m.
- The Les Combes braking zone runs from about 2,120 to 2,180 m. The first corner, radius 18 m, is at 2,180 m.
- The following corner section (a chicane, then a right-hand sequence with radii of 50 to 150 m) runs to about
  2,435 m, the last corner.
- It ends at 2,600 m, 165 m past that corner, on the next straight.

**Start mixture.** 70% of starts are drawn from `combes` and 30% from `kemmel`. Training uses the same E2 settings
otherwise, with 1,000,000 steps, seed 42, and a warm start from `e2-s42/final`.

**Caveat (not changed):** the segment end is per worker, not per start. Kemmel starts in the mixture therefore also
end at 2,600 m, not at 2,121 m. Training completions therefore count Kemmel starts that drive through Les Combes.
The Kemmel evaluation below uses 2,121 m.

**Reference time (bot, same 50 perturbed starts, from `docs/experiments/robustness/bot-segment-times.json`):**

| Segment | Length | Bot mean (s) | Bot range (s) | Bot completion |
|---|---:|---:|---|---:|
| Kemmel (1,108 to 2,121 m) | 1,013 m | 21.783 | 21.067 to 22.533 | 50/50 |
| Combes (2,000 to 2,600 m) | 600 m | 20.396 | 19.867 to 21.000 | 50/50 |

**Perturbed evaluation of `stage1-combes/final`:**

| Segment | Completion | Mean time (s) | Mean progress (m) | Terminations | Off-asphalt |
|---|---:|---:|---:|---|---:|
| Combes (new, 2,000 to 2,600 m) | **0/50** | 12.07 (stall) | 156.9 (range 129 to 164) | `no-progress` 50 | n/a (no completions) |
| Kemmel (old, 1,108 to 2,121 m) | 50/50 | 23.215 | 1,013.7 | `segmentDone` 50 | 0 of 17,411 (0.00%) |

For comparison, E2 (Kemmel) gave 21.0 s and the bot 21.8 s on the same Kemmel starts.

**Curves** (`docs/experiments/robustness/curves.csv` has all 20k-step rows; `curves.svg` plots them). Completion
share is the share of training episodes ending `segmentDone`:

| Step | Stage 1 completion | Stage 1 mean progress (m) | Stage 1 `left-road` | Stage 1 `no-progress` |
|---:|---:|---:|---:|---:|
| 100k | 50.8% | 258.5 | 90 | 0 |
| 200k | 43.0% | 320.7 | 86 | 0 |
| 300k | 49.1% | 247.7 | 85 | 0 |
| 400k | 29.9% | 251.4 | 69 | 32 |
| 500k | 22.3% | 235.4 | 76 | 38 |
| 600k | 31.4% | 198.2 | 25 | 69 |
| 700k | 27.5% | 183.8 | 6 | 89 |
| 800k | 22.4% | 252.1 | 7 | 76 |
| 900k | 29.5% | 228.4 | 6 | 73 |
| 1,000k | 50.9% | 254.4 | 2 | 50 |

E2 (seed 42) for comparison: completion 98 to 100% at every 100k from 100k onward, except 94.5% at 200k, with no `no-progress` terminations.

**Decision: Stage 1 failed** (0/50 perturbed completion on the new segment, and a clear collapse). Per the
rule, the widening stops here:

- Stage 3 and Stage 4 were **not** run.
- The imitation warm start was **not** started.

### What the failure looks like

- **Where:** all 50 perturbed episodes stopped between 2,129 and 2,164 m. That is 16 to 51 m before the 2,180 m
  corner, inside the Les Combes braking zone. None passed 2,164 m, and the start speed (10 to 25 m/s) and the
  offsets did not change where they stopped.
- **Termination:** `no-progress` in all 50 (no progress of 1 m in 5 s). No walls, `left-road` or `wrong-way`.
- **What the car does** (`docs/experiments/robustness/stage1-combes-stall-replay.json`, replayed with
  `tools/checkShortcuts.js replay`): the car approaches at up to 34.4 m/s and brakes in the zone. It comes
  to rest at 2,158.7 m. The policy then outputs throttleBrake −1.0 with steer about 0.02 for the remaining
  decisions. The episode ends at decision 180 (12 s) by `no-progress`. The replay checker reports 0 off-road
  decisions and 7 decisions with a non-asphalt wheel. I did not analyse those 7 further.
- **Onset:** a few `no-progress` episodes appear in the first 20k steps (8, then none until 320k). The stalls rise from
  320k (2 in that window, 8 at 340k, 20 at 360k, 37 at 380k, 32 at 400k). Between 100k and 300k, the completion share
  was 41 to 53% in every 20k window.

**Not determined:** why the policy stops. I did not separate a learned braking trap from a reward or termination
interaction. The reward and termination settings were not changed.

### Files

- `docs/experiments/robustness/`: perturbed summaries (`*.json`), per-episode rows (`*-episodes.json`), bot times
  (`bot-segment-times.json`), curves (`curves.csv`, `curves.svg`), and the stall replay
  (`stage1-combes-stall-replay.json`).
- Runs and checkpoints (`runs/e2-s42`, `runs/e2-s7`, `runs/e2-s123`, `runs/stage1-combes`) stay on this machine
  and are not committed. Each checkpoint includes `best-episode.json`, saved at every 100k steps.

## Les Combes stall: no-progress as a failure (E3a)

Stage 1 ended with the car braking to a stop about 20 m before the 18 m corner at 2,180 m and holding the brake until
the no-progress timeout. This section tests one explanation and reports what the car does.

**Code:** `7621404` on `main` (pushed with this section). **Run:** `python python/train.py --config python/experiments/e3a.json
--out runs/e3a --warm-start models/e2-kemmel`, then `python python/load_checkpoint.py runs/e3a/<checkpoint> --segment combes
--segment kemmel` for every checkpoint. Seed 42, 600,000 steps on 4 workers x 2 environments (574 s), PPO settings of E2, warm start
from the committed E2 checkpoint (`models/e2-kemmel`, commit `ae290c0`), starts 70% Combes (s 2,000 to 2,600) and 30% Kemmel.

### What changed in the code before the run

- **Segment end per start (fix).** In Stage 1 every start in the mixture ended at the named segment's end, 2,600 m, so a Kemmel start
  ran on through Les Combes. A start now carries the end of its own segment: Kemmel 2,121 m, Combes 2,600 m (`docs/rl-setup.md`,
  tests in `tests/rlStartSampler.test.js` and `tests/rlTrainingSegment.test.js`). **This changes what "completion share" means in training
  compared with Stage 1**: Kemmel starts now finish after at most 1,013 m of straight road.
- **`noProgressIsFailure`** (worker setting, default `false` = the contract). When `true`, a no-progress timeout is a terminated episode
  that takes the crash penalty; its reason name stays `no-progress`. Tests: `tests/rlNoProgressFailure.test.js`. In the run the
  no-progress episodes returned -24.45 at the median, the same as a `left-road` crash. `reward.crashPenalty` was already
  overridable; E3b would use it (5).
- **Logging.** `progress.csv` has four more columns: `no_progress_share`, `stall_share` (share of all episodes that ended by no-progress after
  more than 100 m), `no_progress_median_progress_m` and `no_progress_mean_speed_mps` (the new `speedMps` in the step info).

### E3a: one change against Stage 1

`noProgressIsFailure = true`, crash penalty unchanged at 25. Everything else is the Stage 1 setup.

Training, per 20,000-step window (all episodes in the window; full rows in `docs/experiments/e3/e3a-curve.csv`):

| Step | Episodes | `segmentDone` | Mean progress (m) | `no-progress` | Stalls (no-progress after 100 m) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 20k | 141 | 73% | 272 | 0% | 0% |
| 100k | 156 | 82% | 243 | 0% | 0% |
| 200k | 108 | 81% | 323 | 0% | 0% |
| 300k | 107 | 73% | 283 | 0% | 0% |
| 400k | 115 | 77% | 257 | 0% | 0% |
| 440k | 116 | 77% | 269 | 0% | 0% |
| 460k | 81 | 91% | 322 | 1% | 0% |
| 480k | 80 | 86% | 336 | 11% | 2% |
| 500k | 80 | 80% | 333 | 8% | 4% |
| 540k | 79 | 87% | 305 | 8% | 5% |
| 580k | 77 | 77% | 323 | 21% | 6% |
| 600k | 78 | 67% | 272 | 28% | 15% |

Whole run, 3,392 episodes: `segmentDone` 2,700, `left-road` 613, `no-progress` 78, `wrong-way` 1. The first no-progress episode is at
step 455,240; none before. In the last 160,000 steps (647 episodes) there are 78 of them (12%). Stall speed at the end: 0.0 m/s in every window.
For comparison, Stage 1 (no flag, `docs/experiments.md` above) had 22 to 51% completion and its no-progress episodes began at 320k.

Perturbed evaluation, 50 starts per segment at the segment entrance (seed 20261219; `docs/experiments/e3/e3a-evaluation.csv`).
The bot takes 20.40 s on Combes and 21.78 s on Kemmel from these starts.

| Checkpoint | Combes completed | Combes ended by | Combes mean time | Kemmel completed | Kemmel mean time | Kemmel off-asphalt |
| ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 100k | 0/50 | `left-road` at 140 m | 5.5 s | 50/50 | 31.3 s | 10.0% |
| 200k | 0/50 | `left-road` at 143 m | 5.8 s | 50/50 | 35.6 s | 12.8% |
| 300k | 0/50 | `left-road` at 140 m | 6.2 s | 50/50 | 40.7 s | 23.9% |
| 400k | 0/50 | `left-road` at 145 m | 6.8 s | 50/50 | 38.0 s | 7.9% |
| **500k** | **50/50** | `segmentDone` | **30.5 s** | **50/50** | **40.2 s** | 10.4% |
| final (600k) | 0/50 | **`no-progress`** at 157 m | 13.3 s (timeout) | 50/50 | 39.8 s | 11.5% |

Same checkpoints on 50 other starts (seed 20270101): 500k 50/50 on Combes (30.45 s) and 50/50 on Kemmel (40.25 s); final 0/50 on Combes
(`no-progress`) and 50/50 on Kemmel. So picking the best of six checkpoints on the first seed did not inflate the result.
Combes at 500k also has 6.2% of decisions off asphalt.

### Gate

**Passed by the 500k checkpoint, not by the final policy.** Combes 50/50 (needs at least 50%) and Kemmel 50/50 (needs at least 90%) at 500k.
The final checkpoint is 0/50 on Combes. As instructed I stopped experimenting: E3b, E3c and the imitation warm start were **not** run.

### Where the car stops (step 6)

Traces are in `docs/experiments/e3/e3a-stall-traces.txt`; replays are `docs/replays/e3a-final-combes.json` (the stall) and
`docs/replays/e3a-500000-combes.json` (the pass), loadable with `?debug`.

- **Final policy, all 50 starts:** stops at s 2,155.4 to 2,159.8 (median 2,157.2), 20 to 25 m before the corner apex at 2,180 m. This is the Stage 1
  place (2,158.7 m). The replay check reports 0 off-road decisions and 8 with a non-asphalt wheel.
- **Speed before it:** about 16 to 18 m/s at the start, 23 to 24 m/s by s 2,075 to 2,100, braking from s 2,119 (22 m/s, throttleBrake -0.44) to
  16 m/s at 2,137, 10 m/s at 2,149, 3 m/s at 2,155 and 0 m/s from 2,156. **It does not stop braking at the corner speed. It goes to a standstill.**
- **Output while stopped:** throttleBrake about -0.79 and steer 0.22, unchanged for the 5 s of the timeout.
- **What it sees:** the required-corner-speed observation (obs 18) reads about 14 to 15 m/s the whole time, so the information to drive
  at 14 m/s is there. At 0 m/s the policy still brakes.
- **Passing checkpoint (500k):** slows to 11 m/s at s 2,179 (throttleBrake -0.5), then throttleBrake +1.0 at the exit and 22 to 27 m/s on the following
  straight; all 50 starts end at 2,600 m.

### What this says about the explanation

The explanation to test was that a free no-progress timeout (about -0.075) beats trying a corner that can cost -25.

- **Supported, for most of the run.** With the failure flag there is not a single no-progress episode in the first 455,000 steps, where Stage 1 had them from 320k
  and rising. Stalling becomes as costly as crashing (both about -24.5) and it disappears from the logs. Until 400k the evaluation shows a different failure
  instead of a stall (`left-road` at 140 m), and the 500k checkpoint takes the corner.
- **Not sufficient.** From 455k stalls come back, up to 28% of episodes at 600k, although each now costs the same as a crash. So the
  free-timeout incentive was not the only thing producing the stop. A standstill appears to be a stable point for this policy: once stopped, the
  learned action is to keep braking (-0.79) and a policy with a small action spread does not try throttle. That second mechanism is a reading of the trace, not a tested result.
- **Not the observation, on this evidence.** The required speed is given and correct (14 to 15 m/s) and the car passes below it.

### Which flag for the contract

`noProgressIsFailure = true` is the only flag tested and the only one that passed. It removes the stall for most of training and gets the car through the corner in the
500k checkpoint. It does not make the result stable: 100k steps later the final policy stalls again. I did not change the contract
(`docs/rl-contract.md` still says a no-progress truncation takes no crash penalty). Adopting the flag means changing that sentence and the default of
`noProgressIsFailure`; that is your decision.

### Cautions

- **One seed, one run.** The pass and the later collapse are each a single observation.
- **No control for the segment-end fix.** E3a differs from Stage 1 in the flag, in the fix above (and so in the share of easy Kemmel starts in training), in the
  code commit (`7621404` against `0786fd2`) and in the warm-start checkpoint (this machine's E2 against a retrained E2). A run with the fix and no flag would separate
  the flag from the fix. The training completion shares are therefore not comparable with Stage 1's; the perturbed evaluation is.
- **Checkpoints every 100k steps are too coarse.** The pass lies between 400k and 600k and was found only because 500k was saved.
- **The policy is slow and rough on Kemmel.** 31 to 41 s against 29.2 s for the E2 checkpoint it started from and 21.8 s for the bot, with 8 to 24% of decisions off asphalt
  against 2.4% for E2. Combes at 500k takes 30.5 s against 20.4 s for the bot.
- **Not run:** E3b (crash penalty 5), E3c (both), the imitation warm start (E4). The gate was met, so by your rule they were not needed.

### Files

`python/experiments/e3a.json`, `e3b.json`, `e3c.json` (E3b and E3c written, not run); `python/load_checkpoint.py`; `models/e2-kemmel/`;
`docs/experiments/e3/e3a-curve.csv`, `e3a-evaluation.csv`, `e3a-stall-traces.txt`; `docs/replays/e3a-500000-combes.json`, `e3a-final-combes.json`.
The E3a checkpoints are on this machine only (`runs/e3a/`, git-ignored): the 500k one passes the gate.

## Contract change, evaluation definition and reconciliation (Part 0)

### The no-progress default (decided by the project owner)

`noProgressIsFailure` is now `true` by default (`CONTRACT_ENV_DEFAULTS` in `src/rl/defaults.js`, `docs/rl-contract.md`): a no-progress
timeout is a terminated episode with the crash penalty, reason name `no-progress` unchanged. Rationale: a stall must never cost less than a crash.
Experiment configs written before this change ran with the old free truncation. To keep them reproducible each now sets
`"noProgressIsFailure": false` explicitly: `e1`, `e1b`, `e2`, `e2-seed7`, `e2-seed123`, `stage1-combes` and `e3b`. `e3a` and `e3c` already set
it to `true`. `models/e2-kemmel/config.json` is a verbatim copy of `e2.json` as it was trained and so does not carry the key; that checkpoint was trained with
the old truncation.

### One evaluation definition

Defined in `python/racing_env/evaluation_config.py` (`EVALUATION`) and `tools/lib/perturbedStarts.js` (`PERTURBED_START_CONFIG`). Every comparison from now on uses it.

| Item | Value |
| --- | --- |
| Start position | the entrance of the named segment (Kemmel s 1,108 m, Combes s 2,000 m) |
| Lateral offset | up to 30% of the road half-width on the drawn side (`lateralFractionOfHalfWidth = 0.3`) |
| Heading offset | up to 3 degrees either way (`headingOffsetDeg = 3`) |
| Start speed | 10 to 25 m/s (`speedMinMps`, `speedMaxMps`) |
| Segment end | each start ends at its own segment's end (Kemmel 2,121 m, Combes 2,600 m) |
| Policy | deterministic (mean action), VecNormalize statistics frozen |
| Training seeds | 42, 7, 123 (worker and PPO seeds) |
| Held-out seeds (in-training callback; selection and early stop) | 20270201, 30 starts per segment, every 40,000 steps |
| Final-test seeds (reporting only) | 20261219, 50 starts per segment (the seed of every number before this section) |

The three lists share no value; `python/tests/test_evaluation_config.py` enforces that. The callback and its early stop use `held_out_episodes`,
`held_out_every_steps`, `early_stop_drop_points` and `early_stop_patience` from the same config object.
(E3a was verified on seed 20270101, which is in none of these lists; that was a one-off check and is not reused.)

### Why E2 was 29.2 s in the E3a report and 21.0 s earlier

The two numbers are **two different checkpoints evaluated with the same definition**, not two evaluation setups.

- `models/e2-kemmel` (my E2 retrain, commit `ae290c0`, trained on this Windows machine): 29.23 s, 2.4% of decisions off asphalt, 50/50.
- `e2-s42` (the teammates' E2 retrain, commit `0786fd2`, trained on another machine, not on this disk): 21.005 s, 0.79% off asphalt, 50/50
  (`docs/experiments/robustness/e2-s42-final-kemmel.json`).

Checks run for this section:
1. The 50 starts are identical. I compared all 50 start rows (position, lateral offset, heading offset, speed) of the teammates' per-episode file with
   the ones my evaluation draws: equal. Both use seed 20261219, the Kemmel entrance, the same ranges and the same segment end (2,121 m: Kemmel-only
   configs had that end before the fix too).
2. The code is not the cause. `models/e2-kemmel` evaluated on a checkout of `0786fd2` (the teammates' commit) gives exactly 29.233 s, 2.40%
   off asphalt and 50/50, the same as on current `main`. So three code versions agree on this checkpoint.
3. The first start shows the gap: lap time 21.13 s (teammates' policy, 317 decisions) against 29.27 s (this one, 439 decisions).

So the difference is the policy. Both runs used the same config and seed 42, but they ran on different machines and floating-point summation
differs between them, so training followed different paths (two runs on the same machine and commit are bit-identical, shown in `docs/audit.md`).
The seeds 7 and 123 retrains from the teammates gave 22.1 s and 21.0 s, so 21 to 22 s is typical of E2 and the 29.2 s checkpoint is the slow and rougher one.
That makes `models/e2-kemmel` a weak warm start for the time comparisons: E3a began from a policy that already took 29 s on Kemmel.
It does not change the pass or fail results, which concern completion.

## Part 1: stable training with self-selected checkpoints

**Code:** `7fda23c` for all three runs. All runs: warm start `models/e2-kemmel`, seed 42, 4 workers x 2 environments, Combes setup of E3a (70% Combes, 30% Kemmel starts,
each ending at its own segment's end), checkpoints every 20,000 steps, held-out evaluation every 40,000 steps. Curves with the new diagnostics:
`docs/experiments/part1/*-curve.csv`; held-out scores: `*-heldout.csv`; final tests: `final-test.csv`. Configs: `python/experiments/e3-ctrl.json`, `e5.json`, `e3b.json`.

### What was added

- **Logging every 20k steps** (`progress.csv`): policy `log_std` (mean over the 2 action dimensions), `entropy`, `approx_kl`, `clip_fraction`,
  `explained_variance`, `value_loss` (mean over the PPO updates of the window) and `no_progress_mean_throttle_brake` (the throttleBrake of the last decision of the no-progress episodes).
- **Held-out evaluation** (`python/racing_env/heldout.py`): every 40,000 steps, 30 deterministic perturbed starts per segment of the mixture, held-out seed 20270201 (never a training or final-test seed), run in
  batches of 8 on a separate set of workers. The best checkpoint is kept in `runs/<name>/best/` by (lowest completion share across segments, then lower mean completion time).
  The run stops if that completion is 30 points or more under its best for 3 evaluations in a row. The final policy is also evaluated at the end.
- **Cost of the evaluation:** 13 to 25 s each (mean 16.6 s in E3-ctrl, 17.7 s in E5, 16.4 s in E3b; the lap of 60 episodes in 8 environments).
  Total 249 s of 846 s (29%), 353 s of 1,114 s (32%) and 213 s of 679 s (31%) of the wall-clock time of the three runs.
- `learning_rate_end` (linear decay) and the PPO overrides (`ent_coef`, `target_kl`, ...) for a warm start (a loaded model otherwise keeps the checkpoint's own settings).

### Results

Final test = 50 fresh starts per segment, seed 20261219, deterministic policy, bot reference Combes 20.40 s and Kemmel 21.78 s. The "best" checkpoint is the one the held-out callback chose.

| Run | What differs | Chosen by held-out | Combes | Kemmel | Off-asphalt (Combes / Kemmel) | Final policy of the run |
| --- | --- | --- | --- | --- | --- | --- |
| E3-ctrl | flag **off**, 600k | 480k | 50/50, 30.41 s | 50/50, 41.07 s | 11.0% / 9.8% | Combes **0/50** (`no-progress`) |
| E5 | flag on, lr 3e-4 to 3e-5, target_kl 0.02, ent 0.003, 800k | 800k (the last) | 50/50, 33.68 s | 50/50, 51.90 s | 6.7% / 17.1% | the same checkpoint, 50/50 both |
| E3b | crash penalty **5**, flag off, 600k planned | 360k | 50/50, **19.85 s** | 50/50, **26.74 s** | 0.0% / **35.6%** | Combes **0/50** (`left-road`, 9.3 s) |
| E3a (Stage 2, for reference) | flag on, 500k picked by hand | n/a | 50/50, 30.5 s | 50/50, 40.2 s | 6.2% / 10.4% | Combes 0/50 |

**Gate 1 passes** with all three: each best checkpoint has at least 90% on both segments on the 50 fresh starts. The committed checkpoint is `models/e3b-combes` (see below).

### E3-ctrl: the flag is not what made E3a pass

- With the flag **off** the run is **identical to E3a for its first 440,000 steps**: the same per-window completion shares, the same first no-progress episode at step 455,240. A no-progress episode
  is the only place where the flag acts, so until one occurs the two runs are the same run. (This is also a determinism check on this machine.)
- E3-ctrl passes at 480k and 520k (held-out 100%) and then drops to 0% at 560k and 600k. **The pass and the relapse both happen without the failure flag.**
  So E3a's pass came from something that E3-ctrl shares with it and Stage 1 did not have: the segment-end fix (a Kemmel start ended at 2,121 m instead of running through
  Les Combes) and/or the warm start (this machine's E2, 29 s on Kemmel; Stage 1 used the teammates' faster E2 policy). I cannot separate those two with these runs.
- Relapse in training: no-progress episodes 0% to 3% until 540k, then 7% (560k), 18% (580k), 19% (600k). The mean throttleBrake at those endings is -0.39, -0.52, -0.33
  (the car brakes to a halt; E3a was -0.79).

### E5: the stability recipe did not stabilise and was slower

- Stalls **still happen with the failure penalty on and a decayed learning rate**: the first no-progress episode is at step 589,288, and the share of episodes that stall reaches 37% (33% after 100 m) at 700k.
  Each of those costs about -22 (median return -21.8): a stall is as expensive as a crash and the policy still goes there.
- The held-out Combes completion was **0% at every checkpoint from 40k to 760k** and 100% at 800k. The run passed only because it ended on a good window; E3-ctrl/E3a had it at 460k to 540k with a constant learning rate.
  The decay and the higher entropy coefficient made it slower to learn Combes, and the passing policy is the slowest and roughest of the three on Kemmel (51.9 s, 17.1% off-asphalt).
- Not run: a longer E5 to see whether the stalls fade after 800k. The held-out early stop did not fire (it never had a good score to fall from).

### E3b: a smaller crash penalty learns Les Combes at once, but drives roughly

- With the crash penalty at 5 the policy completes Combes in the **first held-out evaluation (40k steps: 100%)**, with no no-progress episode at all in 480k steps and 89% of training episodes completed in the first 20k.
  That supports the hypothesis of the Les Combes analysis (a penalty of 25 makes attempting the corner a bad bet until it is nearly always successful).
- Its held-out score oscillates a lot (73%, 83%, 37%, 97%, 73%, 90%, 100%, 100%, then 30%, 33%, 0%), and the early stop fired at 480,008 steps after three evaluations at least 30 points under the best.
  The selected checkpoint (360k) is the fastest of all: **Combes 19.85 s, faster than the bot's 20.40 s, and Kemmel 26.74 s against the bot's 21.78 s**.
- The final policy fails (`left-road` on Combes, 0/50), so the selection was necessary, not a formality.
- **It is not clean on Kemmel**: 35.6% of its decisions have a wheel off the asphalt (E2 had 2.4%). Looking at 10 Kemmel starts: both E3b-360k and the E2 checkpoint drive at 70% of the half-width off the centre line
  (mean absolute `lateralOffsetRatio` 0.71 and 0.65), but E3b-360k drives at 38 m/s on average (max 46) against 35 m/s, and 2,783 of its 16,032 wheel-surface samples are grass (17%), against 30 grass and 133 kerb samples of 17,524 for E2.
  So with a small crash penalty and a progress reward the policy runs along the road edge, with wheels on the grass, because it costs nothing. That is the reason to consider an off-asphalt penalty (Part 4).

### Which diagnostic moves before the stall starts

None gives an early warning in these runs.

- **E3-ctrl:** `explained_variance` falls from 0.98 to 0.88 and 0.73 in the windows at 460k and 480k, the windows where the stalls begin (first at 455k); `value_loss` is unchanged until later. It moves *with* the stalls, not before.
- **E5:** `explained_variance` is 0.98 to 0.99 up to 600k, drops to 0.95 at 620k when the share of stalls jumps to 28%; `value_loss` rises from 0.5 to 1.2 then. `approx_kl` and `clip_fraction` fall steadily with the learning rate (0.0102 to 0.0037 and 0.094 to 0.029) and were not different before the stalls.
- **E3b (no stalls, but a collapse):** `log_std` falls steadily from -1.74 to -1.94 and `entropy` from -0.64 to -1.03 over the run (the policy narrows as it gets faster), and `explained_variance` dips to 0.46 in the windows at 360k and 380k just before the held-out score fell at 400k.
  Entropy narrowing is the only slow trend that precedes the collapse, but it is monotone through the good checkpoints as well, so I cannot give a threshold.
- The signal that worked was the held-out score itself: it saw every relapse (E3-ctrl 560k, E3b 400k to 480k) and kept the passing checkpoint.

### Caveats

- One seed (42) per configuration. E3b's oscillation means another seed could select a different checkpoint.
- Held-out and final-test sets are small (30 and 50 starts) and all start at the entrance of the segment with perturbed pose, not mid-segment.
- E3-ctrl and E3a differ from Stage 1 in two ways at once (segment-end fix, warm start); E3b differs from E3-ctrl in only the crash penalty.
- The 35.6% off-asphalt counts kerbs and grass alike (any wheel not on asphalt).

## Part 2: the trained policies in the browser

Pieces, all in `src/` (tests in `tests/aiPolicyCatalog.test.js`, `aiGhostRunner.test.js`, `policyParity.trained.test.js`, `startLights.test.js`):

- **Policy choice**: `src/ai/policyCatalog.js` lists the policies and their files; `?policy=<id>` or the "Policy" menu under "AI options" picks one. The trained `fulllap-rl-v1` policy is the default; the demo `policy.onnx` remains selectable via `?policy=demo` (the parity tests use it).
  Trained policies are in `public/policies/`: `fulllap-rl-v1` (full-lap RL), `e3b-combes` (E3b, Kemmel and Les Combes), `imitation-dagger2` (DAgger, a whole lap).
- **Start at segment** (AI options): puts the car on the road at the policy's training segment (`combes`: s 2,000 m; `imitation-dagger2`: the start line, standing), on the centre line facing along the track, at 20 m/s (0 for the lap),
  as a fresh episode (`physics.restart` with the same start placer as training). A HUD line shows `s 2,293 m · segment ends 2,600 m`, and AI drive ends with "Segment complete" at the end (for the lap, when the distance gained reaches the lap length).
  Without the option AI drive starts from the normal spawn as before.
- **Ghost replay**: AI options, "Ghost replay" (a `.json` file of the debug viewer's episode format) or `?ghost=<url>`. The recorded actions are replayed in a second headless world on the live game's physics ticks
  (`src/ai/ghostRunner.js`) and drawn as a translucent green copy of the car (`ghostView.js`). It starts and ends with AI drive. `public/replays/e3b-combes-from-segment-start.json` is the headless episode of
  `models/e3b-combes` from the Combes segment start (made by `python/evaluate.py --fixed-start --segment combes --replay`); in the browser it runs on top of the AI car, which is a direct check that both follow the same path.
- **Parity with SB3** (2.3). Fixtures from `python/parity_fixture.py`: 1,000 observations and a 500-decision closed loop on the real environment.

  | Policy | 1,000 observations (limit 1e-4) | Closed loop, 500 decisions: peak action error | Peak progress drift | Terminations |
  | --- | --- | ---: | ---: | --- |
  | `e3b-combes`, 2 episodes (Combes then Kemmel starts) | pass | 1.6e-4 | 2.6 mm | identical |
  | `imitation-dagger2`, a standing start | pass | 3.1e-3 (a braking zone) | 2.2 mm | identical |

  The closed-loop limits for a trained policy are 1e-2 in action and 1e-2 m in progress: the demo policy meets 1e-3, a trained policy feeds its floating-point differences back through the physics for 500 decisions.

### A bug found by the browser run, fixed

The first browser run of "start at segment" **did not drive**. The AI was held by the start lights (the car is locked while the lights run, about 5 s of real time; in the headless software-rendered browser, at about 1 frame a second, about 40 s):
the car was placed at s 2,000 at 20 m/s, coasted with no input into the guardrail at Les Combes (s 2,185), stopped, and only started to drive when the lights ended.
Placing the car at a segment now ends the start sequence (`createStartSequence().finish()`), since the car is not on the grid. Test: `tests/startLights.test.js`.

### 2.4 Production build, 10 runs from the segment start

`npm run build`, `vite preview`, headless Edge (software rendering, about 0.7 to 0.9 frames a second; the physics clock consumes all real time, so the simulation is unaffected). `e3b-combes`, "Start at segment" on (Combes, s 2,000 m, 20 m/s),
a fresh page load per run (`docs/experiments/part2/browser-runs.jsonl`):

| | Browser (10 runs) | Headless, same start |
| --- | --- | --- |
| Completed the segment | **10/10** | 1/1 (deterministic: two environments gave the same 19.667 s and 601.84 m) |
| Decisions to the segment end | 285 to 299 in all 10 (the counter shows every 15th) | 295 (19.667 s) |
| Time (HUD lap timer, refreshed once per frame) | 19.85 to 20.63 s, mean 20.29 s | 19.667 s |
| Auto-brake / recoveries | 0 / 0 in all runs | not applicable |
| Mean inference time | 0.55 to 1.06 ms per decision (WASM) | |
| Load time of the model | 105 to 289 ms | |

The browser times agree with the headless time to within the resolution of the HUD (one frame is about 1.2 s here); the decision counts are the same. I cannot resolve differences below that from the HUD,
so I do not claim the trajectories are identical, only that nothing in the browser changes the outcome. In a screenshot 10 s into a run with the ghost loaded, the translucent ghost sits on the AI car (the same path, as expected).

What the browser changes for AI drive (by design, `src/car/aiProfile.js`): the **training run profile** (no lamp collisions, no damage, no tyre wear, fixed grip, no assists) and **forced clear weather** (20 degrees, dry), because the policies were trained that way;
"Realistic mode" runs the player's own settings, for which they were not trained (not tested here). Frame rate does not change the driving (fixed 60 Hz physics, 15 Hz decisions). The only browser-side error line is Edge's own
"Could not establish connection. Receiving end does not exist." (an extension message, nothing from the game).
The whole standing lap with `imitation-dagger2`: **3/3 runs** reached the lap end (the HUD ended at s 1 m after 6,698 m gained, 2,550 decisions = 170.0 s, the headless mean being 170.0 s), with no auto-brake or recovery events.
In two of the three the final toast was "Guardrail impact": after "Segment complete" the car is handed to the human with no input and rolls into the barrier, which is after the run.

Limits: the headless browser is not a real GPU session, and the panel gets crowded in a small window, so the extra AI controls are folded into an "AI options" section.

## Part 3: imitation, results

The full write-up is [imitation.md](imitation.md) (recording statistics, pretraining losses, DAgger table, the fine-tune, parity). Evidence: `docs/experiments/part3/`.

- 3.1: 300,600 samples from 167 clean whole episodes; the bot is clean in 55% of the noisy 120 s episodes; braking zones are 21.3% of the samples.
- 3.2: pretrained alone (MSE): Kemmel 50/50, Combes 25/50, 0/20 random laps, **0/20 standing laps**. The Huber loss gives the same validation error (0.00028 against 0.00027 MSE) and a worse policy (Combes 1/50).
- 3.3: DAgger needed **2 iterations** to complete a standing lap: iteration 2 completes **14/20 standing laps at 170.04 s** (the bot: 169.87 s), 7/20 random laps, Combes 49/50. Iteration 3 lost the lap again (0/20).
- 3.4: PPO fine-tune of iteration 2 (1M steps, the specified settings): **0% held-out at all 10 evaluations**; the car stops leaving the start line (all 20 standing starts end `no-progress`); it neither keeps nor improves the imitation policy. Not tuned.
- 3.5: `models/imitation-dagger2/` exported to `public/policies/imitation-dagger2.onnx`, parity tests pass (Part 2 above).

### Gate 3

**Passed**: the best full-lap policy (DAgger iteration 2) completes **14/20 = 70%** of the 20 standing starts, **32/50 = 64%** of 50 fresh standing starts and 15/20 = 75% of 20 more (the quality run), in all cases at the bot's lap time.
Iteration 2 was picked using the first 20 standing starts, so the fresh sets (64% and 75%) are the honest numbers.

## Part 4: quality report and the three proposals

In [imitation.md](imitation.md), "Part 4". In short: the lap time is **+0.18 s** over the bot (170.05 against 169.87 s), **0.34%** of decisions off asphalt, mean offset 0.025 of the half-width. 37 of the 50
failures in the quality run (all 5 standing, 32 of 45 random) are one `wall` at s 6,500 to 6,599, the last corner, where the failing laps are 0.37 of the half-width to the left, at normal speed. Proposed (not implemented):
targeted DAgger with a held-out selection; a critic warm-up and a small `log_std` before any PPO fine-tune; an off-asphalt penalty for RL runs only. Speed shaping and a longer horizon are not supported by the failure map.

## Every experiment, with its final test

Final test = 50 perturbed starts at the segment entrance with the fixed seed 20261219 (deterministic policy), Kemmel / Combes; "off" is the share of decisions with a wheel off asphalt. Lap rows use
20 standing starts (and 20 random laps) instead. Times are the mean completion time.

| Experiment | Checkpoint | Kemmel | Combes | Whole lap (20 standing) | Notes |
| --- | --- | --- | --- | --- | --- |
| E1, E1b, E2 (Kemmel only) | E2 `models/e2-kemmel` | 50/50, 29.23 s, off 2.4% | not trained for it | no | E1 and E1b: before the final-test definition (training-window completion only, see above) |
| E2 retrain by the teammates (seed 42) | `e2-s42` (not on this disk) | 50/50, 21.01 s, off 0.79% | | no | another machine |
| Stage 1 (Combes widening) | last checkpoint | | stalled at s 2,180 | no | `no-progress`, section "Les Combes stall" |
| E3a | 500k, hand-picked | 50/50, 40.2 s, off 10.4% | 50/50, 30.5 s, off 6.2% | no | final policy 0/50 on Combes |
| E3-ctrl (flag off) | 480k, held-out chosen | 50/50, 41.07 s, off 9.8% | 50/50, 30.41 s, off 11.0% | no | final policy 0/50 on Combes |
| E5 (stability recipe) | 800k (the last) | 50/50, 51.90 s, off 17.1% | 50/50, 33.68 s, off 6.7% | no | slower, not stabler |
| E3b (crash penalty 5) | 360k, held-out chosen | 50/50, 26.74 s, off 35.6% | 50/50, 19.85 s, off 0.0% | no | final policy 0/50 on Combes |
| Imitation, MSE pretrain | `runs/imitation/pretrain/mse` | 50/50, 21.86 s | **25/50**, 20.48 s | **0/20** (0/20 random) | validation MSE 0.00027 |
| Imitation, Huber pretrain | `.../huber` | 50/50, 21.83 s | 1/50 | 0/20 (0/20 random) | |
| DAgger iteration 1 | | 50/50, 21.77 s | 7/50 | 0/20 (0/20 random) | |
| **DAgger iteration 2** | `models/imitation-dagger2` | 50/50, 21.79 s | **49/50**, 20.54 s | **14/20, 170.04 s** (fresh: 32/50 and 15/20; random 7/20, fresh 31/50 and 55/100) | **best policy** |
| DAgger iteration 3 | | 50/50, 21.83 s | 49/50, 20.55 s | 0/20 (0/20 random) | |
| E6 (PPO fine-tune of iteration 2, 1M) | `best` (100k) and `final` | | | **0/20 each** (0/20 random) | all `no-progress` at the line |

The bot, on the same starts: Kemmel 21.78 s, Combes 20.40 s, standing lap 169.87 s.
