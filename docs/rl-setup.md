# Racing PPO on Windows

Use PowerShell from the repository root with Node 22 or 24 and 64-bit CPython 3.12
or 3.13. Use a new venv on each operating system. If py -0 only lists 3.15,
install Python 3.12 with `winget install -e --id Python.Python.3.12` and reopen PowerShell.
For 3.13 replace -3.12 with -3.13 below. No activation is needed.

```powershell
git pull --ff-only
npm install
py -0
py -3.12 -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install --upgrade pip
& $py -m pip install -r python\requirements.txt
& $py -m pip check
& $py -c "import sys,torch,numpy,gymnasium,stable_baselines3,onnx,onnxruntime,tensorboard,pytest; print(sys.version); print([(m.__name__,m.__version__) for m in (torch,numpy,gymnasium,stable_baselines3,onnx,onnxruntime,tensorboard,pytest)]); print('CUDA build',torch.version.cuda)"
npm test
& $py -m pytest -q python\tests -m "not slow"
& $py python\benchmark.py
```

Add `-m slow` to run the model tests as well: they train, resume, evaluate and export a
small policy with PyTorch. CI runs only the tests that are not marked slow.

The Windows Torch pin uses CPU wheels. Training explicitly selects CPU on every OS.
Node tests have no Python dependency. The benchmark uses only the Python standard
library and Node. It includes random actions, JSON transport, simulation and automatic
resets, excluding startup and initial reset. Each trial counts 100,000 individual
transitions across four environments per worker. It does not measure PPO updates.

## Dry run and export

```powershell
& $py python\train.py --config python\dry-run.json --out runs\dry
& $py python\evaluate.py runs\dry\final --episodes 5
& $py python\export_onnx.py runs\dry\final
& .\.venv\Scripts\tensorboard.exe --logdir runs\dry\tensorboard
```

The file selects the real simulator. Set `backend` to `stub` inside `vector.config` for
transport-only development. Two workers with two worlds each and 250 steps per rollout give
1,000 transitions per update and 20 updates. The horizon is 360 simulated seconds to allow a full lap.
The actor and critic each use two hidden layers of 256 units. Observations are already scaled to
[-1, 1] by the contract and are normalised again by the training wrapper.

Rewards, termination and the observation all come from Node (`src/rl/contractEnv.js`); Python adds
nothing. Episode return is therefore in reward units: 0.01 per metre of new progress, minus 0.001 per
decision and a steering-change term, minus 25 for a crash, plus 5 per lap (`REWARD_CONFIG`).

Files in the output directory:

- `episodes.csv`: one row per finished episode with step, env, return, length (decisions),
  progress (m), laps, best lap time (s, blank until a lap finishes) and the termination reason.
- `progress.csv` and the console: every `log_every` steps (default 20,000) the mean and best
  progress of the episodes that ended in that window, mean length, laps, mean return and the
  termination reason counts.
- `<steps>/`: a checkpoint, with `best-episode.json`: the replay of the episode that got furthest since the
  previous checkpoint. Load it in the debug viewer (`?debug`) with its replay file loader.
- `tensorboard/`: the same metrics for TensorBoard.

Best times and counters restart per process. See [the wire contract](rl-contract.md).

## The bridge

`python/racing_env/worker.py` starts `node src/rl/worker.js '<json settings>'` and speaks the protocol
of [the wire contract](rl-contract.md): `hello`, `reset`, `step`, `close`, one JSON line each way. The
settings (all in `src/rl/workerConfig.js`, unknown keys are rejected):

| Key | Meaning |
| --- | --- |
| `nEnvs`, `backend`, `autoReset`, `seed`, `car` | Environments per worker, `real`, `policy` or `stub`, reset finished environments inside the worker, the base seed, the car |
| `timeLimitS`, `noProgressWindowS`, `noProgressMetres` | The truncation limits (docs/rl-contract.md) |
| `start` | Overrides of `START_SAMPLER_CONFIG` (`src/rl/startSampler.js`): `mode` is `random` (the default: anywhere on the lap, 20% the real line, offset up to 30% of the half-width, heading up to 5 degrees, speed 0 to 25 m/s), `segment` or `fixed` (the real start line, standing, no randomness) |
| `noProgressIsFailure` | `true` by default (the contract): a no-progress timeout is a terminated episode that takes the crash penalty; its reason stays `no-progress`. `false` restores the first contract's free truncation, which every experiment before E3a ran with |
| `reward` | Overrides of `REWARD_CONFIG`, for experiments, for example `{"crashPenalty": 5}`. The contract file is not changed |

Additions to the contract's messages: the `ready` reply also carries `actionLow`, `actionHigh` and
`lapLength`, so Python builds both spaces from the handshake. A finished episode's `info` also has
`start`, the reset options it began with, which is what the replay files record. Seeds in a `reset` message
reseed that environment's start draws, so the same seeds give the same starts. Evaluation (`evaluate.py`)
sets `start.mode` to `fixed`.

The training log (`progress.csv`, every `log_every` steps) ends with four columns that show a stalled policy:
`no_progress_share` (share of episodes that ended by the no-progress limit), `stall_share` (the share of all
episodes that ended by it after more than 100 m, so the car got going and then stopped),
`no_progress_median_progress_m` and `no_progress_mean_speed_mps` (forward speed at that ending, from the step
`info.speedMps`). A policy that has learned to stop shows a high stall share with a speed near 0.

**How `segmentDone` is decided.** In `segment` mode an episode ends as `segmentDone` (a truncation, no crash
penalty) when `startS + sMax` reaches the end of its segment. A start drawn from the sampler carries its own
`segmentEndS`, the `toS` of the segment it was drawn from, so in a mixture (`start.mixture`) a Kemmel start
ends at 2,121 m and a Combes start at 2,600 m. Before this change the end was one value per worker, the named
`segmentName`'s `toS`, so Kemmel starts in a 70/30 mixture ran on to 2,600 m. A reset with explicit options
(evaluation, `python/evaluate.py`) has no end of its own and uses the named segment's `toS`. A crash or a
limit in the same decision outranks `segmentDone`.

## Continue an interrupted run

For example, after 10,000 transitions, use the following command instead of starting over.

```powershell
& $py python\train.py --config python\dry-run.json --resume runs\dry\10000 --out runs\continued
```

The target is 20,000 total transitions including the checkpoint. Keep vector and PPO
settings unchanged. Resume restores policy, optimizer and normalization and starts new
episodes. It does not restore in-flight physics. Use a separate output directory to
avoid mixing old and replayed metrics. Only load trusted checkpoints.

The exporter writes policy.onnx beside the checkpoint and compares 1,000 seeded
raw samples against deterministic SB3 predictions with an absolute tolerance of
0.00001 and no relative tolerance. Use the file only if the command succeeds.
Input raw is a float32 batch in handshake order. Output actions includes action clipping.
Do not normalize input twice.
