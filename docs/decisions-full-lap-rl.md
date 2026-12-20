# Decisions — full-lap RL verification and packaging

Working branch: `full-lap-rl`. Unrelated work (`docs/imitation.md`, `python/imitation/{bootstrap,protocol,report,targeted}.py`, `python/tests/test_protocol.py`) was left untouched and uncommitted. No training, retuning, or checkpoint reselection was done; the policy is fixed at `runs/lap-polish2/final`.

## Provenance audit

Scope: every run in the lineage from `post-e2/e2` to `lap-polish2/final` and the code in `python/train.py`, `python/racing_env/`, `src/rl/`, `python/export_onnx.py`, plus all `python/experiments/*.json` training configs.

- Configs and entrypoints contain no demo/expert/behaviour-cloning/DAgger/imitation/trajectory data path. The only `imitation` imports in `python/train.py` are evaluation helpers (`python/train.py:13-15`): `LAP` (start-offset constants), `standing_lap_starts` (seeded evaluation starts), and `random_lap_starts` (seeded evaluation starts). `python/imitation/config.py` holds constants for those helpers, not recorded data; `python/imitation/starts.py` and `python/imitation/lap_eval.py` generate evaluation starts with the start sampler.
- "Replay" in this codebase means an action replay of the best training episode for the debug viewer, not off-policy learning: `python/train.py:88,165-167`, `python/racing_env/metrics.py:1,70,84-90`. The run folder name `lap-combes-replay` only names a warm start from `runs/lap-combes-replay/final`; it does not enable replay training.
- An optional teacher path exists in the contract environment for imitation experiments (`src/rl/worker.js:82`, `src/rl/contractEnv.js:100-102`), but it is off by default (`src/rl/workerConfig.js:27-28`) and none of the lineage configs sets `teacher` or a teacher-bearing reward.
- Training code last changed in `2feea9224034d104def5e99f324731a2ba0df1e1` for the relevant paths (`src/rl`, `python/train.py`, `python/racing_env`, `python/imitation/{lap_eval,starts,config}.py`, `python/export_onnx.py`); none of those paths changed from `2feea92` to the pre-verification HEAD `12da688`.

**Verdict: pure RL** (PPO on the real contract environment, with staged curriculum warm starts), no demonstrations.

Lineage (run, parent warm start, config path, steps):

| Run | Parent | Config | Steps |
|---|---|---|---:|
| `post-e2/e2` | none | `python/experiments/e2.json` | 1,000,000 |
| `lap-combes-2` | `runs/post-e2/e2/final` | `python/experiments/lap-combes.json` | 1,000,000 |
| `lap-chain2600` | `runs/lap-combes-2/final` | `python/experiments/lap-chain2600.json` | 1,000,000 |
| `lap-chain4500` | `runs/lap-chain2600/final` | `python/experiments/lap-chain4500.json` | 1,000,000 |
| `lap-recovery` | `runs/lap-chain4500/final` | `python/experiments/lap-recovery.json` | 1,000,000 |
| `lap-approach` | `runs/lap-recovery/final` | `python/experiments/lap-approach.json` | 1,000,000 |
| `lap-retain` | `runs/lap-approach/96000` | `python/experiments/lap-retain.json` | 480,000 |
| `lap-stability` | `runs/lap-retain/240000` | `python/experiments/lap-stability.json` | 2,000,000 |
| `lap-fine` | `runs/lap-stability/1872000` | `python/experiments/lap-fine.json` | 192,000 |
| `lap-finish` | `runs/lap-fine/final` | `python/experiments/lap-finish.json` | 1,000,000 |
| `lap-standing` | `runs/lap-finish/528000` | `python/experiments/lap-standing.json` | 1,000,000 |
| `lap-combes-replay` | `runs/lap-standing/144000` | `python/experiments/lap-combes-replay.json` | 480,000 |
| `lap-refine` | `runs/lap-combes-replay/final` | `python/experiments/lap-refine.json` | 96,000 |
| `lap-exit` | `runs/lap-refine/48000` | `python/experiments/lap-exit.json` | 288,000 |
| `lap-balance` | `runs/lap-combes-replay/final` | `python/experiments/lap-balance.json` | 1,000,000 |
| `lap-corner` | `runs/lap-combes-replay/final` | `python/experiments/lap-corner.json` | 96,000 |
| `lap-corner2` | `runs/lap-combes-replay/final` | `python/experiments/lap-corner2.json` | 288,000 |
| `lap-corner-bus` | `runs/lap-combes-replay/final` | `python/experiments/lap-corner-bus.json` | 288,000 |
| `lap-corner-bus-slow` | `runs/lap-combes-replay/final` | `python/experiments/lap-corner-bus-slow.json` | 384,000 |
| `lap-busstop` | `runs/lap-corner-bus-slow/336000` | `python/experiments/lap-busstop.json` | 192,000 |
| `lap-robust` | `runs/lap-combes-replay/final` | `python/experiments/lap-robust.json` | 384,000 |
| `lap-polish` | `runs/lap-corner-bus-slow/336000` | `python/experiments/lap-polish.json` | 288,000 |
| `lap-polish2` | `runs/lap-corner-bus-slow/336000` | `python/experiments/lap-polish2.json` | 288,000 |

