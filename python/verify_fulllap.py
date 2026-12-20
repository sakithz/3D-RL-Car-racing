"""Independent frozen full-lap verification (Sets A, B, C, D).

Reads python/experiments/verify-fulllap.json (committed before any run), loads the fixed
checkpoint, and runs the deterministic policy through VecNormalize(training=False) on the real
contract environment. Writes episodes.csv, failures.csv, summary.json and summary.csv under the
configured output directory.

    .venv/bin/python python/verify_fulllap.py python/experiments/verify-fulllap.json
"""
import argparse
import csv
import hashlib
import json
import math
import pickle
import subprocess
import time
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from imitation.config import LAP
from imitation.starts import lap_length_m
from racing_env.heldout import SEGMENT_DONE
from racing_env.vector import RacingVecEnv

ROOT = Path(__file__).resolve().parents[1]
RADIANS_PER_DEGREE = math.pi / 180.0
FAILURE_REASONS = ("left-road", "wall", "flipped", "wrong-way", "time-limit", "no-progress")

_SPEED_SCRIPT = """import { OBSERVATION_CONFIG } from './src/rl/obsBuilder.js';
import { curvatureAt } from './src/track/centreline.js';
const positions = JSON.parse(process.argv[1]);
const distances = OBSERVATION_CONFIG.curvatureLookaheadDistancesM;
const out = {};
for (const s of positions) {
  const maxAbs = Math.max(...distances.map((d) => Math.abs(curvatureAt(s + d))));
  out[String(s)] = maxAbs > 0
    ? Math.min(OBSERVATION_CONFIG.requiredSpeedMaxMps, Math.sqrt(OBSERVATION_CONFIG.maxLateralAccelMps2 / maxAbs))
    : OBSERVATION_CONFIG.requiredSpeedMaxMps;
}
console.log(JSON.stringify(out));"""


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def wilson_interval(successes, total, z=1.959963984540054):
    """Two-sided 95% Wilson score interval for a binomial proportion."""
    if total == 0:
        return [None, None]
    p = successes / total
    denominator = 1 + z * z / total
    centre = (p + z * z / (2 * total)) / denominator
    half = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denominator
    return [max(0.0, centre - half), min(1.0, centre + half)]


def required_corner_speeds(positions):
    output = subprocess.check_output(
        ["node", "--input-type=module", "-e", _SPEED_SCRIPT, json.dumps(positions)],
        text=True, cwd=ROOT,
    )
    return {int(key): float(value) for key, value in json.loads(output).items()}


def standing_starts(count, seed, lateral_m, heading_deg, speed_mps, lap_length, segment_end_s=None):
    """Standing starts like imitation.lap_eval.standing_lap_starts, with explicit perturbation sizes."""
    rng = np.random.default_rng(seed)
    end = lap_length if segment_end_s is None else segment_end_s
    starts = []
    for _ in range(count):
        lateral = float(rng.uniform(-lateral_m, lateral_m))
        heading = float(rng.uniform(-heading_deg, heading_deg) * RADIANS_PER_DEGREE)
        starts.append({
            "startS": 0.0,
            "lateralOffset": lateral,
            "headingOffset": heading,
            "speed": float(speed_mps),
            "segmentEndS": float(end),
        })
    return starts


def pose_start(start_s, seed, lateral_m, heading_deg, speed_mps, segment_end_s):
    rng = np.random.default_rng(seed)
    lateral = float(rng.uniform(-lateral_m, lateral_m))
    heading = float(rng.uniform(-heading_deg, heading_deg) * RADIANS_PER_DEGREE)
    return {
        "startS": float(start_s),
        "lateralOffset": lateral,
        "headingOffset": heading,
        "speed": float(speed_mps),
        "segmentEndS": float(segment_end_s),
    }


