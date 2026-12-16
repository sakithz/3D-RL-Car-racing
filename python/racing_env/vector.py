from contextlib import ExitStack

import numpy as np
from stable_baselines3.common.vec_env import VecEnv

from .single import spaces
from .worker import NodeWorker


class RacingVecEnv(VecEnv):
    """Worker-major ordering. Dispatch all batches before waiting for replies."""
    def __init__(self, workers, per_worker, backend="real", config=None):
        if workers < 1 or per_worker < 1:
            raise ValueError("workers and per_worker must be positive")
        self.width = per_worker
        self.stack = ExitStack()
        self.attrs = [dict(render_mode=None) for _ in range(workers * per_worker)]
        try:
            self.pool = [self.stack.enter_context(NodeWorker(per_worker, backend, config, auto=True))
                         for _ in range(workers)]
            self.specification = self.pool[0].spec
            super().__init__(len(self.attrs), *spaces(self.specification))
        except BaseException:
            self.close()
            raise

    def _send(self, op, rows):
        if len(rows) != self.num_envs:
            raise ValueError("Batch size differs from num_envs")
        for index, worker in enumerate(self.pool):
            start = index * self.width
            worker.send(op, rows=rows[start:start + self.width])

    def _receive(self):
        return [row for worker in self.pool for row in worker.receive()]

    def reset(self):
        rows = [dict(opts, **({} if seed is None else {"seed": int(seed)}))
                for opts, seed in zip(self._options, self._seeds)]
        self._send("reset", rows)
        observations = np.asarray(self._receive(), np.float32)
        self._reset_seeds()
        self._reset_options()
        return observations

    def step_async(self, actions):
        self._send("step", np.asarray(actions).tolist())

    def step_wait(self):
        rows = self._receive()
        for row in rows:
            info = row["info"]
            info["TimeLimit.truncated"] = row["truncated"] and not row["terminated"]
            if "terminal_observation" in info:
                info["terminal_observation"] = np.asarray(info["terminal_observation"], np.float32)
        return (np.asarray([r["obs"] for r in rows], np.float32),
                np.asarray([r["reward"] for r in rows], np.float32),
                np.asarray([r["terminated"] or r["truncated"] for r in rows], bool),
                [r["info"] for r in rows])

    def close(self):
        self.stack.close()

    def get_attr(self, attr_name, indices=None):
        try:
            return [self.attrs[i][attr_name] for i in self._get_indices(indices)]
        except KeyError as error:
            raise AttributeError(attr_name) from error

    def set_attr(self, attr_name, value, indices=None):
        for i in self._get_indices(indices):
            self.attrs[i][attr_name] = value

    def env_method(self, method_name, *method_args, indices=None, **method_kwargs):
        raise AttributeError(f"No remote method {method_name}")

    def env_is_wrapped(self, wrapper_class, indices=None):
        return [False for _ in self._get_indices(indices)]
