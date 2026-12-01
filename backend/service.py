"""Shared simulation operations for the REST and MCP interfaces."""

import json

from .design import configuration, generate_input
from .jobs import Jobs


class RunConflict(ValueError):
    def __init__(self, message: str, status: str | None = None):
        super().__init__(message)
        self.status = status


class SimulationService:
    def __init__(self, jobs: Jobs):
        self.jobs = jobs

    def health(self) -> dict:
        return {
            "status": "ok",
            "simulator_ready": self.jobs.executable.is_file()
            and (self.jobs.installation / "tables").is_dir(),
        }

    def configuration(self) -> dict:
        return configuration(self.jobs.installation)

    def validate_design(self, design: object) -> dict:
        text = generate_input(design, self.jobs.installation)
        return {
            "input_valid": True,
            "challenge_validated": False,
            "input_text": text,
        }

    def list(self) -> list[dict]:
        return self.jobs.list()

    def get(self, run_id: str) -> dict:
        return self.jobs.get(run_id)

    def submit(self, payload: dict) -> dict:
        return self.jobs.submit(payload)

    def cancel(self, run_id: str) -> dict:
        return self.jobs.cancel(run_id)

    def get_design(self, run_id: str) -> dict:
        job = self.jobs.get(run_id)
        if job["source"] != "challenge":
            raise RunConflict("Dieser Lauf hat kein strukturiertes Design.")
        path = self.jobs.folder(run_id) / "design.json"
        return {"design": json.loads(path.read_text())}

    def get_results(self, run_id: str) -> dict:
        job = self.jobs.get(run_id)
        if job["status"] != "completed":
            raise RunConflict("Ergebnisse sind noch nicht verfügbar.", job["status"])
        path = self.jobs.folder(run_id) / "results.json"
        return json.loads(path.read_text())

    def get_logs(self, run_id: str) -> dict:
        path = self.jobs.folder(run_id) / "run.log"
        size = path.stat().st_size if path.exists() else 0
        log = ""
        if size:
            with path.open("rb") as stream:
                stream.seek(max(0, size - 65536))
                log = stream.read().decode(errors="replace")
        return {"log": log, "truncated": size > 65536}
