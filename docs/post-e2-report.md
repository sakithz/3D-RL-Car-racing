# Post-E2 plan: environment reconciliation and post-merge experiments

The runs it follows up (E1, E1b, E2) are logged in [experiments.md](experiments.md).

This report covers the six post-E2 items: environment comparison and unification, the merged-main E1
rerun, wall/shortcut diagnostics, fixed-start evaluation of every experiment's best checkpoint, WASM
policy-fixture parity, and the supporting artifacts.

**Repository state when this report was produced**

| Name | Commit | Role |
|---|---|---|
| Current `HEAD` (`main`, `origin/main`) | `8474be9bde6b672853fbce97e61e097efb6e5192` | Checkout at report time; changes here are uncommitted |
| Merged main used for the E1 rerun | `920350c9e62ca2891acc1f8de99e0af8c69a3c37` | `merge-origin-main` merge; loaded by the `merged` training process |
| Pre-merge snapshot | `ae290c03719ea646475d5a67473c87d851ab0a44` | Code used for the reconstructed `e1`, `e1b` and `e2` runs |

`920350c` is an ancestor of `8474be9`. The checkout fast-forwarded to `8474be9` while the four 1M-step
runs were in progress. The `merged` process had already loaded `920350c`; `920350c..8474be9` does not
change `src/rl/contractEnv.js`, `src/rl/env.js`, reward/termination or track/centreline code, and the
training-profile checks remained unchanged. The differences are confined to the AI-drive run-profile
and physics flags. All results below therefore describe the code each process actually loaded.

All changes are currently **uncommitted**. No commits were made for this work.

Raw artifacts live under `docs/experiments/`:

- `episodes.csv`, `divergences.csv` — original 40-episode environment comparison
- `curves.csv`, `curves.svg`, `curves.png` — 20k-step training curves for all four runs
- `evaluations.csv` — all checkpoint-screen rows and best-checkpoint rows
- `evaluations/<run>-evaluation.json`, `evaluations/<run>-best.json` — per-run screening and replay
- `shortcuts/*.json`, `shortcuts/track-lapbot.txt`, `shortcuts/e2-replay-viewer.jpg` — shortcut/wall evidence

---

## 1. Environment comparison and canonical path

### Result

The canonical environment is **`src/rl/contractEnv.js`**. Training's `backend: "real"` path in
`src/rl/worker.js` already calls `createContractEnv`. The former second implementation,
`src/rl/policyEnv.js`, is now a thin adapter over `createPolicyEnv` → `createContractEnv`; it preserves
its legacy info keys (`progressM`, `simTime`, `reason`, `lap`) for existing callers and tests.

`tests/policyEnv.test.js` replays the 40 recorded episodes through both the canonical contract path and
the adapter and requires agreement to `1e-12` in observations, rewards and info numerics plus exact
agreement of termination/truncation flags and reasons. It passes (one test, ~13.5 s in the final
targeted run; full-suite result below).

### Original comparison (before unification)

The saved comparison covers **40 episodes**: 20 pure-pursuit lap-bot episodes and 20 random-plus-bias
episodes (20 starts × 2 policies), seed 42. It was produced before `policyEnv.js` was made an adapter,
so `tools/compareEnvs.js` would no longer reproduce these historical differences; the CSVs preserve
the evidence.

| Metric | Result |
|---|---:|
| Episodes | 40 (20 bot, 20 random-plus-bias) |
| Decisions executed | 36,293 (36,000 bot, 293 bias) |
| Decision rows with any flagged difference | 36,230 (35,945 bot, 285 bias) |
| Bot episode differences per episode | 1,785–1,800 |
| Bias episode differences per episode | 7–19 |
| Termination-reason agreement | 40 / 40 |
| Bot termination reasons | `time-limit` 20 / 20 |
| Bias termination reasons | `left-road` 14, `wall` 6 (identical on both paths) |
| Mean return, bot (tick vs contract) | 17.728004 vs 17.727885 |
| Mean return, bias (tick vs contract) | −24.820995 vs −24.816318 |
| Max `maxObsDiff` (all rows) | 1.2167293429 (`bias18`, decision 19) |
| Max bot `maxObsDiff` | 0 (all bot rows) |
| Max `abs(reward delta)` | 0.0102712204 (`bias15`, decision 16) |
| Max `abs(sMax delta)` | 1.0213262334 (`bias15`, decision 16) |
| Max `abs(time delta)` | 0.0500000000 s (`bias12`, decision 19) |
| Max episode return delta, bot | 0.0005531543 |
| Max episode return delta, bias | 0.0102132623 |

