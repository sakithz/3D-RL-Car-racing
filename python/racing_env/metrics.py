import csv
from collections import Counter


class Episodes:
    def __init__(self, count, output):
        self.returns = [0.0] * count
        self.reasons = Counter()
        self.best = None
        self.completed = 0
        self.output = output
        self.writer = csv.writer(output)
        if not output.seekable() or not output.tell():
            self.writer.writerow(["step", "env", "return", "progress_m", "lap_completion",
                                  "best_lap_s", "termination_reason"])

    def update(self, step, rewards, dones, infos, logger=None):
        for index, (reward, done, info) in enumerate(zip(rewards, dones, infos)):
            self.returns[index] += float(reward)
            if not done:
                continue
            self.completed += 1
            reason = info["reason"]
            self.reasons[reason] += 1
            if info["lap"]:
                self.best = min(self.best or float("inf"), info["simTime"])
            values = {"return": self.returns[index], "progress_m": info["progressM"],
                      "lap_completion": int(info["lap"])}
            self.writer.writerow([step, index, *values.values(), self.best, reason])
            self.output.flush()
            if logger:
                for key, value in values.items():
                    logger.record_mean("racing/" + key, value)
                if self.best is not None:
                    logger.record("racing/best_lap_s", self.best)
                logger.record("termination/" + reason, self.reasons[reason])
            self.returns[index] = 0.0
