# AI drive at Spa

Select **AI drive** in the timing panel. The first click loads the WebAssembly runtime and the exported actor. **Take over** returns control to the human. The timing readout includes module loading, WASM initialization, model download and session creation. The mean measures only prediction, including tensor conversion. The number in parentheses counts decisions.

The included policy is an untrained SB3 PPO actor with a positive throttle bias so it moves. It will hit barriers. AI uses the same interactive handling, weather, damage and checkpoint recovery as a human. The parity rollouts both use the headless training profile.

The chart shows the last ten laps. Hover a bar for driver and time. Cyan indicates human, green indicates AI and lavender indicates both drivers in one lap. The dashed line is a clean Porsche lap measured with the existing pure-pursuit bot at 16 m/s with lamps enabled. History survives reloads when local storage is writable.

## Running a trained actor

Set `vector.backend` to `"policy"` in the training configuration to use the 19 observations and 2 actions from [the contract](rl-contract.md). The older `real` bridge uses 8 observations and 3 controls and produces incompatible checkpoints.

Run `python python/export_onnx.py <checkpoint>` in the training environment. Serve the resulting `policy.onnx` at a URL accessible to the browser. Set `VITE_POLICY_URL` to that URL before starting Vite or building. Leave it unset to use the demo in `public/policy.onnx`. Normalization, deterministic mean and clipping are embedded in the export.

## Reproducing the parity checks

Run `python python/policy_fixture.py` to regenerate the demo and the fixtures with seed 42. This overwrites the demo file. The script creates a temporary SB3 checkpoint, exports it, records 1,000 raw observation/action pairs in little-endian float32 format and invokes `python/evaluate.py` for 500 decisions. The trace records each transition's progress since reset, including the terminal transition before an automatic reset.

Run `npm test` for the Node checks, including both WASM comparisons. CI reads the committed fixtures and needs no Python environment.
