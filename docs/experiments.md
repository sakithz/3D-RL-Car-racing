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
