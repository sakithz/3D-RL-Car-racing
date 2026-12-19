"""Record (observation, bot action) pairs through the real contract environment, over the whole lap.

    python python/imitation/record.py [--out runs/imitation/data.npz] [--samples 300000]

The bot is the speed-profile lap bot, attached to the worker as a teacher (worker setting `teacher`): every state
comes back with info.teacherAction. The bot drives with correlated Gaussian noise added to its action, at a noise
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


class CorrelatedNoise:
    """AR(1) Gaussian noise per action dimension with stationary standard deviation `std`."""

    def __init__(self, rng, std, correlation, size=2):
        self.rng, self.std, self.correlation, self.size = rng, std, correlation, size
        self.value = rng.normal(0.0, std, size) if std else np.zeros(size)

    def next(self):
        if not self.std:
            return self.value
        innovation = self.rng.normal(0.0, self.std * np.sqrt(1.0 - self.correlation ** 2), self.size)
        self.value = self.correlation * self.value + innovation
        return self.value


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
        noises = [CorrelatedNoise(rng, level, config.noise_correlation) for level in levels]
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
                noises[index] = CorrelatedNoise(rng, levels[index], config.noise_correlation)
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
