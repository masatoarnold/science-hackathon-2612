"""Reader for the formatted fort.10 shipped with MULTI-IFE m150304."""

import math
import re
from pathlib import Path


def read_output(path: Path) -> tuple[dict, list[dict]]:
    """Read the static header, dynamic header, and repeated dynamic records."""
    with path.open() as stream:
        def number(line: str) -> float:
            text = line.strip().replace("D", "E").replace("d", "e")
            # Fortran E12.5 omits E when an exponent requires three digits.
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
            return names, indices

        def record(names: list[str], indices: list[int], first: str | None = None) -> dict:
            fields = {}
            for i, (name, index) in enumerate(zip(names, indices)):
                value = number(first if i == 0 and first is not None else stream.readline())
                if index == 0:
                    fields[name] = value
                else:
                    fields.setdefault(name, []).append(value)
            return fields

        names, indices = header()
        static = record(names, indices)
        names, indices = header()
        frames = []
        for first in stream:
            if first.strip():
                frames.append(record(names, indices, first))
    if not frames:
        raise ValueError("Keine Zeitpunkte in fort.10 gefunden.")
    return static, frames


def compression(masses: list[float], radii: list[float], nfuel: int) -> tuple[float, float]:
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


def summarize(path: Path, nfuel: int, spherical: bool) -> dict:
    static, frames = read_output(path)
    if any(b["TIME"] <= a["TIME"] for a, b in zip(frames, frames[1:])):
        raise ValueError("Ausgabezeiten sind nicht monoton.")
    history = [{"time_s": f["TIME"], "laser_energy_erg": f["LASER"]} for f in frames]
    result = {
        "final_time_s": frames[-1]["TIME"],
        "laser_energy_erg": frames[-1]["LASER"],
        "frames": len(frames),
        "history": history,
        "compression": None,
    }
    if spherical and nfuel > 0:
        best = None
        for frame, point in zip(frames, history):
            score, radius = compression(static["CMI"], frame["X"], nfuel)
            point["compression_g_cm2"] = score
            if best is None or score > best["value_g_cm2"]:
                best = {"value_g_cm2": score, "time_s": frame["TIME"], "radius_cm": radius}
        result["compression"] = best
    return result