Interpretation: the bot path differed only at floating-point noise level in `reward`/`sMax` while
observations matched exactly; the larger bias disagreements occur at crash-termination decisions where
the old policy path checked termination tick-by-tick rather than once per decision. No termination
reason differed. The adapter makes the two paths the same implementation.

`tests/fixtures/decisions.json.gz` stores those recorded actions for the lasting parity test.

---

## 2. Merged-main E1 rerun and training curves

### Runs

All four runs used the same E1 PPO configuration: 8 parallel envs (4 workers × 2), seed 42, Kemmel
segment (`fromS = 1108 m`, `toS = 2121 m`), 1,000,000 steps, checkpoints every 100,000 steps, logs
every 20,000 steps, PPO `n_steps=500`, `batch_size=250`, `n_epochs=4`, `learning_rate=0.0003`.
`e1b` overrides `crashPenalty=2`; `e2` adds `ent_coef=0.001`, `log_std_init=-1.0` and
`initial_mean_throttle_brake=0.5`.

| Label | Code | Output |
|---|---|---|
| `e1` | reconstructed pre-merge `ae290c0` snapshot (`runs/premerge/`) | `runs/post-e2/e1` |
| `e1b` | reconstructed pre-merge `ae290c0` snapshot | `runs/post-e2/e1b` |
| `e2` | reconstructed pre-merge `ae290c0` snapshot | `runs/post-e2/e2` |
| `merged` | merged main `920350c` | `runs/post-e2/merged` |

The reconstructed runs are intentionally not the old historical logs: they were rerun with the
`runs/premerge/` snapshot matching `ae290c0` so the comparison against merged main is controlled.
Because the merge changed track/collision assets and other non-RL files, residual differences also
include those codebase changes plus training stochasticity.

### Curves

![Post-E2 training curves](experiments/curves.svg)

The same plot is available as `experiments/curves.png`, and the full 20k-step rows (200 rows total) are
in `experiments/curves.csv`. Each cell below is **mean progress / max progress / `segmentDone` share of
the 20k window / mean return**.

