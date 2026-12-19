from contextlib import ExitStack

import numpy as np
from stable_baselines3.common.vec_env import VecEnv

from .single import spaces
from .worker import NodeWorker


class RacingVecEnv(VecEnv):
    """Worker-major ordering. Dispatch all batches before waiting for replies.

    The worker resets finished environments itself and puts the last observation of the finished
    episode in info["terminalObs"]. Rewards, terminated, truncated and info["termination"] all come
    from Node; nothing is computed here. `config` holds the worker settings (src/rl/workerConfig.js).
    Worker w gets seed `config.seed + w * per_worker`, so environment i of the whole vector uses seed + i.
    """

    def __init__(self, workers, per_worker, config=None):
        if workers < 1 or per_worker < 1:
            raise ValueError("workers and per_worker must be positive")
        self.width = per_worker
        self.stack = ExitStack()
        settings = dict(config or {})
        base_seed = settings.get("seed", 0)
        try:
            self.pool = [self.stack.enter_context(NodeWorker(
                dict(settings, nEnvs=per_worker, autoReset=True, seed=base_seed + index * per_worker)))
                for index in range(workers)]
            self.specification = self.pool[0].spec
            self.attrs = [dict(render_mode=None) for _ in range(workers * per_worker)]
            super().__init__(workers * per_worker, *spaces(self.specification))
        except BaseException:
            self.close()
            raise

    def _split(self, rows):
        if len(rows) != self.num_envs:
            raise ValueError("Batch size differs from num_envs")
        return [rows[index * self.width:(index + 1) * self.width] for index in range(len(self.pool))]

    def _receive(self):
        replies = [worker.receive() for worker in self.pool]
        return {key: [row for reply in replies for row in reply[key]] for key in replies[0] if key != "type"}

    def reset(self):
        seeds = [None if seed is None else int(seed) for seed in self._seeds]
        options = [dict(opts) for opts in self._options]
        for worker, worker_seeds, worker_options in zip(self.pool, self._split(seeds), self._split(options)):
            worker.send(type="reset", seeds=worker_seeds, options=worker_options)
        rows = self._receive()
        observations = np.asarray(rows["obs"], np.float32)
        self.reset_infos = rows["info"]  # the first info of each episode, with e.g. its teacherAction
        self._reset_seeds()
        self._reset_options()
        return observations

    def step_async(self, actions):
        for worker, rows in zip(self.pool, self._split(np.asarray(actions).tolist())):
            worker.send(type="step", actions=rows)

    def step_wait(self):
        rows = self._receive()
        infos = rows["info"]
        for info, terminated, truncated in zip(infos, rows["terminated"], rows["truncated"]):
            info["TimeLimit.truncated"] = truncated and not terminated
            if "terminalObs" in info:
                info["terminal_observation"] = np.asarray(info.pop("terminalObs"), np.float32)
        return (np.asarray(rows["obs"], np.float32), np.asarray(rows["reward"], np.float32),
                np.asarray(rows["terminated"], bool) | np.asarray(rows["truncated"], bool), infos)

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
