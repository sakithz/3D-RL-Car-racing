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
& $py -m pytest -q python\tests
& $py python\benchmark.py
```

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

The file selects the real simulator. Change backend to stub for transport-only development.
Two workers with two worlds each and 250 steps per rollout give 1,000 transitions per
update and 20 updates. The horizon is 360 simulated seconds to allow a full lap.
The actor and critic each use two hidden layers of 256 units. Only observations are
normalized. Episode return is therefore measured in metres. CSV rows in episodes.csv
represent finished episodes. Lap completion is 0 or 1 and best time stays blank until a lap
finishes. TensorBoard averages episode metrics per logging interval and counts reasons.
Best times and counters restart per process. See [the wire contract](rl-contract.md).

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
