# Independent audit

Audit date 19 December 2026, on `main` at `56c1991` (0 ahead, 0 behind `origin/main` after a fast-forward pull).
Everything below was checked by running it. The only file this audit changes is this one. The scratch
scripts and logs are in `runs/audit/` (git-ignored). Machine: Windows 11, Ryzen 3 7320U (4 cores, 7.2 GB),
Node 24.21, Python 3.12.16, nothing else training while the timing numbers were taken.

Result words: **PASS**, **FAIL**, **UNKNOWN**. Phase 2 was not blocked: the test suites pass and the
training environment matches the contract.

## 1. Results by item

### 1. Repository

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1.1 | Branch, HEAD, ahead/behind | PASS | `main`, `56c1991`, 0 ahead and 0 behind after `git pull --rebase` (it was 46 behind). No unpushed commits. |
| 1.2 | Uncommitted and untracked files over 1 MB | FAIL (minor) | `2023_porsche_911_gt3_rs.glb` (20.9 MB) sits untracked in the repo root and is not ignored. It differs from `assets/cars/porsche.glb`. One `git add -A` would commit it. |
| 1.3 | Stashes | UNKNOWN owner | `stash@{0}`: "AI driver work, removed on request" (changes `src/car/drivingSession.js`, `src/main.js`). Not made by this audit. |
| 1.4 | `.gitignore` coverage | FAIL (minor) | Covers `node_modules/`, `dist/`, `runs/`, `.venv/`, `assets/raw/*`, `*.zip`, `*.pkl`. **`target/` is not covered.** Checkpoints are only covered because they are `.zip` and `.pkl`. |
| 1.5 | Tracked files over 10 MB | FAIL | `assets/cars/g63.glb` 46.9 MB, `assets/cars/porsche.glb` 21.1 MB, `assets/cars/web/g63.glb` 12.7 MB. Pack size 240.6 MiB (`.git` 242 MB). 22 tracked music files add 95.5 MiB. |
| 1.6 | One commit per file, no co-author lines, last 100 commits | FAIL (1) | 0 co-author lines in 100 commits. One multi-file commit: `5ae6984` "Unify RL environments and document post-E2 evaluation results" (32 files). Merge commits excluded. |
| 1.7 | Lockfile matches `package.json`; Linux entries | PASS | `npm ci --ignore-scripts` in a temp copy: exit 0, 0 vulnerabilities. Lock holds `@rolldown/binding-linux-x64-gnu` and `-musl`, `@img/sharp-linux-x64`, `@img/sharp-libvips-linux-x64`. |

### 2. Tests and build

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 2.1 | `npm test` | PASS | 472 tests, 470 pass, 0 fail, 2 skipped (the two stress tests, which need `RL_STRESS=1`). 80 s. |
| 2.2 | Flaky tests | PASS | Run twice: identical counts, no failures in either. |
| 2.3 | `npm run build` | PASS, with warnings | Builds in about 1 s. One warning: chunks over 500 kB. `dist/` is **145 MB**. Largest: `ort-wasm-simd-threaded` 14.8 MB, `g63.glb` 12.7 MB, `porsche.glb` 9.0 MB, `track.glb` 6.6 MB, main JS 5.6 MB. The 22 music files are about 100 MB of the 145 MB. |
| 2.4 | Python version, `pip check` | PASS | 3.12.16 (needs 3.12 or 3.13). "No broken requirements found." |
| 2.5 | pytest, including the slow model test | PASS | 20 passed in 57 s (19 fast and 1 slow). |
| 2.6 | CI (`.github/workflows/ci.yml`) | PASS on content, results UNKNOWN | Node 22 job: `npm ci`, tool-script parse check, `npm test`, `npm run build`. Python 3.12 job: `pip install -r python/requirements.txt`, `pytest -m "not slow"`. Not run in CI: the slow model test, the two stress tests, any browser test. **Remote run results cannot be read from here** (`gh` is not installed). |
| 2.7 | Stress tests (`RL_STRESS=1`) | PASS | 2,000 iterations of world create / 200 ticks / free: 149 s. 2,000 iterations of contract-env reset and 50 decisions: 69 s. 0 failures, no "ownership" or "borrowed" error. |

