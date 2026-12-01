"""Reader for the formatted fort.10 shipped with MULTI-IFE m150304."""

import math
import re
from pathlib import Path

from .verification import read_run_log, scalar_parameters, termination, verify_run


def output_records(stream):
    """Keep only one spatial frame in memory, including for per-step output."""

    def number(line: str) -> float:
        text = line.strip().replace("D", "E").replace("d", "e")
        if "e" not in text.lower():
            text = re.sub(r"(?<=\d)([+-]\d{3})$", r"E\1", text)
        value = float(text)
        if not math.isfinite(value):
            raise ValueError("Nicht-endlicher Wert in fort.10.")
        return value

    def header() -> tuple[list[str], list[int]]:
        count = int(stream.readline())
        if count <= 0 or count > 1_000_000:
            raise ValueError("Ungültige Größe im Ausgabeformat.")
        names = [stream.readline().strip() for _ in range(count)]
        indices = [int(stream.readline()) for _ in range(count)]
        seen = {}
        for name, index in zip(names, indices):
            expected = seen.get(name, 0) + 1
            if (
                not name
                or index < 0
                or (name in seen and index == 0)
                or (index and index != expected)
            ):
                raise ValueError("Ungültige oder doppelte Feldindizes in fort.10.")
            seen[name] = index
        return names, indices

    def record(names, indices, first=None):
        fields = {}
        for i, (name, index) in enumerate(zip(names, indices)):
            value = number(first if i == 0 and first is not None else stream.readline())
            if index == 0:
                fields[name] = value
            else:
                fields.setdefault(name, []).append(value)
        return fields

    names, indices = header()
    yield record(names, indices)
    names, indices = header()
    for first in stream:
        if first.strip():
            yield record(names, indices, first)


def read_output(path: Path) -> tuple[dict, list[dict]]:
    with path.open() as stream:
        records = output_records(stream)
        static, frames = next(records), list(records)
    if not frames:
        raise ValueError("Keine Zeitpunkte in fort.10 gefunden.")
    return static, frames


def compression(
    masses: list[float], radii: list[float], nfuel: int
) -> tuple[float, float]:
    """Maximize 3M/(4πr²) over interfaces and the exact half-mass boundary.

    Use piecewise constant density within each cell. The score has no interior
    maximum within a cell, so its eligible endpoints suffice at a saved time.
    """
    if nfuel <= 0 or len(masses) <= nfuel or len(radii) <= nfuel:
        raise ValueError("DT-Massengitter ist unvollständig.")
    if masses[0] != 0 or radii[0] != 0:
        raise ValueError("Auswertung erwartet eine Kugel mit Zentrum bei null.")
    total = masses[nfuel]
    if total <= 0:
        raise ValueError("DT-Masse muss positiv sein.")
    half = total / 2
    candidates = []
    for i in range(1, nfuel + 1):
        m0, m1 = masses[i - 1], masses[i]
        r0, r1 = radii[i - 1], radii[i]
        # E12.5 output can round neighboring thin-cell interfaces to the same
        # radius. Accept equality; a genuinely reversed grid remains invalid.
        if m1 <= m0 or r1 < r0 or r1 <= 0:
            raise ValueError("Massen- oder Radiusgitter ist nicht monoton.")
        if m1 >= half:
            candidates.append((3 * m1 / (4 * math.pi * r1**2), r1))
            if m0 < half < m1:
                fraction = (half - m0) / (m1 - m0)
                radius = (r0**3 + fraction * (r1**3 - r0**3)) ** (1 / 3)
                candidates.append((3 * half / (4 * math.pi * radius**2), radius))
    return max(candidates)


