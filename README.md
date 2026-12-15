# 3D-RL-Car-racing

## Project plan

14 Dec 2026 · Alchemist

## Goal and scope

In five weeks, one car learns by reinforcement learning to drive fast, clean laps on one polished 3D track.

- **In:** one car, one quality track, value-based sensing, a demo video.
- **Out:** opponent cars, pit stops, camera-image input.
- **Optional:** a second simple layout, used only to test whether the car can drive or has memorised the track.

## Tools and setup

The project runs on the web, so anyone can open the demo from a link.

| Part | Choice |
| --- | --- |
| 3D graphics | Three.js |
| Car physics | Rapier |
| Training | PPO from Stable-Baselines3 (Python) |
| Training link | The same simulation run headless in Node, connected to Python |
| Model in the browser | Exported to ONNX, run with ONNX Runtime Web |
| Art | Free low-poly car and track assets |
| Hardware | 6+ core CPU preferred, 16 GB RAM; GPU optional |

This was chosen over Unity with ML-Agents, which has ready-made sensors and training but is not the web build the team wants. The team builds the sensors and training link itself.

## Agent design

The car reads numbers, not pictures, and is paid for progress along the track.

### Senses

- Distances to the track edges from ray sensors
- Its own speed and sideways slip
- Angle and direction to the next checkpoints

### Actions

- Steering, from full left to full right
- Throttle and brake, as one continuous value

### Starting rewards (values to tune)

| Event | Reward |
| --- | --- |
| Pass the next checkpoint | +1 |
| Finish a lap | +5 |
| Each decision step | −0.001 |
| Hit a wall | −1 and restart the episode |

Checkpoints count only in order, so driving in circles or backwards earns nothing.

## Training

Many copies of the car train in parallel with PPO, starting on easy sections.

1. Check the controls by driving manually.
2. Train on a short stretch until the car stays on the road.
3. Extend to the full lap, starting from random checkpoints.
4. Tune rewards one change at a time, and note each result.
5. Save the model at intervals, so early and late driving can be compared.

Track three numbers: average reward, share of laps completed, and best lap time.

## Five-week schedule

| Week | Build | Done when |
| --- | --- | --- |
| 1 | Track and car handling in Three.js and Rapier | You can lap it by keyboard |
| 2 | Headless simulation and link to Python | Random actions run from Python |
| 3 | Ray sensors, checkpoints, rewards, first training run | Reward starts rising |
| 4 | Full training and tuning | Most laps finish with no wall hits |
| 5 | Model in the browser, visuals, demo video | The public link works |

## Risks and demo

| Risk | Fallback |
| --- | --- |
| Car physics feels unstable | Simplify handling before training |
| Car does not learn | Shorten the track section and recheck rewards |
| Training is too slow | Run several headless copies in parallel |
| Browser car drives differently from training | Use the same simulation code and time step in both |
| Art takes too long | Stick to one free asset pack |

The demo video shows an untrained car crashing, the same car part-way through training, then its best lap, with a chart of lap times.

## Team of six

Each person owns one part and hands it over on a set date.

| Person | Owns | Delivers | By end of |
| --- | --- | --- | --- |
| 1 | Lead and integration | Git repo, weekly merges, hosted site | Every week |
| 2 | Track and environment | 3D track, walls, checkpoints; optional test layout | Week 1 |
| 3 | Car and physics | Drivable car, controls, camera follow | Week 1 |
| 4 | Training link | Headless simulation connected to Python; ONNX export | Week 2 |
| 5 | Agent design and training | Sensors, rewards, PPO runs, tuning log, charts | Week 4 |
| 6 | Visuals and demo | Lighting, camera angles, on-screen stats, video, report | Week 5 |

In week 1, person 4 builds the link against a simple stand-in car, while persons 5 and 6 test PPO on a sample environment and draft the report outline.

## Credits

- Track: "Circuit de Spa-Francorchamps 1992 layout" by Dave Love, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: [Sketchfab](https://sketchfab.com/3d-models/circuit-de-spa-francorchamps-1992-layout-a1223a21df954b9ebf8eb3b7c682eb99). Changes made: scaled to metres, split into a visual model and a collision model, and processed for the web (see `docs/track-assets.md`).
- Sound effects generated with ElevenLabs (elevenlabs.io). Generated on the free plan; not licensed for commercial use.