| Step | `e1` | `e1b` | `e2` | `merged` |
|---:|---:|---:|---:|---:|
| 100k | 39.9 m / 105.8 m / 1.8% / −0.46 | 275.2 m / 671.6 m / 47.9% / 1.22 | 456.0 m / 990.1 m / 75.9% / 2.49 | 43.7 m / 171.7 m / 7.9% / −0.61 |
| 200k | 317.7 m / 892.1 m / 5.2% / 2.06 | 503.9 m / 999.3 m / 97.5% / 3.82 | 517.7 m / 997.5 m / 100.0% / 4.32 | 284.0 m / 859.5 m / 13.2% / 1.06 |
| 300k | 416.7 m / 953.7 m / 5.7% / 2.08 | 510.0 m / 1005.6 m / 98.8% / 4.09 | 474.2 m / 1011.2 m / 98.9% / 3.77 | 478.0 m / 1005.1 m / 17.8% / 2.30 |
| 400k | 515.9 m / 985.7 m / 7.5% / 3.08 | 502.4 m / 1011.2 m / 100.0% / 4.16 | 551.7 m / 1011.1 m / 100.0% / 4.80 | 494.5 m / 1003.6 m / 71.6% / 3.15 |
| 500k | 446.6 m / 917.1 m / 5.3% / 2.13 | 472.8 m / 1008.3 m / 98.7% / 3.84 | 506.0 m / 1010.3 m / 95.7% / 3.40 | 436.8 m / 970.1 m / 10.3% / 2.83 |
| 600k | 429.2 m / 939.8 m / 5.1% / 2.40 | 509.9 m / 1008.8 m / 95.1% / 4.08 | 473.6 m / 1008.4 m / 100.0% / 4.24 | 444.1 m / 977.7 m / 27.5% / 3.38 |
| 700k | 423.8 m / 966.3 m / 8.2% / 3.13 | 509.7 m / 966.1 m / 98.6% / 4.14 | 464.0 m / 979.0 m / 100.0% / 4.21 | 468.3 m / 968.9 m / 1.7% / 3.58 |
| 800k | 470.2 m / 983.0 m / 12.7% / 2.73 | 446.4 m / 984.0 m / 10.0% / 3.41 | 476.0 m / 1000.4 m / 97.0% / 3.57 | 490.9 m / 953.2 m / 33.8% / 3.49 |
| 900k | 458.0 m / 1006.4 m / 8.2% / 3.49 | 497.2 m / 974.4 m / 25.0% / 3.98 | 514.8 m / 1004.6 m / 100.0% / 4.64 | 484.1 m / 993.6 m / 20.0% / 3.41 |
| 1000k | 421.2 m / 950.3 m / 7.4% / 3.21 | 528.7 m / 981.3 m / 27.6% / 4.29 | 557.3 m / 1011.7 m / 100.0% / 5.07 | 461.3 m / 998.9 m / 22.5% / 3.60 |

### Run totals and termination reasons

| Run | Episodes | `segmentDone` | `no-progress` | `left-road` | `wall` | `wrong-way` | `time-limit` | Final 20k mean progress | Final 20k max progress | Final 20k mean return | Final 20k `segmentDone` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `e1` | 3,358 | 195 (5.8%) | 2,813 | 310 | 31 | 8 | 1 | 421.2 m | 950.3 m | 3.21 | 5 / 68 (7.4%) |
| `e1b` | 3,857 | 2,606 (67.6%) | 797 | 390 | 39 | 19 | 6 | 528.7 m | 981.3 m | 4.29 | 16 / 58 (27.6%) |
| `e2` | 4,745 | 4,229 (89.1%) | 15 | 464 | 36 | 1 | 0 | 557.3 m | 1011.7 m | 5.07 | 92 / 92 (100.0%) |
| `merged` | 3,587 | 693 (19.3%) | 2,571 | 286 | 31 | 2 | 4 | 461.3 m | 998.9 m | 3.60 | 16 / 71 (22.5%) |

Best 20k windows (highest mean progress):
`e1` at 880k = 550.4 m mean / 973.8 m max / return 3.76; `e1b` at 340k = 578.7 / 1003.0 / 4.74;
`e2` at 340k = 566.3 / 1003.9 / 4.21; `merged` at 320k = 568.7 / 990.2 / 3.54.
Best 20k return windows: `e1` 520k = 3.94; `e1b` 340k = 4.74; `e2` 1000k = 5.07; `merged` 740k = 4.33.

### Merged vs reconstructed pre-merge curves (50 overlapping 20k windows)

| Comparison | Metric | Mean diff (`merged − other`) | MAE | Max abs diff | Pearson corr |
|---|---|---:|---:|---:|---:|
| `merged` vs `e1` | mean progress | +2.234 m | 43.016 | 247.733 | 0.924 |
| | max progress | −2.693 m | 50.378 | 554.314 | 0.935 |
| | mean return | +0.188 | 0.736 | 2.691 | 0.971 |
| `merged` vs `e1b` | mean progress | −57.740 m | 76.740 | 444.675 | 0.682 |
| | max progress | −94.918 m | 102.673 | 815.333 | 0.705 |
| | mean return | −1.502 | 1.537 | 20.979 | 0.787 |
| `merged` vs `e2` | mean progress | −91.856 m | 107.809 | 496.363 | 0.371 |
| | max progress | −152.690 m | 155.715 | 874.920 | 0.407 |
| | mean return | −1.308 | 1.536 | 5.561 | 0.937 |

