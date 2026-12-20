import argparse
import csv
import json
import os
import subprocess
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.vec_env import VecNormalize

from imitation.config import LAP
from imitation.lap_eval import lap_worker, standing_lap_starts
from imitation.starts import random_lap_starts
from racing_env.diagnostics import DIAGNOSTIC_COLUMNS, TrainDiagnostics
from racing_env.evaluation_config import EVALUATION
from racing_env.heldout import BatchEvaluator, HeldOutCallback, HeldOutEvaluator, segment_names
from racing_env.metrics import LOG_COLUMNS, Episodes
from racing_env.vector import RacingVecEnv

NETWORK = [256, 256]
DEFAULT_LOG_EVERY = 20_000  # steps between progress log lines
THROTTLE_BRAKE_INDEX = 1  # position of throttleBrake in the action [steer, throttleBrake]


# PPO settings that can be changed on a loaded model (a warm start keeps the checkpoint's otherwise).
OVERRIDABLE_PPO_SETTINGS = ("ent_coef", "target_kl", "n_epochs", "vf_coef", "gae_lambda", "gamma", "clip_range")
ROLLOUT_SETTINGS = ("n_steps", "batch_size")  # PPO settings a warm start sets when the model is loaded
LEARNING_RATE_END = "learning_rate_end"  # ppo key: linear decay of learning_rate to this value over the run


def linear_schedule(start, end):
    """SB3 learning-rate schedule: `start` at the first step, `end` at the last (progress_remaining 1 to 0)."""
    return lambda progress_remaining: end + (start - end) * progress_remaining


def ppo_arguments(ppo):
    """The settings of config["ppo"] as PPO constructor arguments: learning_rate_end becomes a schedule."""
    settings = dict(ppo)
    end = settings.pop(LEARNING_RATE_END, None)
    if end is not None:
        settings["learning_rate"] = linear_schedule(settings["learning_rate"], end)
    return settings


