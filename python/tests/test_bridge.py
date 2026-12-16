import numpy as np
import pytest
from gymnasium.utils.env_checker import check_env

from racing_env.single import RacingEnv
from racing_env.worker import NodeWorker


@pytest.mark.parametrize("backend", ["stub", "real"])
def test_gym(backend):
    with RacingEnv(backend) as env:
        check_env(env)


@pytest.mark.parametrize("backend", ["stub", "real"])
def test_repeat(backend):
    def trajectory():
        with RacingEnv(backend) as env:
            env.action_space.seed(17)
            initial, _ = env.reset(seed=17)
            return [initial] + [env.step(env.action_space.sample())[0] for _ in range(100)]
    np.testing.assert_array_equal(trajectory(), trajectory())


def test_crash():
    with NodeWorker(backend="stub") as worker:
        worker.request("reset", rows=[{}])
        worker.request("step", rows=[[0, 1, 0]])
        worker.process.kill()
        with pytest.raises(RuntimeError, match="Node worker .* crashed"):
            worker.request("step", rows=[[0, 1, 0]])


def test_auto_reset():
    from racing_env.vector import RacingVecEnv
    env = RacingVecEnv(2, 2, "stub", {"timeLimitS": 1 / 60})
    try:
        initial = env.reset()
        obs, rewards, dones, infos = env.step(np.tile([0, 1, 0], (4, 1)))
        np.testing.assert_array_equal(obs, initial)
        assert dones.all() and (rewards > 0).all()
        for info in infos:
            assert info["TimeLimit.truncated"]
            assert not np.array_equal(info["terminal_observation"], initial[0])
    finally:
        env.close()
