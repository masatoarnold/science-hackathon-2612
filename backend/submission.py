"""Build the scoring mesh and collect files for a MULTI-IFE submission."""

from copy import deepcopy
from decimal import Decimal, ROUND_CEILING
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tarfile import open as open_tar
from zipfile import ZIP_DEFLATED, ZipFile

from .design import MATERIALS, SCORING_ABLATOR_WIDTH_UM, SCORING_FUEL_CELLS
from .verification import STOCK_ARCHIVE, STOCK_ARCHIVE_SHA256, fingerprint


def scoring_design(design: dict) -> dict:
    scored = deepcopy(design)
    scored["fuel_cells"] = SCORING_FUEL_CELLS
    scored["fuel_zoning_ratio"] = 1
    for layer in scored["ablator_layers"]:
        cells = Decimal(str(layer["thickness_um"])) / SCORING_ABLATOR_WIDTH_UM
        layer["cells"] = int(cells.to_integral_value(rounding=ROUND_CEILING))
        layer["zoning_ratio"] = 1
    scored["numerics"]["output_every_steps"] = 1
    return scored


def submission_tables(
    design: dict,
    installation: Path,
    recorded_hashes: dict[str, str | None] | None,
) -> dict[str, bytes]:
    materials = {design["fuel_material"], *(layer["material"] for layer in design["ablator_layers"])}
    names = sorted({
        name
        for material in materials
        for name, _ in MATERIALS[material]["tables"].values()
    })
    root = (installation / "tables").resolve()
    tables = {}
    for name in names:
        member = f"tables/{name}"
        path = (root / name).resolve()
        if not path.is_relative_to(root):
            raise ValueError(f"Materialtabelle liegt außerhalb des Tabellenordners: {name}.")
        content = path.read_bytes()
        if recorded_hashes is not None and sha256(content).hexdigest() != recorded_hashes.get(member):
            raise ValueError(f"Materialtabelle wurde seit dem Ausgangslauf geändert: {name}.")
        tables[member] = content
    return tables


def submission_files(
    filename: str, input_text: str, tables: dict[str, bytes]
) -> tuple[str, str, bytes]:
    extra_tables = tables
    if fingerprint(STOCK_ARCHIVE) == STOCK_ARCHIVE_SHA256:
        with open_tar(STOCK_ARCHIVE) as archive:
            extra_tables = {}
            for name, content in tables.items():
                with archive.extractfile(name) as stock:
                    if stock.read() != content:
                        extra_tables[name] = content
    if not extra_tables:
        return filename, "text/plain", input_text.encode("utf-8")

    buffer = BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        archive.writestr(filename, input_text)
        for name, content in extra_tables.items():
            archive.writestr(name, content)
    return f"{Path(filename).stem}.zip", "application/zip", buffer.getvalue()
