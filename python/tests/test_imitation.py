import numpy as np
import pytest

from imitation.config import PRETRAIN, SPACES
from imitation.dataset import Dataset, describe, load, save
from imitation.pretrain import build_model, evaluate_losses, fit, set_normalisation
from imitation.record import BurstNoise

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


def test_bursts_hold_one_offset_for_a_few_decisions_and_are_zero_between():
    noise = BurstNoise(np.random.default_rng(0), std=[0.2, 0.5], probability=0.05, length_range=(5, 15))
    values = np.array([noise.next() for _ in range(5000)])
    active = np.any(values != 0, axis=1)
    assert 0.05 < active.mean() < 0.7
    starts = np.flatnonzero(active & ~np.concatenate([[False], active[:-1]]))
    for start in starts[:20]:
        assert len({tuple(row) for row in values[start:start + 5]}) == 1  # one offset inside a burst
    silent = BurstNoise(np.random.default_rng(0), std=[0.0, 0.0], probability=1.0, length_range=(5, 5))
    assert not any(silent.next().any() for _ in range(50))


@pytest.mark.parametrize("loss_name", ["mse", "huber"])
def test_pretraining_learns_a_known_mapping_and_validation_improves(loss_name):
    training, validation = synthetic(1).split_by_episode(0.2, seed=0)
    model, env = build_model(PRETRAIN, log_std_init=-1.0)
    set_normalisation(env, training.observations)
    before = evaluate_losses(model, env, validation, PRETRAIN)[0]
    history = fit(model, env, training, validation, loss_name, PRETRAIN, epochs=25)
    assert history[-1]["val_mse"] < 0.2 * before
    assert history[-1]["val_mse"] < 0.02


def test_failure_histogram_counts_failures_in_fifty_metre_bins():
    from imitation.evaluate import failure_histogram
    failures = [{"s_m": 6501.0}, {"s_m": 6549.9}, {"s_m": 6550.0}, {"s_m": 120.0}]
    assert failure_histogram(failures) == {100: 1, 6500: 2, 6550: 1}


def test_quality_summaries_use_decision_rows():
    from imitation.quality import summarise_decisions, speed_series, BIN_M
    rows = [[(10.0, 20.0, 0.5, False), (BIN_M + 5.0, 30.0, -1.0, True)], [(20.0, 40.0, 0.0, False)]]
    summary = summarise_decisions(rows)
    assert summary["decisions"] == 3
    assert abs(summary["off_asphalt_share"] - 1 / 3) < 1e-9
    assert summary["max_abs_lateral_ratio"] == 1.0
    assert summary["share_beyond_edge"] == 1 / 3
    assert speed_series(rows, 1000.0) == [(0, 30.0), (BIN_M, 30.0)]


def test_lap_held_out_evaluator_has_standing_and_random_lap_starts():
    from train import lap_evaluator
    settings = {"workers": 1, "per_worker": 1, "laps": {"standing": 1, "random": 1}}
    evaluator = lap_evaluator({"backend": "real", "timeLimitS": 200, "start": {"mode": "random"}}, settings)
    try:
        assert [name for name, _ in evaluator.entries] == ["lap-standing", "lap-random"]
        assert all(start["segmentEndS"] > 6000 for _, start in evaluator.entries)
    finally:
        evaluator.close()
