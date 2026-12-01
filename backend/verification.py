"""Evidence-based checks for stock m150304; see SIMULATOR_CONTRACT.md."""

import hashlib
import re
import tarfile
from decimal import Decimal
from pathlib import Path

from .design import (
    SCORING_ABLATOR_WIDTH_UM,
    SCORING_FUEL_CELLS,
    WAVELENGTHS,
    generate_input,
)

STOCK_SOURCE_SHA256 = "286b4cff18759e7d593ae1cacb233cab50150ddd65ce7a453a97a40c35732bb9"
STOCK_ARCHIVE_SHA256 = (
    "8d8faf0672034d2075201b48eaf389153c85941868f2a0be084893406fd53b10"
)
STOCK_ARCHIVE = Path(__file__).resolve().parent.parent / "multi_base/archive/MULTI-IFE-2015"
NUMBER = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?"


def scalar_parameters(text: str) -> dict[str, Decimal]:
    """Read scalar numeric &parameters only; reject unsupported syntax, not guess."""
    clean = re.sub(r"!.*", "", text)
    blocks = re.findall(r"&parameters\b(.*?)/", clean, re.IGNORECASE | re.DOTALL)
    if len(blocks) != 1:
        raise ValueError("Genau ein Block &parameters wird benötigt.")
    block = blocks[0].strip().rstrip(",")
    values = {}
    while block:
        match = re.match(
            rf"([a-z]\w*)\s*=\s*({NUMBER})(?=\s|,|$)", block, re.IGNORECASE
        )
        if not match or match[1].lower() in values:
            raise ValueError("Nicht unterstützte oder doppelte Parameterzuweisung.")
        values[match[1].lower()] = Decimal(match[2].replace("D", "E").replace("d", "e"))
        block = block[match.end() :].lstrip().lstrip(",").lstrip()
    return values


def check(identifier: str, status: str, message: str, **evidence) -> dict:
    return {
        "id": identifier,
        "status": status,
        "message": message,
        "evidence": evidence,
    }


def report(checks: list[dict]) -> dict:
    statuses = {item["status"] for item in checks}
    status = (
        "failed"
        if "failed" in statuses
        else "incomplete"
        if "incomplete" in statuses
        else "passed"
    )
    return {"status": status, "checks": checks}


def fingerprint(path: Path) -> str | None:
    if not path.is_file():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def execution_receipt(executable: Path, input_path: Path) -> dict:
    # Capture actual input references, not just preset filenames. Never run a
    # command embedded in a namelist; these paths are only fingerprinted.
    text = input_path.read_text()
    files = sorted(
        set(
            re.findall(
                r"\b\w+_file\s*=\s*['\"]([^'\"]+)['\"]",
                re.sub(r"!.*", "", text),
                re.IGNORECASE,
            )
        )
    )
    table_hashes = {name: fingerprint(input_path.parent / name) for name in files}
    stock_tables = None
    archive_hash = fingerprint(STOCK_ARCHIVE)
    if archive_hash == STOCK_ARCHIVE_SHA256:
        with tarfile.open(STOCK_ARCHIVE) as packed:
            members = set(packed.getnames())
            stock_tables = (
                all(
                    name in members
                    and digest
                    == hashlib.sha256(packed.extractfile(name).read()).hexdigest()
                    for name, digest in table_hashes.items()
                )
                if table_hashes
                else None
            )
    return {
        "stock_tables_match": stock_tables,
        "archive_sha256": archive_hash,
        "input_sha256": fingerprint(input_path),
        "executable_sha256": fingerprint(executable),
        "source_sha256": fingerprint(executable.parent / "m150304.f95"),
        "table_sha256": table_hashes,
    }


def read_run_log(path: Path) -> dict:
    result = {"normal": False, "istep": None, "last_step": None, "energies": {}}
    if not path.is_file():
        return result
    with path.open(errors="replace") as stream:
        for line in stream:
            if line.strip() == "normal program termination":
                result["normal"] = True
            match = re.fullmatch(
                rf"\s*(\d+|\*{{6}})\s+({NUMBER})\s+({NUMBER})\s+({NUMBER})\s*", line
            )
            if match:
                result["last_step"] = {
                    "time": match[2],
                    "dt": match[3],
                    "variation": float(match[4]),
                }
            match = re.match(r"\s*istep\s*=\s*(\d+)\s+\(valid\)", line)
            if match:
                result["istep"] = int(match[1])
            match = re.match(rf"\s*(laser|delas|error)\s*=\s*({NUMBER})\s+\(", line)
            if match:
                result["energies"][match[1]] = match[2]
    return result


def printed_interval(token: str) -> tuple[Decimal, Decimal]:
    """Half a printed last digit, not an acceptance tolerance."""
    value = Decimal(token.replace("D", "E").replace("d", "e"))
    half_quantum = Decimal(10) ** value.as_tuple().exponent / 2
    return value - half_quantum, value + half_quantum