The merged E1 run tracks the reconstructed E1 curve closely (corr 0.924 on mean progress, mean
difference +2.2 m; corr 0.971 on return), with a higher total `segmentDone` count (693 vs 195).
It remains behind the exploration/reward variants `e1b` and `e2`, as expected because it uses the E1
configuration rather than those variants.

---

## 3. Walls and shortcut diagnostics

New diagnostic: `tools/checkShortcuts.js`. It runs either the pure-pursuit lap bot or a saved episode
replay through the merged contract environment, recording per decision the car's lateral offset versus
road edge, wheel surface names, progress delta, actual travelled path length, and the
`progressDelta / pathM` ratio. A jump candidate requires either
`progressDelta − pathM > max(0.25 m, 0.25 × pathM)` or `progressDelta > 4.9 m` in one decision.

### Lap-bot full-lap and segment runs

| Run | Finish reason | Decisions | Sim time | `sMax` | Final `s` | Max progress delta | Max speed | Off-road decisions | Off-asphalt decisions | Jump candidates |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| lap bot 16 m/s | `lap-complete` | 6,195 | 413.0 s | 6,698.603 m | 0.644 m | 1.158 m | 17.28 m/s | 2 | 2 | 0 |
| lap bot 20 m/s | `left-road` | 196 | 13.067 s | 217.244 m | 217.244 m | 1.362 m | 19.87 m/s | 0 | 7 | 0 |
| lap bot 40 m/s (`npm run track:lapbot`) | reached end with 8 failures | — | 191.9 s | — | — | — | — | — | — | — |

- 16 m/s completed the lap cleanly (`sMax 6,698.603 m`, final `s 0.644 m`). Its two off-road decisions
  were isolated grass contacts at `s ≈ 6644.8` and `6646.9 m` near the finish, with negative
  `overEdge` (−6.55, −6.60 m) and progress/path ratios 0.99 and 1.01.
- 20 m/s terminated `left-road` after 196 decisions at `s 217.244 m`; it had 0 off-road and 7
  off-asphalt decisions, and no jump candidates.
- `npm run track:lapbot`: 20 m/s with lamps on or off = clean lap, 335.0 s, impacts `{}`. 40 m/s with
  lamps on or off reaches the end in 191.9 s with 8 failures: one `wall` impact at `s 198 m` and seven
  off-track events (`s 2194, 2424, 2761, 3035, 3710, 4214, 4625 m`). Lamps on/off were identical.
  The 40 m/s run is beyond the bot's clean-lap envelope.

### Best-checkpoint replays

All best checkpoints were replayed from their fixed start through `checkShortcuts.js replay` using
the saved episode files.

| Run (best checkpoint) | Finish | Decisions | Sim time | `sMax` | Final `s` | Max progress delta | Max speed | Off-road | Off-asphalt | Jump candidates |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `merged` (600k) | `segmentDone` | 406 | 27.067 s | 1,014.327 m | 2,122.327 m | 2.978 m | 44.68 m/s | 0 | 0 | 0 |
| `e1` (final) | `segmentDone` | 388 | 25.867 s | 1,013.814 m | 2,121.814 m | 3.301 m | 49.51 m/s | 0 | 0 | 0 |
| `e1b` (200k) | `segmentDone` | 342 | 22.800 s | 1,014.183 m | 2,122.183 m | 3.558 m | 53.40 m/s | 0 | 0 | 0 |
| `e2` (700k) | `segmentDone` | 320 | 21.333 s | 1,014.992 m | 2,122.992 m | 3.707 m | 55.64 m/s | 221 | 221 | 0 |

