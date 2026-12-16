import argparse
import json
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.vec_env import VecNormalize

from racing_env.metrics import Episodes
from racing_env.vector import RacingVecEnv

NETWORK = [256, 256]
DEFAULT_CONFIG = Path(__file__).with_name("dry-run.json")


def save(model, directory, config):
    directory.mkdir(parents=True, exist_ok=True)
    model.save(directory / "policy.zip")
    model.get_vec_normalize_env().save(str(directory / "normalize.pkl"))
    (directory / "config.json").write_text(json.dumps(config, indent=2))


class RecordRun(BaseCallback):
    def __init__(self, episodes, output, config):
        super().__init__()
        self.episodes = episodes
        self.output = output
        self.config = config

    def _on_step(self):
        self.episodes.update(self.num_timesteps, self.locals["rewards"], self.locals["dones"],
                             self.locals["infos"], self.logger)
        return True

    def _on_rollout_start(self):
        # A new rollout starts after PPO optimizes the preceding batch.
        if self.num_timesteps and self.num_timesteps % self.config["checkpoint_every"] == 0:
            save(self.model, self.output / str(self.num_timesteps), self.config)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--out", type=Path, default=Path("runs/dry"))
    parser.add_argument("--resume", type=Path)
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    torch.set_num_threads(config["threads"])
    args.out.mkdir(parents=True, exist_ok=True)
    base = RacingVecEnv(**config["vector"])
    try:
        logs = str(args.out / "tensorboard")
        if args.resume:
            saved = json.loads((args.resume / "config.json").read_text())
            if any(saved[key] != config[key] for key in ("vector", "ppo")):
                raise ValueError("Resume requires matching vector and PPO settings")
            env = VecNormalize.load(str(args.resume / "normalize.pkl"), base)
            model = PPO.load(args.resume / "policy.zip", env=env, device="cpu", tensorboard_log=logs)
        else:
            env = VecNormalize(base, norm_obs=True, norm_reward=False)
            model = PPO("MlpPolicy", env, policy_kwargs={"net_arch": NETWORK},
                        tensorboard_log=logs, device="cpu", **config["ppo"])
        remaining = config["steps"] - model.num_timesteps
        rollout = env.num_envs * model.n_steps
        if remaining <= 0 or remaining % rollout or config["checkpoint_every"] <= 0 or config["checkpoint_every"] % rollout:
            raise ValueError("Remaining steps and checkpoint interval must be positive whole rollouts")
        with (args.out / "episodes.csv").open("a" if args.resume else "w", newline="") as output:
            episodes = Episodes(env.num_envs, output)
            model.learn(remaining, callback=RecordRun(episodes, args.out, config),
                        reset_num_timesteps=args.resume is None)
            save(model, args.out / "final", config)
            print(model.num_timesteps, "steps", episodes.completed, "episodes", dict(episodes.reasons))
    finally:
        base.close()


if __name__ == "__main__":
    main()