### 3. Contract (`docs/rl-contract.md`)

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 3.1 | Decision rate, action layout, steer rate limit, speed cap | PASS | `ACTION_MAPPER_CONFIG`: 15 Hz, `[-1,1]` x 2, `steerRateLimitPerDecision` 0.25, 200 km/h cap. Contract: 4 ticks per decision. |
| 3.2 | The 19 observations (index, scale, clip) | PASS | `OBSERVATION_CONFIG` against the table: scales 80, 20, 2, 0.6, 1, 1; half-width minimum 1 m; sin and cos scale 1; look-aheads 10, 20, 40, 80, 160, 300 m with scale 3; half-widths at 40 m with scale 10; required speed 9 m/s^2, cap 80 m/s; clip [-1, 1]. No mismatch found. |
| 3.3 | Reward terms | PASS | `REWARD_CONFIG`: 0.01 per m, 0.001 per decision, 0.005 per unit of steer change, 25 per crash, 5 per lap. Crash reasons `left-road`, `wall`, `flipped`, `wrong-way`. Hand arithmetic over 190 bot decisions matches the bridge exactly (tests). |
| 3.4 | Termination reasons | PASS, `flipped` unexercised | Driven end to end: full throttle from the line gives `wall` (55 decisions, 46.7 m, reward -24.996); full throttle on Kemmel `left-road` (673 m); full right and left lock `left-road` (18.4 m, 16 decisions); start facing backwards `wrong-way` (16 decisions, -25.001); standing still `no-progress` (75 decisions, -0.075); La Source closure from s 50 `wall`. `time-limit` is covered by tests. `flipped` is covered by unit tests only. Thresholds match: 0.5 m margin, 1.0 s wrong-way, 120 s, 5 s / 1 m. |
| 3.5 | Protocol, auto-reset, `info.terminalObs` | PASS | Python tests and `rlWorker` tests pass. A bot replay through the Python bridge ends with the same reason as the Node run in 20 of 20 episodes. |
| 3.6 | Observation ranges, 20 lap-bot episodes and 20 random-plus-throttle-bias episodes through the Python env | PASS, with design notes | 13,747 and 738 observations. No NaN or Infinity, nothing outside [-1, 1]. Per element min and max in `runs/audit/obs_stats.py` output. **Notes:** obs 8 (`headingErrCos`) is at least 0.999 for 97.3% of bot samples, so it carries almost no information. Obs 17 (off-asphalt) is 0 for 99.8% of bot samples (expected for a clean driver). Clipping: curvature at 300 m is clipped for 19.5% (bot) and 17.1% (random) of samples, curvature at 160 m 8.8% and 2.0%, required corner speed 10.2% and 6.4%, lateral offset 10.3% for the random driver. |
| 3.7 | Signs (`docs/rl-signs.md`) | PASS | `tests/rlSigns.test.js` (2 of 2): full right steering gives positive steering angle, yaw rate and lateral speed, and negative lateral offset and heading error; left is the mirror. |
| 3.8 | `policyEnv.js` is a thin adapter over `contractEnv.js` | PASS | 62 lines; imports `createContractEnv`; `tests/policyEnv.test.js` replays 40 recorded episodes through both paths, same to 1e-12. |
| 3.9 | Which configs select which backend | PASS | `backend: "real"`: `e1`, `e1b`, `e2`, `e2-seed7`, `e2-seed123`, `stage1-combes`, `dry-run.json`. `backend: "policy"`: `python/policy_fixture.py` only. `stub`: tests and `benchmark.py`. |
| 3.10 | Reward arithmetic | PASS (measured) | Standing idle: 75 decisions, return -0.075, ends `no-progress`. Brake to a stop from 20 m/s: +0.059. A crash after `d` metres returns about `0.01 d - 25`, which beats idling only beyond `d` of about 2,500 m. See section 4 for why this makes the crash penalty a stalling risk on a short segment. |

