import numpy as np
import pytest

from imitation.config import PRETRAIN, SPACES
from imitation.dataset import Dataset, describe, load, save
from imitation.pretrain import build_model, evaluate_losses, fit, set_normalisation
from imitation.record import CorrelatedNoise

EPISODES = 20
STEPS = 60


def synthetic(seed=0):
    rng = np.random.default_rng(seed)
    observations = rng.uniform(-1, 1, (EPISODES * STEPS, SPACES.observation_size)).astype(np.float32)
    actions = np.stack([np.tanh(2 * observations[:, 0]), -0.5 * observations[:, 1]], axis=1).astype(np.float32)
    return Dataset(observations, actions, np.repeat(np.arange(EPISODES), STEPS).astype(np.int32),
                   np.zeros(len(observations), np.float32), {})


def test_split_by_episode_keeps_episodes_whole_and_disjoint():
    training, validation = synthetic().split_by_episode(0.25, seed=3)
    assert set(training.episodes).isdisjoint(set(validation.episodes))
    assert len(set(validation.episodes)) == 5
    assert len(training) + len(validation) == EPISODES * STEPS


def test_save_load_round_trip_and_concatenate_renumbers_episodes(tmp_path):
    data = synthetic()
    data.meta = {"seed": 1}
    save(data, tmp_path / "d.npz")
    loaded = load(tmp_path / "d.npz")
    assert loaded.meta == {"seed": 1} and np.array_equal(loaded.actions, data.actions)
    both = data.concatenate(loaded)
    assert len(np.unique(both.episodes)) == 2 * EPISODES


def test_describe_counts_the_braking_share():
    data = synthetic()
    stats = describe(data, braking_throttle_brake=-0.3)
    assert stats["samples"] == len(data) and stats["episodes"] == EPISODES
    assert abs(stats["braking_share"] - float((data.actions[:, 1] < -0.3).mean())) < 1e-9


def test_correlated_noise_has_the_requested_spread_and_correlation():
    noise = CorrelatedNoise(np.random.default_rng(0), std=0.2, correlation=0.9)
    values = np.array([noise.next() for _ in range(20000)])
    assert abs(values.std() - 0.2) < 0.02
    assert abs(np.corrcoef(values[:-1, 0], values[1:, 0])[0, 1] - 0.9) < 0.03
    assert not CorrelatedNoise(np.random.default_rng(0), std=0.0, correlation=0.9).next().any()


@pytest.mark.parametrize("loss_name", ["mse", "huber"])
def test_pretraining_learns_a_known_mapping_and_validation_improves(loss_name):
    training, validation = synthetic(1).split_by_episode(0.2, seed=0)
    model, env = build_model(PRETRAIN, log_std_init=-1.0)
    set_normalisation(env, training.observations)
    before = evaluate_losses(model, env, validation, PRETRAIN)[0]
    history = fit(model, env, training, validation, loss_name, PRETRAIN, epochs=25)
    assert history[-1]["val_mse"] < 0.2 * before
    assert history[-1]["val_mse"] < 0.02
