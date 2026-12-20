# Full Spa lap with PPO

The deterministic PPO policy completed the 6,697.959 m lap on all 100 perturbed standing starts. The final training configuration uses a 195 s limit.

| Seed | Completed | Mean lap (s) | Best lap (s) | Slowest lap (s) |
|---|---:|---:|---:|---:|
| 20270401 | 50/50 | 190.061 | 188.867 | 191.133 |
| 20270402 | 50/50 | 189.960 | 188.600 | 191.267 |

The fresh verification on seed 20270402 allowed 400 s. Every lap ended with `segmentDone` and finished within 191.3 s.

The final run added 288,000 PPO steps in 48.59 s. Its lineage was `lap-combes-replay/final` → `lap-corner-bus-slow/336000` → `lap-polish2/final`.

The checkpoint and exported `policy.onnx` are stored locally under `runs/lap-polish2/final`. The ONNX parity test reported a maximum absolute action error of 1.07288361e-6 over 1,000 samples, within the 1e-5 tolerance. The evaluation records are `gate-standing.json` and `verify-20270402.json` in the run directory.
