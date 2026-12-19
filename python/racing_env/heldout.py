"""Held-out evaluation inside training: pick the best checkpoint on starts the training never drew, and stop early.

Every `every_steps` the callback runs deterministic perturbed episodes (the definition in evaluation_config.py)
on every segment of the training mixture, from the held-out seeds. It keeps the checkpoint with the best
score and stops the run when the score has fallen `drop_points` or more below the best for `patience`
evaluations in a row.

Score of an evaluation: the lowest completion share over the segments, then the lower mean completion time
(a segment with no completed episode counts as infinitely slow). The episodes run in batches on a separate
vector environment, one start per environment, so an evaluation costs a fraction of a serial one.
"""
import csv
import json
import subprocess
import time
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.vec_env import VecNormalize

from .vector import RacingVecEnv

ROOT = Path(__file__).resolve().parents[2]
SEGMENT_DONE = "segmentDone"
PERCENT = 100.0
HELDOUT_COLUMNS = ["step", "score_completion_percent", "score_time_s", "seconds", "is_best", "per_segment"]

_STARTS_SCRIPT = """import { parseWorkerConfig } from './src/rl/workerConfig.js';
import { perturbedStarts } from './tools/lib/perturbedStarts.js';
import { halfWidthsAt } from './src/track/centreline.js';
const config = parseWorkerConfig(JSON.parse(process.argv[1]));
const starts = perturbedStarts({ segment: config.start.segment, count: Number(process.argv[2]),
  seed: Number(process.argv[3]), halfWidthsAt });
console.log(JSON.stringify(starts.map((start) => ({ ...start, segmentEndS: config.start.segment.toS }))));"""


def segment_names(start_config):
    """The named segments of a training start configuration: the mixture's, or the single segment's."""
    mixture = start_config.get("mixture")
    if mixture:
        return [entry["segmentName"] for entry in mixture]
    if start_config.get("mode") != "segment" or "segmentName" not in start_config:
        raise ValueError("Held-out evaluation needs a segment or mixture start configuration with segment names")
    return [start_config["segmentName"]]


def segment_starts(worker, name, count, seed):
    """Seeded perturbed starts at the entrance of a named segment, each carrying the segment's end."""
    settings = dict(worker, start={"mode": "segment", "segmentName": name})
    output = subprocess.check_output(["node", "--input-type=module", "-e", _STARTS_SCRIPT, json.dumps(settings),
                                      str(count), str(seed)], text=True, cwd=ROOT)
    return json.loads(output)


@dataclass(frozen=True)
class HeldOutResult:
    """The outcome of one held-out evaluation."""
    per_segment: dict  # segment -> {"completion": share, "mean_completion_s": s or None, "reasons": {...}}
    seconds: float  # wall-clock cost of the evaluation

    @property
    def completion_percent(self):
        return PERCENT * min(entry["completion"] for entry in self.per_segment.values())

    @property
    def time_s(self):
        times = [entry["mean_completion_s"] for entry in self.per_segment.values()]
        return float("inf") if any(t is None for t in times) else float(np.mean(times))

    @property
    def score(self):
        """Higher is better: the weakest segment's completion, then (lower) time."""
        return (self.completion_percent, -self.time_s)


class HeldOutEvaluator:
    """Runs the held-out episodes on its own vector environment."""

    def __init__(self, worker, names, count, seed, workers, per_worker):
        self.entries = [(name, start) for name in names for start in segment_starts(worker, name, count, seed)]
        eval_worker = dict(worker, start={"mode": "segment", "segmentName": names[0]})
        self.base = RacingVecEnv(workers, per_worker, eval_worker)
        self.env = VecNormalize(self.base, norm_obs=True, norm_reward=False, training=False)

    def close(self):
        self.base.close()

    def evaluate(self, model):
        began = time.perf_counter()
        self.env.obs_rms = deepcopy(model.get_vec_normalize_env().obs_rms)
        outcomes = []
        width = self.env.num_envs
        for first in range(0, len(self.entries), width):
            chunk = self.entries[first:first + width]
            padded = chunk + [chunk[0]] * (width - len(chunk))
            self.env.set_options([start for _, start in padded])
            obs = self.env.reset()
            pending = set(range(len(chunk)))
            while pending:
                action, _ = model.predict(obs, deterministic=True)
                obs, _, dones, infos = self.env.step(action)
                for index in sorted(pending):
                    if dones[index]:
                        pending.discard(index)
                        outcomes.append((chunk[index][0], infos[index]["termination"], infos[index]["lapTime"]))
        return HeldOutResult(summarise(outcomes), time.perf_counter() - began)


