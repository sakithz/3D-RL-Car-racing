"""Quality report of a full-lap policy: lap time against the bot, off-asphalt share, lateral offset, where it fails.

    python -m imitation.quality ../models/imitation-dagger2 --out ../runs/imitation/quality

Runs STANDING standing starts and RANDOM random starts (each one lap, deterministic policy, fresh seeds), records every
decision, and writes `quality.json` (the numbers) and `speed-vs-s.png` (the policy's speed along the lap next to the bot's
target speed profile). The surfaces are the four wheels' surfaces of each decision; "off asphalt" is any wheel not on asphalt.
"""
import argparse
import json
from pathlib import Path

import numpy as np

from imitation.config import LAP
from imitation.evaluate import failure_histogram, load_policy
from imitation.lap_eval import lap_worker, standing_lap_starts, summarise_laps
from imitation.starts import lap_length_m, node_json, random_lap_starts
from racing_env.heldout import BatchEvaluator, SEGMENT_DONE

STANDING = 20  # standing starts
RANDOM = 100  # random starts
SEED_SHIFT = 2000  # added to the lap seeds so these starts are not the ones used to pick the policy
LATERAL_INDEX = 6  # lateralOffsetRatio in the observation (src/rl/obsBuilder.js OBSERVATION_NAMES)
ASPHALT = "asphalt"
PROFILE_STEP_M = 10  # spacing of the bot's speed profile samples in the plot, m
BIN_M = 100  # width of the lap-distance bins of the speed series, m
BOT_STANDING_LAP_S = LAP.bot_standing_lap_s

_PROFILE_SCRIPT = """import { SPEED_PROFILE_CONFIG, createSpeedProfile } from './tools/lib/speedProfile.js';
import { curvatureAt, lapLength } from './src/track/centreline.js';
const [step] = process.argv.slice(1).map(Number);
const profile = createSpeedProfile({ lapLength, curvatureAt });
const out = [];
for (let s = 0; s < lapLength; s += step) out.push([s, profile.targetSpeedAt(s)]);
console.log(JSON.stringify(out));"""


class Recorder:
    """Collects what each entry did: its decisions' lap distance, speed, lateral ratio and off-asphalt flag."""

    def __init__(self, entries, lap):
        self.entries = entries
        self.lap = lap
        self.rows = [[] for _ in entries]

    def __call__(self, index, raw, info):
        start = self.entries[index][1]["startS"]
        off = any(surface != ASPHALT for surface in info["surfaces"])
        self.rows[index].append(((start + info["sMax"]) % self.lap, info["speedMps"], float(raw[LATERAL_INDEX]), off))


def summarise_decisions(rows):
    """Off-asphalt share and lateral-offset statistics over all decisions of the given entries."""
    flat = [row for entry in rows for row in entry]
    ratios = np.abs([row[2] for row in flat])
    return {"decisions": len(flat), "off_asphalt_share": float(np.mean([row[3] for row in flat])),
            "mean_abs_lateral_ratio": float(ratios.mean()), "max_abs_lateral_ratio": float(ratios.max()),
            "share_beyond_edge": float(np.mean(ratios >= 1.0))}


