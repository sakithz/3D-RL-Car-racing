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

from racing_env.evaluation_config import EVALUATION
from racing_env.metrics import Episodes, REPLAY_VERSION
from racing_env.vector import RacingVecEnv


FIXED_EPISODES = 20
FIXED_SPEED_MPS = 20
PERTURBED_EPISODES = EVALUATION.final_test_episodes
PERTURBED_SEED = EVALUATION.final_test_seeds[0]  # the final-test starts: the same for every checkpoint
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


def perturbed_starts(worker, count=PERTURBED_EPISODES, seed=PERTURBED_SEED):
    """The seeded robustness starts (tools/lib/perturbedStarts.js) at the entrance of the worker's segment."""
    if worker.get("start", {}).get("mode") != "segment":
        raise ValueError("--perturbed requires a segment checkpoint or --segment")
    script = """import { parseWorkerConfig } from './src/rl/workerConfig.js';
    import { perturbedStarts } from './tools/lib/perturbedStarts.js';
    import { halfWidthsAt } from './src/track/centreline.js';
    const config = parseWorkerConfig(JSON.parse(process.argv[1]));
    console.log(JSON.stringify(perturbedStarts({ segment: config.start.segment, count: Number(process.argv[2]),
      seed: Number(process.argv[3]), halfWidthsAt })));"""
    output = subprocess.check_output(["node", "--input-type=module", "-e", script, json.dumps(worker), str(count),
                                      str(seed)], text=True, cwd=ROOT)
    return json.loads(output)


def is_off_asphalt(surfaces):
    return any(surface != "asphalt" for surface in surfaces)


def evaluate_perturbed(env, model, starts, car="porsche"):
    """Deterministic episodes from each start. Reports completion, time, reasons and off-asphalt decisions.

    Off-asphalt decisions are counted over the completed episodes only: a decision counts when any of the
    four wheels reports a surface other than asphalt (kerbs count as off asphalt).
    """
    rows = []
    for start in starts:
        env.set_options(start)
        obs = env.reset()
        decisions = off_decisions = 0
        while True:
            action, _ = model.predict(obs, deterministic=True)
            obs, _, done, infos = env.step(action)
            decisions += 1
            off_decisions += is_off_asphalt(infos[0]["surfaces"])
            if done[0]:
                break
        info = infos[0]
        if info["start"] != start:
            raise RuntimeError(f'Unexpected start {info["start"]}')
        rows.append(dict(start=start, termination=info["termination"], lapTime=info["lapTime"],
                         sMax=info["sMax"], decisions=decisions, offAsphaltDecisions=off_decisions))
    completed = [row for row in rows if row["termination"] == "segmentDone"]
    reasons = Counter(row["termination"] for row in rows)
    completed_decisions = sum(row["decisions"] for row in completed)
    summary = dict(episodes=len(rows), completion_rate=len(completed) / len(rows),
                   mean_time_s=mean(row["lapTime"] for row in rows),
                   mean_completion_s=mean(row["lapTime"] for row in completed) if completed else None,
                   mean_progress_m=mean(row["sMax"] for row in rows), reasons=dict(reasons),
                   completed_decisions=completed_decisions,
                   off_asphalt_decision_fraction=(sum(row["offAsphaltDecisions"] for row in completed)
                                                  / completed_decisions) if completed_decisions else None,
                   seed=PERTURBED_SEED, car=car)
    return summary, rows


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
    parser.add_argument("--perturbed", action="store_true",
                        help="50 deterministic episodes from the segment entrance with seeded lateral offset "
                             "(+/-30%% of half-width), heading offset (+/-3 deg) and speed (10 to 25 m/s)")
    parser.add_argument("--segment", help="Evaluate on this named segment (src/rl/trainingSegment.js) instead of "
                                          "the checkpoint's own start settings")
    parser.add_argument("--episodes-out", type=Path, help="Write the per-episode rows of --perturbed as JSON")
    args = parser.parse_args()
    if args.episodes is None:
        args.episodes = PERTURBED_EPISODES if args.perturbed else FIXED_EPISODES if args.fixed_start else 5
    if args.perturbed and (args.fixed_start or args.decisions or args.trace or args.replay):
        parser.error("--perturbed is its own mode: do not combine it with fixed-start, decisions, trace or replay")
    if args.episodes < 1 or (args.fixed_start and (args.decisions or args.trace)) or (args.replay and not args.fixed_start):
        parser.error("Use positive --episodes and --replay only with fixed-start, separate from trace mode")
    if args.decisions is not None and args.decisions <= 0:
        parser.error("--decisions must be positive")
    config = json.loads((args.checkpoint / "config.json").read_text())
    torch.set_num_threads(config.get("threads", 1))
    worker = dict(config["vector"].get("config", {}))
    if args.segment:
        worker["start"] = {"mode": "segment", "segmentName": args.segment}
    if not args.fixed_start and not args.perturbed and not args.segment:
        worker["start"] = {"mode": "fixed"}
    vector = dict(config["vector"], workers=1, per_worker=1, config=worker)
    base = RacingVecEnv(**vector)
    try:
        env = VecNormalize.load(str(args.checkpoint / "normalize.pkl"), base)
        env.training = env.norm_reward = False
        model = PPO.load(args.checkpoint / "policy.zip", device="cpu")
        env.seed(config["ppo"]["seed"])
        if args.perturbed:
            starts = perturbed_starts(worker, args.episodes)
            summary, rows = evaluate_perturbed(env, model, starts, worker.get("car", "porsche"))
            summary["checkpoint"] = str(args.checkpoint)
            summary["segment"] = worker["start"].get("segmentName") or "checkpoint"
            if args.episodes_out:
                args.episodes_out.write_text(json.dumps(rows, indent=2))
            print(json.dumps(summary))
            return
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