def termination(
    parameters: dict, log: dict, last_frame: dict, frame_count: int
) -> dict:
    steps, limit, requested = (
        log["istep"],
        parameters.get("nexit"),
        parameters.get("texit"),
    )
    # E12.5 cannot uniquely encode every integer above 99999. Counting records
    # is exact when every accepted integration step is written.
    saved = steps is not None and (
        (parameters.get("ns_bout") == 1 and frame_count == steps)
        or (steps < 100000 and last_frame.get("ISTEP") == steps)
    )
    bounds = None
    if saved:
        bounds = printed_interval(f"{last_frame['TIME']:.4e}")
    elif log["last_step"]:
        start = printed_interval(log["last_step"]["time"])
        duration = printed_interval(log["last_step"]["dt"])
        bounds = (start[0] + duration[0], start[1] + duration[1])
    reason, reached = "unknown", None
    if (
        log["normal"]
        and steps is not None
        and limit is not None
        and requested is not None
    ):
        if steps < limit:
            if bounds and bounds[1] < requested:
                reason = "inconsistent"
            else:
                reason, reached = "time_limit", True
        elif bounds and bounds[1] < requested:
            reason, reached = "step_limit", False
        elif bounds and bounds[0] >= requested:
            reason, reached = "time_limit", True
        # Time is tested before the step limit. At a rounded boundary, either
        # branch is possible; the termination banner cannot distinguish them.
    return {
        "reason": reason,
        "reached_requested_time": reached,
        "requested_time_s": float(requested) if requested is not None else None,
        "final_step": steps,
        "final_state_saved": saved,
        "final_time_bounds_s": [float(value) for value in bounds] if bounds else None,
    }


