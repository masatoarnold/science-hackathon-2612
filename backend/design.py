"""Typed challenge designs and generation of MULTI-IFE m150304 namelists."""

import math
from decimal import Decimal
from itertools import pairwise
from pathlib import Path

WAVELENGTHS = {351: 1.0, 527: 1.5, 1053: 2.0}
# IDs and file combinations are documented in the distribution's tables/README.
MATERIALS = {
    "DT": {
        "label": "DT-Eis",
        "density": 0.224,
        "zi": 1,
        "ai": 2.5,
        "tables": {
            "eeos": ("DT", 52711),
            "ieos": ("DT", 52712),
            "planck": ("DT", 10003000),
            "ross": ("DT", 10004000),
        },
    },
    "DT20keV": {
        "label": "DT-Eis (Opazitäten bis 20 keV)",
        "density": 0.224,
        "zi": 1,
        "ai": 2.5,
        "tables": {
            "eeos": ("DT", 52711),
            "ieos": ("DT", 52712),
            "planck": ("DT20keV.PLANCK", 20143000),
            "ross": ("DT20keV.ROSS", 20144000),
        },
    },
    "Al": {
        "label": "Aluminium",
        "density": 2.7,
        "zi": 13,
        "ai": 27,
        "tables": {
            "eeos": ("Al", 10000304),
            "ieos": ("Al", 10000305),
            "z": ("Al", 10002000),
            "planck": ("Al", 10003000),
            "ross": ("Al", 10004000),
        },
    },
    "Be": {
        "label": "Beryllium",
        "density": 1.85,
        "zi": 4,
        "ai": 9,
        "tables": {
            "eeos": ("BE_eos_e", 304),
            "ieos": ("BE_eos_i", 305),
            "planck": ("Be20keV.PLANCK", 20143000),
            "ross": ("Be20keV.ROSS", 20144000),
        },
    },
}

NUMERICAL_LIMITS = {
    "dt_min_ps": (1e-12, 1e5),
    "dt_initial_ps": (1e-12, 1e5),
    "dt_max_ps": (1e-12, 1e5),
    "max_steps": (1, 2_000_000_000),
    "subcycles": (1, 1000),
    "output_interval_ns": (1e-6, 100),
    "output_every_steps": (1, 2_000_000_000),
    "ascii_interval_ns": (1e-6, 100),
    "ascii_every_steps": (1, 2_000_000_000),
}
INTEGER_SETTINGS = {"max_steps", "subcycles", "output_every_steps", "ascii_every_steps"}
INITIAL_TEMPERATURE_EV = 1.55e-3
SCORING_FUEL_CELLS = 400
SCORING_ABLATOR_WIDTH_UM = Decimal("0.15")
# Local input convenience only; no organizer tolerance has been specified.
INPUT_ENERGY_REL_TOL = 1e-6
INPUT_ENERGY_ABS_TOL_MJ = 1e-9


def default_design() -> dict:
    # An editable starting point, not an optimized or physics-certified design.
    power = 1000 / 14.9  # TW ns / 1000 = MJ, including both linear ramps.
    return {
        "wavelength_nm": 351,
        "fuel_radius_um": 500,
        "fuel_material": "DT",
        "fuel_cells": 100,
        "fuel_zoning_ratio": 1,
        "ablator_layers": [
            {"material": "Al", "thickness_um": 20, "cells": 40, "zoning_ratio": 1}
        ],
        "pulse": [
            {"time_ns": 0, "power_tw": 0},
            {"time_ns": 0.1, "power_tw": power},
            {"time_ns": 14.9, "power_tw": power},
            {"time_ns": 15, "power_tw": 0},
        ],
        "numerics": {
            "dt_min_ps": 1e-6,
            "dt_initial_ps": 0.1,
            "dt_max_ps": 10,
            "max_steps": 1_000_000,
            "subcycles": 5,
            "output_interval_ns": 0.1,
            "output_every_steps": 1,
            "ascii_interval_ns": 100,
            "ascii_every_steps": 1_000_000,
        },
    }


