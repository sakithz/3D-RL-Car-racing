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
    parser.add_argument("--decisions", type=int, help="Evaluate exactly this many decisions across resets")
    parser.add_argument("--trace", type=Path, help="Save deterministic actions and progress for parity checks")
    args = parser.parse_args()
    if args.decisions is not None and args.decisions <= 0:
        parser.error("--decisions must be positive")
    config = json.loads((args.checkpoint / "config.json").read_text())
    vector = dict(config["vector"], workers=1, per_worker=1)
    base = RacingVecEnv(**vector)
    try:
        env = VecNormalize.load(str(args.checkpoint / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(args.checkpoint / "policy.zip", device="cpu")
        env.seed(config["ppo"]["seed"])
        obs = env.reset()
        episodes = Episodes(1, sys.stdout)
        step = 0
        trace = []
        while (step < args.decisions if args.decisions is not None else episodes.completed < args.episodes):
            actions, _ = model.predict(obs, deterministic=True)
            obs, rewards, dones, infos = env.step(actions)
            if args.trace:
                trace.append(dict(action=actions[0].tolist(), progress=infos[0]["progressM"],
                                  reason=infos[0]["reason"]))
            step += 1
            episodes.update(step, rewards, dones, infos)
        if args.trace:
            args.trace.write_text(json.dumps(dict(seed=config["ppo"]["seed"], steps=trace), indent=2))
    finally:
        base.close()


if __name__ == "__main__":
    main()
