"""PPO training diagnostics averaged over a logging window.

SB3 records the optimisation statistics of each update in `model.logger.name_to_value` (train/...). The values
of the last update are still there when the next rollout starts, so the callback calls `collect` then and
`take_window` at every log line. The policy's log_std is read from the network itself.
"""
from collections import defaultdict

import numpy as np

# Our column name -> (SB3 logger key, sign). SB3 logs the entropy term of the loss, which is minus the entropy.
SB3_KEYS = {
    "entropy": ("train/entropy_loss", -1.0),
    "approx_kl": ("train/approx_kl", 1.0),
    "clip_fraction": ("train/clip_fraction", 1.0),
    "explained_variance": ("train/explained_variance", 1.0),
    "value_loss": ("train/value_loss", 1.0),
}
DIAGNOSTIC_COLUMNS = ["log_std", *SB3_KEYS]


class TrainDiagnostics:
    """Collects one value per PPO update and reports window means (None when no update happened)."""

    def __init__(self):
        self.values = defaultdict(list)

    def collect(self, model):
        logged = model.logger.name_to_value
        for name, (key, sign) in SB3_KEYS.items():
            if key in logged:
                self.values[name].append(sign * float(logged[key]))
        self.values["log_std"].append(float(model.policy.log_std.detach().mean()))

    def take_window(self):
        window = {name: (float(np.mean(self.values[name])) if self.values[name] else None)
                  for name in DIAGNOSTIC_COLUMNS}
        self.values.clear()
        return window
