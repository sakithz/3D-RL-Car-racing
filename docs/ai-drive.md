# AI drive at Spa

Select **AI drive** in the timing panel. The first click loads the WebAssembly runtime and the exported actor. **Take over** returns control to the human. The timing readout includes module loading, WASM initialization, model download and session creation. The mean measures only prediction, including tensor conversion. The number in parentheses counts decisions.

The default policy is the bundled trained full-lap RL v1 actor (`fulllap-rl-v1`). The untrained SB3 PPO demo actor with a positive throttle bias stays available with `?policy=demo` and in the policy menu. By default AI drive disables the live-game driving assists that training does not have, so it uses the same handling as the headless training profile. The parity rollouts both use the headless training profile.

## Run profile

AI drive runs under the training profile's run rules (`PROFILES.training` in `src/config.js`): lamp posts are not collidable, impacts add no damage, tyres do not wear, grip is fixed (surface ratio only), driving assists are off and the weather is clear and dry at 20 °C. The physics step is fixed at 1/60 s, as in every mode. Taking over restores the player's settings: the flags, weather, damage, tyre state and lamp posts, as they were when AI started. The car's own position and speed carry over. `src/car/aiProfile.js` holds this switch; `physics.snapshot()` and `physics.restore()` in `src/physics/drivingPhysics.js` hold the saved state.

Human driving keeps the live-game driving assists (`PROFILES.human`, `assists: true`): the parking/release interlock, automatic braking when the pedals are released, speed-based steering limits with joystick shaping and extra angular damping, and recovery to the last checkpoint on a rollover. AI drive turns these off by default. The one safety net it keeps is the `isLost` respawn: an off-map car is returned to its last checkpoint, but that recovery is counted as a failure. Without assists, a rollover ends AI drive and returns control to the human. Dents already on the body stay visible during an AI run, though its damage score is zero.

The HUD **Assists** row counts every automatic-braking tick and every recovery during AI driving. A lap whose own count grew is stored with `assisted: true`; it stays in lap history but is left off the clean-lap chart.

**Realistic mode** (off by default) runs the AI under the player's own settings: weather, damage, tyre wear, lamp posts and driving assists (`assists: true`). The policy was not trained for it. Turning it on during a run restores the player's settings at once.

## Lap chart

The chart shows the last ten clean player laps; laps marked assisted (any counted automatic-braking or recovery intervention during AI drive) are kept in history and excluded from the chart. Hover a bar for driver and time. Cyan indicates human, green indicates AI and lavender indicates both drivers in one lap. The two dashed lines are generated reference laps:

- **Speed-profile bot 2:49.9:** a clean standing lap from the speed-profile reference driver under the training profile with lamp posts removed.
- **Bot 16 m/s 6:53.1:** the clean pure-pursuit lap with lamp posts enabled, kept for comparison.

`npm run track:reference -- references` runs both laps and writes `src/ui/lapReferences.json`, which the chart imports. `npm test` checks that the JSON file exists and re-runs both laps through their runners to match the stored times and confirm there are no failures. History survives reloads when local storage is writable and holds player laps only.

## Running a trained actor

Set `vector.config.backend` to `"policy"` in the training configuration to train on the browser's decision-level environment (`src/rl/policyEnv.js`). Both `"policy"` and the default `"real"` use the 19 observations and 2 actions from [the contract](rl-contract.md). The default training configuration, `python/dry-run.json`, sets `"real"`. This does not affect the browser, which loads the exported ONNX file.

Run `python python/export_onnx.py <checkpoint>` in the training environment. Serve the resulting `policy.onnx` at a URL accessible to the browser. Set `VITE_POLICY_URL` to that URL before starting Vite or building. Leave it unset to use the default catalog policy (`fulllap-rl-v1`); use `?policy=<id>` to pick another catalog entry such as `demo`. Normalization, deterministic mean and clipping are embedded in the export.

## Reproducing the parity checks

Run `python python/policy_fixture.py` to regenerate the demo and the fixtures with seed 42. This overwrites the demo file. The script creates a temporary SB3 checkpoint, exports it, records 1,000 raw observation/action pairs in little-endian float32 format and invokes `python/evaluate.py` for 500 decisions. The trace records each transition's progress since reset, including the terminal transition before an automatic reset.

Run `npm test` for the Node checks, including both WASM comparisons and `tests/aiAssistParity.test.js`, which runs 200 decisions with assists off on a recorded start and checks that live AI drive predicts the same actions as the headless env. CI reads the committed fixtures and needs no Python environment.
