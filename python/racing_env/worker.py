"""Synchronous request/reply transport with one outstanding batch per child."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXIT_TIMEOUT = 3
VERSION = 1


class NodeWorker:
    def __init__(self, count=1, backend="real", config=None, auto=False):
        self.process = subprocess.Popen(
            ["node", "src/rl/worker.js"], cwd=ROOT, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, text=True, encoding="utf-8",
        )
        self.pending = False
        try:
            self.spec = self.request("init", count=count, backend=backend,
                                     config=config or {}, auto=auto)
            if self.spec["version"] != VERSION or self.spec["count"] != count:
                raise RuntimeError("Incompatible Node worker handshake")
        except BaseException:
            self.close()
            raise

    def _failure(self):
        return RuntimeError(f"Node worker {self.process.pid} disconnected or crashed "
                            f"(exit code {self.process.poll()})")

    def send(self, op, **payload):
        if self.pending:
            raise RuntimeError("Receive the previous worker response first")
        line = json.dumps(dict(op=op, **payload), allow_nan=False)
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
        if "error" in result:
            raise ValueError(result["error"])
        return result["data"]

    def request(self, op, **payload):
        self.send(op, **payload)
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
