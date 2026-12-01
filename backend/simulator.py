"""Input checks and execution of the unmodified MULTI-IFE executable."""

import re
import subprocess
import time
from pathlib import Path
from threading import Event

from .design import generate_input

EXAMPLES = ("2015DIR", "2015IND", "2015CPC", "2015PRE")


def parameter(text: str, name: str) -> int:
    """Read an integer from the general parameters namelist, ignoring comments."""
    clean = re.sub(r"!.*", "", text)
    block = re.search(r"&parameters\b(.*?)/", clean, re.IGNORECASE | re.DOTALL)
    match = (
        re.search(rf"\b{re.escape(name)}\s*=\s*([+-]?\d+)\b", block[1], re.IGNORECASE)
        if block
        else None
    )
    if not match:
        raise ValueError(f"Parameter {name} fehlt im Block &parameters.")
    return int(match[1])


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
) -> None:
    """Run in an isolated directory; retain logs on failure or cancellation."""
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
