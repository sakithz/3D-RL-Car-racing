"""Load a saved checkpoint and run the perturbed evaluation on it.

    python python/load_checkpoint.py models/e2-kemmel
    python python/load_checkpoint.py models/e2-kemmel --segment combes --segment kemmel

A checkpoint is a folder with config.json, policy.zip and normalize.pkl. The evaluation is the one in
evaluate.py: 50 deterministic episodes from the segment entrance, with a lateral offset of up to 30% of the
half-width, a heading offset of up to 3 degrees and a speed of 10 to 25 m/s, drawn from a fixed seed so every
checkpoint gets the same starts. One JSON summary is printed per segment.
"""
import argparse
import json
from contextlib import contextmanager
from pathlib import Path

import torch
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from evaluate import PERTURBED_EPISODES, evaluate_perturbed, perturbed_starts
from racing_env.vector import RacingVecEnv


@contextmanager
def load_checkpoint(directory, segment=None):
    """Yields (env, model, worker): the normalised single environment, the policy and the worker settings.

    `segment` names a segment (src/rl/trainingSegment.js) to evaluate on instead of the checkpoint's own start
    settings. The environment is closed on exit.
    """
    directory = Path(directory)
    config = json.loads((directory / "config.json").read_text())
    torch.set_num_threads(config.get("threads", 1))
    worker = dict(config["vector"].get("config", {}))
    if segment:
        worker["start"] = {"mode": "segment", "segmentName": segment}
    base = RacingVecEnv(**dict(config["vector"], workers=1, per_worker=1, config=worker))
    try:
        env = VecNormalize.load(str(directory / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(directory / "policy.zip", device="cpu")
        env.seed(config["ppo"]["seed"])
        yield env, model, worker
    finally:
        base.close()


def evaluate_checkpoint(directory, segment=None, episodes=PERTURBED_EPISODES):
    """The perturbed evaluation of one checkpoint on one segment. Returns (summary, per-episode rows)."""
    with load_checkpoint(directory, segment) as (env, model, worker):
        starts = perturbed_starts(worker, episodes)
        summary, rows = evaluate_perturbed(env, model, starts, worker.get("car", "porsche"))
    summary["checkpoint"] = str(directory)
    summary["segment"] = segment or worker["start"].get("segmentName") or "checkpoint"
    return summary, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("checkpoint", type=Path, help="a folder with config.json, policy.zip and normalize.pkl")
    parser.add_argument("--segment", action="append",
                        help="a segment to evaluate on; repeat for several (default: the checkpoint's own)")
    parser.add_argument("--episodes", type=int, default=PERTURBED_EPISODES)
    parser.add_argument("--rows-out", type=Path, help="write each segment's per-episode rows to <dir>/<segment>.json")
    args = parser.parse_args()
    if args.episodes < 1:
        parser.error("--episodes must be positive")
    for segment in args.segment or [None]:
        summary, rows = evaluate_checkpoint(args.checkpoint, segment, args.episodes)
        if args.rows_out:
            args.rows_out.mkdir(parents=True, exist_ok=True)
            (args.rows_out / f"{summary['segment']}.json").write_text(json.dumps(rows, indent=2))
        print(json.dumps(summary), flush=True)


if __name__ == "__main__":
    main()
