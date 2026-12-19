# e3b-combes

The best checkpoint of E3b: Les Combes and Kemmel, crash penalty 5, the no-progress failure flag off. It is the first
policy to pass both segments with the best final-test time, and it is the warm start the Part 3 comparisons use.

| | |
| --- | --- |
| Produced by | `python python/train.py --config python/experiments/e3b.json --out runs/e3b --warm-start models/e2-kemmel`; this is `runs/e3b/best` (`config.json` here is that file) |
| Git commit | `7fda23c` |
| Chosen by | the held-out callback: 100% completion on both segments on held-out seed 20270201 (30 starts per segment), then the lowest mean time. It is the checkpoint at **360,000 steps**; the run stopped itself at 480,008 steps |
| Seed | 42 |
| Files | `policy.zip` (1.7 MB, SB3 PPO), `normalize.pkl` (VecNormalize statistics), `config.json` |

Final-test evaluation, 50 fresh starts per segment (seed 20261219, which the run never used for any choice), deterministic policy:

| Segment | Completion | Mean time (s) | Bot (s) | Off-asphalt decisions |
| --- | ---: | ---: | ---: | ---: |
| Combes | 50/50 | 19.85 | 20.40 | 0.0% |
| Kemmel | 50/50 | 26.74 | 21.78 | **35.6%** |

Read the Kemmel row with care: the policy is 5 s slower than the bot and drives with a wheel off the asphalt for a third of
its decisions on that straight (kerbs count as off asphalt). It completes, but it is not clean. The run's final policy (480k) is **0/50 on Combes**
(`left-road` after 9 s on average), so only this selected checkpoint passes; do not use `final`.

Check it, from the repository root: `python python\load_checkpoint.py models\e3b-combes --segment combes --segment kemmel`.
