"""Behaviour cloning: regress the PPO policy's mean action on the bot's actions.

The network is the PPO policy's own (MlpPolicy, 2 x 256), so the result loads straight into PPO. Observations
are normalised with VecNormalize statistics computed from the recorded observations; the checkpoint carries the
same statistics, so a PPO run that loads it sees the inputs the network was trained on. Pairs are split into
training and validation by whole EPISODE.

    python python/imitation/pretrain.py --data runs/imitation/data.npz --out runs/imitation/pretrain
"""
import argparse
import json
from pathlib import Path

import gymnasium as gym
import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import DummyVecEnv, VecNormalize

from imitation.config import DEFAULT_DATA_DIR, PRETRAIN, SPACES
from imitation.dataset import load


class SpacesOnly(gym.Env):
    """A stand-in environment with the contract's spaces, so a policy can be built and saved without a simulator."""

    def __init__(self):
        bound = SPACES.observation_bound
        self.observation_space = gym.spaces.Box(-bound, bound, (SPACES.observation_size,), np.float32)
        self.action_space = gym.spaces.Box(-SPACES.action_bound, SPACES.action_bound, (SPACES.action_size,), np.float32)

    def reset(self, *, seed=None, options=None):
        raise NotImplementedError("SpacesOnly is never run")

    def step(self, action):
        raise NotImplementedError("SpacesOnly is never run")


def build_model(config, log_std_init, ppo_settings=None):
    """A PPO with the 2 x 256 policy, wrapped around VecNormalize, ready to be filled and saved."""
    env = VecNormalize(DummyVecEnv([SpacesOnly]), norm_obs=True, norm_reward=False, clip_obs=config.obs_clip)
    kwargs = dict(policy_kwargs={"net_arch": list(config.network), "log_std_init": log_std_init}, device="cpu", seed=config.seed)
    model = PPO("MlpPolicy", env, **kwargs, **(ppo_settings or {}))
    return model, env


def set_normalisation(env, observations):
    """Put the mean and variance of the recorded observations into the VecNormalize statistics."""
    env.obs_rms.mean = observations.mean(axis=0).astype(np.float64)
    env.obs_rms.var = observations.var(axis=0).astype(np.float64)
    env.obs_rms.count = float(len(observations))


def actor_mean(model, normalised):
    """The policy's mean action for normalised observations (a tensor)."""
    policy = model.policy
    return policy.action_net(policy.mlp_extractor.forward_actor(normalised))


def losses(predicted, target, huber_delta):
    """(mse, huber) averaged over samples and action dimensions."""
    return (torch.nn.functional.mse_loss(predicted, target).item(),
            torch.nn.functional.huber_loss(predicted, target, delta=huber_delta).item())


def evaluate_losses(model, env, dataset, config):
    with torch.no_grad():
        observations = torch.as_tensor(env.normalize_obs(dataset.observations), dtype=torch.float32)
        return losses(actor_mean(model, observations), torch.as_tensor(dataset.actions), config.huber_delta)


def fit(model, env, training, validation, loss_name, config, epochs=None):
    """Trains the actor on `training` with the named loss ("mse" or "huber"). Returns the per-epoch history."""
    torch.manual_seed(config.seed)
    rng = np.random.default_rng(config.seed)
    epochs = epochs or config.epochs
    policy = model.policy
    parameters = [*policy.mlp_extractor.policy_net.parameters(), *policy.action_net.parameters()]
    optimiser = torch.optim.Adam(parameters, lr=config.learning_rate)
    observations = torch.as_tensor(env.normalize_obs(training.observations), dtype=torch.float32)
    targets = torch.as_tensor(training.actions)
    loss_function = (torch.nn.functional.mse_loss if loss_name == "mse"
                     else lambda a, b: torch.nn.functional.huber_loss(a, b, delta=config.huber_delta))
    history = []
    for epoch in range(epochs):
        fraction = epoch / max(epochs - 1, 1)
        for group in optimiser.param_groups:
            group["lr"] = config.learning_rate + (config.learning_rate_end - config.learning_rate) * fraction
        order = rng.permutation(len(training))
        for first in range(0, len(order), config.batch_size):
            batch = torch.as_tensor(order[first:first + config.batch_size])
            optimiser.zero_grad()
            loss_function(actor_mean(model, observations[batch]), targets[batch]).backward()
            optimiser.step()
        train_mse, train_huber = evaluate_losses(model, env, training, config)
        val_mse, val_huber = evaluate_losses(model, env, validation, config)
        history.append({"epoch": epoch + 1, "train_mse": train_mse, "train_huber": train_huber,
                        "val_mse": val_mse, "val_huber": val_huber})
    return history


def save_checkpoint(model, env, directory, extra_config=None):
    """policy.zip, normalize.pkl and config.json in the layout load_checkpoint.py and train.py --warm-start read."""
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    model.save(directory / "policy.zip")
    env.save(str(directory / "normalize.pkl"))
    (directory / "config.json").write_text(json.dumps(extra_config or {}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA_DIR / "data.npz")
    parser.add_argument("--out", type=Path, default=DEFAULT_DATA_DIR / "pretrain")
    parser.add_argument("--log-std-init", type=float, default=-1.0)
    args = parser.parse_args()
    dataset = load(args.data)
    training, validation = dataset.split_by_episode(PRETRAIN.validation_fraction, PRETRAIN.seed)
    print(f"{len(training)} training pairs, {len(validation)} validation pairs "
          f"({len(np.unique(validation.episodes))} whole episodes)", flush=True)
    report = {}
    for loss_name in ("mse", "huber"):
        model, env = build_model(PRETRAIN, args.log_std_init)
        set_normalisation(env, training.observations)
        history = fit(model, env, training, validation, loss_name, PRETRAIN)
        save_checkpoint(model, env, args.out / loss_name, {"pretrain": {"loss": loss_name, "data": str(args.data)}})
        report[loss_name] = history
        final = history[-1]
        print(f"{loss_name}: validation MSE {final['val_mse']:.5f} Huber {final['val_huber']:.5f} "
              f"(training MSE {final['train_mse']:.5f})", flush=True)
    (args.out / "history.json").write_text(json.dumps(report))


if __name__ == "__main__":
    main()
