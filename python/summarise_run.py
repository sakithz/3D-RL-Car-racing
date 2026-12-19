"""Summarise a training run: the progress curve, termination counts and the "parked" check.

    python python/summarise_run.py runs/e2

Reads progress.csv and episodes.csv from the run directory.
"""
import argparse
import csv
import json
import statistics
from collections import Counter

LAST_EPISODES = 300  # the end-of-run window, episodes
PARKED_PROGRESS_M = 5  # a no-progress episode below this never got going, m
SEGMENT_DONE = "segmentDone"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("run", help="the run's output directory")
    directory = parser.parse_args().run
    with open(f"{directory}/progress.csv") as f:
        windows = list(csv.DictReader(f))
    with open(f"{directory}/episodes.csv") as f:
        episodes = list(csv.DictReader(f))
    print("curve, per log window: step: mean progress (m), segmentDone/episodes")
    print(" ".join(f'{int(w["step"]) // 1000}k:{float(w["mean_progress_m"]):.0f}|'
                   f'{json.loads(w["reasons"]).get(SEGMENT_DONE, 0)}/{w["episodes"]}' for w in windows))
    print("episodes", len(episodes), dict(Counter(e["termination_reason"] for e in episodes)))
    last = episodes[-LAST_EPISODES:]
    print(f"last {LAST_EPISODES}", dict(Counter(e["termination_reason"] for e in last)),
          "mean progress", round(statistics.mean(float(e["progress_m"]) for e in last), 1))
    stopped = [e for e in episodes if e["termination_reason"] == "no-progress"]
    if stopped:
        print("no-progress episodes", len(stopped),
              f"with progress under {PARKED_PROGRESS_M} m:", sum(float(e["progress_m"]) < PARKED_PROGRESS_M for e in stopped),
              "median progress", round(statistics.median(float(e["progress_m"]) for e in stopped), 1))


if __name__ == "__main__":
    main()