`e1`, `e1b` and `merged` stayed on asphalt for the entire segment. `e2` had 221 grass-surface
decisions in nine intervals, all with the same first-decision wheel pattern **`[asphalt, grass,
asphalt, asphalt]`** — one wheel touching grass while the other three remain on asphalt:

| Decisions | Count | `s` range (m) | Max over-edge (m) | Max progress delta (m) | Max progress/path ratio |
|---|---:|---:|---:|---:|---:|
| 56–60 | 5 | 1216.9–1227.0 | −0.77 | 2.54 | 1.00 |
| 68–74 | 7 | 1247.8–1263.9 | −0.75 | 2.72 | 1.00 |
| 79–83 | 5 | 1277.7–1288.9 | −0.78 | 2.83 | 1.00 |
| 87–88 | 2 | 1300.4–1303.3 | −0.80 | 2.89 | 1.00 |
| 95–169 | 75 | 1323.9–1569.0 | −0.38 | 3.51 | 1.02 |
| 172–267 | 96 | 1579.5–1926.8 | −0.20 | 3.71 | 1.00 |
| 281–281 | 1 | 1978.7–1978.7 | −0.80 | 3.71 | 1.00 |
| 287–295 | 9 | 2000.9–2030.5 | −0.76 | 3.71 | 1.00 |
| 298–318 | 21 | 2041.6–2115.6 | −0.50 | 3.71 | 1.00 |

For every interval the car reference point remains **inside** the road edge (`maxOverEdgeM` is
−0.20 to −0.80 m), progress/path ratio is at most 1.02, and there are no jump candidates. The
wheel-surface pattern confirms apex/edge clipping with the inside wheel, not a route through
geometry or a corner cut. The replay was also loaded and inspected in the `?debug` replay viewer
(`docs/experiments/shortcuts/e2-replay-viewer.jpg`), which reports `Replay finished`, decision 320 and
`sMax 1014.99 m`.

![E2 best replay in the debug viewer](experiments/shortcuts/e2-replay-viewer.jpg)

**Conclusion:** no wall gap, non-terminating corner cut, or unexpected progress jump was found for any
best replay or lap-bot diagnostic. The only off-road contact is E2's one-wheel grass clipping at
apex exits/edges, with normalized progress.

---

## 4. Fixed-start evaluation

`python/evaluate.py` now supports `--fixed-start` (20 deterministic episodes by default) and
`--replay <path>`. `fixed_start()` resolves the segment's `fromS` from the checkpoint's worker config
(`Kemmel`: `startS = 1108.0 m`) and uses `lateralOffset = 0`, `headingOffset = 0`, `speed = 20 m/s`.
Each episode resets with those exact options; policies are run with `deterministic=True`, VecNormalize
in evaluation mode (`training=False`, `norm_reward=False`), and the checkpoint's seed 42.

`python/compare_checkpoints.py` screens every saved checkpoint (100k through final) on one fixed-start
episode, ranks successful runs by completion then mean completion time, and then evaluates the winning
checkpoint on 20 episodes.

### Best checkpoint results (20 deterministic episodes each, fixed start)

| Run | Best checkpoint | Completion rate | Mean time (s) | Mean progress (m) | Termination reasons |
|---|---|---:|---:|---:|---|
| `e1` | `final` | 20/20 = 1.0 | 25.866667 | 1013.813901 | `{segmentDone: 20}` |
| `e1b` | `200000` | 20/20 = 1.0 | 22.800000 | 1014.183337 | `{segmentDone: 20}` |
| `e2` | `700000` | 20/20 = 1.0 | 21.333333 | 1014.991717 | `{segmentDone: 20}` |
| `merged` | `600000` | 20/20 = 1.0 | 27.066667 | 1014.327401 | `{segmentDone: 20}` |

All 20 episodes per run completed; the termination reason was `segmentDone` in every case.
Corresponding replay files are `docs/experiments/evaluations/<run>-best.json`, and full screen results
are in `docs/experiments/evaluations/<run>-evaluation.json` and `evaluations.csv`.

### Checkpoint screening (1 deterministic episode per checkpoint)

