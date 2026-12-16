import argparse
import pickle
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from stable_baselines3 import PPO

SAMPLES = 1_000
TOLERANCE = 1e-5
OPSET = 17
SEED = 42


class Actor(torch.nn.Module):
    def __init__(self, model, normalizer):
        super().__init__()
        self.layers = torch.nn.Sequential(model.policy.mlp_extractor.policy_net, model.policy.action_net)
        stats = normalizer.obs_rms
        self.register_buffer("mean", torch.tensor(stats.mean, dtype=torch.float64))
        self.register_buffer("scale", torch.tensor(np.sqrt(stats.var + normalizer.epsilon), dtype=torch.float64))
        self.clip = float(normalizer.clip_obs)
        self.register_buffer("low", torch.tensor(model.action_space.low))
        self.register_buffer("high", torch.tensor(model.action_space.high))

    def forward(self, raw):
        obs = ((raw.double() - self.mean) / self.scale).clamp(-self.clip, self.clip).float()
        return torch.maximum(self.low, torch.minimum(self.high, self.layers(obs)))


def export(directory):
    model = PPO.load(directory / "policy.zip", device="cpu")
    with (directory / "normalize.pkl").open("rb") as stream:
        normalizer = pickle.load(stream)
    actor = Actor(model, normalizer).eval()
    stats = normalizer.obs_rms
    raw = np.random.default_rng(SEED).normal(stats.mean, np.sqrt(stats.var + normalizer.epsilon),
                                             (SAMPLES, *model.observation_space.shape)).astype(np.float32)
    expected, _ = model.predict(normalizer.normalize_obs(raw), deterministic=True)
    path = directory / "policy.onnx"
    torch.onnx.export(actor, torch.from_numpy(raw[:1]), str(path), opset_version=OPSET,
                      input_names=["raw"], output_names=["actions"], dynamo=False,
                      dynamic_axes={"raw": {0: "batch"}, "actions": {0: "batch"}})
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    actual, = session.run(None, {"raw": raw})
    error = float(np.max(np.abs(actual - expected)))
    print(f"{SAMPLES} samples, max absolute error {error:.9g}")
    np.testing.assert_allclose(actual, expected, atol=TOLERANCE, rtol=0, equal_nan=False)
    return error


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    export(parser.parse_args().checkpoint)
