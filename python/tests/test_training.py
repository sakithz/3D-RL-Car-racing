import json
import subprocess
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]


def test_checkpoint_resume_evaluation_and_export(tmp_path):
    def run(name, *args):
        return subprocess.check_output([sys.executable, SCRIPTS / name, *args], text=True, timeout=120)

    config = json.loads((SCRIPTS / "dry-run.json").read_text())
    config["vector"].update(backend="stub", workers=1, config={"timeLimitS": 0.1})
    config["ppo"].update(n_steps=16, batch_size=16, n_epochs=1)
    config.update(steps=64, checkpoint_every=32)
    path = tmp_path / "test.json"
    path.write_text(json.dumps(config))
    args = ["--config", path, "--out", tmp_path]
    run("train.py", *args)
    run("train.py", *args, "--resume", tmp_path / "32", "--out", tmp_path / "resumed")
    final = tmp_path / "resumed" / "final"
    assert "time-limit" in run("evaluate.py", final, "--episodes", "1")
    assert "1000 samples" in run("export_onnx.py", final)
