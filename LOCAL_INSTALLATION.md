# Local installation on another PC

The browser, frontend server, Python backend, and simulations all run on that PC. No remote server, API key, database, or GPU is required.

MULTI-IFE is Fortran source compiled once into a native executable. Python launches that executable for each simulation. Compile locally rather than copying a binary from another operating system or CPU architecture. Keep the material tables alongside the executable.

## 1. Get the project and simulator distribution

Copy or obtain the complete project, including:

- `backend/`
- `frontend/`, including `package.json` and `bun.lock`
- `multi_base/archive/MULTI-IFE-2015`

If sharing through Git, make sure the new backend/frontend files and simulator archive are actually committed or supplied separately. A clone does not include uncommitted or ignored files.

You do not need to copy `frontend/node_modules/`, `frontend/dist/`, `backend/.multi-ife/`, or `backend/runs/`. Those are dependencies, build artifacts, or local simulation data. Back up `backend/runs/` separately if you want to retain existing results.

Retain the simulator's copyright and license notices; see `multi_base/README` for its redistribution conditions.

All commands below start in the project root: the directory containing `backend/`, `frontend/`, and `multi_base/`.

## 2. Provide the tools

Required tools:

- Python **3.11 or newer**; the backend has no third-party Python dependencies.
- GNU Fortran (`gfortran`) for compilation.
- Bun for frontend dependency installation and execution.
- `tar` to extract the simulator archive.

### NixOS or another system with Nix

Enter a shell containing the development tools:

```bash
nix-shell -p python3 gfortran bun
```

Run the remaining installation commands inside that shell. This uses your configured Nix packages; dependencies are not pinned by a project flake.

### Without Nix

Install the tools above using your operating system's package manager and the official Bun instructions at <https://bun.sh/docs/installation>.

On Windows, use WSL2 with a Linux distribution and run the entire setup inside WSL. These instructions use Linux/macOS shell commands, not native Windows commands. Linux with Nix is the path used for this project; a fresh macOS or Windows/WSL installation has not been verified here.

Check availability:

```bash
python3 --version
gfortran --version
bun --version
tar --version
```

Internet access is needed to obtain missing tools and frontend dependencies. After setup, simulations and the application do not require an external API or service.

## 3. Compile MULTI-IFE once

For a fresh installation, extract the supplied standalone distribution and compile its unmodified source:

```bash
mkdir -p backend/.multi-ife
tar -xf multi_base/archive/MULTI-IFE-2015 -C backend/.multi-ife
(cd backend/.multi-ife && gfortran -O2 -o multi-ife m150304.f95)
```

Extraction replaces matching files in `backend/.multi-ife/`; do not keep custom tables or other irreplaceable edits there without a backup. The command does not modify `multi_base/archive/MULTI-IFE-2015`.

The resulting directory must contain:

```text
backend/.multi-ife/
  multi-ife
  m150304.f95
  tables/
  2015DIR.input
  2015IND.input
  2015CPC.input
  2015PRE.input
```

The compiler is not needed for every run. The executable still needs its compatible runtime libraries; keep its local compiler/runtime installation available. The legacy MULTI graphical environment and its `INSTALL` script are not needed.

## 4. Install frontend dependencies once

```bash
(cd frontend && bun install --frozen-lockfile)
```

## 5. Start the application

Keep two terminals open, both initially in the project root.

### Terminal 1: backend

With Python already available:

```bash
python3 -m backend.main
```

Or supply Python through Nix:

```bash
nix-shell -p python3 --run 'python3 -m backend.main'
```

The backend listens at `http://127.0.0.1:8000` and automatically uses `backend/.multi-ife/`. Simulations run one at a time, with a default timeout of 300 seconds per run. Use only one backend process per runs directory.

### Terminal 2: frontend

With Bun already available:

```bash
(cd frontend && PORT=3000 bun run dev)
```

Or supply Bun through Nix:

