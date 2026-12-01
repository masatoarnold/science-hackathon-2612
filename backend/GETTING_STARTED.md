# MULTI-IFE backend

A local Python backend serving REST and MCP together on port 8000, using Starlette, Uvicorn and the MCP SDK. Both interfaces share a pool of four background workers, allowing up to four simulations to run concurrently. Each run has its own directory containing the input, logs, outputs, and persistent JSON status.

```text
POST /runs → validate input → queue → MULTI-IFE → parse fort.10 → results
```

## Files

| File            | Responsibility                                  |
| --------------- | ----------------------------------------------- |
| `main.py`       | REST and MCP application on localhost:8000      |
| `service.py`    | Simulation operations shared by REST and MCP    |
| `mcp_server.py` | MCP tool definitions                            |
| `jobs.py`       | Queue, lifecycle, run directories, cancellation |
| `simulator.py`  | Input checks and simulator subprocess           |
| `results.py`    | Text-output reader and compression calculation  |
| `tests/`        | Parser, score, job lifecycle, and API checks    |

## 1. Prepare the simulator

From the repository root, on NixOS:

```bash
nix-shell -p python3 gfortran
mkdir backend/.multi-ife
tar -xf /home/masato/Downloads/aezr_v1_0/Multi-IFE/multi_base/archive/MULTI-IFE-2015 -C backend/.multi-ife
(cd backend/.multi-ife && gfortran -O2 -o multi-ife m150304.f95)
```

The Fortran source remains unmodified. The simulator and generated runs are ignored by Git. If you already compiled the program, set `MULTI_IFE_DIR` to the directory containing `multi-ife`, `tables/`, and the example inputs instead.

## 2. Start the API

From the repository root:

```bash
uv run --project backend python -m backend.main
```

`uv` installs the backend dependencies into its project environment. REST routes are unchanged; MCP is available at `http://127.0.0.1:8000/mcp` in the same process. See [MCP.md](MCP.md) for external-agent setup and the optional `--allow-execution` flag, which enables MCP launch/cancellation tools without changing REST behavior.

Optional environment variables:

| Variable            | Default              |
| ------------------- | -------------------- |
| `MULTI_IFE_DIR`     | `backend/.multi-ife` |
| `MULTI_IFE_RUNS`    | `backend/runs`       |
| `MULTI_IFE_TIMEOUT` | 300 seconds per run  |
| `PORT`              | 8000                 |

Check readiness:

```bash
curl http://127.0.0.1:8000/health
```

The frontend calls this API directly from `http://localhost:3000` or `http://127.0.0.1:3000`; these development origins are allowed. Its challenge form submits typed designs and displays saved runs, results, and logs. Keep this development service on localhost; it accepts trusted local input files and has no authentication or process sandbox.

## 3. Submit an installation-check example

```bash
curl -X POST http://127.0.0.1:8000/runs \
  -H 'Content-Type: application/json' \
  -d '{"example":"2015DIR"}'
```

The API immediately returns HTTP 202 with an `id`. Other bundled examples are `2015IND`, `2015CPC`, and `2015PRE`. Example inputs are copied with `nreduce = 1` so all cells are available to the results reader.

Replace `RUN_ID` below with the returned ID:

```bash
curl http://127.0.0.1:8000/runs/RUN_ID
curl http://127.0.0.1:8000/runs/RUN_ID/logs
curl http://127.0.0.1:8000/runs/RUN_ID/results
```

`GET /runs` lists saved runs. Results return HTTP 409 until a run completes. Logs return the last 64 KiB; the full log stays on disk.

Cancel a queued or running job:

```bash
curl -X POST http://127.0.0.1:8000/runs/RUN_ID/cancel
```

Lifecycle: `queued → running → processing → completed`, with `failed`, `cancelling`, and `cancelled` outcomes. On a clean shutdown, pending/running work is cancelled. After an unexpected restart, unfinished jobs are marked failed; completed results remain available. Use one backend process per runs directory.

## 4. Submit an editable challenge design

`GET /design/config` returns the default design, supported material presets and table availability, wavelength/energy categories, numerical limits, and read-only challenge requirements. The frontend edits this schema and submits `POST /runs` with `{"design": ...}`.

Editable fields are `wavelength_nm`, `fuel_radius_um`, `fuel_material` (DT or DT20keV table preset), `fuel_cells`, `fuel_zoning_ratio`, `ablator_layers` (inner to outer), `pulse`, and `numerics`. Each ablator layer contains `material` (Al or Be), `thickness_um`, `cells`, and `zoning_ratio`; each pulse point contains `time_ns` and `power_tw`. Numerical field names and defaults are returned by the config endpoint. Unknown fields are rejected at every level.

The backend generates a solid DT sphere with contiguous ablator layers, required fixed physics/boundary settings, duration 100 ns, and beam dimensions derived from the total outer radius. It checks the input pulse window, 330 TW ceiling, zero-power endpoints, minimum 0.1 ns spacing, and trapezoidal energy against the selected category (relative input tolerance 10⁻⁶, not an organizers' tolerance). The source format limits designs to 100 pulse points and 100 total layers; this implementation also limits total cells to 1,000,000. It saves both `design.json` and generated `fort.12` in the run folder.

Material densities and initial temperatures are explicit fixed starting assumptions, not challenge requirements. Inspect the form's material notes before interpreting results. Carbon is not offered because the bundled EOS choices are CH/DLC; W and custom materials require a verified table mapping that is not implemented yet. Table uploads are not supported.

## 5. Submit a complete custom input (legacy API)

The API still accepts a full Fortran namelist file for trusted local use. This bypasses the typed design form's challenge-input checks. Set `nreduce = 1` in the input.

```python
import json
from pathlib import Path
from urllib.request import Request, urlopen

payload = {"input_text": Path("candidate.input").read_text()}
request = Request(
    "http://127.0.0.1:8000/runs",
    data=json.dumps(payload).encode(),
    headers={"Content-Type": "application/json"},
)
with urlopen(request) as response:
    print(json.load(response))
```

Run folders expose the configured installation's `tables/`. Custom table uploads are not implemented.

## Results and limits

Results contain a small time history, cumulative laser energy in erg, the last saved output time, and the maximum reconstructed compression in g/cm² for spherical DT targets. Planar/non-fuel examples return `compression: null`.

Compression uses `3 M_DT(R) / (4π R²)`, with radii containing at least half the DT mass. It considers interfaces and the interpolated half-mass position within its cell, assuming piecewise constant density. It maximizes over saved time frames; temporal output spacing and printed numeric precision limit resolution. Adjacent thin-cell radii may round to the same value. The built-in `RHORDT` diagnostic is not used as the challenge score. The last saved output time can precede the solver's termination time.

**This is not the organizers' validator.** Typed design submissions enforce fixed input settings and pulse constraints as described above; legacy example/raw submissions only receive basic format checks. Neither path certifies physical plausibility, measured delivered energy/power, scoring zoning, or actual completion to 100 ns. Every job explicitly returns `challenge_validated: false`. The bundled examples are installation checks, not valid challenge submissions.

Next steps: verify measured outputs against challenge limits, support additional physically justified material/table mappings, and add an optimizer on top of the typed submission API. A database or external queue is unnecessary for this four-worker prototype.

## Checks

```bash
uv run --project backend python -m unittest discover -s backend/tests -v
```
