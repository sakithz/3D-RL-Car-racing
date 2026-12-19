"""Every number of the imitation track, with its unit. Nothing else in python/imitation/ holds a constant."""
from dataclasses import dataclass
from pathlib import Path

from racing_env.evaluation_config import EVALUATION

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = ROOT / "runs" / "imitation"


@dataclass(frozen=True)
class ContractSpaces:
    """The sizes and bounds of the contract (docs/rl-contract.md); a test compares them with the worker's handshake."""
    observation_size: int = 19
    observation_bound: float = 1.0  # observations are clipped to [-bound, bound]
    action_size: int = 2  # [steer, throttleBrake]
    action_bound: float = 1.0


SPACES = ContractSpaces()


@dataclass(frozen=True)
class RecordingConfig:
    """How the bot's data is recorded through the real contract environment."""
    samples: int = 300_000  # (observation, action) pairs to keep, from clean episodes only
    workers: int = 4
    per_worker: int = 2
    seed: int = 20270301  # worker seed and noise seed; recorded in the data file
    time_limit_s: float = 120.0  # episode limit, s (the training limit)
    start_speed_max_mps: float = 35.0  # random starts draw 0 to this speed, m/s
    # The noise is a series of BURSTS: the executed action is pushed off the bot's by a constant offset for a few
    # decisions, then the bot is left to recover. (Continuous noise, even of std 0.01, crashed 96% of episodes: the bot
    # is only marginally stable at 50 m/s and the repository's own noisy recording uses 0.001.)
    # Per-episode standard deviation of the burst offset on STEER, action units ([-1, 1]). 0 is a clean run.
    noise_levels: tuple = (0.0, 0.002, 0.005, 0.01)
    # The throttleBrake burst std is this many times the steer one (the pedal axis is far more forgiving).
    throttle_brake_noise_ratio: float = 10.0
    burst_probability: float = 1.0 / 90.0  # chance per decision that a burst starts (one every 6 s on average)
    burst_length_decisions: tuple = (5, 15)  # a burst lasts this many decisions (inclusive range), 0.33 to 1 s
    clean_reasons: tuple = ("time-limit",)  # an episode that ends any other way is discarded
    braking_throttle_brake: float = -0.3  # throttleBrake below this counts as a braking-zone sample


@dataclass(frozen=True)
class PretrainConfig:
    """Behaviour cloning of the policy mean."""
    network: tuple = (256, 256)  # the PPO policy network
    epochs: int = 60
    batch_size: int = 1024
    learning_rate: float = 1e-3  # Adam, decayed linearly to learning_rate_end
    learning_rate_end: float = 1e-5
    huber_delta: float = 0.1  # action units: the loss is quadratic under this error and linear above it
    validation_fraction: float = 0.1  # of the EPISODES, never of random samples
    obs_clip: float = 10.0  # VecNormalize's clip of the normalised observation
    seed: int = 0


@dataclass(frozen=True)
class DaggerConfig:
    """DAgger rounds: drive the current policy, label the visited states with the bot, retrain on everything."""
    iterations: int = 3
    samples_per_iteration: int = 100_000  # visited states labelled in each iteration
    mixing_beta: float = 0.5  # chance per decision that the bot's action is executed in iteration 0; halves each iteration
    standing_start_share: float = 0.25  # share of collection episodes that start on the standing line
    time_limit_s: float = 400.0  # collection episode limit, s (a whole lap fits)
    epochs: int = 30  # retraining epochs on the aggregated data, continuing from the current weights
    learning_rate: float = 3e-4  # Adam learning rate at the start of a retraining, decayed to PretrainConfig's end
    seed: int = 20270501
@dataclass(frozen=True)
class LapEvaluationConfig:
    """Whole-lap evaluation."""
    time_limit_s: float = 400.0  # a lap episode ends here, s (the bot's standing lap is 169.87 s)
    standing_lateral_m: float = 0.5  # standing starts: lateral offset up to this either way, m
    standing_heading_deg: float = 1.0  # heading offset up to this either way, degrees
    standing_seed: int = EVALUATION.lap_test_seeds[0]  # seed of the standing-start offsets
    random_seed: int = EVALUATION.lap_test_seeds[1]  # seed of the random lap starts
    random_speed_max_mps: float = 25.0  # random lap starts draw speed 0 to this, m/s
    bot_standing_lap_s: float = 169.87  # the speed-profile bot's standing lap, from docs/audit.md


PRETRAIN = PretrainConfig()
LAP = LapEvaluationConfig()
RECORDING = RecordingConfig()
DAGGER = DaggerConfig()
