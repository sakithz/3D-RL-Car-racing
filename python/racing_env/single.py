import gymnasium as gym
import numpy as np

from .worker import NodeWorker


def spaces(spec):
    if "obsLow" in spec:
        observations = gym.spaces.Box(np.asarray(spec["obsLow"], np.float32),
                                      np.asarray(spec["obsHigh"], np.float32))
    else:
        observations = gym.spaces.Box(-np.inf, np.inf, (len(spec["fields"]),), np.float32)
    actions = gym.spaces.Box(np.asarray(spec["low"], np.float32),
                             np.asarray(spec["high"], np.float32))
    return observations, actions


class RacingEnv(gym.Env):
    def __init__(self, backend="real", config=None):
        self.worker = NodeWorker(backend=backend, config=config)
        self.observation_space, self.action_space = spaces(self.worker.spec)

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        row = dict(options or {})
        if seed is not None:
            row["seed"] = int(seed)
        obs, = self.worker.request("reset", rows=[row])
        return np.asarray(obs, np.float32), {}

    def step(self, action):
        row, = self.worker.request("step", rows=[np.asarray(action).tolist()])
        return (np.asarray(row["obs"], np.float32), float(row["reward"]),
                row["terminated"], row["truncated"], row["info"])

    def close(self):
        self.worker.close()
