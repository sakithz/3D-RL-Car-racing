# Bridge and PPO dry-run results

Verified on 16 December 2026 against commit `5817058` on macOS with Node 24.12.0
and Python 3.12.16. See [setup and reproduction commands](rl-setup.md).

The bridge is ready for observation and reward integration. This short run
verifies the training pipeline. The policy did not complete a lap.

## Checks

- Imported Torch 2.7.1, Gymnasium 1.1.1, Stable-Baselines3 2.7.0, NumPy 2.2.6,
  ONNX 1.18.0, ONNX Runtime 1.22.0, TensorBoard 2.19.0 and pytest 8.4.1.
  The dependency check found no conflicts.
- All 321 Node tests and 7 Python tests passed. Gymnasium issued six warnings
  for unbounded observations and unavailable alternate render modes across
  the two headless environments.
- Both backends passed check_env and reproduced the same 100-step trajectory
  on repeated seeded runs. A killed worker raised an explicit error.
- The stub integration test resumed a 32-step checkpoint to a target of 64,
  then evaluated and exported the resumed policy.

## Random-action bridge benchmark

Each trial used four environments per worker, automatic resets and 100,000
individual transitions. All four finished without crashes. The timer excludes
startup and the initial reset. These rates exclude PPO updates.

| Backend | Workers | Seconds | Steps/s |
| --- | ---: | ---: | ---: |
| Stub | 1 | 0.845 | 118,334.1 |
| Stub | 4 | 0.463 | 215,951.3 |
| Real | 1 | 10.803 | 9,256.7 |
| Real | 4 | 3.214 | 31,109.6 |

## Real simulator

The default dry-run configuration used two workers with two environments each,
seed 42, CPU PPO and 20 rollouts of 1,000 transitions. All four saved policies
loaded at their expected step counts of 5,000, 10,000, 15,000 and 20,000.

| Metric | Training | Deterministic evaluation |
| --- | ---: | ---: |
| Completed episodes | 54 | 5 |
| Mean return | 0.875327 | 7.982033 |
| Mean progress (m) | 0.875327 | 7.982033 |
| Maximum progress (m) | 6.965538 | 7.982033 |
| No-progress truncations | 54 | 5 |
| Completed laps | 0 | 0 |

All five evaluation episodes used the same start and lasted 439 ticks each.
No best lap time was available. The training CSV contained 54 episode rows.
TensorBoard recorded return, progress, lap completion and no-progress counts
through step 20,000. The final no-progress count matched the CSV.

The exported model passed the ONNX checker. On 1,000 seeded random raw
observations, the maximum absolute difference from deterministic PyTorch
actions was 3.57627869e-7, below the 1e-5 limit with zero relative tolerance.

## Handoff

The current eight observations and progress-in-metres reward are baselines in
[worker.js](../src/rl/worker.js). When replacing them, keep the handshake fields
in the same order as the observation vector and update the [contract](rl-contract.md).
Retest both backends and train fresh normalization statistics and a new policy
if the observation schema changes.
