# 3D-RL-Car-racing

## Project plan

14 Dec 2026 · Alchemist

## Goal and scope

In four weeks, one car learns by reinforcement learning to drive fast, clean laps on one polished 3D track.

- **In:** one car, one quality track, value-based sensing, a demo video.
- **Out:** opponent cars, pit stops, camera-image input.
- **Optional:** a second simple layout, used only to test whether the car can drive or has memorised the track.

## Tools and setup

The build uses Unity with ML-Agents, which includes the PPO training algorithm.

| Part | Choice |
| --- | --- |
| Engine | Unity 6 or newer |
| RL package | ML-Agents 4.1.0 (setup guide, in Japanese) |
| Training side | Python 3.10 virtual environment |
| Game code | C# |
| Art | Free low-poly car and track assets |
| Hardware | 6+ core CPU preferred, 16 GB RAM; GPU optional |

Unity was chosen over Godot RL Agents, which is lighter to run, because Unity has more examples and tutorials. A 2D Pygame build was dropped because the project is 3D.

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

## Four-week schedule

| Week | Build | Done when |
| --- | --- | --- |
| 1 | Unity and ML-Agents setup, track, car handling | You can lap it by keyboard |
| 2 | Ray sensors, checkpoints, rewards, first training run | Reward starts rising |
| 3 | Full training and tuning | Most laps finish with no wall hits |
| 4 | Lighting, camera angles, demo video | The video is ready to show |

## Risks and demo

| Risk | Fallback |
| --- | --- |
| Car physics feels unstable | Simplify handling before training |
| Car does not learn | Shorten the track section and recheck rewards |
| Training is too slow | Run a built executable with several car copies |
| Art takes too long | Stick to one free asset pack |

The demo video shows an untrained car crashing, the same car part-way through training, then its best lap, with a chart of lap times.

## Team of six

Each person owns one part and hands it over on a set date.

| Person | Owns | Delivers | By end of |
| --- | --- | --- | --- |
| 1 | Lead and integration | Git repo, weekly merges, working builds | Every week |
| 2 | Track and environment | 3D track, walls, checkpoints; optional test layout | Week 1 |
| 3 | Car and physics | Drivable car, controls, camera follow | Week 1 |
| 4 | Agent design | Ray sensors, actions, rewards | Week 2 |
| 5 | Training and results | PPO runs, tuning log, lap-time charts | Week 3 |
| 6 | Visuals and demo | Lighting, camera angles, on-screen stats, video, report | Week 4 |

In week 1, persons 4 to 6 set up ML-Agents, test it on an example scene and draft the report outline.
