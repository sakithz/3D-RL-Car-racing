"""Screen PPO checkpoints on validation starts, then evaluate the winner on the test seed."""
import argparse
import json
import os
import pickle
from collections import Counter
from pathlib import Path

import torch
from stable_baselines3 import PPO

from imitation.lap_eval import standing_lap_starts
from racing_env.evaluation_config import EVALUATION
from racing_env.heldout import BatchEvaluator, SEGMENT_DONE, segment_starts, summarise


def evaluate(checkpoint, evaluator):
    model = PPO.load(checkpoint / "policy.zip", device="cpu")
    with (checkpoint / "normalize.pkl").open("rb") as stream:
        stats = pickle.load(stream).obs_rms
    return evaluator.run(model, stats)


def main(run, segment):
    config = json.loads((run / "final/config.json").read_text())
    torch.set_num_threads(config["threads"])
    os.environ["RACING_WORKER_LOG_DIR"] = str(run.resolve())
    vector = config["vector"]
    worker = vector["config"]
    width = vector["workers"] * vector["per_worker"]

    def batch(count, seed):
        starts = (standing_lap_starts(count, seed) if segment == "standing"
                  else segment_starts(worker, segment, count, seed))
        return BatchEvaluator(worker, [(segment, s) for s in starts], vector["workers"], vector["per_worker"])

    candidates = sorted((p for p in run.iterdir() if p.name.isdigit()), key=lambda p: int(p.name), reverse=True)
    validation = batch(width, EVALUATION.held_out_seeds[0])
    scores = {}
    try:
        for path in [run / "final", *candidates]:
            rows = evaluate(path, validation)
            scores[path.name] = sum(r.reason == SEGMENT_DONE for r in rows)
            if scores[path.name] == width:
                break
    finally:
        validation.close()
    chosen = max(scores, key=scores.get)
    seed = EVALUATION.lap_test_seeds[0] if segment == "standing" else EVALUATION.final_test_seeds[0]
    test = batch(EVALUATION.final_test_episodes, seed)
    try:
        rows = evaluate(run / chosen, test)
    finally:
        test.close()
    failures = Counter((r.reason, int(r.start["startS"] + r.progress_m)) for r in rows if r.reason != SEGMENT_DONE)
    result = dict(validation=scores, checkpoint=chosen, seed=seed, summary=summarise(rows))
    print(result, failures)
    result["episodes"] = [r._asdict() for r in rows]
    (run / f"gate-{segment}.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("segment")
    args = parser.parse_args()
    main(args.run, args.segment)
