import csv
import json
import subprocess
import sys
from pathlib import Path

import pytest

PYTHON = Path(__file__).resolve().parents[1]
ROOT = PYTHON.parent
SMOKE = PYTHON / "experiments" / "smoke-heldout.json"
WARM_START = ROOT / "models" / "e2-kemmel"


@pytest.mark.slow
def test_a_short_run_logs_diagnostics_evaluates_held_out_and_keeps_the_best(tmp_path):
    subprocess.run([sys.executable, str(PYTHON / "train.py"), "--config", str(SMOKE), "--out", str(tmp_path),
                    "--warm-start", str(WARM_START)], check=True, cwd=ROOT, capture_output=True)
    progress = list(csv.DictReader((tmp_path / "progress.csv").open()))
    assert {"log_std", "entropy", "approx_kl", "clip_fraction", "explained_variance", "value_loss",
            "no_progress_mean_throttle_brake"} <= set(progress[0])
    assert progress[-1]["log_std"] != ""
    held_out = list(csv.DictReader((tmp_path / "heldout.csv").open()))
    assert [row["step"] for row in held_out] == ["2000", "4000", "6000"]
    assert set(json.loads(held_out[0]["per_segment"])) == {"kemmel", "combes"}
    assert (tmp_path / "best" / "policy.zip").exists() and (tmp_path / "best" / "normalize.pkl").exists()