def configuration(installation: Path) -> dict:
    materials = []
    for key, material in MATERIALS.items():
        files = sorted({entry[0] for entry in material["tables"].values()})
        materials.append(
            {
                "id": key,
                "label": material["label"],
                "density_g_cm3": material["density"],
                "fuel": key in {"DT", "DT20keV"},
                "files": files,
                "available": all(
                    (installation / "tables" / file).is_file() for file in files
                ),
            }
        )
    return {
        "default_design": default_design(),
        "wavelengths": [
            {"wavelength_nm": wavelength, "energy_mj": energy}
            for wavelength, energy in WAVELENGTHS.items()
        ],
        "materials": materials,
        "numerical_limits": NUMERICAL_LIMITS,
        "fixed_constraints": [
            "MULTI-IFE m150304, unveränderter Quellcode und Standard-Build.",
            "Simulationsdauer: 100 ns. Sphärische 1D-Geometrie (igeo = 3).",
            "Brennstoff: massive kryogene DT-Kugel; kein Gas, keine Lücken und kein Fremdmaterial im DT.",
            "Maximale Laserleistung: 330 TW. Pulsfenster: 0–15 ns; danach Laser aus.",
            "Pulstabelle: Nullleistung am Anfang und Ende, Punktabstand mindestens 0,1 ns, lineare Interpolation.",
            "Spitzer–Härm-Wärmeleitung: flf = 0,06; model = 0; zmin = 0,1.",
            "Multigruppen-Diffusion: iradia = 1. Laserabsorption: pulse_3d, itype = 4.",
            "100 Strahlen, Super-Gauß-Exponent 8; fwhm = 1,78 × R₀; rmax = 3,55 × R₀.",
            "Symmetrisches Zentrum: ileft = 1; freie Außenfläche: iright = 0; kein Strahlungsbad.",
            "CH und HDC sind verboten. Materialien und eigene Tabellen müssen physikalisch plausibel sein.",
            "Scoring durch Veranstalter: 400 gleichmäßige DT-Zellen; Ablatorzellen höchstens 0,15 µm dick.",
            "Score: maximales 3 M_DT(R) / (4π R²) über Radius und Zeit, innerhalb des DT und mit mindestens 50 % der DT-Masse.",
            "Je ein Design für 351/527/1053 nm plus physikalisch begründeter Effizienzvergleich erforderlich.",
            "Entscheidend sind Energie und Leistung aus dem Scoring-Lauf der Veranstalter, nicht nur die Eingabewerte.",
        ],
        "preset_note": "Materialzustände sind feste Startannahmen, keine Challenge-Vorgaben: DT 0,224, Al 2,7 und Be 1,85 g/cm³; Anfangstemperatur 1,55 × 10⁻³ eV (≈18 K). Physikalische Eignung prüfen. Carbon wird wegen der enthaltenen CH/DLC-EOS nicht angeboten; W und eigene Tabellen benötigen eine geprüfte Materialzuordnung und sind hier noch nicht unterstützt.",
        "implementation_limits": "m150304 unterstützt höchstens 100 Pulspunkte und 100 Schichten insgesamt. nreduce bleibt für die Auswertung bei 1. Standardmäßig wird jeder Zeitschritt gespeichert (erhöhter Speicherbedarf); gröbere Ausgabe kann die Prüfung unvollständig machen. Das Formular ersetzt keine vollständige Challenge-Validierung.",
    }


def object_fields(value: object, expected: set[str], label: str) -> dict:
    if not isinstance(value, dict) or set(value) != expected:
        raise ValueError(f"{label}: erwartete Felder: {', '.join(sorted(expected))}.")
    return value


def number(
    value: object, label: str, minimum: float, maximum: float, integer: bool = False
) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{label}: Zahl erwartet.")  # noqa: TRY004 -- JSON validation must return HTTP 400.
    try:
        finite = math.isfinite(value)
    except OverflowError:
        finite = False
    if (
        not finite
        or not minimum <= value <= maximum
        or (integer and int(value) != value)
    ):
        raise ValueError(
            f"{label}: {'ganze ' if integer else ''}Zahl zwischen {minimum:g} und {maximum:g} erwartet."
        )
    return value


