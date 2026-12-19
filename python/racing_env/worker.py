"""Synchronous request/reply transport with one outstanding message per child.

The messages are the bridge protocol of docs/rl-contract.md: hello, reset, step, close.
"""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXIT_TIMEOUT = 3


class NodeWorker:
    """A Node worker process running `nEnvs` environments. `config` is the worker's JSON settings."""

    def __init__(self, config=None):
        settings = dict(config or {})
        self.process = subprocess.Popen(
            ["node", "src/rl/worker.js", json.dumps(settings)], cwd=ROOT, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, text=True, encoding="utf-8",
        )
        self.pending = False
        try:
            self.spec = self.request(type="hello")
            if self.spec["type"] != "ready" or self.spec["nEnvs"] != settings.get("nEnvs", 1):
                raise RuntimeError("Incompatible Node worker handshake")
        except BaseException:
            self.close()
            raise

    def _failure(self):
        return RuntimeError(f"Node worker {self.process.pid} disconnected or crashed "
                            f"(exit code {self.process.poll()})")

    def send(self, **message):
        if self.pending:
            raise RuntimeError("Receive the previous worker response first")
        line = json.dumps(message, allow_nan=False)
        try:
            if self.process.poll() is not None:
                raise self._failure()
            self.process.stdin.write(line + "\n")
            self.process.stdin.flush()
            self.pending = True
        except OSError as exc:
            raise self._failure() from exc

    def receive(self):
        if not self.pending:
            raise RuntimeError("No pending worker request")
        try:
            line = self.process.stdout.readline()
            if not line:
                raise self._failure()
            result = json.loads(line)
        except (OSError, json.JSONDecodeError) as exc:
            raise self._failure() from exc
        finally:
            self.pending = False
        if result["type"] == "error":
            raise ValueError(result["message"])
        return result

    def request(self, **message):
        self.send(**message)
        return self.receive()

    def close(self):
        proc = self.process
        try:
            proc.stdin.close()  # EOF requests disposal even during a partial batch
        except OSError:
            pass
        try:
            proc.wait(timeout=EXIT_TIMEOUT)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
