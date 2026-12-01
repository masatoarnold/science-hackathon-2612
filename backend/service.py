"""Shared simulation operations for the REST and MCP interfaces."""

import json
from hashlib import sha256

from .design import configuration, generate_input
from .jobs import Jobs
from .submission import scoring_design, submission_files, submission_tables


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

    def _scoring_input(self, run_id: str) -> tuple[dict, str, dict[str, bytes]]:
        job = self.jobs.get(run_id)
        if job["status"] != "completed":
            raise RunConflict("Eine Abgabe erfordert einen abgeschlossenen Lauf.", job["status"])
        design = self.get_design(run_id)["design"]
        folder = self.jobs.folder(run_id)
        installation = folder if job.get("scoring_of") else self.jobs.installation
        original = generate_input(design, installation)
        receipt_path = folder / "execution.json"
        table_hashes = None
        if receipt_path.is_file():
            receipt = json.loads(receipt_path.read_text())
            if (
                not receipt["artifacts_unchanged"]
                or receipt["input_sha256"] != sha256(original.encode("utf-8")).hexdigest()
            ):
                raise RunConflict(
                    "Die gespeicherte Eingabe stimmt nicht mit dem Ausführungsnachweis überein."
                )
            table_hashes = receipt["table_sha256"]
        scored = scoring_design(design)
        text = generate_input(scored, installation)
        return scored, text, submission_tables(scored, installation, table_hashes)

    def get_submission(self, run_id: str) -> tuple[str, str, bytes]:
        design, text, tables = self._scoring_input(run_id)
        name = f"multi-ife-{design['wavelength_nm']:g}nm-{run_id[:8]}.input"
        return submission_files(name, text, tables)

    def submit_scoring(self, run_id: str) -> dict:
        design, _, tables = self._scoring_input(run_id)
        return self.jobs.submit({"design": design}, scoring_of=run_id, table_snapshot=tables)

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
