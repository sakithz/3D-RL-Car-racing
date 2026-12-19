"""Measure total transitions, excluding startup and initial reset."""
from contextlib import ExitStack
from random import Random
from time import perf_counter

from racing_env.worker import NodeWorker

STEPS = 100_000
ENVS = 4
SEED = 42


def benchmark(backend, workers):
    rng = Random(SEED)
    batch = workers * ENVS
    assert STEPS % batch == 0
    with ExitStack() as stack:
        pool = [stack.enter_context(NodeWorker({"nEnvs": ENVS, "backend": backend, "seed": SEED}))
                for _ in range(workers)]
        spec = pool[0].spec
        limits = list(zip(spec["actionLow"], spec["actionHigh"]))
        for worker in pool:
            worker.request(type="reset")
        start = perf_counter()
        seen = 0
        for _ in range(STEPS // batch):
            for worker in pool:
                actions = [[rng.uniform(lo, hi) for lo, hi in limits] for _ in range(ENVS)]
                worker.send(type="step", actions=actions)
            for worker in pool:
                seen += len(worker.receive()["reward"])
        elapsed = perf_counter() - start
        assert seen == STEPS
        print(backend, workers, ENVS, seen, f"{elapsed:.3f}s {seen/elapsed:.1f} steps/s", flush=True)


if __name__ == "__main__":
    for kind in ("stub", "real"):
        for count in (1, 4):
            benchmark(kind, count)