class Runner:
    """Persistent vector environment wrapper around the frozen PPO policy and checkpoint obs_rms."""

    def __init__(self, worker, workers, per_worker, model, obs_rms, lap_length):
        self.base = RacingVecEnv(workers, per_worker, {**worker, "start": {"mode": "fixed"}})
        self.env = VecNormalize(self.base, norm_obs=True, norm_reward=False, training=False)
        self.env.obs_rms = deepcopy(obs_rms)
        self.env.training = False
        self.env.norm_reward = False
        self.model = model
        self.lap_length = lap_length
        self.width = self.env.num_envs

    def close(self):
        self.base.close()

    def run_entries(self, entries, progress=None, label=""):
        """Run entries in chunks of the vector width, mirroring racing_env.heldout.BatchEvaluator.

        entries: list of (name, start_options, meta) tuples. Returns one outcome dict per entry.
        """
        outcomes = {}
        for first in range(0, len(entries), self.width):
            chunk = entries[first:first + self.width]
            padded = chunk + [chunk[0]] * (self.width - len(chunk))
            self.env.set_options([start for _, start, _ in padded])
            obs = self.env.reset()
            pending = set(range(len(chunk)))
            decisions = {index: 0 for index in pending}
            previous_laps = {index: 0 for index in pending}
            lap_events = {index: [] for index in pending}
            final_lap_event = {index: False for index in pending}
            while pending:
                action, _ = self.model.predict(obs, deterministic=True)
                obs, _, dones, infos = self.env.step(action)
                for index in sorted(list(pending)):
                    info = infos[index]
                    decisions[index] += 1
                    laps = int(info.get("laps", 0))
                    event_now = False
                    if laps > previous_laps[index]:
                        event_now = True
                        lap_events[index].append({
                            "lap": laps,
                            "lap_time_s": float(info.get("lapTime", 0.0)),
                            "sMax": float(info.get("sMax", 0.0)),
                        })
                        previous_laps[index] = laps
                    if dones[index]:
                        pending.discard(index)
                        name, start, meta = chunk[index]
                        reason = info.get("termination")
                        last_lap_time = float(info.get("lapTime", 0.0))
                        # Total elapsed time from the sum of completed lap segments and the current segment.
                        if event_now:
                            total_time = sum(event["lap_time_s"] for event in lap_events[index])
                        else:
                            total_time = sum(event["lap_time_s"] for event in lap_events[index]) + last_lap_time
                        progress_m = float(info.get("sMax", 0.0))
                        start_s = float(start["startS"])
                        outcome = {
                            "set": meta["set"],
                            "episode": meta["episode"],
                            "name": name,
                            "start": start,
                            "meta": meta,
                            "reason": reason,
                            "time_s": total_time,
                            "last_lap_time_s": last_lap_time,
                            "progress_m": progress_m,
                            "s_m": (start_s + progress_m) % self.lap_length,
                            "laps": laps,
                            "decisions": decisions[index],
                            "lap_events": lap_events[index],
                            "start_s_m": start_s,
                        }
                        outcomes[first + index] = outcome
                        if progress:
                            progress()
        return [outcomes[index] for index in range(len(entries))]


def failure_cause(outcome):
    if outcome["reason"] == SEGMENT_DONE:
        return ""
    return str(outcome["reason"])


def summarize(outcomes, lap_length):
    done = [outcome for outcome in outcomes if outcome["reason"] == SEGMENT_DONE]
    failures = [outcome for outcome in outcomes if outcome["reason"] != SEGMENT_DONE]
    times = [outcome["time_s"] for outcome in done]
    low, high = wilson_interval(len(done), len(outcomes))
    reasons = {}
    for outcome in outcomes:
        reasons[outcome["reason"]] = reasons.get(outcome["reason"], 0) + 1
    return {
        "episodes": len(outcomes),
        "completed": len(done),
        "completion_rate": len(done) / len(outcomes) if outcomes else None,
        "wilson_95": [low, high],
        "mean_lap_time_s": float(np.mean(times)) if times else None,
        "best_lap_time_s": float(min(times)) if times else None,
        "max_lap_time_s": float(max(times)) if times else None,
        "reasons": reasons,
        "failures": [
            {
                "set": outcome["set"],
                "episode": outcome["episode"],
                "s_m": outcome["s_m"],
                "cause": failure_cause(outcome),
                "time_s": outcome["time_s"],
                "progress_m": outcome["progress_m"],
                "start_s_m": outcome["start_s_m"],
                "lateral_offset_m": outcome["start"]["lateralOffset"],
                "heading_offset_deg": outcome["start"]["headingOffset"] / RADIANS_PER_DEGREE,
                "speed_mps": outcome["start"]["speed"],
                "seed": outcome["meta"].get("seed"),
            }
            for outcome in failures
        ],
    }


