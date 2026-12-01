"""Input checks and execution of the unmodified MULTI-IFE executable."""

import re
import subprocess
import time
from pathlib import Path
from threading import Event

from .design import generate_input
from .verification import execution_receipt, scalar_parameters

EXAMPLES = ("2015DIR", "2015IND", "2015CPC", "2015PRE")


def parameter(text: str, name: str) -> int:
    """Reject fractional or duplicate integer parameters rather than truncating."""
    value = scalar_parameters(text).get(name.lower())
    if value is None or value != value.to_integral_value():
        raise ValueError(f"Ganzzahliger Parameter {name} fehlt oder ist ungültig.")
    return int(value)


def prepare_input(payload: dict, installation: Path) -> tuple[str, str]:
    """Accept a typed design, bundled example, or complete input, never a command."""
    if set(payload) == {"design"}:
        return generate_input(payload["design"], installation), "challenge"
    if set(payload) not in ({"example"}, {"input_text"}):
        raise ValueError("Genau design, example oder input_text angeben.")
    if "example" in payload:
        example = payload["example"]
        if not isinstance(example, str) or example not in EXAMPLES:
            raise ValueError("Unbekanntes Beispiel.")
        text = (installation / f"{example}.input").read_text()
        # Keep every cell/interface so the postprocessor can reconstruct masses.
        text = re.sub(r"(?im)(\bnreduce\s*=\s*)\d+", r"\g<1>1", text)
        source = example
    else:
        text = payload["input_text"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError("input_text muss eine vollständige Eingabedatei sein.")
        source = "custom"
    if parameter(text, "nreduce") != 1:
        raise ValueError("Für die Auswertung nreduce = 1 setzen.")
    if parameter(text, "nfuel") < 0:
        raise ValueError("nfuel darf nicht negativ sein.")
    # These are format checks, not a certification of the hackathon constraints.
    for name in ("parameters", "layer", "material"):
        if not re.search(rf"&{name}\b", re.sub(r"!.*", "", text), re.IGNORECASE):
            raise ValueError(f"Block &{name} fehlt.")
    return text, source


def run_simulator(
    executable: Path, folder: Path, timeout: float, cancel: Event
) -> dict:
    """Run in an isolated directory; retain logs on failure or cancellation."""
    receipt = execution_receipt(executable, folder / "fort.12")
    with (
        (folder / "run.log").open("w") as log,
        subprocess.Popen(
            [str(executable)], cwd=folder, stdout=log, stderr=subprocess.STDOUT
        ) as process,
    ):
        started = time.monotonic()
        try:
            while process.poll() is None:
                if cancel.wait(0.1):
                    raise InterruptedError("Lauf abgebrochen.")
                if time.monotonic() - started > timeout:
                    raise TimeoutError("Zeitlimit für die Simulation überschritten.")
            if process.returncode != 0:
                raise RuntimeError(f"MULTI-IFE endete mit Code {process.returncode}.")
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
    if "normal program termination" not in (folder / "run.log").read_text(
        errors="replace"
    ):
        raise RuntimeError(
            "MULTI-IFE meldet keinen normalen Abschluss; siehe Protokoll."
        )
    after = execution_receipt(executable, folder / "fort.12")
    return {**receipt, "artifacts_unchanged": receipt == after}
