"""Record (observation, bot action) pairs through the real contract environment, over the whole lap.

    python -m imitation.record (from python/) [--out runs/imitation/data.npz] [--samples 300000]

The bot is the speed-profile lap bot, attached to the worker as a teacher (worker setting `teacher`): every state
comes back with info.teacherAction. The bot drives with bursts of noise added to its action, at a noise
level drawn per episode, so the car leaves the bot's line and the data contains the bot's recoveries. The label
stored is always the bot's CLEAN action for the state, never the noisy one that was executed. Starts are random
over the lap (the sampler's random mode, with a chance of the standing start line), speeds 0 to 35 m/s.
An episode that ends in a crash or a stall is thrown away whole; only episodes that run into the time limit stay.
"""
import argparse
import json
from collections import Counter
from pathlib import Path

import numpy as np

from imitation.config import DEFAULT_DATA_DIR, RECORDING
from imitation.dataset import Dataset, describe, save
from racing_env.vector import RacingVecEnv

ACTION_LOW, ACTION_HIGH = -1.0, 1.0  # the contract's action bounds


class BurstNoise:
    """Offsets that last a few decisions, then stop: random pushes the bot has to recover from.

    `std` is one standard deviation per action dimension. Each decision a burst may start (probability
    `probability`); it holds one offset drawn from N(0, std) for a number of decisions drawn from
    `length_range` (inclusive). Between bursts the offset is zero.
    """

    def __init__(self, rng, std, probability, length_range):
        self.rng, self.probability, self.length_range = rng, probability, length_range
        self.std = np.atleast_1d(np.asarray(std, dtype=float))
        self.remaining = 0
        self.offset = np.zeros_like(self.std)

    def next(self):
        if self.remaining == 0 and self.std.any() and self.rng.random() < self.probability:
            self.remaining = int(self.rng.integers(self.length_range[0], self.length_range[1] + 1))
            self.offset = self.rng.normal(0.0, 1.0, self.std.shape) * self.std
        if self.remaining == 0:
            return np.zeros_like(self.std)
        self.remaining -= 1
        return self.offset


def make_noise(rng, steer_std, config):
    """The noise of one episode: `steer_std` on steer, the configured multiple of it on throttleBrake."""
    return BurstNoise(rng, [steer_std, steer_std * config.throttle_brake_noise_ratio], config.burst_probability,
                      config.burst_length_decisions)


def worker_settings(config):
    return {"backend": "real", "seed": config.seed, "teacher": True, "timeLimitS": config.time_limit_s,
            "start": {"mode": "random", "speedMaxMps": config.start_speed_max_mps}}


def record(config=RECORDING):
    """Runs episodes until `config.samples` pairs from clean episodes are kept. Returns a Dataset."""
    rng = np.random.default_rng(config.seed)
    env = RacingVecEnv(config.workers, config.per_worker, worker_settings(config))
    try:
        obs = env.reset()
        labels = [info["teacherAction"] for info in env.reset_infos]
        buffers = [[] for _ in range(env.num_envs)]
        levels = [float(rng.choice(config.noise_levels)) for _ in range(env.num_envs)]
        noises = [make_noise(rng, level, config) for level in levels]
        kept_obs, kept_actions, kept_episodes, kept_levels = [], [], [], []
        outcomes = Counter()
        by_level = {level: Counter() for level in config.noise_levels}
        kept = episode_id = 0
        while kept < config.samples:
            executed = np.clip(np.asarray(labels) + np.stack([noise.next() for noise in noises]),
                               ACTION_LOW, ACTION_HIGH)
            for index in range(env.num_envs):
                buffers[index].append((obs[index].copy(), np.asarray(labels[index], np.float32)))
            obs, _, dones, infos = env.step(executed.astype(np.float32))
            for index, done in enumerate(dones):
                info = infos[index]
                if not done:
                    labels[index] = info["teacherAction"]
                    continue
                reason = info["termination"]
                outcomes[reason] += 1
                by_level[levels[index]][reason] += 1
                if reason in config.clean_reasons:
                    pairs = buffers[index]
                    kept_obs.extend(pair[0] for pair in pairs)
                    kept_actions.extend(pair[1] for pair in pairs)
                    kept_episodes.extend([episode_id] * len(pairs))
                    kept_levels.extend([levels[index]] * len(pairs))
                    episode_id += 1
                    kept += len(pairs)
                buffers[index] = []
                labels[index] = info["nextTeacherAction"]
                levels[index] = float(rng.choice(config.noise_levels))
                noises[index] = make_noise(rng, levels[index], config)
        total = sum(outcomes.values())
        meta = {"config": {key: (list(value) if isinstance(value, tuple) else value)
                           for key, value in vars(config).items()},
                "episodes_started_and_ended": total, "episodes_by_reason": dict(outcomes),
                "clean_episodes": episode_id, "clean_share": episode_id / total,
                "clean_share_by_noise_level": {str(level): (counts[config.clean_reasons[0]] / sum(counts.values())
                                                            if counts else None) for level, counts in by_level.items()}}
        return Dataset(np.asarray(kept_obs, np.float32), np.asarray(kept_actions, np.float32),
                       np.asarray(kept_episodes, np.int32), np.asarray(kept_levels, np.float32), meta)
    finally:
        env.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_DATA_DIR / "data.npz")
    parser.add_argument("--samples", type=int, default=RECORDING.samples)
    args = parser.parse_args()
    dataset = record(type(RECORDING)(**{**vars(RECORDING), "samples": args.samples}))
    save(dataset, args.out)
    report = {"meta": dataset.meta, "stats": describe(dataset, RECORDING.braking_throttle_brake)}
    args.out.with_suffix(".json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
