import torch

from racing_env.diagnostics import DIAGNOSTIC_COLUMNS, TrainDiagnostics


class FakeModel:
    def __init__(self, logged, log_std):
        self.logger = type("Logger", (), {"name_to_value": logged})()
        self.policy = type("Policy", (), {"log_std": torch.nn.Parameter(torch.tensor(log_std))})()


def test_window_means_over_updates_and_flips_the_entropy_sign():
    diagnostics = TrainDiagnostics()
    diagnostics.collect(FakeModel({"train/entropy_loss": -2.0, "train/approx_kl": 0.01, "train/clip_fraction": 0.1,
                                   "train/explained_variance": 0.5, "train/value_loss": 4.0}, [-1.0, -2.0]))
    diagnostics.collect(FakeModel({"train/entropy_loss": -4.0, "train/approx_kl": 0.03, "train/clip_fraction": 0.3,
                                   "train/explained_variance": 0.7, "train/value_loss": 2.0}, [-1.0, -3.0]))
    window = diagnostics.take_window()
    assert window["entropy"] == 3.0
    assert abs(window["approx_kl"] - 0.02) < 1e-9
    assert abs(window["clip_fraction"] - 0.2) < 1e-9
    assert abs(window["log_std"] - (-1.75)) < 1e-6  # mean of the two updates' means, -1.5 and -2.0
    assert set(window) == set(DIAGNOSTIC_COLUMNS)


def test_a_window_without_updates_is_all_none_and_the_window_resets():
    diagnostics = TrainDiagnostics()
    assert set(diagnostics.take_window().values()) == {None}
    diagnostics.collect(FakeModel({"train/value_loss": 1.0}, [-1.0]))
    assert diagnostics.take_window()["value_loss"] == 1.0
    assert diagnostics.take_window()["value_loss"] is None