```bash
nix-shell -p bun --run 'cd frontend && PORT=3000 bun run dev'
```

Open **http://localhost:3000** in the browser on the same PC. Keep ports 3000 and 8000: the frontend API address and backend's allowed browser origins currently use these defaults.

The frontend development server may listen on network interfaces as well as localhost. Keep this setup on a trusted machine/network; do not expose either service to the public internet. The backend has no authentication or process sandbox and should receive only trusted input files.

## 6. Verify a real simulation

1. In the simulation panel, check that it says **MULTI-IFE ist bereit.**
2. Wait for the **Challenge-Design** form to load. Keep the initial 351 nm / 1 MJ design, or edit the DT radius, ablator layers, pulse, and numerical settings. The initial values are a starting point, not an optimized design.
3. Click **Simulation starten**.
4. Wait for **Abgeschlossen**. Status updates automatically once per second.
5. Inspect the results and expand **Simulationsprotokoll**. A successful simulator log contains `normal program termination`.

Each run is saved in `backend/runs/` in its own ID-named directory, containing the submitted design (`design.json` for form submissions), generated input (`fort.12`), log (`run.log`), simulator outputs, job status (`job.json`), and, after successful processing, `results.json`.

**Abgeschlossen confirms successful execution and result parsing, not challenge compliance.** For form submissions, the backend enforces fixed input settings and checks pulse power, timing, and integrated input energy. Physical plausibility, delivered energy/power, scoring zoning, and actual completion to 100 ns are not certified; jobs still return `challenge_validated: false`. Fixed challenge requirements are displayed read-only in the form. Al/Be and DT/DT20keV are supported material presets; CH/HDC, unregistered materials, and custom table uploads are not supported by the form.

The chat is currently a local message interface, not an AI simulation agent. Start simulations using the simulation panel.

## 7. Optional automated checks

From the project root, with Python and Bun available:

```bash
python3 -m unittest discover -s backend/tests -v
(cd frontend && bun test)
(cd frontend && bunx --no-install tsc --noEmit)
(cd frontend && bun run build)
```

The automated workflow tests mock the simulator; they do not replace the real run in step 6.

## Troubleshooting

| Symptom                                             | Check                                                                                                                                                                                                                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gfortran`, `python3`, or `bun` not found           | Enter the Nix shell again, or install the missing tool. New terminals do not inherit a previous terminal's Nix shell.                                                                                                                                             |
| `No module named backend`                           | Start Python from the project root, not from inside `backend/`.                                                                                                                                                                                                   |
| Backend not reachable                               | Keep terminal 1 running and check its errors. The frontend connects to `http://127.0.0.1:8000`.                                                                                                                                                                   |
| MULTI-IFE not configured                            | Check for `backend/.multi-ife/multi-ife` and `backend/.multi-ife/tables/`.                                                                                                                                                                                        |
| Binary cannot execute or runtime library is missing | Recompile locally using step 3. A binary copied from another PC may be incompatible.                                                                                                                                                                              |
| Address already in use                              | Stop the other application using port 8000 or 3000. Changing just the backend port is insufficient because the frontend URL is fixed.                                                                                                                             |
| Run fails                                           | Read the error and Simulationsprotokoll in the UI, or `run.log` in that run's directory.                                                                                                                                                                          |
| Run exceeds the default time limit                  | Restart the backend with a larger timeout, for example `MULTI_IFE_TIMEOUT=900 python3 -m backend.main`, then submit a new run.                                                                                                                                    |
| Design rejected                                     | Read the validation message. Pulse energy must match the selected category, power must remain within 330 TW, and points must be at least 0.1 ns apart within 0–15 ns, with zero-power endpoints. Use the scaling button after changing wavelength if appropriate. |

Stop the frontend and backend with **Ctrl+C** in their respective terminals. Backend shutdown cancels queued/running jobs; completed results remain on disk.
