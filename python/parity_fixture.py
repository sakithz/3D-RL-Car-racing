"""Fixtures for the Node parity tests of a TRAINED policy (tests/policyParity.trained.test.js).

    python python/parity_fixture.py models/e3b-combes e3b-combes [--standing]

Writes, under tests/fixtures/:
  <name>.f32          1,000 raw observations with the SB3 deterministic action for each (little-endian float32 rows)
  <name>-rollout.json the closed loop on the real contract environment: EPISODES explicit starts at segment entrances
                      (Combes, then Kemmel, seeded perturbed starts), SB3 actions, progress and termination of every decision,
                      stopped after DECISIONS decisions in total. --standing puts a standing start on the line first.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from racing_env.evaluation_config import EVALUATION
from racing_env.heldout import segment_starts
from racing_env.vector import RacingVecEnv

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "tests" / "fixtures"
SAMPLES = 1_000
SAMPLE_SEED = 42
DECISIONS = 500  # closed-loop decisions in total over the episodes
SEGMENTS = ("combes", "kemmel")
STARTS_PER_SEGMENT = 3
STARTS_SEED = EVALUATION.held_out_seeds[0]  # a seed no evaluation reports on
STANDING_START = {"startS": 0.0, "lateralOffset": 0.0, "headingOffset": 0.0, "speed": 0.0}  # the real start line


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("name")
    parser.add_argument("--standing", action="store_true", help="begin with a standing start on the line")
    args = parser.parse_args()
    config = json.loads((args.checkpoint / "config.json").read_text())
    worker = dict(config["vector"].get("config", {}), start={"mode": "fixed"})
    base = RacingVecEnv(1, 1, worker)
    try:
        env = VecNormalize.load(str(args.checkpoint / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(args.checkpoint / "policy.zip", device="cpu")
        stats = env.obs_rms
        raw = np.random.default_rng(SAMPLE_SEED).normal(
            stats.mean, np.sqrt(stats.var + env.epsilon), (SAMPLES, *model.observation_space.shape)).astype(np.float32)
        actions, _ = model.predict(env.normalize_obs(raw), deterministic=True)
        FIXTURES.mkdir(parents=True, exist_ok=True)
        np.column_stack((raw, actions)).astype("<f4").tofile(FIXTURES / f"{args.name}.f32")
        starts = [STANDING_START] if args.standing else []
        starts += [start for name in SEGMENTS for start in segment_starts(worker, name, STARTS_PER_SEGMENT, STARTS_SEED)]
        steps = []
        for episode, start in enumerate(starts):
            env.set_options(start)
            obs = env.reset()
            while len(steps) < DECISIONS:
                action, _ = model.predict(obs, deterministic=True)
                obs, _, done, infos = env.step(action)
                steps.append(dict(episode=episode, action=action[0].tolist(), progress=infos[0]["sMax"],
                                  reason=infos[0]["termination"]))
                if done[0]:
                    break
            if len(steps) >= DECISIONS:
                break
        used = sorted({step["episode"] for step in steps})
        (FIXTURES / f"{args.name}-rollout.json").write_text(json.dumps(
            dict(starts=[starts[i] for i in used], steps=steps), indent=1))
        print(f"{len(steps)} decisions over {len(used)} episodes; {SAMPLES} samples")
    finally:
        base.close()


if __name__ == "__main__":
    main()
