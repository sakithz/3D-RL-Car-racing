import argparse
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path
from statistics import mean

import torch

from stable_baselines3 import PPO
from stable_baselines3.common.vec_env import VecNormalize

from racing_env.metrics import Episodes, REPLAY_VERSION
from racing_env.vector import RacingVecEnv


FIXED_EPISODES = 20
FIXED_SPEED_MPS = 20
ROOT = Path(__file__).resolve().parents[1]


def fixed_start(worker):
    """Resolve named segments and explicit overrides through the training configuration."""
    if worker.get("start", {}).get("mode") != "segment":
        raise ValueError("--fixed-start requires a segment checkpoint")
    script = """import { parseWorkerConfig } from './src/rl/workerConfig.js';
    console.log(parseWorkerConfig(JSON.parse(process.argv[1])).start.segment.fromS);"""
    distance = float(subprocess.check_output(["node", "--input-type=module", "-e", script,
                                              json.dumps(worker)], text=True, cwd=ROOT))
    return dict(startS=distance, speed=FIXED_SPEED_MPS, lateralOffset=0, headingOffset=0)


def evaluate_fixed(env, model, start, count=FIXED_EPISODES, car="porsche"):
    times, distances, successes = [], [], []
    reasons = Counter()
    replay = None
    for _ in range(count):
        # The bridge auto-resets to a sampled pose. Replace it on every episode.
        env.set_options(start)
        obs = env.reset()
        actions = []
        while True:
            action, _ = model.predict(obs, deterministic=True)
            actions.append(action[0].tolist())
            obs, _, done, infos = env.step(action)
            if done[0]:
                break
        info = infos[0]
        if info["start"] != start:
            raise RuntimeError(f'Unexpected start {info["start"]}')
        reason = info["termination"]
        reasons[reason] += 1
        times.append(info["lapTime"])
        distances.append(info["sMax"])
        if reason == "segmentDone":
            successes.append(times[-1])
        if replay is None:
            replay = dict(version=REPLAY_VERSION, car=car, startOptions=start, actions=actions)
    return dict(episodes=count, start=start, completion_rate=len(successes) / count,
                mean_time_s=mean(times), mean_completion_s=mean(successes) if successes else None,
                mean_progress_m=mean(distances), reasons=dict(reasons)), replay


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--episodes", type=int)
    parser.add_argument("--fixed-start", action="store_true",
                        help="Run 20 deterministic episodes from the segment entrance at 20 m/s")
    parser.add_argument("--replay", type=Path, help="Save first fixed-start episode for the replay viewer")
    parser.add_argument("--decisions", type=int, help="Evaluate exactly this many decisions across resets")
    parser.add_argument("--trace", type=Path, help="Save deterministic actions and progress for parity checks")
    args = parser.parse_args()
    if args.episodes is None:
        args.episodes = FIXED_EPISODES if args.fixed_start else 5
    if args.episodes < 1 or (args.fixed_start and (args.decisions or args.trace)) or (args.replay and not args.fixed_start):
        parser.error("Use positive --episodes and --replay only with fixed-start, separate from trace mode")
    if args.decisions is not None and args.decisions <= 0:
        parser.error("--decisions must be positive")
    config = json.loads((args.checkpoint / "config.json").read_text())
    torch.set_num_threads(config.get("threads", 1))
    worker = dict(config["vector"].get("config", {}))
    if not args.fixed_start:
        worker["start"] = {"mode": "fixed"}
    vector = dict(config["vector"], workers=1, per_worker=1, config=worker)
    base = RacingVecEnv(**vector)
    try:
        env = VecNormalize.load(str(args.checkpoint / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(args.checkpoint / "policy.zip", device="cpu")
        env.seed(config["ppo"]["seed"])
        if args.fixed_start:
            summary, replay = evaluate_fixed(env, model, fixed_start(worker), args.episodes, worker.get("car", "porsche"))
            if args.replay:
                args.replay.write_text(json.dumps(replay))
            print(json.dumps(summary))
            return
        obs = env.reset()
        episodes = Episodes(1, sys.stdout, car=worker.get("car", "porsche"))
        step = 0
        trace = []
        while (step < args.decisions if args.decisions is not None else episodes.completed < args.episodes):
            actions, _ = model.predict(obs, deterministic=True)
            obs, rewards, dones, infos = env.step(actions)
            if args.trace:
                trace.append(dict(action=actions[0].tolist(), progress=infos[0]["sMax"],
                                  reason=infos[0]["termination"]))
            step += 1
            episodes.update(step, actions, rewards, dones, infos)
        if args.trace:
            args.trace.write_text(json.dumps(dict(seed=config["ppo"]["seed"], steps=trace), indent=2))
    finally:
        base.close()


if __name__ == "__main__":
    main()
