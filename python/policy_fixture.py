"""Regenerate the untrained browser demo and both SB3 parity fixtures."""
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from export_onnx import SAMPLES, SEED, export
from racing_env.vector import RacingVecEnv
from train import save

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
DECISIONS = 500
THROTTLE_BIAS = 0.25  # Exercise moving physics even without training.


def generate(directory):
    config = dict(vector=dict(workers=1, per_worker=1, config=dict(backend="policy")), ppo=dict(seed=SEED))
    env = VecNormalize(RacingVecEnv(**config["vector"]), training=False, norm_reward=False)
    try:
        model = PPO("MlpPolicy", env, device="cpu", **config["ppo"])
        with torch.no_grad():
            model.policy.action_net.bias[1] = THROTTLE_BIAS
        save(model, directory, config)
        export(directory)
        space = model.observation_space
        obs = np.random.default_rng(SEED).uniform(space.low, space.high, (SAMPLES, *space.shape)).astype(np.float32)
        actions, _ = model.predict(env.normalize_obs(obs), deterministic=True)
        FIXTURES.mkdir(parents=True, exist_ok=True)
        # One little-endian float32 row per sample: observation followed by the action.
        np.column_stack((obs, actions)).astype("<f4").tofile(FIXTURES / "policy.f32")
        shutil.copyfile(directory / "policy.onnx", ROOT / "public" / "policy.onnx")
    finally:
        env.close()
    subprocess.run([sys.executable, ROOT / "python" / "evaluate.py", directory,
                    "--decisions", str(DECISIONS), "--trace", FIXTURES / "rollout.json"], check=True)


if __name__ == "__main__":
    torch.set_num_threads(1)
    with TemporaryDirectory() as tmp:
        generate(Path(tmp))