| Run | Checkpoint | Completion | Time (s) | Progress (m) | Reason |
|---|---|---:|---:|---:|---|
| `e1` | 100000 | 0 | 7.067 | 22.392 | `no-progress` |
| `e1` | 200000 | 1 | 26.000 | 1015.511 | `segmentDone` |
| `e1` | 300000 | 0 | 40.050 | 966.300 | `no-progress` |
| `e1` | 400000 | 1 | 26.933 | 1014.800 | `segmentDone` |
| `e1` | 500000 | 1 | 26.667 | 1014.860 | `segmentDone` |
| `e1` | 600000 | 1 | 27.467 | 1014.037 | `segmentDone` |
| `e1` | 700000 | 1 | 31.000 | 1013.459 | `segmentDone` |
| `e1` | 800000 | 1 | 27.400 | 1013.764 | `segmentDone` |
| `e1` | 900000 | 1 | 26.267 | 1013.370 | `segmentDone` |
| `e1` | final | 1 | 25.867 | 1013.814 | `segmentDone` |
| `e1b` | 100000 | 0 | 24.867 | 999.654 | `left-road` |
| `e1b` | 200000 | 1 | 22.800 | 1014.183 | `segmentDone` |
| `e1b` | 300000 | 1 | 23.800 | 1015.778 | `segmentDone` |
| `e1b` | 400000 | 1 | 28.467 | 1014.400 | `segmentDone` |
| `e1b` | 500000 | 1 | 29.067 | 1013.397 | `segmentDone` |
| `e1b` | 600000 | 1 | 26.267 | 1014.075 | `segmentDone` |
| `e1b` | 700000 | 1 | 27.533 | 1013.319 | `segmentDone` |
| `e1b` | 800000 | 1 | 28.200 | 1013.673 | `segmentDone` |
| `e1b` | 900000 | 1 | 27.067 | 1013.754 | `segmentDone` |
| `e1b` | final | 1 | 29.133 | 1014.179 | `segmentDone` |
| `e2` | 100000 | 0 | 25.000 | 1015.627 | `left-road` |
| `e2` | 200000 | 1 | 22.733 | 1015.042 | `segmentDone` |
| `e2` | 300000 | 1 | 23.200 | 1014.321 | `segmentDone` |
| `e2` | 400000 | 1 | 23.333 | 1014.819 | `segmentDone` |
| `e2` | 500000 | 1 | 22.867 | 1016.228 | `segmentDone` |
| `e2` | 600000 | 1 | 21.800 | 1014.930 | `segmentDone` |
| `e2` | 700000 | 1 | 21.333 | 1014.992 | `segmentDone` |
| `e2` | 800000 | 1 | 21.933 | 1013.242 | `segmentDone` |
| `e2` | 900000 | 1 | 22.467 | 1015.078 | `segmentDone` |
| `e2` | final | 1 | 22.067 | 1013.633 | `segmentDone` |
| `merged` | 100000 | 0 | 6.667 | 18.628 | `no-progress` |
| `merged` | 200000 | 0 | 48.600 | 959.346 | `no-progress` |
| `merged` | 300000 | 1 | 32.000 | 1013.461 | `segmentDone` |
| `merged` | 400000 | 1 | 29.533 | 1014.404 | `segmentDone` |
| `merged` | 500000 | 1 | 32.867 | 1013.869 | `segmentDone` |
| `merged` | 600000 | 1 | 27.067 | 1014.327 | `segmentDone` |
| `merged` | 700000 | 1 | 30.267 | 1013.775 | `segmentDone` |
| `merged` | 800000 | 1 | 27.133 | 1014.499 | `segmentDone` |
| `merged` | 900000 | 0 | 26.933 | 993.714 | `left-road` |
| `merged` | final | 1 | 27.733 | 1013.550 | `segmentDone` |

Among the four winners, `e2` at 700k is fastest at 21.333 s, followed by `e1b` 200k at 22.800 s,
`e1` final at 25.867 s, and `merged` 600k at 27.067 s. All complete the segment at 100% deterministic
completion rate.

