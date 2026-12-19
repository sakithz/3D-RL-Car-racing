# e2-kemmel

The E2 policy with seed 42, at the end of its 1,000,000 steps. It is the warm start for the Les Combes widening.

| | |
| --- | --- |
| Produced by | `python python/train.py --config python/experiments/e2.json --out runs/e2` (`config.json` here is that file, unchanged) |
| Git commit | `ae290c0` (before the merge of the teammates' work and the upstream track-wall change) |
| Date | 19 December 2026 |
| Seed | 42 for the workers and for PPO |
| Steps | 1,000,000 on 4 workers x 2 environments, 21 minutes on a Ryzen 3 7320U |
| Training segment | Kemmel, s 1,108 to 2,121 m, starts at 15 to 25 m/s |
| Files | `policy.zip` (1.7 MB, SB3 PPO), `normalize.pkl` (VecNormalize statistics, 3 KB), `config.json` |
| sha256 (first 16) | `policy.zip` abfe22463722ff91, `normalize.pkl` 44e4c6a5af797c73 |

The two files go together: the policy was trained on observations scaled by the statistics in `normalize.pkl`.

Check it, from the repository root:

```powershell
python python\load_checkpoint.py models\e2-kemmel --segment kemmel --segment combes
```

Perturbed evaluation, 50 starts (seed 20261219, lateral up to 30% of the half-width, heading up to 3 degrees,
speed 10 to 25 m/s), deterministic policy, on `main` at the commit that added this file:

| Segment | Completion | Mean time (s) | Terminations | Off-asphalt decisions |
| --- | ---: | ---: | --- | ---: |
| Kemmel | 50/50 | 29.23 | `segmentDone` 50 | 2.4% |
| Combes (never trained there) | 0/50 | 5.38 | `left-road` 50, at 144 m on average | n/a |

The speed-profile bot takes 21.78 s on Kemmel and 20.40 s on Combes from the same starts.
