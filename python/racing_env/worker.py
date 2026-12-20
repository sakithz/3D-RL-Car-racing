"""Synchronous request/reply transport with one outstanding message per child.

The messages are the bridge protocol of docs/rl-contract.md: hello, reset, step, close.
A reply reader thread and a read timeout keep a crashed or stuck worker from hanging Python.
"""
import json
import os
import queue
import subprocess
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXIT_TIMEOUT = 3
REQUEST_TIMEOUT = 300
STDERR_REPORT_CHARS = 2000


class NodeWorker:
    """A Node worker process running `nEnvs` environments. `config` is the worker's JSON settings."""

    def __init__(self, config=None, *, command=None, timeout=None):
        settings = dict(config or {})
        self.timeout = REQUEST_TIMEOUT if timeout is None else float(timeout)
        directory = os.getenv("RACING_WORKER_LOG_DIR")
        self.stderr = (tempfile.NamedTemporaryFile(dir=directory, prefix="worker-", suffix=".stderr", delete=False)
                       if directory else tempfile.TemporaryFile())
        try:
            self.process = subprocess.Popen(
                command or ["node", "src/rl/worker.js", json.dumps(settings)], cwd=ROOT,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.stderr,
                text=True, encoding="utf-8",
            )
        except BaseException:
            self.stderr.close()
            raise
        self.pending = False
        self._lines = queue.Queue()
        self._reader = threading.Thread(target=self._read, daemon=True)
        self._reader.start()
        try:
            self.spec = self.request(type="hello")
            if self.spec["type"] != "ready" or self.spec["nEnvs"] != settings.get("nEnvs", 1):
                raise RuntimeError("Incompatible Node worker handshake")
        except BaseException:
            self.close()
            raise

    def _read(self):
        try:
            while True:
                line = self.process.stdout.readline()
                if not line:
                    break
                self._lines.put(("line", line))
        except (OSError, ValueError) as exc:
            self._lines.put(("error", exc))
        finally:
            self._lines.put(("eof", None))

    def _exit_code(self):
        proc = self.process
        code = proc.poll()
        if code is None:
            try:
                code = proc.wait(timeout=1)
            except subprocess.TimeoutExpired:
                return None
        return code

    def _stderr_tail(self):
        try:
            self.stderr.flush()
            self.stderr.seek(0)
            text = self.stderr.read().decode("utf-8", "replace").strip()
        except (OSError, ValueError):
            return ""
        if len(text) > STDERR_REPORT_CHARS:
            text = "..." + text[-STDERR_REPORT_CHARS:]
        return text

    def _failure(self):
        code = self._exit_code()
        status = f"exit code {code}" if code is not None else "still running"
        message = f"Node worker {self.process.pid} crashed or disconnected ({status})"
        detail = self._stderr_tail()
        if detail:
            message += f": {detail}"
        return RuntimeError(message)

    def _kill(self):
        proc = self.process
        if proc.poll() is None:
            proc.kill()
        try:
            proc.wait(timeout=EXIT_TIMEOUT)
        except subprocess.TimeoutExpired:
            pass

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
        except (OSError, ValueError) as exc:
            raise self._failure() from exc

    def receive(self):
        if not self.pending:
            raise RuntimeError("No pending worker request")
        try:
            try:
                kind, payload = self._lines.get(timeout=self.timeout)
            except queue.Empty:
                self._kill()
                raise RuntimeError(
                    f"Node worker {self.process.pid} did not reply within {self.timeout:g} s; "
                    "killed it"
                ) from None
            if kind == "error":
                raise self._failure() from payload
            if kind == "eof":
                raise self._failure()
            try:
                result = json.loads(payload)
            except json.JSONDecodeError as exc:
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
        except (OSError, ValueError):
            pass
        try:
            proc.wait(timeout=EXIT_TIMEOUT)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        self._reader.join(timeout=EXIT_TIMEOUT)
        try:
            proc.stdout.close()
        except OSError:
            pass
        if proc.returncode and isinstance(self.stderr.name, str):
            Path(self.stderr.name + ".failure").write_text(
                f"pid {proc.pid} exit code {proc.returncode}\n{self._stderr_tail()}\n")
        self.stderr.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
