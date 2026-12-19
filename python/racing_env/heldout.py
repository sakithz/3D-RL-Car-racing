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
from typing import NamedTuple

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


class Outcome(NamedTuple):
    """How one evaluation episode ended."""
    segment: str
    reason: str
    time_s: float
    progress_m: float  # metres of new best progress, from the start
    start: dict  # the start options the episode was run from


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


class BatchEvaluator:
    """Runs deterministic episodes from explicit starts, one start per environment, on its own vector environment.

    `entries` are (name, start) pairs; a start may carry its own `segmentEndS`. Episodes are run in batches of
    `workers * per_worker`; an environment that finishes early idles on its auto-reset until the batch is done.
    """

    def __init__(self, worker, entries, workers, per_worker):
        self.entries = list(entries)
        self.base = RacingVecEnv(workers, per_worker, dict(worker, start={"mode": "fixed"}))
        self.env = VecNormalize(self.base, norm_obs=True, norm_reward=False, training=False)

    def close(self):
        self.base.close()

    def run(self, model, obs_rms=None, observer=None):
        """The outcomes of every entry, in order. `obs_rms` defaults to the model's own VecNormalize statistics.

        `observer(entry_index, raw_observation, info)` is called for every decision of every running entry, with the
        observation the decision was made from and the info of its result.
        """
        self.env.obs_rms = deepcopy(obs_rms if obs_rms is not None else model.get_vec_normalize_env().obs_rms)
        outcomes = {}
        width = self.env.num_envs
        for first in range(0, len(self.entries), width):
            chunk = self.entries[first:first + width]
            padded = chunk + [chunk[0]] * (width - len(chunk))
            self.env.set_options([start for _, start in padded])
            obs = self.env.reset()
            pending = set(range(len(chunk)))
            while pending:
                action, _ = model.predict(obs, deterministic=True)
                raw = self.env.get_original_obs() if observer else None
                obs, _, dones, infos = self.env.step(action)
                for index in sorted(pending):
                    if observer:
                        observer(first + index, raw[index], infos[index])
                    if dones[index]:
                        pending.discard(index)
                        info = infos[index]
                        outcomes[first + index] = Outcome(chunk[index][0], info["termination"], info["lapTime"],
                                                          info["sMax"], chunk[index][1])
        return [outcomes[position] for position in range(len(self.entries))]

    def evaluate(self, model):
        began = time.perf_counter()
        return HeldOutResult(summarise(self.run(model)), time.perf_counter() - began)


class HeldOutEvaluator(BatchEvaluator):
    """The held-out episodes: perturbed starts at the entrance of each segment, from the held-out seed."""

    def __init__(self, worker, names, count, seed, workers, per_worker):
        entries = [(name, start) for name in names for start in segment_starts(worker, name, count, seed)]
        super().__init__(worker, entries, workers, per_worker)


def summarise(outcomes):
    """Per-segment completion share, mean completion time and termination reasons from the outcomes."""
    per_segment = {}
    for name in dict.fromkeys(outcome.segment for outcome in outcomes):
        rows = [(outcome.reason, outcome.time_s) for outcome in outcomes if outcome.segment == name]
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
