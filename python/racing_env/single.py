import gymnasium as gym
import numpy as np

from .worker import NodeWorker


def spaces(spec):
    """The observation and action spaces, from the worker's handshake."""
    observations = gym.spaces.Box(np.asarray(spec["obsLow"], np.float32),
                                  np.asarray(spec["obsHigh"], np.float32))
    actions = gym.spaces.Box(np.asarray(spec["actionLow"], np.float32),
                             np.asarray(spec["actionHigh"], np.float32))
    return observations, actions


class RacingEnv(gym.Env):
    """One environment. The worker does not reset it: call reset() after an episode ends."""

    def __init__(self, config=None):
        self.worker = NodeWorker(dict(config or {}, nEnvs=1, autoReset=False))
        self.observation_space, self.action_space = spaces(self.worker.spec)

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        reply = self.worker.request(type="reset", seeds=None if seed is None else [int(seed)],
                                    options=None if options is None else [options])
        return np.asarray(reply["obs"][0], np.float32), reply["info"][0]

    def step(self, action):
        reply = self.worker.request(type="step", actions=[np.asarray(action).tolist()])
        return (np.asarray(reply["obs"][0], np.float32), float(reply["reward"][0]),
                reply["terminated"][0], reply["truncated"][0], reply["info"][0])

    def close(self):
        self.worker.close()