def summarize(
    path: Path,
    nfuel: int,
    spherical: bool,
    *,
    input_text: str = "",
    design: dict | None = None,
    installation: Path | None = None,
    receipt: dict | None = None,
) -> dict:
    log = read_run_log(path.parent / "run.log")
    try:
        parameters = scalar_parameters(input_text)
    except ValueError:
        parameters = {}
    history, best, previous = [], None, None
    equal_times, equal_radii = 0, 0
    with path.open() as stream:
        records = output_records(stream)
        static = next(records)
        masses = static["CMI"]
        if (
            not isinstance(masses, list)
            or masses[0] != 0
            or any(b <= a for a, b in zip(masses, masses[1:]))
        ):
            raise ValueError("Ungültiges kumulatives Massengitter.")
        if nfuel < 0 or nfuel >= len(masses):
            raise ValueError("DT-Zellzahl passt nicht zum Massengitter.")
        if static["NI"] != list(range(1, len(masses) + 1)):
            raise ValueError(
                "Unvollständiges Interfacegitter; nreduce = 1 erforderlich."
            )
        for frame in records:
            radii = frame["X"]
            densities = frame["R"] if isinstance(frame["R"], list) else [frame["R"]]
            if len(radii) != len(masses) or len(densities) != len(masses) - 1:
                raise ValueError("Ausgabegitter haben unterschiedliche Größen.")
            if any(b < a for a, b in zip(radii, radii[1:])) or any(
                rho <= 0 for rho in densities
            ):
                raise ValueError("Nicht-monotone Radien oder nicht-positive Dichten.")
            if spherical and (
                radii[0] != 0 or any(radius <= 0 for radius in radii[1:])
            ):
                raise ValueError("Ungültige Kugelradien.")
            equal_radii += sum(a == b for a, b in zip(radii, radii[1:]))
            if frame["TIME"] < 0 or frame["LASER"] < 0 or frame["DELAS"] < 0:
                raise ValueError("Negative Zeit oder Laserenergie.")
            if previous:
                if any(
                    frame[name] < previous[name]
                    for name in ("TIME", "ISTEP", "LASER", "DELAS")
                ):
                    raise ValueError(
                        "Zeiten, Schritte oder Laserenergien sind nicht monoton."
                    )
                equal_times += frame["TIME"] == previous["TIME"]
            point = {
                "time_s": frame["TIME"],
                "laser_energy_erg": frame["LASER"],
                "absorbed_laser_energy_erg": frame["DELAS"],
            }
            if spherical and nfuel > 0:
                score, radius = compression(masses, radii, nfuel)
                point["compression_g_cm2"] = score
                if best is None or score > best["value_g_cm2"]:
                    best = {
                        "value_g_cm2": score,
                        "time_s": frame["TIME"],
                        "radius_cm": radius,
                    }
            history.append(point)
            previous = frame
    if not history:
        raise ValueError("Keine Zeitpunkte in fort.10 gefunden.")
    ending = termination(parameters, log, previous, len(history))
    final_saved = ending["final_state_saved"]
    energies = log["energies"] if log["normal"] else {}
    result = {
        "final_time_s": previous["TIME"] if final_saved else None,
        "last_output_time_s": previous["TIME"],
        "laser_energy_erg": float(energies["laser"])
        if "laser" in energies
        else previous["LASER"]
        if final_saved
        else None,
        "absorbed_laser_energy_erg": float(energies["delas"])
        if "delas" in energies
        else previous["DELAS"]
        if final_saved
        else None,
        "energy_balance_relative_error": float(energies["error"])
        if "error" in energies
        else None,
        "frames": len(history),
        "history": history,
        "compression": best,
        "compression_scope": "saved_times_initial_lagrangian_fuel_mass",
        "termination": ending,
    }
    evidence = {
        "frames": len(history),
        "rounded_time_collisions": equal_times,
        "rounded_interface_collisions": equal_radii,
    }
    result["verification"] = verify_run(
        input_text,
        design,
        installation or path.parent,
        log,
        ending,
        evidence,
        receipt,
    )
    # A failed check may retain a useful diagnostic score, but never certifies it.
    result["challenge_validated"] = False
    return result
