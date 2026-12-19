"""The one evaluation definition used for every comparison between policies.

A perturbed evaluation puts the car at the entrance of a named segment (src/rl/trainingSegment.js) and draws
lateral offset, heading offset and speed from a seeded generator. The perturbation ranges live in one place,
PERTURBED_START_CONFIG in tools/lib/perturbedStarts.js: lateral offset up to 30% of the road half-width on the
drawn side, heading up to 3 degrees either way, start speed 10 to 25 m/s. The seeds below say WHICH starts.

Three seed lists, used for different jobs, none sharing a value:

* TRAINING_SEEDS: the worker and PPO seeds of the training runs. A training start is drawn from the segment's
  whole range (random position, speed 15 to 25 m/s), so these never reproduce an evaluation start.
* HELD_OUT_SEEDS: the starts the in-training evaluation callback scores checkpoints on (selection, early stop).
* LAP_TEST_SEEDS: (standing-start offsets, random lap starts) for whole-lap evaluation (python/imitation/lap_eval.py).
* FINAL_TEST_SEEDS: the starts a finished run's chosen checkpoint is reported on. They are never used to choose
  anything for a new run, so they stay fresh. 20261219 is the seed every number before this module used.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class EvaluationConfig:
    """Evaluation settings. Seeds are integers, counts are episodes, times are seconds of simulated time."""
    training_seeds: tuple = (42, 7, 123)
    held_out_seeds: tuple = (20270201,)
    final_test_seeds: tuple = (20261219,)
    lap_test_seeds: tuple = (20270401, 20270402)
    final_test_episodes: int = 50
    held_out_episodes: int = 30  # per segment, in the in-training callback
    held_out_every_steps: int = 40_000
    early_stop_drop_points: float = 30.0  # completion-share drop (percentage points) from the best that counts
    early_stop_patience: int = 3  # consecutive evaluations with that drop before the run stops

    def __post_init__(self):
        lists = (self.training_seeds, self.held_out_seeds, self.final_test_seeds, self.lap_test_seeds)
        every = [seed for seeds in lists for seed in seeds]
        if len(set(every)) != len(every):
            raise ValueError("The training, held-out and final-test seed lists must not share a seed")


EVALUATION = EvaluationConfig()
