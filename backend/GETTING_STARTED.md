# MULTI-IFE backend

A local Python backend with no third-party dependencies. One background worker runs simulations sequentially. Each run has its own directory containing the input, logs, outputs, and persistent JSON status.

```text
POST /runs → validate input → queue → MULTI-IFE → parse fort.10 → results
```

## Files

| File | Responsibility |
| --- | --- |
| `main.py` | HTTP API on localhost:8000 |
| `jobs.py` | Queue, lifecycle, run directories, cancellation |
| `simulator.py` | Input checks and simulator subprocess |
| `results.py` | Text-output reader and compression calculation |
| `tests/` | Parser, score, job lifecycle, and API checks |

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
python3 -m backend.main
```

Optional environment variables:

| Variable | Default |
| --- | --- |
| `MULTI_IFE_DIR` | `backend/.multi-ife` |
| `MULTI_IFE_RUNS` | `backend/runs` |
| `MULTI_IFE_TIMEOUT` | 300 seconds per run |
| `PORT` | 8000 |

Check readiness:

```bash
curl http://127.0.0.1:8000/health
```

The frontend can call this API directly from `http://localhost:3000` or `http://127.0.0.1:3000`; these development origins are allowed. The frontend is not wired up yet. Keep this development service on localhost; it accepts trusted local input files and has no authentication or process sandbox.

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

## 4. Submit a complete custom input

The first version accepts a full Fortran namelist file, rather than inventing a new target-design schema. Set `nreduce = 1` in the input.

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

**This is a working scaffold, not the organizers' validator.** Input validation currently checks basic structure and fields required for parsing. It does not enforce all physics settings, pulse constraints, material validity, or completion to 100 ns. Every job explicitly returns `challenge_validated: false`. The bundled examples are installation checks, not valid challenge submissions.

Next steps: add a typed design schema and complete challenge validation, then generate `fort.12` from it. Add frontend controls and an optimizer on top of the same submission API. A database or external queue is unnecessary for this single-worker prototype.

## Checks

```bash
python3 -m unittest discover -s backend/tests -v
```