def generate_input(design: object, installation: Path) -> str:
    design = object_fields(design, set(default_design()), "Design")
    wavelength = number(design["wavelength_nm"], "Wellenlänge", 351, 1053, integer=True)
    if wavelength not in WAVELENGTHS:
        raise ValueError("Wellenlänge muss 351, 527 oder 1053 nm sein.")
    radius = number(design["fuel_radius_um"], "DT-Radius (µm)", 1e-6, 1e8)
    fuel_cells = number(design["fuel_cells"], "DT-Zellen", 1, 1_000_000, integer=True)
    fuel_zoning = number(design["fuel_zoning_ratio"], "DT-Zonierung", 1e-6, 1e6)
    fuel_material = design["fuel_material"]
    if not isinstance(fuel_material, str) or fuel_material not in {"DT", "DT20keV"}:
        raise ValueError("Brennstoff muss DT oder DT20keV sein.")

    layers = design["ablator_layers"]
    if not isinstance(layers, list) or len(layers) > 99:
        raise ValueError("Höchstens 99 Ablatorschichten sind mit m150304 möglich.")
    used_materials = [fuel_material]
    layer_values = [(fuel_material, radius, fuel_cells, fuel_zoning)]
    for index, layer in enumerate(layers, 1):
        layer = object_fields(
            layer,
            {"material", "thickness_um", "cells", "zoning_ratio"},
            f"Schicht {index}",
        )
        material = layer["material"]
        if not isinstance(material, str) or material not in {"Al", "Be"}:
            raise ValueError(
                "Ablator: nur die geprüften Tabellenzuordnungen Al und Be sind implementiert; CH/HDC sind verboten."
            )
        thickness = number(
            layer["thickness_um"], f"Schicht {index}: Dicke (µm)", 1e-6, 1e8
        )
        cells = number(
            layer["cells"], f"Schicht {index}: Zellen", 1, 1_000_000, integer=True
        )
        zoning = number(layer["zoning_ratio"], f"Schicht {index}: Zonierung", 1e-6, 1e6)
        layer_values.append((material, thickness, cells, zoning))
        radius += thickness
        if material not in used_materials:
            used_materials.append(material)
    if sum(layer[2] for layer in layer_values) > 1_000_000:
        raise ValueError(
            "Lokales Ressourcenlimit: höchstens 1.000.000 Zellen insgesamt."
        )
    for key in used_materials:
        for file, _ in MATERIALS[key]["tables"].values():
            if not (installation / "tables" / file).is_file():
                raise ValueError(f"Materialtabelle fehlt: tables/{file}.")

    pulse = design["pulse"]
    if not isinstance(pulse, list) or not 2 <= len(pulse) <= 100:
        raise ValueError("Pulstabelle benötigt 2 bis 100 Punkte (m150304-Limit).")
    points = []
    for point in pulse:
        point = object_fields(point, {"time_ns", "power_tw"}, "Pulspunkt")
        points.append(
            (
                number(point["time_ns"], "Pulszeit (ns)", 0, 15),
                number(point["power_tw"], "Leistung (TW)", 0, 330),
            )
        )
    if points[0][1] != 0 or points[-1][1] != 0:
        raise ValueError("Der Puls muss mit Nullleistung beginnen und enden.")
    if any(
        Decimal(str(right[0])) - Decimal(str(left[0])) < Decimal("0.1")
        for left, right in pairwise(points)
    ):
        raise ValueError(
            "Benachbarte Pulspunkte müssen mindestens 0,1 ns auseinanderliegen."
        )
    energy = sum((b[0] - a[0]) * (a[1] + b[1]) / 2 for a, b in pairwise(points)) / 1000
    if not math.isclose(
        energy,
        WAVELENGTHS[wavelength],
        rel_tol=INPUT_ENERGY_REL_TOL,
        abs_tol=INPUT_ENERGY_ABS_TOL_MJ,
    ):
        raise ValueError(
            f"Pulsenergie muss {WAVELENGTHS[wavelength]:g} MJ betragen; berechnet: {energy:.8g} MJ (Eingabeprüfung, relative Toleranz 10⁻⁶)."
        )

    numerics = object_fields(design["numerics"], set(NUMERICAL_LIMITS), "Numerik")
    for name, (minimum, maximum) in NUMERICAL_LIMITS.items():
        number(numerics[name], name, minimum, maximum, name in INTEGER_SETTINGS)
    if not numerics["dt_min_ps"] <= numerics["dt_initial_ps"] <= numerics["dt_max_ps"]:
        raise ValueError("Zeitschritte müssen dt_min ≤ dt_initial ≤ dt_max erfüllen.")

    def block(name: str, values: dict) -> str:
        lines = [f"&{name}"]
        for key, value in values.items():
            formatted = f"'{value}'" if isinstance(value, str) else f"{value:.17g}"
            lines.append(f"  {key} = {formatted},")
        return "\n".join([*lines, "/", ""])

    parameters = {
        "igeo": 3,
        "xmin": 0,
        "texit": 100e-9,
        "nfuel": fuel_cells,
        "iright": 0,
        "ileft": 1,
        "alphal": 0,
        "alphar": 0,
        "betal": 0,
        "betar": 0,
        "itype": 2,
        "tau": 0,
        "trad": 0,
        "iradia": 1,
        "ihydro": 1,
        "iheation": 1,
        "model": 0,
        "fheat": 8,
        "fei": 2,
        "flaser": 26,
        "zmin": 0.1,
        "flf": 0.06,
        "inegpre": 1,
        "nsplit": numerics["subcycles"],
        "dtmin": numerics["dt_min_ps"] * 1e-12,
        "dtinit": numerics["dt_initial_ps"] * 1e-12,
        "dtmax": numerics["dt_max_ps"] * 1e-12,
        "dtrvar": 0.1,
        "dttevar": 1e12,
        "dttivar": 1e12,
        "dtbreak": 2,
        "dtfactor": 2,
        "nexit": numerics["max_steps"],
        "iwctrl": 1,
        "dt_aout": numerics["ascii_interval_ns"] * 1e-9,
        "ns_aout": numerics["ascii_every_steps"],
        "dt_bout": numerics["output_interval_ns"] * 1e-9,
        "ns_bout": numerics["output_every_steps"],
        "irad_left": 1,
        "irad_right": sum(layer[2] for layer in layer_values),
        "nreduce": 1,
    }
    sections = [
        "! Generated challenge design; not an organizers' validation.\n",
        block("parameters", parameters),
    ]
    for material, thickness, cells, zoning in layer_values:
        sections.append(
            block(
                "layer",
                {
                    "nc": cells,
                    "thick": thickness * 1e-4,
                    "r0": MATERIALS[material]["density"],
                    "te0": INITIAL_TEMPERATURE_EV,
                    "ti0": INITIAL_TEMPERATURE_EV,
                    "zonpar": zoning,
                    "material": material,
                },
            )
        )
    for key in used_materials:
        material = MATERIALS[key]
        values = {
            "name": key,
            "zi": material["zi"],
            "ai": material["ai"],
            "z_id": -1,
            "eps_id": -1,
        }
        for table, (file, table_id) in material["tables"].items():
            values[f"{table}_file"] = f"tables/{file}"
            values[f"{table}_id"] = table_id
        sections.append(block("material", values))
    sections.append(
        block(
            "pulse_3d",
            {
                "pimax": 1e19,
                "pitime": 1e-9,
                "wl": wavelength * 1e-7,
                "itype": 4,
                "nr": 100,
                "rmax": 3.55 * radius * 1e-4,
                "fwhm": 1.78 * radius * 1e-4,
                "bexp": 8,
            },
        )
    )
    values = {"ntab": len(points), "mtab": 1, "expo": 1}
    for index, (time, power) in enumerate(points, 1):
        values[f"ttab({index})"] = time
        values[f"ptab({index})"] = power
    sections.append(block("pulse_shape", values))
    return "\n".join(sections)
