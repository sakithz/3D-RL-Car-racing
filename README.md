# 3D RL Car Racing

A browser racing game on the Circuit de Spa-Francorchamps 1992 layout, with a headless
reinforcement-learning environment that runs the same car physics in Node.

The game uses Three.js for rendering and Rapier for physics. The training stack uses
PPO from Stable-Baselines3 and can export a trained policy to ONNX. The browser loads
policies on demand with ONNX Runtime Web; the bundled default is the trained full-lap
RL v1 policy, with an untrained demo actor still selectable for parity checks.

## Contents

- [What the project is](#what-the-project-is)
- [Run the game](#run-the-game)
- [Run training](#run-training)
- [RL contract summary](#rl-contract-summary)
- [Repository layout](#repository-layout)
- [Current status](#current-status)
- [Credits](#credits)

## What the project is

- **Game:** drive a 2023 Porsche 911 GT3 RS or a Brabus G63 on a scaled Spa-Francorchamps
  model, with weather, time of day, damage, tyre wear, audio and a local music player.
- **Training environment:** the same Rapier world and vehicle code run headless in Node,
  driven from Python through a newline-delimited JSON worker protocol.
- **Observation and rewards:** a 19-value numeric observation with curvature look-ahead,
  no ray sensors, and a reward built from progress, time, steering change, crashes and laps.
- **Deployment:** Vite builds a static site. The browser can be driven by keyboard or
  gamepad, or by a bundled ONNX policy through ONNX Runtime Web (default:
  `fulllap-rl-v1`; `?policy=demo` selects the untrained demo actor). Set
  `VITE_POLICY_URL` to override the model URL.

Out of scope: opponent cars, pit stops, camera-image input.

## Run the game

Requires Node 22 or 24.

```powershell
npm install
npm run dev
```

On macOS or Linux, run `npm install` and `npm run dev` in a terminal instead.

Open the URL printed by Vite. Useful query parameters:

| URL | View |
| --- | --- |
| `/` | Porsche 911 GT3 RS on Spa |
| `/?car=g63` | Brabus G63 on Spa |
| `/?policy=demo` | Select a catalog policy (default `fulllap-rl-v1`) |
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
colliders. The timing panel has an **AI drive** button (loads the ONNX actor on first
use) and **Take over** to return to manual control; lap times are charted against the
lap bot. See [docs/ai-drive.md](docs/ai-drive.md).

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

On macOS or Linux, create and activate the virtualenv with `python3 -m venv .venv` and `source .venv/bin/activate`, then run the same `python` commands without the `$py` variable.

The dry run uses PPO with 2 workers and 2 environments each, 250 steps per rollout and
20,000 transitions on CPU. Training writes TensorBoard logs, checkpoints and an
`episodes.csv` under `runs/`, which is git-ignored. The exporter compares ONNX output
against Stable-Baselines3 before writing `policy.onnx`. For the 19-observation policy
backend, set `vector.backend` to `"policy"` in the training config (see
[docs/ai-drive.md](docs/ai-drive.md)).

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
| `src/ai/` | Browser ONNX policy runner and fixed-rate AI drive clock |
| `python/` | PPO training, evaluation, ONNX export, parity fixtures and Python tests |
| `assets/cars/` | Processed car models; `assets/cars/web/` holds the meshopt web copies |
| `assets/processed/` | Built track, collision mesh, centreline and measurements |
| `assets/raw/` | Raw source models, git-ignored |
| `assets/audio/` | Generated ElevenLabs takes and the selection manifest |
| `tools/` | Track, audio, car-measurement and benchmark commands |
| `tests/` | Node test suite (`npm test`) |
| `docs/` | RL contract, setup, track assets, calibration and licence audit |
| `public/` | Static files copied into the build, including music and bundled policy ONNX files |

## Current status

As of 21 December 2026:

- The browser game is playable on the Spa model with both cars, weather, time of day,
  damage, tyre wear, audio, a HUD and a local music player.
- AI driving is integrated: the timing panel loads the ONNX actor on demand through
  ONNX Runtime Web, supports switching between human and AI, and charts recent lap times
  against the lap bot. Lap history persists in local storage when available.
- The headless RL environment, worker bridge, observation/reward/termination code,
  PPO training scripts, evaluation and ONNX export are implemented.
- A trained full-lap RL policy is bundled as the default at
  `public/policies/fulllap-rl-v1.onnx`; other trained exports live in `public/policies/`,
  and the untrained demo remains at `public/policy.onnx` for parity checks. Training
  runs are not committed; `runs/` is ignored.
- CI runs the Node tests (including ONNX/WASM parity checks) and the production build.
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