`runs/post-e2/e2/final/config.json` matches `python/experiments/e2.json` in its training, network, and vector settings, except that the saved vector config omits `noProgressIsFailure: false` (it keeps the same Kemmel segment start); it is the `e2` baseline listed as `post-e2/e2` in the handoff.

## Verification methodology

- `python/experiments/verify-fulllap.json` was committed as `ec8d9e7` before any Set A–D evaluation ran. Fresh seeds were checked absent from the repo: A `20270511`, B `20270512`, C `20270520 + 10*position + offset`, D `20270518`.
- All sets use deterministic mean actions, the real contract worker, `timeLimitS: 400`, `noProgressIsFailure: false`, and VecNormalize loaded with `training=False` (normalization statistics frozen).
- Set A: 200 standing starts, ±0.5 m lateral and ±1° heading (`LAP` values), pass gate ≥197/200 with no crash/wrong-way/track-limit breach, early stop only if failures exceed 3. Completed 199/200, so no early stop.
- Set B: 50 standing starts at 2× perturbation (±1.0 m, ±2.0°). The config values are `LAP.standing_lateral_m=0.5`, `LAP.standing_heading_deg=1.0`, so the required doubling condition is met. Report-only.
- Set C: mid-lap starts every 1,000 m (0 through 6,000 m), 5 seeds each, report-only. Start speed is the simulator's estimated required corner speed: `min(80, sqrt(9 / maxAbsCurvature(s + lookahead)))` over lookahead 10, 20, 40, 80, 160, 300 m, using `OBSERVATION_CONFIG` (`requiredSpeedMaxMps=80`, `maxLateralAccelMps2=9`, `curvatureLookaheadDistancesM`) and `curvatureAt`. Computed speeds (m/s): 0→26.340, 1000→40.000, 2000→28.183, 3000→21.046, 4000→25.282, 5000→39.879, 6000→61.379. Each run ends after one lap length (`segmentEndS = startS + lapLength`); seeded lateral ±0.5 m and heading ±1°.
- Set D: 20 runs of two consecutive laps from standing start (`segmentEndS = 2 * lapLength`), report-only. Completion means both laps done. A lap-counter check verifies `info.laps == floor(progress / lapLength)` and sequential lap events; failures in lap 2 are zero-completion runs, not counter faults.

## Integration and packaging decisions

- ONNX copied unchanged from the fixed checkpoint to `public/policies/fulllap-rl-v1.onnx` (287,751 bytes, SHA-256 `03a2cf5f31858a9b6334be8e5da9528d1961ffe9fc019c88db93d08f24afaaab`), matching the existing `public/policies/*.onnx` pattern. Catalog entry added as `fulllap-rl-v1` behind the existing policy query/setting; initial integration kept `DEFAULT_POLICY_ID` as `demo`, later changed to `fulllap-rl-v1` at the user's request, while `public/policy.onnx` remains untouched and selectable as `demo`.
- Normalization is embedded in the ONNX graph (`python/export_onnx.py:16-29`: mean/scale/clip subtraction/division/clamp before the actor, output clipped to action bounds), so no separate JSON is exported or loaded by `src/ai/policyRunner.js`.
- Game fixed step verified: `PHYSICS.timeStepSeconds = 1/60` s and `TICKS_PER_DECISION = 4` (15 Hz decisions), enforced by `createDriveClock`/`createPolicyControls`; no engine or timing changes.
- Parity tests: ONNX vs SB3 on 1,000 raw observations at ≤1e-5 (measured 1.07e-6 in Python export, 1.01e-6 in the browser WASM test), and live game observation builder vs headless contract environment on 200 identical consecutive car states at ≤1e-5 (measured 0).
- In-game check uses the built Vite preview and installed Chrome in headless mode via the DevTools protocol, with `?policy=fulllap-rl-v1`. The `#ai-start-segment` checkbox is left unchecked so the car starts from the grid lights in the normal standing-start flow and can continue past lap 1. The game runs in real time (the viewer clock consumes real elapsed time with fixed 60 Hz physics and 4 ticks per decision); it cannot be accelerated without changing the game loop, so two consecutive laps are run, not three. No game code was modified for the measurement.
- Results are reported as measured: Set A passes; Sets B/C/D are report-only and show low completion, concentrated at the lap-wrap start-line section and at high-speed mid-lap starts. No bot-level speed, training-from-scratch, unbiased gate-seed, reproduction, physics-noise, or generalisation claim is made.