### 4. Physics and environment

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 4.1 | Reset hash test | PASS | `tests/rlReset.test.js` 4 of 4: five resets in a row match a fresh world at step 0 and after 1,000 steps; a reset after a hard episode matches; the restart rebuilds the car but keeps the track; tyre state is fresh. |
| 4.2 | Same 500-decision episode in two processes | PASS | sha256 over every observation, reward, flag and info: `2d7cebe0...bf037` in both. Identical. |
| 4.3 | Throughput | PASS | Random actions through Python: 1 worker x 4 envs 1,189 steps/s; 4 workers x 4 envs 2,227 steps/s (stub: 27,360 and 32,429). Full PPO training of 1M steps on 4 workers x 2 envs: E1 1,459 s (685 steps/s), E1b 1,381 s (724), E2 1,262 s (792). |
| 4.4 | 500 world create/step/free cycles, three times | PASS | The stress run did 2,000 cycles twice (see 2.7). No ownership error. |
| 4.5 | A worker dies | PASS | `test_crash`: killing the Node process raises `RuntimeError("Node worker N crashed or disconnected (exit code ...)")`; a worker that exits at start reports its stderr and exit code; timeouts raise instead of hanging. All pass. |
| 4.6 | Training profile against the live game | PASS (listed) | See the list below this table. |
| 4.7 | Collision tests and known gaps | FAIL (documented, unchanged) | `docs/collision.md` lists the two holes as unresolved: **29.5 cm near (851.0, -411.5)** beside an 18 cm kerb step (on the main circuit) and **45 cm near (669.2, -902.4)** (pit area). The coverage test passes. The speed-profile bot's 11 full-lap runs (1 standing, 10 random starts) all pass that spot cleanly, so it is not fatal, but it is open. |
| 4.8 | After the upstream wall changes: bot into a wall and off the track | PASS | `wall` at the La Source closure and `left-road` off the road, as in 3.4. The edge walls are gone; the closure remains. |

Differences between the training environment and the live game that could change a policy:

- **Assists.** The human profile has `assists: true`: a parking/release interlock (brake 0.35 when coasting, held below 0.25 m/s), extra angular damping 0.2 1/s, speed-based steering limits and joystick shaping. The training profile and the AI run profile have `assists: false` and use fixed handling (steering lock 0.54 rad, rate scale 0.85, steer-in 6 /s, return 9 /s).
- **Damage, tyre wear, lamps.** Off in training: no damage, no wear, lamp posts not collidable. On for the player.
- **Grip and weather.** Training has fixed grip, clear and dry at 20 C. AI drive forces clear weather without changing the player's choice.
- **Automatic recovery** is one of the assists, so it is off in training and in AI drive. The HUD counts interventions if the flag is turned on.
- **Realistic mode** (off by default) turns all of the above back on for the AI. The policy was not trained for it.
- **Step.** Physics 1/60 s everywhere; a decision is 4 ticks. The browser uses a fixed-rate clock at 15 Hz.

### 5. Track

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 5.1 | Centreline on asphalt | PASS | 100.000% of 3,350 samples (road-span lookup on the mesh). |
| 5.2 | Lap length, closure | PASS | 6,697.959 m, sample spacing 1.9994 m. Gap from the last sample back to the first 1.999 m (one spacing). Largest gap between samples 2.19 m. |
| 5.3 | Widths | PASS | Min 6.40 m, median 9.61 m, max 49.86 m. 0 stretches under 6 m. 20 stretches over 16 m, for example s 133 to 144, s 190 to 215, s 220 to 258, s 274 to 338, s 814 to 844 and s 2167 to 2193. |
| 5.4 | One start constant, pose | PASS | `TRACK.startLine` only: (661.496, -752.602) m, heading 3.06652 rad. Centreline s = 0 is 0.002 m from it with the same heading. On the pit straight, 125 m before La Source. |
| 5.5 | Route at the Bus Stop and Les Combes | PASS | In config: `CENTRELINE_BUILD.routeChoices` = `busStop: 'straight'`, `lesCombes: 'straight'`, with the alternatives in `docs/route-bus-stop.png` and `route-les-combes.png`; the tool is `npm run track:routes`. |
| 5.6 | `s` jumps over 100 noisy laps | PASS | 100 laps, 334,877 updates, speeds 5 to 55 m/s, lateral noise (sd 2 m, clamped to the road) and heading noise (sd 0.1 rad): largest step 4.07 m, no update reached the 5 m clamp, 100 of 100 laps completed. |
| 5.7 | Lamp posts | PASS | 179 lamps. 0 on the road surface. 33 are within half-width plus 1 m of the centreline. None are collidable in the training profile (`lamps: false`). |
| 5.8 | Speed-profile bot | PASS | Standing lap 169.87 s (2:49.9), clean. 10 seeded random-start laps: 10 of 10 clean, 167.9 to 171.3 s. |
| 5.9 | Chart reference line reads a generated file | PASS | `src/ui/lapHistory.js` imports `src/ui/lapReferences.json`, generated by `node tools/referenceBot.js references`; its speed-profile entry is 169.867 s, the same as 5.8. |
| 5.10 | Observation: Les Combes | NOTE | The left half-width is 31.7 m at s 2185 (the apex) because paved runoff counts as road, and the width reaches 49.86 m at s 2167 to 2193. A car can run wide there without terminating, and the half-width features at +40 m jump on the approach (left half-width 5.5 m at s 2153, 7.4 m at s 2161, 31.7 m at s 2185). |

