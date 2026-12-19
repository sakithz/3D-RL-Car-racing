from types import SimpleNamespace

from train import LEARNING_RATE_END, apply_ppo_settings, linear_schedule, ppo_arguments


def test_linear_schedule_runs_from_start_to_end():
    schedule = linear_schedule(3e-4, 3e-5)
    assert schedule(1.0) == 3e-4
    assert abs(schedule(0.5) - 1.65e-4) < 1e-12
    assert abs(schedule(0.0) - 3e-5) < 1e-12


def test_a_learning_rate_end_becomes_a_schedule_and_is_not_a_ppo_argument():
    settings = ppo_arguments({"learning_rate": 3e-4, LEARNING_RATE_END: 3e-5, "ent_coef": 0.003})
    assert callable(settings["learning_rate"]) and LEARNING_RATE_END not in settings
    assert ppo_arguments({"learning_rate": 3e-4})["learning_rate"] == 3e-4


def test_apply_ppo_settings_changes_a_loaded_model():
    model = SimpleNamespace(ent_coef=0.001, target_kl=None, learning_rate=3e-4, lr_schedule=lambda _: 3e-4)
    apply_ppo_settings(model, {"learning_rate": 3e-4, LEARNING_RATE_END: 3e-5, "ent_coef": 0.003, "target_kl": 0.02})
    assert model.ent_coef == 0.003 and model.target_kl == 0.02
    assert model.lr_schedule(1.0) == 3e-4 and abs(model.lr_schedule(0.0) - 3e-5) < 1e-12
