"""The imitation dataset: observations, the bot's actions, and which episode each pair came from.

Stored as one compressed .npz (git-ignored, under runs/imitation/). Pairs are only ever split by EPISODE, because
consecutive decisions of one episode are almost the same sample.
"""
import json
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass
class Dataset:
    observations: np.ndarray  # [N, 19] float32, the raw contract observations
    actions: np.ndarray  # [N, 2] float32, the bot's clean action [steer, throttleBrake]
    episodes: np.ndarray  # [N] int32, the id of the episode of each pair
    noise_levels: np.ndarray  # [N] float32, the noise std of that episode when it was recorded
    meta: dict  # how the data was made: counts, completion rate, seed

    def __len__(self):
        return len(self.observations)

    def subset(self, mask):
        return Dataset(self.observations[mask], self.actions[mask], self.episodes[mask], self.noise_levels[mask],
                       dict(self.meta))

    def split_by_episode(self, validation_fraction, seed):
        """(training, validation): a fraction of the episodes, chosen by seed, goes to validation whole."""
        ids = np.unique(self.episodes)
        chosen = np.random.default_rng(seed).permutation(ids)[:max(1, int(round(len(ids) * validation_fraction)))]
        in_validation = np.isin(self.episodes, chosen)
        return self.subset(~in_validation), self.subset(in_validation)

    def concatenate(self, other):
        offset = (self.episodes.max() + 1) if len(self) else 0
        return Dataset(np.concatenate([self.observations, other.observations]),
                       np.concatenate([self.actions, other.actions]),
                       np.concatenate([self.episodes, other.episodes + offset]),
                       np.concatenate([self.noise_levels, other.noise_levels]), dict(self.meta))


def save(dataset, path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, observations=dataset.observations, actions=dataset.actions,
                        episodes=dataset.episodes, noise_levels=dataset.noise_levels,
                        meta=np.array(json.dumps(dataset.meta)))


def load(path):
    with np.load(path) as data:
        return Dataset(data["observations"], data["actions"], data["episodes"], data["noise_levels"],
                       json.loads(str(data["meta"])))


def describe(dataset, braking_throttle_brake):
    """Counts and per-action statistics for the report."""
    steer, throttle_brake = dataset.actions[:, 0], dataset.actions[:, 1]
    return {
        "samples": len(dataset), "episodes": int(len(np.unique(dataset.episodes))),
        "steer": {"mean": float(steer.mean()), "std": float(steer.std()), "min": float(steer.min()),
                  "max": float(steer.max())},
        "throttle_brake": {"mean": float(throttle_brake.mean()), "std": float(throttle_brake.std()),
                           "min": float(throttle_brake.min()), "max": float(throttle_brake.max())},
        "braking_share": float((throttle_brake < braking_throttle_brake).mean()),
        "samples_by_noise_level": {str(level): int((dataset.noise_levels == level).sum())
                                   for level in np.unique(dataset.noise_levels)},
    }
