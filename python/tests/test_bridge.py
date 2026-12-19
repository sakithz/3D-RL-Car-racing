import sys
import time

import numpy as np
import pytest
from gymnasium.utils.env_checker import check_env

from racing_env.single import RacingEnv
from racing_env.vector import RacingVecEnv
from racing_env.worker import NodeWorker

OBS_SIZE = 19
ACTION_SIZE = 2
LINE_START = {"startS": 0, "lateralOffset": 0, "headingOffset": 0, "speed": 0}
CRASH_PENALTY = 25.0  # REWARD_CONFIG.crashPenalty, docs/rl-contract.md
FULL_THROTTLE = [0.0, 1.0]
WALL_STEPS = 200  # the start straight ends at a wall after about 55 decisions
TRUNCATE_AT_ONCE = {"timeLimitS": 1 / 60}


@pytest.mark.parametrize("backend", ["stub", "real"])
def test_gym(backend):
    with RacingEnv({"backend": backend}) as env:
        check_env(env)


@pytest.mark.parametrize("backend", ["stub", "real"])
def test_repeat(backend):
    def trajectory():
        with RacingEnv({"backend": backend}) as env:
            env.action_space.seed(17)
            initial, _ = env.reset(seed=17)
            return [initial] + [env.step(env.action_space.sample())[0] for _ in range(100)]
    np.testing.assert_array_equal(trajectory(), trajectory())


def test_spaces_come_from_the_handshake():
    with RacingEnv({"backend": "stub"}) as env:
        assert env.observation_space.shape == (OBS_SIZE,)
        assert env.action_space.shape == (ACTION_SIZE,)
        np.testing.assert_array_equal(env.observation_space.low, -np.ones(OBS_SIZE))
        np.testing.assert_array_equal(env.observation_space.high, np.ones(OBS_SIZE))
        np.testing.assert_array_equal(env.action_space.low, [-1, -1])
        np.testing.assert_array_equal(env.action_space.high, [1, 1])


def test_reward_and_termination_come_from_node():
    """A wall hit is a terminated episode with the contract's crash penalty, and nothing in Python decides that."""
    with RacingEnv({"backend": "real"}) as env:
        env.reset(options=LINE_START)
        for _ in range(WALL_STEPS):
            _, reward, terminated, truncated, info = env.step(FULL_THROTTLE)
            if terminated or truncated:
                break
        assert terminated and not truncated
        assert info["termination"] == "wall"
        assert reward < -CRASH_PENALTY + 1 and reward > -CRASH_PENALTY - 1


def test_crash():
    with NodeWorker({"backend": "stub"}) as worker:
        worker.request(type="reset")
        worker.request(type="step", actions=[FULL_THROTTLE])
        worker.process.kill()
        with pytest.raises(RuntimeError, match="Node worker .* crashed") as exc:
            worker.request(type="step", actions=[FULL_THROTTLE])
    # A killed process reports -9 on POSIX and 1 on Windows, so check only that a code was read.
    assert "exit code" in str(exc.value) and "still running" not in str(exc.value)


def test_crashed_worker_reports_stderr_and_exit_code():
    script = "import sys; sys.stderr.write('wasm panic detail\\n'); sys.stderr.flush(); sys.exit(7)"
    with pytest.raises(RuntimeError, match="Node worker .* crashed") as exc:
        NodeWorker(command=[sys.executable, "-u", "-c", script])
    message = str(exc.value)
    assert "exit code 7" in message
    assert "wasm panic detail" in message


def test_unresponsive_worker_times_out_instead_of_hanging():
    script = "import time; time.sleep(30)"
    started = time.monotonic()
    with pytest.raises(RuntimeError, match="did not reply within 0.2 s") as exc:
        NodeWorker(command=[sys.executable, "-u", "-c", script], timeout=0.2)
    assert time.monotonic() - started < 5
    assert "killed it" in str(exc.value)


def test_vector_env_reports_a_crashed_worker():
    env = RacingVecEnv(2, 1, {"backend": "stub"})
    try:
        env.reset()
        env.pool[0].process.kill()
        with pytest.raises(RuntimeError, match="Node worker .* crashed"):
            env.step(np.zeros((2, ACTION_SIZE), np.float32))
    finally:
        env.close()


def test_bad_settings_fail_with_the_reason():
    with pytest.raises(ValueError, match="Unknown worker setting"):
        NodeWorker({"nEnvss": 2}).close()


def test_auto_reset():
    env = RacingVecEnv(2, 2, {"backend": "stub", "start": {"mode": "fixed"}, **TRUNCATE_AT_ONCE})
    try:
        initial = env.reset()
        obs, rewards, dones, infos = env.step(np.tile(FULL_THROTTLE, (4, 1)))
        np.testing.assert_array_equal(obs, initial)
        assert dones.all() and (rewards > 0).all()
        for info in infos:
            assert info["TimeLimit.truncated"]
            assert info["termination"] == "time-limit"
            assert not np.array_equal(info["terminal_observation"], initial[0])
    finally:
        env.close()


@pytest.mark.parametrize("backend", ["stub", "real"])
def test_seeds_choose_the_random_starts(backend):
    def first_obs(seed):
        env = RacingVecEnv(1, 2, {"backend": backend})
        try:
            env.seed(seed)
            return env.reset()
        finally:
            env.close()
    np.testing.assert_array_equal(first_obs(3), first_obs(3))
    if backend == "real":
        assert not np.array_equal(first_obs(3), first_obs(4))


def test_evaluation_start_is_the_real_line_with_no_randomness():
    def first_obs(seed):
        env = RacingVecEnv(1, 1, {"backend": "real", "start": {"mode": "fixed"}})
        try:
            env.seed(seed)
            return env.reset()
        finally:
            env.close()
    np.testing.assert_array_equal(first_obs(1), first_obs(2))
