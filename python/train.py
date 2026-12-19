import argparse
import csv
import json
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.vec_env import VecNormalize

from racing_env.metrics import LOG_COLUMNS, Episodes
from racing_env.vector import RacingVecEnv

NETWORK = [256, 256]
DEFAULT_LOG_EVERY = 20_000  # steps between progress log lines
THROTTLE_BRAKE_INDEX = 1  # position of throttleBrake in the action [steer, throttleBrake]


def build_policy(env, config, tensorboard_log):
    """PPO with the exploration settings of config["policy"] (all optional, units in the key names):

    log_std_init                 log of the starting action standard deviation (-1.0 is std 0.37; SB3's default is 0)
    initial_mean_throttle_brake  the policy's starting mean throttleBrake, in action units [-1, 1]
    The entropy coefficient is a PPO setting: config["ppo"]["ent_coef"].
    """
    policy = config.get("policy", {})
    kwargs = {"net_arch": NETWORK}
    if "log_std_init" in policy:
        kwargs["log_std_init"] = policy["log_std_init"]
    model = PPO("MlpPolicy", env, policy_kwargs=kwargs, tensorboard_log=tensorboard_log,
                device="cpu", **config["ppo"])
    if "initial_mean_throttle_brake" in policy:
        # The action head starts near zero weights, so its bias is the mean action.
        with torch.no_grad():
            model.policy.action_net.bias[THROTTLE_BRAKE_INDEX] = policy["initial_mean_throttle_brake"]
    return model
DEFAULT_CONFIG = Path(__file__).with_name("dry-run.json")


def save(model, directory, config):
    directory.mkdir(parents=True, exist_ok=True)
    model.save(directory / "policy.zip")
    model.get_vec_normalize_env().save(str(directory / "normalize.pkl"))
    (directory / "config.json").write_text(json.dumps(config, indent=2))


class RecordRun(BaseCallback):
    """Records episodes, logs progress every `log_every` steps, saves checkpoints with the best replay."""

    def __init__(self, episodes, output, config):
        super().__init__()
        self.episodes = episodes
        self.output = output
        self.config = config
        self.log_every = config.get("log_every", DEFAULT_LOG_EVERY)
        self.next_log = self.log_every
        self.log_file = None
        self.log_writer = None

    def _on_training_start(self):
        append = self.model.num_timesteps > 0
        self.next_log = (self.model.num_timesteps // self.log_every + 1) * self.log_every
        self.log_file = (self.output / "progress.csv").open("a" if append else "w", newline="")
        self.log_writer = csv.writer(self.log_file)
        if not append:
            self.log_writer.writerow(LOG_COLUMNS)

    def _on_training_end(self):
        self.log_file.close()

    def _on_step(self):
        self.episodes.update(self.num_timesteps, self.locals["clipped_actions"], self.locals["rewards"],
                             self.locals["dones"], self.locals["infos"], self.logger)
        if self.num_timesteps >= self.next_log:
            self.next_log += self.log_every
            self.write_progress()
        return True

    def write_progress(self):
        summary = self.episodes.take_window()
        if summary is None:
            print(f"step {self.num_timesteps}: no episode ended", flush=True)
            return
        speed = summary["no_progress_mean_speed_mps"]
        print(f"step {self.num_timesteps}: {summary['episodes']} episodes, progress mean "
              f"{summary['mean_progress_m']:.1f} m max {summary['max_progress_m']:.1f} m, length "
              f"{summary['mean_length']:.0f}, laps {summary['laps']}, return {summary['mean_return']:.3f}, "
              f"{summary['reasons']}, no-progress {summary['no_progress_share']:.0%} (stalls "
              f"{summary['stall_share']:.0%}, speed {'n/a' if speed is None else f'{speed:.1f} m/s'})", flush=True)
        self.log_writer.writerow([self.num_timesteps, summary["episodes"], summary["mean_progress_m"],
                                  summary["max_progress_m"], summary["mean_length"], summary["laps"],
                                  summary["mean_return"], json.dumps(summary["reasons"], sort_keys=True),
                                  summary["no_progress_share"], summary["stall_share"],
                                  summary["no_progress_median_progress_m"], summary["no_progress_mean_speed_mps"]])
        self.log_file.flush()

    def _on_rollout_start(self):
        # A new rollout starts after PPO optimizes the preceding batch.
        if self.num_timesteps and self.num_timesteps % self.config["checkpoint_every"] == 0:
            directory = self.output / str(self.num_timesteps)
            save(self.model, directory, self.config)
            replay = self.episodes.take_best_episode()
            if replay is not None:
                (directory / "best-episode.json").write_text(json.dumps(replay))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--out", type=Path, default=Path("runs/dry"))
    parser.add_argument("--resume", type=Path)
    parser.add_argument("--warm-start", type=Path,
                        help="Start a new run from this checkpoint's policy and VecNormalize statistics, with the "
                             "step count reset to zero. The vector settings may differ from the checkpoint's.")
    args = parser.parse_args()
    if args.resume and args.warm_start:
        parser.error("Use either --resume or --warm-start")
    config = json.loads(args.config.read_text())
    if args.warm_start:
        config["warm_start"] = str(args.warm_start)
    torch.set_num_threads(config["threads"])
    args.out.mkdir(parents=True, exist_ok=True)
    base = RacingVecEnv(**config["vector"])
    try:
        logs = str(args.out / "tensorboard")
        if args.warm_start:
            env = VecNormalize.load(str(args.warm_start / "normalize.pkl"), base)
            model = PPO.load(args.warm_start / "policy.zip", env=env, device="cpu", tensorboard_log=logs)
            model.num_timesteps = 0
        elif args.resume:
            saved = json.loads((args.resume / "config.json").read_text())
            if any(saved.get(key) != config.get(key) for key in ("vector", "ppo", "policy")):
                raise ValueError("Resume requires matching vector, PPO and policy settings")
            env = VecNormalize.load(str(args.resume / "normalize.pkl"), base)
            model = PPO.load(args.resume / "policy.zip", env=env, device="cpu", tensorboard_log=logs)
        else:
            env = VecNormalize(base, norm_obs=True, norm_reward=False)
            model = build_policy(env, config, logs)
        remaining = config["steps"] - model.num_timesteps
        rollout = env.num_envs * model.n_steps
        if remaining <= 0 or remaining % rollout or config["checkpoint_every"] <= 0 or config["checkpoint_every"] % rollout:
            raise ValueError("Remaining steps and checkpoint interval must be positive whole rollouts")
        with (args.out / "episodes.csv").open("a" if args.resume else "w", newline="") as output:
            episodes = Episodes(env.num_envs, output, car=config["vector"].get("config", {}).get("car", "porsche"))
            model.learn(remaining, callback=RecordRun(episodes, args.out, config),
                        reset_num_timesteps=args.resume is None)
            save(model, args.out / "final", config)
            print(model.num_timesteps, "steps", episodes.completed, "episodes", dict(episodes.reasons))
    finally:
        base.close()


if __name__ == "__main__":
    main()
