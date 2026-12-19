import json
import subprocess

import pytest
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]


@pytest.mark.slow
def test_checkpoint_resume_evaluation_and_export(tmp_path):
    def run(name, *args):
        return subprocess.check_output([sys.executable, SCRIPTS / name, *args], text=True, timeout=120)

    config = json.loads((SCRIPTS / "dry-run.json").read_text())
    config["vector"].update(workers=1, config={"backend": "stub", "timeLimitS": 0.1})
    config["ppo"].update(n_steps=16, batch_size=16, n_epochs=1)
    config.update(steps=64, checkpoint_every=32, log_every=32)
    path = tmp_path / "test.json"
    path.write_text(json.dumps(config))
    args = ["--config", path, "--out", tmp_path]
    run("train.py", *args)
    run("train.py", *args, "--resume", tmp_path / "32", "--out", tmp_path / "resumed")
    final = tmp_path / "resumed" / "final"
    assert "time-limit" in run("evaluate.py", final, "--episodes", "1")
    assert "1000 samples" in run("export_onnx.py", final)
    assert (tmp_path / "32" / "best-episode.json").exists() and (tmp_path / "progress.csv").exists()


def test_exploration_settings_set_the_starting_policy():
    import sys
    sys.path.insert(0, str(SCRIPTS))
    from stable_baselines3.common.vec_env import VecNormalize

    from racing_env.vector import RacingVecEnv
    from train import build_policy

    config = {"ppo": {"seed": 1, "n_steps": 16, "batch_size": 16, "ent_coef": 0.001},
              "policy": {"log_std_init": -1.0, "initial_mean_throttle_brake": 0.5}}
    env = VecNormalize(RacingVecEnv(1, 1, {"backend": "stub"}))
    try:
        model = build_policy(env, config, None)
        assert abs(float(model.policy.log_std.mean()) - (-1.0)) < 1e-6
        assert model.ent_coef == 0.001
        mean, _ = model.predict(env.reset(), deterministic=True)
        assert abs(float(mean[0][1]) - 0.5) < 0.05, mean
    finally:
        env.close()