def summarise(outcomes):
    """Per-segment completion share, mean completion time and termination reasons from (segment, reason, time)."""
    per_segment = {}
    for name in dict.fromkeys(segment for segment, _, _ in outcomes):
        rows = [(reason, seconds) for segment, reason, seconds in outcomes if segment == name]
        done = [seconds for reason, seconds in rows if reason == SEGMENT_DONE]
        reasons = {}
        for reason, _ in rows:
            reasons[reason] = reasons.get(reason, 0) + 1
        per_segment[name] = {"completion": len(done) / len(rows),
                             "mean_completion_s": float(np.mean(done)) if done else None, "reasons": reasons}
    return per_segment


class EarlyStop:
    """True once the completion has been `drop_points` or more under the best for `patience` evaluations running."""

    def __init__(self, drop_points, patience):
        self.drop_points = drop_points
        self.patience = patience
        self.best = None
        self.streak = 0

    def update(self, completion_percent):
        self.best = completion_percent if self.best is None else max(self.best, completion_percent)
        self.streak = self.streak + 1 if completion_percent <= self.best - self.drop_points else 0
        return self.streak >= self.patience


class HeldOutCallback(BaseCallback):
    """Evaluates every `every_steps`, keeps the best checkpoint through `save_best`, stops the run on a collapse."""

    def __init__(self, evaluator, output, save_best, every_steps, drop_points, patience):
        super().__init__()
        self.evaluator = evaluator
        self.output = Path(output)
        self.save_best = save_best
        self.every_steps = every_steps
        self.stopper = EarlyStop(drop_points, patience)
        self.best_score = None
        self.stop_requested = False
        self.total_seconds = 0.0
        self.last_evaluated_step = None
        self.writer = None
        self.file = None

    def _on_training_start(self):
        append = self.model.num_timesteps > 0
        self.file = (self.output / "heldout.csv").open("a" if append else "w", newline="")
        self.writer = csv.writer(self.file)
        if not append:
            self.writer.writerow(HELDOUT_COLUMNS)

    def _on_training_end(self):
        if self.model.num_timesteps != self.last_evaluated_step:
            self.evaluate(self.model.num_timesteps)  # the final policy competes for best too
        self.file.close()
        self.evaluator.close()

    def _on_rollout_start(self):
        steps = self.model.num_timesteps
        if steps and steps % self.every_steps == 0 and steps != self.last_evaluated_step:
            self.evaluate(steps)

    def evaluate(self, steps):
        result = self.evaluator.evaluate(self.model)
        self.last_evaluated_step = steps
        self.total_seconds += result.seconds
        is_best = self.best_score is None or result.score > self.best_score
        if is_best:
            self.best_score = result.score
            self.save_best(self.model, steps, result)
        self.stop_requested = self.stopper.update(result.completion_percent) or self.stop_requested
        self.writer.writerow([steps, result.completion_percent, result.time_s, round(result.seconds, 1), int(is_best),
                              json.dumps(result.per_segment, sort_keys=True)])
        self.file.flush()
        print(f"step {steps}: held-out {result.completion_percent:.0f}% min completion, time {result.time_s:.2f} s, "
              f"{'BEST ' if is_best else ''}({result.seconds:.0f} s)", flush=True)

    def _on_step(self):
        if self.stop_requested:
            print(f"step {self.num_timesteps}: held-out score fell {self.stopper.drop_points:.0f} points under the "
                  f"best {self.stopper.patience} times in a row, stopping", flush=True)
        return not self.stop_requested