def speed_series(rows, lap):
    """Mean speed in BIN_M bins of lap distance over the entries (list of (bin start m, mean m/s))."""
    sums, counts = {}, {}
    for entry in rows:
        for s, speed, _, _ in entry:
            key = int(s // BIN_M * BIN_M)
            sums[key] = sums.get(key, 0.0) + speed
            counts[key] = counts.get(key, 0) + 1
    return [(key, sums[key] / counts[key]) for key in sorted(sums)]


APPROACH_BEFORE_M = 300  # how far before the most common failure bin the approach comparison starts, m
APPROACH_AFTER_M = 100  # and how far after it ends, m
APPROACH_STEP_M = 50  # width of its bins, m


def approach_by_outcome(rows, outcomes, bot, failure_bin):
    """Mean speed and mean signed lateral offset ratio (positive is left) per bin around the most common failure place, for
    the entries that failed and those that completed the lap, next to the bot's target speed (mean over the bin's samples)."""
    first, last = failure_bin - APPROACH_BEFORE_M, failure_bin + APPROACH_AFTER_M
    table = {}
    for index, entry in enumerate(rows):
        failed = outcomes[index].reason != SEGMENT_DONE
        for s, speed, lateral, _ in entry:
            if first <= s < last:
                key = int(s // APPROACH_STEP_M * APPROACH_STEP_M)
                bucket = table.setdefault(key, {"failed": [], "completed": [], "failed_lateral": [], "completed_lateral": []})
                bucket["failed" if failed else "completed"].append(speed)
                bucket["failed_lateral" if failed else "completed_lateral"].append(lateral)
    targets = {}
    for s, target in bot:
        if first <= s < last:
            targets.setdefault(int(s // APPROACH_STEP_M * APPROACH_STEP_M), []).append(target)
    mean = lambda values: float(np.mean(values)) if values else None
    return {key: {"failed_mps": mean(table[key]["failed"]), "completed_mps": mean(table[key]["completed"]),
                  "bot_target_mps": mean(targets.get(key)),
                  "failed_lateral_ratio": mean(table[key]["failed_lateral"]),
                  "completed_lateral_ratio": mean(table[key]["completed_lateral"])} for key in sorted(table)}


def plot(path, series, bot, lap):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    figure, axis = plt.subplots(figsize=(12, 4))
    axis.plot([s for s, _ in bot], [v for _, v in bot], label="bot target speed profile", color="#888")
    axis.plot([s + BIN_M / 2 for s, _ in series], [v for _, v in series], label="policy, mean speed per 100 m", color="#1b9e77")
    axis.set_xlim(0, lap)
    axis.set_xlabel("lap distance s (m)")
    axis.set_ylabel("speed (m/s)")
    axis.legend()
    figure.tight_layout()
    figure.savefig(path, dpi=120)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    model, obs_rms = load_policy(args.checkpoint)
    lap = lap_length_m()
    entries = [("lap-standing", s) for s in standing_lap_starts(STANDING, LAP.standing_seed + SEED_SHIFT)]
    entries += [("lap-random", s) for s in random_lap_starts(RANDOM, LAP.random_seed + SEED_SHIFT, LAP.random_speed_max_mps)]
    recorder = Recorder(entries, lap)
    evaluator = BatchEvaluator(lap_worker(), entries, 4, 2)
    try:
        outcomes = evaluator.run(model, obs_rms, observer=recorder)
    finally:
        evaluator.close()
    report = {"checkpoint": str(args.checkpoint), "bot_standing_lap_s": BOT_STANDING_LAP_S, "lap_length_m": lap}
    for task in ("lap-standing", "lap-random"):
        picks = [i for i, (name, _) in enumerate(entries) if name == task]
        summary = summarise_laps([outcomes[i] for i in picks], lap)
        summary["failure_histogram_by_50m"] = failure_histogram(summary["failures"])
        summary["failure_reasons_by_s_bin"] = {}
        for failure in summary["failures"]:
            key = f"{int(failure['s_m'] // 100 * 100)}-{int(failure['s_m'] // 100 * 100) + 100}"
            reasons = summary["failure_reasons_by_s_bin"].setdefault(key, {})
            reasons[failure["reason"]] = reasons.get(failure["reason"], 0) + 1
        summary["decisions_quality"] = summarise_decisions([recorder.rows[i] for i in picks])
        report[task] = summary
    bot = node_json(_PROFILE_SCRIPT, PROFILE_STEP_M)
    histogram = {}
    for outcome in outcomes:
        if outcome.reason != SEGMENT_DONE:
            key = int((outcome.start["startS"] + outcome.progress_m) % lap // BIN_M * BIN_M)
            histogram[key] = histogram.get(key, 0) + 1
    if histogram:
        peak = max(histogram, key=histogram.get)
        report["most_common_failure_bin_m"] = peak
        report["approach_speed_by_outcome"] = approach_by_outcome(recorder.rows, outcomes, bot, peak)
    done = [i for i, (name, _) in enumerate(entries) if name == "lap-standing" and outcomes[i].reason == SEGMENT_DONE]
    if done:
        report["standing_completed_time_vs_bot_s"] = float(np.mean([outcomes[i].time_s for i in done])) - BOT_STANDING_LAP_S
    series = speed_series([recorder.rows[i] for i in done] or recorder.rows[:STANDING], lap)
    plot(args.out / "speed-vs-s.png", series, bot, lap)
    (args.out / "quality.json").write_text(json.dumps(report, indent=2))
    for task in ("lap-standing", "lap-random"):
        print(task, json.dumps({k: v for k, v in report[task].items() if k not in ("failures",)}))


if __name__ == "__main__":
    main()