### 6. Training results

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 6.1 | `docs/experiments.md` against the logs on disk | PASS | Five numbers re-derived from `runs/e1`, `runs/e1b`, `runs/e2`: E1 1,850 `segmentDone`; E1b 1,289 `no-progress`; E2 3,219 `segmentDone`; E2 last 300 episodes 299 `segmentDone`; E2 wall time 1,262 s (21 min). All match. The teammates' Stage 1 table matches their committed `docs/experiments/robustness/curves.csv` (50.8%, 43.0%, 50.9% at 100k, 200k, 1M). Their runs are not on this disk, so only the committed CSVs were checked. |
| 6.2 | Commit of each experiment, on `origin/main`? | PASS | E1, E1b, E2: `ae290c0`, an ancestor of `origin/main`. Robustness and Stage 1 runs: `0786fd2`, an ancestor of `origin/main`. |
| 6.3 | Run E2 twice, seed 42, 100k steps | PASS | 116 s and 108 s. The progress rows (5 of 5) and all 737 episode rows are identical. `policy.pth` is byte-identical (same sha256 prefix `b66fcaaaee08`) and `normalize.pkl` is byte-identical. Only the zip wrapper differs (timestamps). |
| 6.4 | Missing checkpoints | UNKNOWN | `runs/e1`, `runs/e1b`, `runs/e2` (pre-merge code, `ae290c0`) are on this disk with checkpoints every 100k. The teammates' runs (`e2-s7`, `e2-s123`, `stage1-combes`, `merged`) are not on this disk. |

Determinism: nothing found. This machine reproduces a run exactly, so the earlier gap between my E1 curve and the
teammates' reconstructed E1 curve (same seed, different code and machine) comes from the code differences,
not from random draws, as far as this check can say. A seed does not make runs on different machines
or code comparable.

### 7. Browser and ONNX

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 7.1 | WASM against SB3, 1,000 observations | PASS | Max action error 2.38e-7 (tolerance 1e-4). |
| 7.2 | Closed loop, 500 decisions | PASS | Matches `evaluate.py` across episode boundaries. |
| 7.3 | Production build in a browser | PASS | `vite preview` of `npm run build`, headless Edge (software WebGL): game ready in 12 s, AI drive loads the model in **1,891 ms** (includes the 14.8 MB WASM), the button reads "AI driving", **0 console or network problems**. Taking over returns the button to "AI drive" and the HUD to 0 km/h. |
| 7.4 | AI profile forced and restored | PASS | Unit tests (`aiRunProfile`, `aiDrive`); the HUD assists row stays at 0 while AI drives. |
| 7.5 | Assists in AI mode | PASS | None: the AI run profile has `assists: false`, `lamps: false`, `damage: false`, `tyreWear: false`, `fixedGrip: true`. Realistic mode restores the player's own settings. |
| 7.6 | Missing or invalid `VITE_POLICY_URL` | PASS | Missing: the default `public/policy.onnx` loads. Invalid (a build with a URL that returns the HTML page): "Can't create a session ... protobuf parsing failed" in the console, toast "AI unavailable · Human control", button back to "AI drive", game keeps working. The variable is read at build time. |
| 7.7 | Sizes | NOTE | `policy.onnx` 24 KB, WASM 14.8 MB. |
| 7.8 | Inference time per decision | UNKNOWN | The HUD shows a mean only after 15 decisions, and software rendering was too slow to reach it in 8 s. Load time is above. |