def verify_run(
    input_text: str,
    design: dict | None,
    installation: Path,
    log: dict,
    ending: dict,
    output_evidence: dict,
    receipt: dict | None,
) -> dict:
    checks = [
        check(
            "normal_execution",
            "passed" if log["normal"] else "incomplete",
            "Normales Programmende gemeldet (kein Nachweis für 100 ns)."
            if log["normal"]
            else "Kein nachgewiesenes normales Programmende.",
        )
    ]
    try:
        parameters = scalar_parameters(input_text)
    except ValueError as error:
        parameters = {}
        checks.append(check("parameters", "incomplete", str(error)))
    try:
        canonical = (
            design is not None and generate_input(design, installation) == input_text
        )
    except ValueError:
        canonical = False
    checks.append(
        check(
            "generated_input",
            "passed" if canonical else "incomplete",
            "Feste Physik-, Rand-, Strahl-, Material- und Pulsparameter entsprechen dem geprüften Generator."
            if canonical
            else "Eigene, ältere oder geänderte Eingabe: vollständige Challenge-Prüfung nicht unterstützt.",
        )
    )
    fixed = {
        "igeo": 3,
        "xmin": 0,
        "ileft": 1,
        "iright": 0,
        "model": 0,
        "zmin": Decimal("0.1"),
        "flf": Decimal("0.06"),
        "iradia": 1,
        "ihydro": 1,
        "alphal": 0,
        "alphar": 0,
        "trad": 0,
        "betal": 0,
        "betar": 0,
    }
    for name, expected in fixed.items():
        actual = parameters.get(name)
        checks.append(
            check(
                f"parameter_{name}",
                "incomplete"
                if actual is None
                else "passed"
                if float(actual) == float(expected)
                else "failed",
                f"{name}: Sollwert {expected}.",
                actual=str(actual) if actual is not None else None,
            )
        )
    if canonical:
        pulse = design["pulse"]
        input_energy = sum(
            (b["time_ns"] - a["time_ns"]) * (a["power_tw"] + b["power_tw"]) / 2000
            for a, b in zip(pulse, pulse[1:])
        )
        checks.append(
            check(
                "input_laser",
                "passed",
                "Lineare Sollleistung ≤ 330 TW; Null-Endpunkte, Pulsfenster und Punktabstände geprüft. Energie nur mit dokumentierter lokaler Eingabetoleranz geprüft.",
                wavelength_cm=design["wavelength_nm"] * 1e-7,
                integrated_energy_mj=input_energy,
                peak_power_tw=max(point["power_tw"] for point in pulse),
            )
        )
    duration = parameters.get("texit")
    checks.append(
        check(
            "duration",
            "incomplete"
            if duration is None
            else "passed"
            if float(duration) == 100e-9
            else "failed",
            "Geforderte Simulationsdauer: 100 ns.",
        )
    )
    reached = ending["reached_requested_time"]
    checks.append(
        check(
            "termination",
            "passed"
            if reached is True
            else "failed"
            if reached is False
            else "incomplete",
            "Endzeit erreicht."
            if reached is True
            else "Schrittlimit vor der Endzeit erreicht."
            if reached is False
            else "Abbruchgrund aus den gerundeten Ausgaben nicht eindeutig bestimmbar.",
            **ending,
        )
    )
    checks.append(
        check(
            "final_output",
            "passed" if ending["final_state_saved"] else "incomplete",
            "Letzter Zustand gespeichert."
            if ending["final_state_saved"]
            else "Letzte Ausgabe ist nicht nachweislich der Endzustand.",
        )
    )
    checks.append(
        check(
            "output_integrity",
            "passed",
            "Ausgabeformat, Massen, Radien, Dichten, Zeiten und Energien geprüft.",
            **output_evidence,
        )
    )
    checks.append(
        check(
            "output_precision",
            "incomplete"
            if output_evidence["rounded_time_collisions"]
            or output_evidence["rounded_interface_collisions"]
            else "passed",
            "E12.5-Ausgabe: gleiche gedruckte Zeiten/Radien sind Rundungsmehrdeutigkeiten, kein aufgelöstes Gitter."
            if output_evidence["rounded_time_collisions"]
            or output_evidence["rounded_interface_collisions"]
            else "Keine zusammengefallenen gedruckten Zeiten oder Interfaces.",
        )
    )
    every_step = (
        parameters.get("ns_bout") == 1
        and ending["final_step"] == output_evidence["frames"]
    )
    checks.append(
        check(
            "time_sampling",
            "passed" if every_step else "incomplete",
            "Jeder Integrationsschritt gespeichert; kein Nachweis des kontinuierlichen Zeitmaximums."
            if every_step
            else "Zeitliche Stichprobe: Kompressionsspitzen können zwischen Ausgaben liegen.",
        )
    )
    if canonical:
        layers = design["ablator_layers"]
        uniform = (
            design["fuel_cells"] == SCORING_FUEL_CELLS and design["fuel_zoning_ratio"] == 1
        )
        # For nonuniform layers, conservatively leave scoring zoning unverified.
        ablator = all(
            layer["zoning_ratio"] == 1
            and Decimal(str(layer["thickness_um"])) / layer["cells"] <= SCORING_ABLATOR_WIDTH_UM
            for layer in layers
        )
        checks.append(
            check(
                "scoring_zoning",
                "passed" if uniform and ablator else "incomplete",
                "Scoring-Zonierung: 400 radial gleichmäßige DT-Zellen; Ablatorzellen ≤ 0,15 µm."
                if uniform and ablator
                else "Lokales Erkundungsgitter; kein nachgewiesenes Scoring-Gitter (kein ungültiges Design).",
            )
        )
    energy_token = log["energies"].get("laser")
    expected = WAVELENGTHS[design["wavelength_nm"]] * 1e13 if canonical else None
    energy_evidence = {
        "reported_erg": float(energy_token) if energy_token else None,
        "target_erg": expected,
    }
    if energy_token and expected is not None:
        energy_evidence["difference_erg"] = float(energy_token) - expected
        energy_evidence["printed_bounds_erg"] = [
            float(value) for value in printed_interval(energy_token)
        ]
    checks.extend(
        [
            check(
                "delivered_energy",
                "incomplete",
                "LASER ist geliefert, DELAS absorbiert. Veranstaltertoleranz für die Energie ist nicht festgelegt.",
                **energy_evidence,
            ),
            check(
                "reported_power",
                "incomplete",
                "Stock-MULTI schreibt keine momentane Eingangsleistung. Die lineare Eingabetabelle begrenzt den Sollwert; ΔLASER/ΔTIME beweist keine Spitzenleistung.",
            ),
            check(
                "scoring_conventions",
                "incomplete",
                "Radius-/Zeitinterpolation und DT-Masse bei Abbrand müssen die Veranstalter bestätigen. Der lokale Score nutzt ursprüngliche Lagrange-Masse und konstante Zelldichte.",
            ),
            check(
                "physical_plausibility",
                "incomplete",
                "Startzustand, Vollionisation von DT/Be und Materialtabellen benötigen physikalische Prüfung.",
            ),
        ]
    )
    if receipt:
        checks.append(
            check(
                "unchanged_artifacts",
                "passed" if receipt["artifacts_unchanged"] else "failed",
                "Eingabe, Binärdatei, Quelltext und referenzierte Tabellen vor/nach dem Lauf verglichen.",
            )
        )
        stock_tables = receipt.get("stock_tables_match")
        checks.append(
            check(
                "material_tables",
                "passed" if stock_tables is True else "incomplete",
                "Tabellen bytegleich mit der gelieferten Distribution."
                if stock_tables
                else "Eigene, abweichende oder nicht nachweisbare Tabellen: physikalische Prüfung erforderlich.",
            )
        )
    else:
        checks.append(
            check(
                "unchanged_artifacts",
                "incomplete",
                "Kein Ausführungsnachweis mit Datei-Prüfsummen vorhanden.",
            )
        )
    source_hash = receipt.get("source_sha256") if receipt else None
    checks.extend(
        [
            check(
                "stock_source",
                "incomplete"
                if source_hash is None
                else "passed"
                if source_hash == STOCK_SOURCE_SHA256
                else "failed",
                "Quelltextvergleich mit dem gelieferten m150304; beweist nicht die Herkunft der Binärdatei.",
                sha256=source_hash,
            ),
            check(
                "standard_build",
                "incomplete",
                "Compiler und Build-Optionen sind ohne überprüften Build-Nachweis nicht zertifizierbar.",
            ),
        ]
    )
    return report(checks)
