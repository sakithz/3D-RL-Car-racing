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
    # Per-episode standard deviation of the injected action noise, in action units ([-1, 1]). 0 is a clean run.
    noise_levels: tuple = (0.0, 0.05, 0.1, 0.2, 0.3)
    # AR(1) coefficient per decision: noise is correlated for about 1 / (1 - c) decisions (0.9 is 10 decisions, 0.67 s),
    # slow enough to push the car off its line, so the data contains the recoveries.
    noise_correlation: float = 0.9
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
    policy_noise_std: float = 0.1  # exploration noise on the policy's action while collecting, action units
    mixing_beta: float = 0.5  # share of decisions in the first iteration taken by the bot, decays by half each time
    full_lap_starts: int = 20  # the standing-start laps run to measure each iteration
    epochs: int = 30
    lap_timeout_s: float = 400.0  # a full-lap evaluation episode ends here, s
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
