"""Screen each saved PPO actor on the same deterministic start, then repeat the winner."""
import argparse
import json
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from evaluate import evaluate_fixed, fixed_start
from racing_env.vector import RacingVecEnv


def rank(row):
    if row["completion_rate"]:
        return (1, -row["mean_completion_s"])
    return (0, row["mean_progress_m"])


def compare(run, out):
    config = json.loads((run / "final/config.json").read_text())
    worker = config["vector"]["config"]
    start = fixed_start(worker)
    base = RacingVecEnv(1, 1, config=worker)
    rows = []

    def evaluate(path, count):
        env = VecNormalize.load(str(path / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        env.seed(config["ppo"]["seed"])
        model = PPO.load(path / "policy.zip", device="cpu")
        return evaluate_fixed(env, model, start, count, worker.get("car", "porsche"))

    try:
        paths = sorted((p for p in run.iterdir() if p.name.isdigit()), key=lambda p: int(p.name))
        for path in paths + [run / "final"]:
            result, _ = evaluate(path, 1)
            rows.append(dict(checkpoint=path.name, **result))
        best = max(rows, key=rank)
        summary, replay = evaluate(run / best["checkpoint"], 20)
        data = dict(screen=rows, best=dict(checkpoint=best["checkpoint"], **summary))
        (out / f"{run.name}-evaluation.json").write_text(json.dumps(data, indent=2) + "\n")
        (out / f"{run.name}-best.json").write_text(json.dumps(replay) + "\n")
        print(run.name, data["best"], flush=True)
    finally:
        base.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("runs", type=Path, nargs="+")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    torch.set_num_threads(1)
    args.out.mkdir(exist_ok=True, parents=True)
    for run in args.runs:
        compare(run, args.out)
