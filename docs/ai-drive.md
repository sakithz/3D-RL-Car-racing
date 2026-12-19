# AI drive at Spa

Select **AI drive** in the timing panel. The first click loads the WebAssembly runtime and the exported actor. **Take over** returns control to the human. The timing readout includes module loading, WASM initialization, model download and session creation. The mean measures only prediction, including tensor conversion. The number in parentheses counts decisions.

The included policy is an untrained SB3 PPO actor with a positive throttle bias so it moves. It will hit barriers. AI uses the same interactive handling and checkpoint recovery as a human. The parity rollouts both use the headless training profile.

## Run profile

AI drive runs under the training profile (`PROFILES.training` in `src/config.js`): lamp posts are not collidable, impacts add no damage, tyres do not wear, grip is fixed (surface ratio only) and the weather is clear and dry at 20 °C. The physics step is fixed at 1/60 s, as in every mode. Taking over restores the player's settings: the flags, weather, damage, tyre state and lamp posts, as they were when AI started. The car's own position and speed carry over. `src/car/aiProfile.js` holds this switch; `physics.snapshot()` and `physics.restore()` in `src/physics/drivingPhysics.js` hold the saved state.

The live session keeps the human rules that the training environment does not have: automatic braking when the pedal is released, and recovery to the last checkpoint instead of ending the episode. Dents already on the body stay visible during an AI run, though its damage score is zero.

**Realistic mode** (off by default) runs the AI under the player's own settings: weather, damage, tyre wear and lamp posts. The policy was not trained for it. Turning it on during a run restores the player's settings at once.

## Lap chart

The chart shows the last ten player laps. Hover a bar for driver and time. Cyan indicates human, green indicates AI and lavender indicates both drivers in one lap. The two dashed lines are generated reference laps:

- **Speed-profile bot 2:49.9:** a clean standing lap from the speed-profile reference driver under the training profile with lamp posts removed.
- **Bot 16 m/s 6:53.1:** the clean pure-pursuit lap with lamp posts enabled, kept for comparison.

`npm run track:reference -- references` runs both laps and writes `src/ui/lapReferences.json`, which the chart imports. `npm test` checks that the JSON file exists and re-runs both laps through their runners to match the stored times and confirm there are no failures. History survives reloads when local storage is writable and holds player laps only.

## Running a trained actor

Set `vector.config.backend` to `"policy"` in the training configuration to train on the browser's decision-level environment (`src/rl/policyEnv.js`). Both `"policy"` and the default `"real"` use the 19 observations and 2 actions from [the contract](rl-contract.md). The default training configuration, `python/dry-run.json`, sets `"real"`. This does not affect the browser, which loads the exported ONNX file.

Run `python python/export_onnx.py <checkpoint>` in the training environment. Serve the resulting `policy.onnx` at a URL accessible to the browser. Set `VITE_POLICY_URL` to that URL before starting Vite or building. Leave it unset to use the demo in `public/policy.onnx`. Normalization, deterministic mean and clipping are embedded in the export.

## Reproducing the parity checks

Run `python python/policy_fixture.py` to regenerate the demo and the fixtures with seed 42. This overwrites the demo file. The script creates a temporary SB3 checkpoint, exports it, records 1,000 raw observation/action pairs in little-endian float32 format and invokes `python/evaluate.py` for 500 decisions. The trace records each transition's progress since reset, including the terminal transition before an automatic reset.

Run `npm test` for the Node checks, including both WASM comparisons. CI reads the committed fixtures and needs no Python environment.
