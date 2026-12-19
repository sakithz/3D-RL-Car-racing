"""Evaluate a policy checkpoint on every task of the imitation track, with the one evaluation definition.

    python -m imitation.evaluate runs/imitation/pretrain/mse [--tasks kemmel combes lap-random lap-standing]

Tasks: `kemmel` and `combes` (50 perturbed starts at the segment entrance, the final-test seed), `lap-random`
(20 random starts, one lap each) and `lap-standing` (20 standing starts on the line, one lap each). Prints one JSON
summary per task and, for a failure, where it ended (lap distance s) and why. Deterministic policy.
"""
import argparse
import json
import pickle
from pathlib import Path

from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

from imitation.config import LAP
from imitation.lap_eval import lap_worker, standing_lap_starts, summarise_laps
from imitation.pretrain import SpacesOnly
from imitation.starts import lap_length_m, random_lap_starts
from racing_env.evaluation_config import EVALUATION
from racing_env.heldout import BatchEvaluator, segment_starts

SEGMENT_TASKS = ("kemmel", "combes")
LAP_TASKS = ("lap-random", "lap-standing")
ALL_TASKS = (*SEGMENT_TASKS, *LAP_TASKS)
LAP_EPISODES = 20


def load_policy(directory):
    """(model, obs_rms) of a checkpoint folder."""
    directory = Path(directory)
    model = PPO.load(directory / "policy.zip", device="cpu")
    stats = VecNormalize.load(str(directory / "normalize.pkl"), DummyVecEnv([SpacesOnly]))
    return model, stats.obs_rms


def entries_for(task, worker, lap_episodes=LAP_EPISODES, seed_shift=0):
    if task in SEGMENT_TASKS:
        return [(task, start) for start in segment_starts(worker, task, EVALUATION.final_test_episodes,
                                                          EVALUATION.final_test_seeds[0])]
    if task == "lap-random":
        return [(task, start) for start in random_lap_starts(lap_episodes, LAP.random_seed + seed_shift, LAP.random_speed_max_mps)]
    return [(task, start) for start in standing_lap_starts(lap_episodes, LAP.standing_seed + seed_shift)]


def evaluate_tasks(model, obs_rms, tasks=ALL_TASKS, workers=4, per_worker=2, worker_extra=None,
                   lap_episodes=LAP_EPISODES, seed_shift=0):
    """{task: summary} for the tasks. Each summary is summarise_laps' dict (failures carry s and reason)."""
    worker = lap_worker(worker_extra)
    entries = [entry for task in tasks for entry in entries_for(task, worker, lap_episodes, seed_shift)]
    evaluator = BatchEvaluator(worker, entries, workers, per_worker)
    try:
        outcomes = evaluator.run(model, obs_rms)
    finally:
        evaluator.close()
    lap = lap_length_m()
    return {task: summarise_laps([o for o in outcomes if o.segment == task], lap) for task in tasks}


FAILURE_BIN_M = 50  # width of the lap-distance bins of the failure histogram, m


def failure_histogram(failures):
    """{bin start s (m): count} of where episodes ended in a failure, in `FAILURE_BIN_M` bins."""
    counts = {}
    for failure in failures:
        key = int(failure["s_m"] // FAILURE_BIN_M * FAILURE_BIN_M)
        counts[key] = counts.get(key, 0) + 1
    return dict(sorted(counts.items()))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--tasks", nargs="+", default=list(ALL_TASKS), choices=ALL_TASKS)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--lap-episodes", type=int, default=LAP_EPISODES, help="starts per lap task")
    parser.add_argument("--seed-shift", type=int, default=0, help="added to the lap tasks' seeds, for fresh starts")
    args = parser.parse_args()
    model, obs_rms = load_policy(args.checkpoint)
    summaries = evaluate_tasks(model, obs_rms, args.tasks, lap_episodes=args.lap_episodes, seed_shift=args.seed_shift)
    for task, summary in summaries.items():
        print(task, json.dumps({k: v for k, v in summary.items() if k != "failures"}))
        print("    failures by 50 m of lap:", failure_histogram(summary["failures"]))
    if args.out:
        args.out.write_text(json.dumps(summaries, indent=2))


if __name__ == "__main__":
    main()
