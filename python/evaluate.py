import argparse
import json
import sys
from pathlib import Path

from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from racing_env.metrics import Episodes
from racing_env.vector import RacingVecEnv


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--episodes", type=int, default=5)
    args = parser.parse_args()
    config = json.loads((args.checkpoint / "config.json").read_text())
    # Evaluation always starts from the real start line, standing, with no randomness.
    worker = dict(config["vector"].get("config", {}), start={"mode": "fixed"})
    vector = dict(config["vector"], workers=1, per_worker=1, config=worker)
    base = RacingVecEnv(**vector)
    try:
        env = VecNormalize.load(str(args.checkpoint / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(args.checkpoint / "policy.zip", device="cpu")
        env.seed(config["ppo"]["seed"])
        obs = env.reset()
        episodes = Episodes(1, sys.stdout, car=worker.get("car", "porsche"))
        step = 0
        while episodes.completed < args.episodes:
            actions, _ = model.predict(obs, deterministic=True)
            obs, rewards, dones, infos = env.step(actions)
            step += 1
            episodes.update(step, actions, rewards, dones, infos)
    finally:
        base.close()


if __name__ == "__main__":
    main()
