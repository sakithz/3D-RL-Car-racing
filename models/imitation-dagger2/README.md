# imitation-dagger2

The best full-lap policy so far: the 2x256 MLP pretrained by regression on the speed-profile bot (300,600 samples) and
trained further by two DAgger iterations (pool 500,600 samples). See `docs/imitation.md`.

| Test (deterministic policy) | Result |
| --- | --- |
| 20 standing laps (seed 20270401) | 14/20, mean 170.04 s, best 169.87 s (bot 169.87 s) |
| 50 fresh standing laps (seed + 1000) | 32/50 = 64% |
| 20 fresh standing laps (seed + 2000) | 15/20 = 75%, 0.34% of decisions off asphalt |
| Kemmel / Les Combes final test (50 each) | 50/50, 21.79 s / 49/50, 20.54 s |

The failures are one place: `wall` at s 6,500 to 6,599 m (the last corner). Iteration 2 was picked with the first 20 standing starts.

Files: `policy.zip` and `normalize.pkl` (SB3 PPO and VecNormalize statistics; `python/load_checkpoint.py` and `python/evaluate.py` read them),
`config.json` (the worker settings for evaluation), `policy.onnx` (observation normalisation baked in; also `public/policies/imitation-dagger2.onnx`).
The `policy.zip` holds an optimiser-less PPO model: the value head was never trained and must not be used.
