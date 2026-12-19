"""Episode bookkeeping for training: per-episode CSV, windowed progress log, best-episode replay."""
import csv
from collections import Counter

import numpy as np

REPLAY_VERSION = 1
START_KEYS = ("startS", "lateralOffset", "headingOffset", "speed")
LOG_COLUMNS = ["step", "episodes", "mean_progress_m", "max_progress_m", "mean_length", "laps",
               "mean_return", "reasons", "no_progress_share", "stall_share", "no_progress_median_progress_m",
               "no_progress_mean_speed_mps"]
NO_PROGRESS = "no-progress"
STALL_MIN_PROGRESS_M = 100.0  # a no-progress episode that got further than this stopped after getting going, m


class Episodes:
    """Tracks every environment's running episode and records each one that ends.

    `update` takes the clipped actions the policy sent, the rewards, dones and infos of one vector step.
    Progress is info["sMax"], the termination reason is info["termination"], both from Node. The forward speed
    at the end is info["speedMps"] when the worker reports it.
    `car` and `decision_ticks` go into the replay files the debug viewer loads.
    """

    def __init__(self, count, output, car="porsche", decision_ticks=4):
        self.returns = [0.0] * count
        self.actions = [[] for _ in range(count)]
        self.reasons = Counter()
        self.best = None
        self.completed = 0
        self.output = output
        self.car = car
        self.decision_ticks = decision_ticks
        self.window = []
        self.best_episode = None
        self.writer = csv.writer(output)
        if not output.seekable() or not output.tell():
            self.writer.writerow(["step", "env", "return", "length", "progress_m", "laps",
                                  "best_lap_s", "termination_reason"])

    def update(self, step, actions, rewards, dones, infos, logger=None):
        for index, (action, reward, done, info) in enumerate(zip(actions, rewards, dones, infos)):
            self.returns[index] += float(reward)
            self.actions[index].append([float(x) for x in action])
            if not done:
                continue
            self.completed += 1
            reason = info["termination"]
            self.reasons[reason] += 1
            length = len(self.actions[index])
            if info["laps"]:
                self.best = min(self.best or float("inf"), info["lapTime"])
            progress = info["sMax"]
            self.window.append((progress, length, info["laps"], self.returns[index], reason, info.get("speedMps")))
            if self.best_episode is None or progress > self.best_episode[0]:
                self.best_episode = (progress, self.replay(info["start"], self.actions[index]))
            self.writer.writerow([step, index, self.returns[index], length, progress, info["laps"],
                                  self.best, reason])
            self.output.flush()
            if logger:
                logger.record_mean("racing/return", self.returns[index])
                logger.record_mean("racing/progress_m", progress)
                logger.record_mean("racing/length", length)
                if self.best is not None:
                    logger.record("racing/best_lap_s", self.best)
                logger.record("termination/" + str(reason), self.reasons[reason])
            self.returns[index] = 0.0
            self.actions[index] = []

    def replay(self, start, actions):
        """The episode in the debug viewer's format (src/debug/episodeReplay.js)."""
        return {"version": REPLAY_VERSION, "car": self.car, "decisionTicks": self.decision_ticks,
                "startOptions": {key: start[key] for key in START_KEYS}, "actions": actions}

    def take_best_episode(self):
        """The replay of the episode that got furthest since the last call, or None."""
        best, self.best_episode = self.best_episode, None
        return None if best is None else best[1]

    def take_window(self):
        """Summary of the episodes that ended since the last call, or None when none did."""
        rows, self.window = self.window, []
        if not rows:
            return None
        progress, length, laps, returns, reasons, speeds = zip(*rows)
        stopped = [(p, v) for p, r, v in zip(progress, reasons, speeds) if r == NO_PROGRESS]
        stopped_speeds = [v for _, v in stopped if v is not None]
        return {"episodes": len(rows), "mean_progress_m": float(np.mean(progress)),
                "max_progress_m": float(np.max(progress)), "mean_length": float(np.mean(length)),
                "laps": int(sum(laps)), "mean_return": float(np.mean(returns)),
                "reasons": dict(Counter(reasons)),
                # Share of all episodes that ended by the no-progress limit, and the share of them that
                # first covered more than STALL_MIN_PROGRESS_M: the car got going, then stopped.
                "no_progress_share": len(stopped) / len(rows),
                "stall_share": sum(p > STALL_MIN_PROGRESS_M for p, _ in stopped) / len(rows),
                "no_progress_median_progress_m": float(np.median([p for p, _ in stopped])) if stopped else None,
                "no_progress_mean_speed_mps": float(np.mean(stopped_speeds)) if stopped_speeds else None}