### 8. Assets and licences

Full per-file tables are in `docs/licences.md` (22 music files, 40 generated sounds). Checked against the repository
and the build:

| Item | OK to publish publicly? | Reason |
| --- | --- | --- |
| Track (Dave Love, CC BY 4.0) | yes | Credited in `CREDITS.md` and the in-game footer, with links. |
| Porsche 911 GT3 RS (Res1n, CC BY 4.0) | yes | Credited in both. |
| G63 AMG Brabus (Echoo, CC BY-NC-ND 4.0) | **no** | Non-commercial and no derivatives; the shipped web copy is modified. The footer credits it but does not clear it. |
| `public/music` (20 GTA VI tracks, 2 Sarigama.lk tracks, 95.5 MiB) | **no** (GTA VI), **unknown** (Sarigama.lk) | No licence or permission anywhere in the repo. They are tracked in git and copied into `dist/` (about 100 MB). |
| ElevenLabs sound effects (40 files) | yes, non-commercial only | Free plan, `commercialUse: false`, needs the `elevenlabs.io` attribution; the footer has it. |
| `public/loading/*.webp` | unknown | No author, source or licence recorded. |
| Key-like strings | PASS | No match in any tracked text file or in the history of text files. Matches of the search patterns are in binary files (random bytes) and the untracked `.glb`. No `.env`, `.pem` or key files tracked. |
| Absolute home paths in committed files | FAIL (minor) | Seven JSON files in `docs/experiments/robustness/` hold an absolute macOS home path in their `checkpoint` field. |

Total transfer of the production build is 145 MB: the music is about 100 MB, then the WASM (14.8 MB), the two cars (21.7 MB)
and the track (6.6 MB).

### 9. Docs

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 9.1 | README describes the current project | PASS, with 2 stale lines | No ray sensors, correct run steps, links to `docs/rl-setup.md` and `docs/rl-contract.md`. Stale: it says the policy backend is set with `vector.backend` (the key is `vector.config.backend`), and says CI runs only the Node tests and the build (it also runs the Python tests). |
| 9.2 | `docs/rl-setup.md` Windows commands | PASS, with one that fails here | In a fresh venv in a temp folder: install 252 s, `pip check` clean, 19 tests pass, the dry run (20,000 steps, 40 s), `evaluate.py`, and `export_onnx.py` (1,000 samples, max error 6.6e-7) all work. **`py -3.12 -m venv .venv` fails on this machine** ("No runtime installed that matches 3.12") because the launcher has no 3.12; the venv was created with another 3.12 interpreter. |
| 9.3 | Docs that contradict the code | FAIL | `README.md` (two lines above). `docs/rl-setup.md` says the backend is `real` or `stub` (`policy` also exists). `docs/rl-contract.md` lists "invisible edge barrier" in the `wall` rule, but the upstream change replaced the edge walls with the visible La Source closure. |

## 2. Ranked problem list

Worst first, by damage to a trained model or to the demo.

