"""Two background workers and a folder per run; no external queue required."""

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from threading import Event, RLock
from uuid import uuid4

from .results import summarize
from .simulator import parameter, prepare_input, run_simulator

ACTIVE = {"queued", "running", "processing", "cancelling"}


def write_json(path: Path, value: dict) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False))
    temporary.replace(path)


class Jobs:
    def __init__(self, installation: Path, runs: Path, timeout: float = 300):
        self.installation = installation.resolve()
        self.executable = self.installation / "multi-ife"
        self.runs = runs.resolve()
        self.runs.mkdir(parents=True, exist_ok=True)
        self.timeout = timeout
        self.lock = RLock()
        self.events: dict[str, Event] = {}
        self.worker = ThreadPoolExecutor(max_workers=2, thread_name_prefix="multi-ife")
        # Pending jobs from a previous process cannot still be owned by this one.
        for job in self.list():
            if job["status"] in ACTIVE:
                self._update(
                    job["id"], status="failed", error="Backend wurde neu gestartet."
                )

    def folder(self, run_id: str) -> Path:
        if len(run_id) != 32 or any(c not in "0123456789abcdef" for c in run_id):
            raise FileNotFoundError("Lauf nicht gefunden.")
        folder = self.runs / run_id
        if not (folder / "job.json").is_file():
            raise FileNotFoundError("Lauf nicht gefunden.")
        return folder

    def get(self, run_id: str) -> dict:
        return json.loads((self.folder(run_id) / "job.json").read_text())

    def list(self) -> list[dict]:
        with self.lock:
            jobs = [json.loads(p.read_text()) for p in self.runs.glob("*/job.json")]
        return sorted(jobs, key=lambda j: j["created_at"], reverse=True)

    def _update(self, run_id: str, **changes) -> dict:
        with self.lock:
            job = self.get(run_id)
            job.update(changes, updated_at=datetime.now(UTC).isoformat())
            write_json(self.folder(run_id) / "job.json", job)
            return job

    def submit(
        self,
        payload: dict,
        *,
        scoring_of: str | None = None,
        table_snapshot: dict[str, bytes] | None = None,
    ) -> dict:
        if not self.executable.is_file() or not (self.installation / "tables").is_dir():
            raise RuntimeError(
                "MULTI_IFE_DIR benötigt multi-ife und tables/; siehe GETTING_STARTED.md."
            )
        text, source = prepare_input(payload, self.installation)
        # Check the fields needed for postprocessing before accepting a run.
        parameter(text, "igeo")
        with self.lock:
            if sum(j["status"] in ACTIVE for j in self.list()) >= 32:
                raise RuntimeError("Warteschlange voll; bitte später erneut versuchen.")
            run_id = uuid4().hex
            folder = self.runs / run_id
            folder.mkdir()
            (folder / "fort.12").write_text(text)
            if source == "challenge":
                write_json(folder / "design.json", payload["design"])
            tables = folder / "tables"
            if table_snapshot is None:
                tables.symlink_to(
                    self.installation / "tables", target_is_directory=True
                )
            else:
                tables.mkdir()
                for name, content in table_snapshot.items():
                    (tables / Path(name).name).write_bytes(content)
            job = {
                "id": run_id,
                "status": "queued",
                "source": source,
                "created_at": datetime.now(UTC).isoformat(),
                "error": None,
                "summary": None,
                "challenge_validated": False,
            }
            if scoring_of is not None:
                job["scoring_of"] = scoring_of
            write_json(folder / "job.json", job)
            event = Event()
            self.events[run_id] = event
            self.worker.submit(self._work, run_id, event)
            return job

    def _work(self, run_id: str, event: Event) -> None:
        try:
            if event.is_set():
                raise InterruptedError("Lauf abgebrochen.")
            folder = self.folder(run_id)
            self._update(run_id, status="running")
            receipt = run_simulator(self.executable, folder, self.timeout, event)
            write_json(folder / "execution.json", receipt)
            if event.is_set():
                raise InterruptedError("Lauf abgebrochen.")
            self._update(run_id, status="processing")
            text = (folder / "fort.12").read_text()
            result = summarize(
                folder / "fort.10",
                parameter(text, "nfuel"),
                parameter(text, "igeo") == 3,
                input_text=text,
                design=json.loads((folder / "design.json").read_text())
                if (folder / "design.json").is_file()
                else None,
                installation=folder,
                receipt=receipt,
            )
            write_json(folder / "results.json", result)
            with self.lock:
                if event.is_set():
                    raise InterruptedError("Lauf abgebrochen.")
                self._update(
                    run_id,
                    status="completed",
                    summary={k: v for k, v in result.items() if k != "history"},
                )
        except InterruptedError as error:
            self._update(run_id, status="cancelled", error=str(error))
        except Exception as error:
            logging.exception("Simulation %s fehlgeschlagen", run_id)
            self._update(run_id, status="failed", error=str(error))
        finally:
            with self.lock:
                self.events.pop(run_id, None)

    def cancel(self, run_id: str) -> dict:
        with self.lock:
            job = self.get(run_id)
            event = self.events.get(run_id)
            if event and job["status"] in ACTIVE:
                event.set()
                return self._update(
                    run_id,
                    status="cancelled" if job["status"] == "queued" else "cancelling",
                )
            return job

    def close(self) -> None:
        with self.lock:
            for event in self.events.values():
                event.set()
        self.worker.shutdown(wait=True)