def episode_row(outcome, lap_length):
    meta = outcome["meta"]
    start = outcome["start"]
    return {
        "set": outcome["set"],
        "episode": outcome["episode"],
        "seed": meta.get("seed"),
        "position_m": meta.get("position_m", start["startS"]),
        "start_s_m": start["startS"],
        "lateral_offset_m": start["lateralOffset"],
        "heading_offset_deg": start["headingOffset"] / RADIANS_PER_DEGREE,
        "speed_mps": start["speed"],
        "reason": outcome["reason"],
        "failure_cause": failure_cause(outcome),
        "time_s": outcome["time_s"],
        "last_lap_time_s": outcome["last_lap_time_s"],
        "progress_m": outcome["progress_m"],
        "s_m": outcome["s_m"],
        "laps": outcome["laps"],
        "lap_events": json.dumps(outcome["lap_events"], separators=(",", ":")),
        "lamps": "",
    }


def check_lap_counter(outcome, lap_length, lap_counter_ok):
    """Check the lap counter and lap wrap agree with unwrapped progress on a two-lap run.

    A crash in lap 2 is a zero-completion run, not a lap-counter fault: its counter should show
    1 completed lap and one lap event. Completed runs must show 2 laps and two lap events.
    """
    events = outcome["lap_events"]
    expected_from_progress = int(math.floor(outcome["progress_m"] / lap_length))
    sequential = [event["lap"] for event in events] == list(range(1, outcome["laps"] + 1))
    wrapped_ok = all(event["sMax"] < event["lap"] * lap_length + 10.0 for event in events)
    completed_ok = (
        outcome["reason"] != SEGMENT_DONE
        or (outcome["laps"] == 2 and outcome["progress_m"] >= 2 * lap_length)
    )
    ok = (
        outcome["laps"] == expected_from_progress
        and len(events) == outcome["laps"]
        and sequential
        and wrapped_ok
        and completed_ok
        and all(event["lap_time_s"] > 0 for event in events)
    )
    if not ok:
        lap_counter_ok["ok"] = False
        lap_counter_ok["notes"].append({
            "episode": outcome["episode"],
            "reason": outcome["reason"],
            "laps": outcome["laps"],
            "expected_from_progress": expected_from_progress,
            "progress_m": outcome["progress_m"],
            "lap_events": events,
        })
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    policy_dir = (ROOT / config["policy"]).resolve()
    output = (ROOT / config["output"]).resolve()
    output.mkdir(parents=True, exist_ok=True)

    # Verify the frozen files match the hashes committed in the config.
    for filename, expected in config.get("policy_sha256", {}).items():
        actual = sha256(policy_dir / filename)
        if actual != expected:
            raise RuntimeError(f"{filename} SHA-256 mismatch: expected {expected}, got {actual}")

    model = PPO.load(str(policy_dir / "policy.zip"), device="cpu")
    with (policy_dir / "normalize.pkl").open("rb") as stream:
        normalizer = pickle.load(stream)
    obs_rms = normalizer.obs_rms
    norm_config = config["normalization"]
    if bool(getattr(normalizer, "training", False)) and not norm_config["training"]:
        # The wrapper below is always training=False; this only records the pickle's own flag.
        pass
    worker = config["worker"]
    evaluation = config["evaluation"]
    lap_length = lap_length_m()
    runner = Runner(worker, evaluation["workers"], evaluation["per_worker"], model, obs_rms, lap_length)

    started_at = datetime.now(timezone.utc)
    began = time.perf_counter()
    log = []

    def say(message):
        text = f"{time.perf_counter() - began:8.1f} s  {message}"
        print(text, flush=True)
        log.append(text)

    say(f"policy={policy_dir} lap_length={lap_length} deterministic={config['deterministic']} "
        f"normalization.training={norm_config['training']} worker={worker}")
    summary = {
        "config": str(args.config),
        "policy": str(policy_dir),
        "policy_sha256": config["policy_sha256"],
        "deterministic": config["deterministic"],
        "normalization": norm_config,
        "worker": worker,
        "evaluation": evaluation,
        "lap_length_m": lap_length,
        "started_at": started_at.isoformat(),
        "sets": {},
    }
    all_outcomes = []
    try:
        # Set A: 200 nominal standing starts, early stop only after >3 failures.
        set_a = config["sets"]["A"]
        a_starts = standing_starts(set_a["count"], set_a["seed"], set_a["lateral_m"], set_a["heading_deg"],
                                   set_a["speed_mps"], lap_length)
        a_entries = [(f"A-{index:03d}", start, {"set": "A", "episode": index, "seed": set_a["seed"]})
                     for index, start in enumerate(a_starts)]
        a_outcomes = []
        stopped_early = False
        for first in range(0, len(a_entries), runner.width):
            chunk = a_entries[first:first + runner.width]
            a_outcomes.extend(runner.run_entries(chunk))
            failures = sum(outcome["reason"] != SEGMENT_DONE for outcome in a_outcomes)
            completed = sum(outcome["reason"] == SEGMENT_DONE for outcome in a_outcomes)
            say(f"Set A {len(a_outcomes)}/{len(a_entries)} completed={completed} failures={failures}")
            if failures > set_a["gate"]["early_stop_after_failures"]:
                stopped_early = True
                say(f"Set A FAIL: early stop after {failures} failures at {len(a_outcomes)} episodes")
                break
        a_summary = summarize(a_outcomes, lap_length)
        a_summary["stopped_early"] = stopped_early
        a_summary["pass"] = (len(a_outcomes) == set_a["count"]
                             and a_summary["completed"] >= set_a["gate"]["min_completed"])
        summary["sets"]["A"] = a_summary
        all_outcomes.extend(a_outcomes)
        say(f"Set A summary: {json.dumps({k: v for k, v in a_summary.items() if k != 'failures'})}")

        # Set B: 50 standing starts at 2x the configured standing perturbations (report only).
        set_b = config["sets"]["B"]
        if not (set_b["lateral_m"] == 2 * LAP.standing_lateral_m
                and set_b["heading_deg"] == 2 * LAP.standing_heading_deg):
            raise RuntimeError("Set B perturbation must be 2x the existing LapEvaluationConfig values")
        b_starts = standing_starts(set_b["count"], set_b["seed"], set_b["lateral_m"], set_b["heading_deg"],
                                   set_b["speed_mps"], lap_length)
        b_entries = [(f"B-{index:03d}", start, {"set": "B", "episode": index, "seed": set_b["seed"]})
                     for index, start in enumerate(b_starts)]
        b_outcomes = runner.run_entries(b_entries, progress=lambda: None)
        b_summary = summarize(b_outcomes, lap_length)
        b_summary["perturbation"] = {
            "lateral_m": set_b["lateral_m"], "heading_deg": set_b["heading_deg"],
            "config_values": {"lateral_m": LAP.standing_lateral_m, "heading_deg": LAP.standing_heading_deg},
        }
        summary["sets"]["B"] = b_summary
        all_outcomes.extend(b_outcomes)
        say(f"Set B summary: {json.dumps({k: v for k, v in b_summary.items() if k != 'failures'})}")

        # Set C: mid-lap starts every 1,000 m, 5 seeds each, start speed from sim requiredCornerSpeed.
        set_c = config["sets"]["C"]
        positions = [int(value) for value in set_c["positions_m"]]
        speeds = required_corner_speeds(positions)
        summary["sets"]["C"] = {"speed_method": set_c["speed_method"], "required_corner_speed_mps": speeds}
        c_entries = []
        c_seeds = {}
        c_starts = []
        for position_index, position in enumerate(positions):
            seeds = [set_c["seed_base"] + position_index * set_c["seed_stride_per_position"] + offset
                     for offset in range(set_c["count_per_position"])]
            c_seeds[str(position)] = seeds
            for seed in seeds:
                start = pose_start(position, seed, set_c["lateral_m"], set_c["heading_deg"],
                                   speeds[position], position + lap_length)
                c_starts.append(start)
                c_entries.append((f"C-{position}-{seed}", start,
                                  {"set": "C", "episode": len(c_entries), "seed": seed, "position_m": position}))
        c_outcomes = runner.run_entries(c_entries, progress=lambda: None)
        c_summary = summarize(c_outcomes, lap_length)
        c_summary["positions_seeds"] = c_seeds
        c_summary["positions"] = {}
        for position in positions:
            picked = [outcome for outcome in c_outcomes if outcome["meta"]["position_m"] == position]
            c_summary["positions"][str(position)] = summarize(picked, lap_length)
        summary["sets"]["C"].update(c_summary)
        all_outcomes.extend(c_outcomes)
        say(f"Set C summary: {json.dumps({k: v for k, v in c_summary.items() if k not in ('failures', 'positions', 'positions_seeds')})}")

        # Set D: 20 runs of two consecutive laps from a standing start (report only).
        set_d = config["sets"]["D"]
        d_starts = standing_starts(set_d["count"], set_d["seed"], set_d["lateral_m"], set_d["heading_deg"],
                                   set_d["speed_mps"], lap_length,
                                   segment_end_s=set_d["laps"] * lap_length)
        d_entries = [(f"D-{index:03d}", start, {"set": "D", "episode": index, "seed": set_d["seed"]})
                     for index, start in enumerate(d_starts)]
        d_outcomes = runner.run_entries(d_entries, progress=lambda: None)
        d_summary = summarize(d_outcomes, lap_length)
        lap_counter_ok = {"ok": True, "notes": []}
        d_done = [outcome for outcome in d_outcomes if outcome["reason"] == SEGMENT_DONE]
        first_laps = [outcome["lap_events"][0]["lap_time_s"] for outcome in d_done if len(outcome["lap_events"]) >= 1]
        second_laps = [outcome["lap_events"][1]["lap_time_s"] for outcome in d_done if len(outcome["lap_events"]) >= 2]
        d_summary.update({
            "laps_per_run": set_d["laps"],
            "parameter_names": {
                "episodes": "runs started",
                "completed": "runs that completed both consecutive laps",
                "completion_rate": "share of runs that completed both laps",
                "mean_lap_time_s": "mean total time of completed two-lap runs (sum of both laps)",
            },
            "lap_counter_ok": all(check_lap_counter(outcome, lap_length, lap_counter_ok) for outcome in d_outcomes),
            "lap_counter_notes": lap_counter_ok["notes"],
            "mean_first_lap_s": float(np.mean(first_laps)) if first_laps else None,
            "mean_second_lap_s": float(np.mean(second_laps)) if second_laps else None,
            "mean_total_time_s": float(np.mean([outcome["time_s"] for outcome in d_done])) if d_done else None,
            "best_total_time_s": float(min(outcome["time_s"] for outcome in d_done)) if d_done else None,
            "max_total_time_s": float(max(outcome["time_s"] for outcome in d_done)) if d_done else None,
        })
        summary["sets"]["D"] = d_summary
        all_outcomes.extend(d_outcomes)
        say(f"Set D summary: {json.dumps({k: v for k, v in d_summary.items() if k != 'failures'})}")
    finally:
        runner.close()

    summary["wall_seconds"] = time.perf_counter() - began
    summary["finished_at"] = datetime.now(timezone.utc).isoformat()

    rows = [episode_row(outcome, lap_length) for outcome in all_outcomes]
    columns = ["set", "episode", "seed", "position_m", "start_s_m", "lateral_offset_m", "heading_offset_deg",
               "speed_mps", "reason", "failure_cause", "time_s", "last_lap_time_s", "progress_m", "s_m",
               "laps", "lap_events"]
    with (output / "episodes.csv").open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        for row in rows:
            writer.writerow({key: row.get(key, "") for key in columns})

    failure_rows = [row for row in rows if row["failure_cause"]]
    failure_columns = ["set", "episode", "seed", "position_m", "start_s_m", "lateral_offset_m",
                       "heading_offset_deg", "speed_mps", "reason", "time_s", "progress_m", "s_m"]
    with (output / "failures.csv").open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=failure_columns)
        writer.writeheader()
        for row in failure_rows:
            writer.writerow({key: row.get(key, "") for key in failure_columns})

    summary_columns = ["set", "episodes", "completed", "completion_rate", "wilson_low", "wilson_high",
                       "mean_lap_time_s", "best_lap_time_s", "max_lap_time_s", "reasons", "pass",
                       "stopped_early", "lap_counter_ok", "mean_first_lap_s", "mean_second_lap_s",
                       "mean_total_time_s"]
    with (output / "summary.csv").open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=summary_columns)
        writer.writeheader()
        for name in ("A", "B", "C", "D"):
            item = summary["sets"][name]
            row = {key: item.get(key, "") for key in summary_columns if key != "set"}
            row["set"] = name
            row["reasons"] = json.dumps(item.get("reasons", {}), sort_keys=True)
            row["wilson_low"], row["wilson_high"] = item.get("wilson_95", [None, None])
            writer.writerow(row)

    (output / "summary.json").write_text(json.dumps(summary, indent=2))
    (output / "run.log").write_text("\n".join(log) + "\n")
    print("WROTE", output, flush=True)


if __name__ == "__main__":
    main()