---

## 5. Policy fixtures and WASM parity

`python/policy_fixture.py` was rerun against the merged bridge/environment. It regenerated the
fixtures: `tests/fixtures/rollout.json` changed (494 line replacements), while the other committed
fixture bytes (`public/policy.onnx`, `tests/fixtures/policy.f32`) stayed identical.

### Tests

| Suite | Result |
|---|---|
| Targeted: `node --test tests/policyParity.test.js tests/rlWorker.test.js tests/policyEnv.test.js` | 16 passed, 0 failed (1 recorded-decision parity + 2 WASM parity + 13 worker tests) |
| Full Node: `npm test` | **424 passed, 0 failed** (18.15 s) |
| Python: `.venv/bin/pytest -q` in `python/` | **17 passed**, 2 warnings (15.24 s) |

The two warnings are Gymnasium's existing `check_env` notices that it cannot test alternative render
modes for the stub/real environments because they have no spec.

### Parity diagnostics

- Deterministic WASM actions vs 1,000 SB3 predictions (`tests/policyParity.test.js`):
  **max action error = `2.384185791015625e-7`** (tolerance `1e-4`).
- Closed-loop 500 decisions through the policy environment vs `evaluate.py` trace:
  `firstAction = 1`, `firstProgress = 270`, `peakAction = 1.4901161193847656e-8`,
  **`peakProgress = 4.585727481298818e-5 m`** (tolerance `1e-3 m`), no action/termination mismatch,
  final progress `143.57665934255647` matched.
- Recorded decisions on both environment paths (`tests/policyEnv.test.js`): all 40 episodes agreed
  within the `1e-12` observation/reward/info tolerances with no termination differences.
- `tests/rlWorker.test.js`: 13/13 worker protocol tests passed.

---

## 6. Artifact map and reproduction commands

| Artifact | Path |
|---|---|
| This report | `docs/experiments.md` |
| Training curves (data, SVG, PNG) | `docs/experiments/curves.csv`, `curves.svg`, `curves.png` |
| Training runs | `runs/post-e2/{e1,e1b,e2,merged}` |
| Fixed-start evaluations | `docs/experiments/evaluations.csv`, `docs/experiments/evaluations/` |
| Shortcut/wall evidence | `docs/experiments/shortcuts/` |
| Historical environment comparison | `docs/experiments/episodes.csv`, `docs/experiments/divergences.csv` |
| Recorded environment actions | `tests/fixtures/decisions.json.gz` |
| Regenerated policy fixtures | `tests/fixtures/{rollout.json,policy.f32}`, `public/policy.onnx` |

Representative commands:

```bash
# Environment parity test
node --test tests/policyEnv.test.js

# Policy fixture regeneration and parity tests
.venv/bin/python python/policy_fixture.py
node --test tests/policyParity.test.js tests/rlWorker.test.js tests/policyEnv.test.js

# Shortcut diagnostics
node tools/checkShortcuts.js lapbot --speed 16 > docs/experiments/shortcuts/lapbot-16.json
node tools/checkShortcuts.js lapbot --speed 20 > docs/experiments/shortcuts/lapbot-20.json
node tools/checkShortcuts.js replay docs/experiments/evaluations/merged-best.json > docs/experiments/shortcuts/merged-best.json

# Fixed-start screening and 20-episode evaluation
.venv/bin/python python/compare_checkpoints.py runs/post-e2/{e1,e1b,e2,merged} \
  --out docs/experiments/evaluations

# Full suites
npm test
(cd python && ../.venv/bin/pytest -q)
```

**Bottom line:** the two environment paths are now one canonical implementation with a verified thin
adapter; merged-main E1 reproduces the old E1 curve scale (corr 0.924 mean progress); no wall or
corner-cut shortcut was found; all four best checkpoints complete the fixed-start Kemmel segment 20/20
deterministically; and all Node and Python parity suites pass.