1. **The demo ships no trained policy.** `public/policy.onnx` is a 24 KB untrained actor (the README says so). AI drive hits barriers. Fix: export the E2 checkpoint with `export_onnx.py`, check parity, commit it. Owner: bridge and Python, browser and viewer. (Phase 2 step 0 commits the checkpoint.)
2. **Training stalls at Les Combes** (0 of 50 perturbed starts complete; the car brakes to a stop about 20 m before the corner and holds the brake). A `no-progress` timeout costs about -0.075 and a crash -25, with about +4.4 left in the section, so stalling wins unless the chance of passing the corner exceeds about 85%. Fix: penalise the no-progress truncation (flag) or lower the crash penalty; test both (Phase 2). Owner: observation and reward, env core.
3. **Mixed starts use one segment end.** `src/rl/worker.js:91` passes `config.start.segment.toS`, which in a mixture is the named segment's end (Combes 2,600 m). Kemmel starts therefore end at 2,600 m, not 2,121 m, so their completion and returns in Stage 1 are not what `docs/experiments.md` implies. Fix: each start carries its own segment end (Phase 2 step 0a). Owner: bridge.
4. **Publication blockers in the assets** (see section 8): 20 commercial music tracks tracked and shipped, the G63 model under CC BY-NC-ND, free-plan sound effects, unattributed loading images. Fix: remove or replace the music and the G63 from the public build and from git history before the repo or site goes public; get written permission or swap the assets. Owner: browser and viewer.
5. **Large files in git.** Three files over 10 MB (G63 46.9 MB, Porsche 21.1 MB, G63 web 12.7 MB), 240 MiB pack, the 95.5 MiB of music. Fix: Git LFS or an external download for models and music, and never re-add them to history. Owner: track and assets.
6. **Observation quality in corners.** Curvature at 300 m is clipped for about 1 in 5 samples, curvature at 160 m and required corner speed also clip, and `headingErrCos` is about constant 1. The policy loses look-ahead where it matters (before tight corners) and spends one input on a constant. Fix: widen the curvature scale or use a signed-log scale; drop or replace obs 8. This changes the contract, so it needs sign-off. Owner: observation and reward.
7. **Open collision holes** at (851.0, -411.5) (29.5 cm, on the racing line next to a kerb step) and (669.2, -902.4) (45 cm, pit area). The bot passes the first cleanly. Fix: a flat strip at the lower level, as `docs/collision.md` proposes. Owner: track.
8. **The build is 145 MB**, mostly music; a 5.6 MB main chunk. Fix: lazy-load the music and the second car. Owner: browser and viewer.
9. **Les Combes geometry.** The apex has a 31.7 m left half-width because paved runoff counts as road, and half-widths jump with look-ahead. It lets a car run wide without ending the episode and gives obs 15 and 16 a step between s 2160 and s 2185. Worth checking in the stall analysis. Owner: track.
10. **Docs out of step with the code** (section 9.3). Fix: three one-line edits. Owner: docs, bridge and Python.
11. **Setup command fails on machines without a 3.12 launcher entry** (`py -3.12`). Fix: say "any Python 3.12 or 3.13 interpreter". Owner: bridge and Python.
12. **Housekeeping.** `target/` not in `.gitignore`; a 20.9 MB untracked `.glb` in the repo root; `5ae6984` touches 32 files; an unexplained stash; absolute home paths in seven committed JSON files. Owner: repo.

## 3. Demo blockers

- No trained policy in the build (problem 1).
- 20 commercial tracks (and 2 of unknown terms) in `public/music`, shipped in `dist/`.
- The G63 model is non-commercial and no-derivatives, and the web copy is modified.
- The ElevenLabs audio is non-commercial only; the attribution is present.
- The loading images have no recorded source.
- The 145 MB build is slow to serve (mainly the music).

## 4. What could not be checked, and why

- **Remote CI results.** `gh` is not installed and there is no API token here. The workflow file was read, not its runs.
- **Real-GPU browser behaviour.** The click-through used headless Edge with software WebGL. Frame rate, GPU memory, Chrome and Firefox were not tried. Inference time per decision could not be read in 8 s of software rendering.
- **The `flipped` termination end to end.** Covered by unit tests, not driven.
- **Teammates' training runs** (`e2-s7`, `e2-s123`, `stage1-combes`, `merged`). Their checkpoints are not on this machine; only their committed CSV and JSON were checked.
- **Linux and macOS.** Everything ran on Windows 11. The test that expects exit code -9 on a killed worker had to be made platform-neutral earlier; other Windows-only differences may exist.
- **Licence status of the loading images and the Sarigama.lk tracks.** No information in the repository.
- **Git history for large blobs.** The pack is 240 MiB; I did not list which historical blobs make it up.
- **Audio.** No sound was played; only the files and licences were checked.
