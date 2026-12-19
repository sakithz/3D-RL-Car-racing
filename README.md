# 3D RL Car Racing

A browser racing game on the Circuit de Spa-Francorchamps 1992 layout, with a headless
reinforcement-learning environment that runs the same car physics in Node.

The game uses Three.js for rendering and Rapier for physics. The training stack uses
PPO from Stable-Baselines3 and can export a trained policy to ONNX. There is no trained
policy checked in yet, and the browser does not yet load an ONNX model.

## What the project is

- **Game:** drive a 2023 Porsche 911 GT3 RS or a Brabus G63 on a scaled Spa-Francorchamps
  model, with weather, time of day, damage, tyre wear, audio and a local music player.
- **Training environment:** the same Rapier world and vehicle code run headless in Node,
  driven from Python through a newline-delimited JSON worker protocol.
- **Observation and rewards:** a 19-value numeric observation with curvature look-ahead,
  no ray sensors, and a reward built from progress, time, steering change, crashes and laps.
- **Deployment:** Vite builds a static site. ONNX export exists for a future in-browser
  inference path; the current browser game is driven by keyboard or gamepad input.

Out of scope: opponent cars, pit stops, camera-image input.

## Run the game

Requires Node 22 or 24.

```powershell
npm install
npm run dev
```

Open the URL printed by Vite. Useful query parameters:

| URL | View |
| --- | --- |
| `/` | Porsche 911 GT3 RS on Spa |
| `/?car=g63` | Brabus G63 on Spa |
| `/?overview` | Full-track viewer |
| `/?plane` | Flat test plane |
| `/?debug` | Debug session with overlays |

Production build:

```powershell
npm run build
npm run preview
```

Controls: WASD or arrows to drive, Shift to boost, Space to brake, R to reset,
Shift+R to repair, F to recenter the chase camera, I for the cockpit, P for music,
Tab for the next track, U for the audio debug panel, V for surface colours and C for
colliders.

## Run training

The full Windows setup, dry run and export commands are in
[docs/rl-setup.md](docs/rl-setup.md). In short:

```powershell
py -3.12 -m venv .venv
$py = ".\.venv\Scripts\python.exe"
& $py -m pip install -r python\requirements.txt
& $py python\train.py --config python\dry-run.json --out runs\dry
& $py python\evaluate.py runs\dry\final --episodes 5
& $py python\export_onnx.py runs\dry\final
```

The dry run uses PPO with 2 workers and 2 environments each, 250 steps per rollout and
20,000 transitions on CPU. Training writes TensorBoard logs, checkpoints and an
`episodes.csv` under `runs/`, which is git-ignored. The exporter compares ONNX output
against Stable-Baselines3 before writing `policy.onnx`.

## RL contract summary

The complete contract, including the bridge protocol and ownership notes, is in
[docs/rl-contract.md](docs/rl-contract.md).

- **Decision rate:** one decision is 4 physics ticks at 60 Hz, so 15 decisions per second.
- **Action:** two continuous values in `[-1, 1]`: `steer` (`-1` full left, `+1` full right)
  and `throttleBrake` (`> 0` throttle, `< 0` brake).
- **Observation:** 19 values, with no rays:
  - forward and lateral speed, yaw rate, steering angle, previous steer and throttle/brake;
  - lateral offset ratio, heading-error sine and cosine;
  - signed curvature at 10, 20, 40, 80, 160 and 300 m ahead;
  - left and right half-widths 40 m ahead, and the fraction of wheels off asphalt;
  - required corner speed for the tightest curvature ahead.
- **Reward:** `+0.01` per metre of new best progress, `-0.001` per decision,
  `-0.005` per unit of steering change, `-25` on a crash and `+5` per completed lap.
- **Termination:** `left-road`, `wall`, `flipped`, `wrong-way`.
- **Truncation:** `time-limit` at 120 simulated seconds, or `no-progress` after 5 seconds
  without 1 m of new best progress.

## Repository layout

| Path | Contents |
| --- | --- |
| `src/` | Browser game: car, physics, track, audio, UI and RL modules |
| `src/rl/` | Headless environment, observation, reward, termination and worker |
| `python/` | PPO training, evaluation, ONNX export and Python tests |
| `assets/cars/` | Processed car models; `assets/cars/web/` holds the meshopt web copies |
| `assets/processed/` | Built track, collision mesh, centreline and measurements |
| `assets/raw/` | Raw source models, git-ignored |
| `assets/audio/` | Generated ElevenLabs takes and the selection manifest |
| `tools/` | Track, audio, car-measurement and benchmark commands |
| `tests/` | Node test suite (`npm test`) |
| `docs/` | RL contract, setup, track assets, calibration and licence audit |
| `public/` | Static files copied into the build, including music |

## Current status

As of 19 December 2026:

- The browser game is playable on the Spa model with both cars, weather, time of day,
  damage, tyre wear, audio, a HUD and a local music player.
- The headless RL environment, worker bridge, observation/reward/termination code,
  PPO training scripts, evaluation and ONNX export are implemented.
- `npm test` passes 375 Node tests, and CI runs the tests and the production build.
- No trained policy, ONNX model or training run is committed. `runs/` is ignored, and
  no in-browser ONNX runtime is wired yet.
- The game is not yet clear for unrestricted public publication:
  - the G63 model is CC BY-NC-ND 4.0 (non-commercial, no derivatives);
  - `public/music` contains 22 commercial recordings with no licence in the repo;
  - the ElevenLabs audio is free-plan output, so it is non-commercial and needs an
    `elevenlabs.io` attribution.

See [CREDITS.md](CREDITS.md) and [docs/licences.md](docs/licences.md) for the full lists
and the publish/do-not-publish reasons.

## Credits

Track by Dave Love, Porsche model by Res1n, G63 model by Echoo, and sound effects
generated with ElevenLabs. Full attribution and licence links are in
[CREDITS.md](CREDITS.md).
