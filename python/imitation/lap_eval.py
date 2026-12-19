"""Whole-lap evaluation of a policy: completion, time against the bot, and where it fails.

A lap episode starts somewhere on the lap and ends as `segmentDone` one lap length later (explicit `segmentEndS`
on the start), with the time limit raised so a 170 s lap fits. The standing-start laps start on the real start line
at speed 0 with a small seeded offset in position and heading, so 20 runs are 20 different starts of one situation.
"""
import json
import math
from collections import Counter

import numpy as np

from imitation.config import LAP
from imitation.starts import lap_length_m, random_lap_starts
from racing_env.heldout import BatchEvaluator, SEGMENT_DONE

RADIANS_PER_DEGREE = math.pi / 180.0


def lap_worker(extra=None):
    """Worker settings for lap evaluation: the real environment, a time limit longer than a lap."""
    return {"backend": "real", "timeLimitS": LAP.time_limit_s, **(extra or {})}


def standing_lap_starts(count, seed):
    """Standing starts on the line: speed 0, seeded lateral offset (m) and heading offset, ending one lap later."""
    rng = np.random.default_rng(seed)
    lap = lap_length_m()
    return [{"startS": 0.0, "lateralOffset": float(rng.uniform(-LAP.standing_lateral_m, LAP.standing_lateral_m)),
             "headingOffset": float(rng.uniform(-LAP.standing_heading_deg, LAP.standing_heading_deg)
                                    * RADIANS_PER_DEGREE), "speed": 0.0, "segmentEndS": lap} for _ in range(count)]


def evaluate_laps(model, starts, name, workers=4, per_worker=2, obs_rms=None, worker=None):
    """Runs the starts to the end of a lap. Returns (summary, outcomes)."""
    evaluator = BatchEvaluator(lap_worker(worker), [(name, start) for start in starts], workers, per_worker)
    try:
        outcomes = evaluator.run(model, obs_rms)
    finally:
        evaluator.close()
    return summarise_laps(outcomes, lap_length_m()), outcomes


def summarise_laps(outcomes, lap_length):
    done = [o for o in outcomes if o.reason == SEGMENT_DONE]
    failures = [{"reason": o.reason, "s_m": (o.start["startS"] + o.progress_m) % lap_length, "start_s_m": o.start["startS"],
                 "time_s": o.time_s} for o in outcomes if o.reason != SEGMENT_DONE]
    return {"episodes": len(outcomes), "completed": len(done), "completion_rate": len(done) / len(outcomes),
            "mean_lap_time_s": float(np.mean([o.time_s for o in done])) if done else None,
            "best_lap_time_s": float(min(o.time_s for o in done)) if done else None,
            "reasons": dict(Counter(o.reason for o in outcomes)), "failures": failures}


def print_summary(summary):
    print(json.dumps({key: value for key, value in summary.items() if key != "failures"}))
    for failure in summary["failures"]:
        print(f"  fails: {failure['reason']} at s {failure['s_m']:.0f} m after {failure['time_s']:.1f} s "
              f"(started at s {failure['start_s_m']:.0f})")
