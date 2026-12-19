"""DAgger: drive the current policy, label every state it visits with the bot's action, retrain on everything.

    python -m imitation.dagger --start runs/imitation/pretrain/mse --out runs/imitation/dagger

The data of the plain recording stays in the pool; each iteration adds the states the CURRENT policy reaches, including
the ones after it has left the bot's line, which the recording never contains. The policy drives with probability
1 - beta per decision (the bot with probability beta, halved every iteration), so the first iteration still gets
past the corners the pretrained policy cannot. The observation normalisation of the starting checkpoint is kept
unchanged, so every iteration's checkpoint loads into PPO the same way. After each iteration the policy alone is
evaluated on all tasks of imitation.evaluate.
"""
import argparse
import json
from dataclasses import replace
from pathlib import Path

import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

from imitation.config import DAGGER, DEFAULT_DATA_DIR, PRETRAIN, RECORDING
from imitation.dataset import Dataset, load
from imitation.evaluate import ALL_TASKS, evaluate_tasks
from imitation.pretrain import SpacesOnly, fit, save_checkpoint
from racing_env.vector import RacingVecEnv

STEPS_PER_PRINT = 50_000


def normalise(obs_rms, observations, clip, epsilon):
    return np.clip((observations - obs_rms.mean) / np.sqrt(obs_rms.var + epsilon), -clip, clip).astype(np.float32)


def collect(model, stats, config, beta, seed):
    """Drives `config.samples_per_iteration` decisions with the policy (the bot with chance `beta`), labelling each state."""
    rng = np.random.default_rng(seed)
    start = {"mode": "random", "speedMaxMps": RECORDING.start_speed_max_mps,
             "lineProbability": config.standing_start_share}
    settings = {"backend": "real", "seed": seed, "teacher": True, "timeLimitS": config.time_limit_s, "start": start}
    env = RacingVecEnv(RECORDING.workers, RECORDING.per_worker, settings)
    observations, labels, episodes = [], [], []
    try:
        obs = env.reset()
        teacher = [info["teacherAction"] for info in env.reset_infos]
        episode_ids = list(range(env.num_envs))
        next_id = env.num_envs
        while len(observations) < config.samples_per_iteration:
            normalised = normalise(stats.obs_rms, obs, stats.clip_obs, stats.epsilon)
            policy_actions, _ = model.predict(normalised, deterministic=True)
            use_bot = rng.random(env.num_envs) < beta
            executed = np.where(use_bot[:, None], np.asarray(teacher, np.float32), policy_actions)
            observations.extend(obs)
            labels.extend(np.asarray(teacher, np.float32))
            episodes.extend(episode_ids)
            obs, _, dones, infos = env.step(executed.astype(np.float32))
            for index, done in enumerate(dones):
                if done:
                    teacher[index] = infos[index]["nextTeacherAction"]
                    episode_ids[index] = next_id
                    next_id += 1
                else:
                    teacher[index] = infos[index]["teacherAction"]
    finally:
        env.close()
    count = len(observations)
    return Dataset(np.asarray(observations, np.float32), np.asarray(labels, np.float32),
                   np.asarray(episodes, np.int32), np.full(count, -1.0, np.float32), {"source": "dagger"})


def load_checkpoint_pair(directory):
    directory = Path(directory)
    model = PPO.load(directory / "policy.zip", device="cpu")
    stats = VecNormalize.load(str(directory / "normalize.pkl"), DummyVecEnv([SpacesOnly]))
    return model, stats


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--start", type=Path, default=DEFAULT_DATA_DIR / "pretrain" / "mse")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA_DIR / "data.npz")
    parser.add_argument("--out", type=Path, default=DEFAULT_DATA_DIR / "dagger")
    parser.add_argument("--iterations", type=int, default=DAGGER.iterations)
    args = parser.parse_args()
    model, stats = load_checkpoint_pair(args.start)
    pool = load(args.data)
    retrain = replace(PRETRAIN, learning_rate=DAGGER.learning_rate)
    report = []
    for iteration in range(args.iterations):
        beta = DAGGER.mixing_beta * 0.5 ** iteration
        visited = collect(model, stats, DAGGER, beta, DAGGER.seed + iteration)
        pool = pool.concatenate(visited)
        training, validation = pool.split_by_episode(PRETRAIN.validation_fraction, PRETRAIN.seed)
        history = fit(model, stats, training, validation, "mse", retrain, epochs=DAGGER.epochs)
        directory = args.out / f"iteration-{iteration + 1}"
        save_checkpoint(model, stats, directory, {"dagger_iteration": iteration + 1})
        summaries = evaluate_tasks(model, stats.obs_rms, ALL_TASKS)
        entry = {"iteration": iteration + 1, "beta": beta, "pool_samples": len(pool),
                 "validation_mse": history[-1]["val_mse"],
                 "tasks": {task: {k: v for k, v in s.items() if k != "failures"} for task, s in summaries.items()},
                 "failures": {task: s["failures"] for task, s in summaries.items()}}
        report.append(entry)
        (args.out / "report.json").write_text(json.dumps(report, indent=2))
        print(json.dumps({"iteration": iteration + 1, "pool": len(pool), "val_mse": round(history[-1]["val_mse"], 6),
                          **{task: s["completion_rate"] for task, s in summaries.items()}}), flush=True)


if __name__ == "__main__":
    main()
