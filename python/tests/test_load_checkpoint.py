from pathlib import Path

import pytest

from load_checkpoint import evaluate_checkpoint

CHECKPOINT = Path(__file__).resolve().parents[2] / "models" / "e2-kemmel"
EPISODES = 2


@pytest.mark.slow
def test_the_committed_checkpoint_loads_and_drives_its_segment():
    summary, rows = evaluate_checkpoint(CHECKPOINT, episodes=EPISODES)
    assert summary["episodes"] == EPISODES and len(rows) == EPISODES
    assert summary["segment"] == "kemmel"
    assert summary["completion_rate"] == 1.0
    assert all(row["termination"] == "segmentDone" for row in rows)