def apply_ppo_settings(model, ppo):
    """Put the config's PPO settings on a loaded model. Without this a warm start keeps the saved ones."""
    settings = ppo_arguments(ppo)
    for name in OVERRIDABLE_PPO_SETTINGS:
        if name in settings:
            setattr(model, name, settings[name])
    if "learning_rate" in settings:
        model.learning_rate = settings["learning_rate"]
        model.lr_schedule = settings["learning_rate"] if callable(settings["learning_rate"]) else (
            lambda _: settings["learning_rate"])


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
                device="cpu", **ppo_arguments(config["ppo"]))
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
        self.diagnostics = TrainDiagnostics()

    def _on_training_start(self):
        append = self.model.num_timesteps > 0
        self.next_log = (self.model.num_timesteps // self.log_every + 1) * self.log_every
        self.log_file = (self.output / "progress.csv").open("a" if append else "w", newline="")
        self.log_writer = csv.writer(self.log_file)
        if not append:
            self.log_writer.writerow([*LOG_COLUMNS, *DIAGNOSTIC_COLUMNS])

    def _on_training_end(self):
        self.log_file.close()

    def _on_step(self):
        self.episodes.update(self.num_timesteps, self.locals["clipped_actions"], self.locals["rewards"],
                             self.locals["dones"], self.locals["infos"], self.logger)
        if self.num_timesteps >= self.next_log:
            self.next_log += self.log_every
            self.write_progress()
        return True

    def record_memory(self):
        workers = self.training_env.venv.pool
        path = self.output / "memory.csv"
        with path.open("a", newline="") as stream:
            writer = csv.writer(stream)
            if not stream.tell():
                writer.writerow(["steps", "worker", "pid", "rss_kib", "stderr"])
            for index, worker in enumerate(workers):
                pid = worker.process.pid
                rss = subprocess.check_output(["ps", "-o", "rss=", "-p", str(pid)], text=True)
                writer.writerow([self.num_timesteps, index, pid, int(rss), Path(worker.stderr.name).name])

    def write_progress(self):
        if self.config.get("workerLogs"):
            self.record_memory()
        summary = self.episodes.take_window()
        diagnostics = self.diagnostics.take_window()
        if summary is None:
            print(f"step {self.num_timesteps}: no episode ended", flush=True)
            return
        speed = summary["no_progress_mean_speed_mps"]
        print(f"step {self.num_timesteps}: {summary['episodes']} episodes, progress mean "
              f"{summary['mean_progress_m']:.1f} m max {summary['max_progress_m']:.1f} m, length "
              f"{summary['mean_length']:.0f}, laps {summary['laps']}, return {summary['mean_return']:.3f}, "
              f"{summary['reasons']}, no-progress {summary['no_progress_share']:.0%} (stalls "
              f"{summary['stall_share']:.0%}, speed {'n/a' if speed is None else f'{speed:.1f} m/s'})", flush=True)
        shown = {name: value for name, value in diagnostics.items() if value is not None}
        if shown:
            print("    " + ", ".join(f"{name} {value:.4g}" for name, value in shown.items()), flush=True)
        self.log_writer.writerow([self.num_timesteps, summary["episodes"], summary["mean_progress_m"],
                                  summary["max_progress_m"], summary["mean_length"], summary["laps"],
                                  summary["mean_return"], json.dumps(summary["reasons"], sort_keys=True),
                                  summary["no_progress_share"], summary["stall_share"],
                                  summary["no_progress_median_progress_m"], summary["no_progress_mean_speed_mps"],
                                  summary["no_progress_mean_throttle_brake"],
                                  *[diagnostics[name] for name in DIAGNOSTIC_COLUMNS]])
        self.log_file.flush()

    def _on_rollout_start(self):
        # A new rollout starts after PPO optimizes the preceding batch.
        if self.num_timesteps:
            self.diagnostics.collect(self.model)
        if self.num_timesteps and self.num_timesteps % self.config["checkpoint_every"] == 0:
            directory = self.output / str(self.num_timesteps)
            save(self.model, directory, self.config)
            replay = self.episodes.take_best_episode()
            if replay is not None:
                (directory / "best-episode.json").write_text(json.dumps(replay))


def lap_evaluator(worker, settings):
    """Whole-lap held-out starts: `settings["laps"]` = {"standing": n, "random": m}, from the held-out seed."""
    laps = settings["laps"]
    seed = EVALUATION.held_out_seeds[0]
    entries = [("lap-standing", start) for start in standing_lap_starts(laps["standing"], seed)]
    entries += [("lap-random", start) for start in random_lap_starts(laps["random"], seed, LAP.random_speed_max_mps)]
    own = {key: value for key, value in worker.items() if key not in ("timeLimitS", "start")}
    return BatchEvaluator(lap_worker(own), entries, settings["workers"], settings["per_worker"])


def heldout_callback(config, output):
    """The held-out evaluation of config["heldout"]: {"workers", "per_worker"} and optional "every_steps", "episodes".

    Counts and seeds default to EVALUATION; the optional keys let a test shrink the evaluation. With a "laps" key
    ({"standing": n, "random": m}) the evaluation is whole laps instead of segments.
    """
    settings = config["heldout"]
    worker = config["vector"].get("config", {})
    if "laps" in settings:
        evaluator = lap_evaluator(worker, settings)
    else:
        evaluator = HeldOutEvaluator(worker, segment_names(worker["start"]),
                                     settings.get("episodes", EVALUATION.held_out_episodes),
                                     EVALUATION.held_out_seeds[0], settings["workers"], settings["per_worker"])

    def save_best(model, steps, result):
        save(model, output / "best", config)
        (output / "best" / "heldout.json").write_text(json.dumps(
            {"step": steps, "per_segment": result.per_segment, "completion_percent": result.completion_percent}))

    return HeldOutCallback(evaluator, output, save_best, settings.get("every_steps", EVALUATION.held_out_every_steps),
                           EVALUATION.early_stop_drop_points, EVALUATION.early_stop_patience)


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
    if "torchThreads" in config:
        os.environ["OMP_NUM_THREADS"] = str(config["torchThreads"])
    torch.set_num_threads(config.get("torchThreads", config["threads"]))
    args.out.mkdir(parents=True, exist_ok=True)
    if config.get("workerLogs"):
        os.environ["RACING_WORKER_LOG_DIR"] = str(args.out.resolve())
    base = RacingVecEnv(**config["vector"])
    try:
        logs = str(args.out / "tensorboard")
        if args.warm_start:
            env = VecNormalize.load(str(args.warm_start / "normalize.pkl"), base)
            # The rollout buffer is sized when the model is built, so the new rollout settings go in at load.
            rollout_settings = {name: config["ppo"][name] for name in ROLLOUT_SETTINGS if name in config["ppo"]}
            model = PPO.load(args.warm_start / "policy.zip", env=env, device="cpu", tensorboard_log=logs,
                             custom_objects=rollout_settings)
            model.num_timesteps = 0
            apply_ppo_settings(model, config["ppo"])
            if "log_std_init" in config.get("policy", {}):
                with torch.no_grad():
                    model.policy.log_std.fill_(config["policy"]["log_std_init"])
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
            callbacks = [RecordRun(episodes, args.out, config)]
            if "heldout" in config:
                callbacks.append(heldout_callback(config, args.out))
            model.learn(remaining, callback=callbacks,
                        reset_num_timesteps=args.resume is None)
            save(model, args.out / "final", config)
            print(model.num_timesteps, "steps", episodes.completed, "episodes", dict(episodes.reasons))
    finally:
        base.close()


if __name__ == "__main__":
    main()
