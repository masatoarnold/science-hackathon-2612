# External AI assistants via MCP

REST and MCP run in one backend process on the same port. Both interfaces call the same `SimulationService` and share one `Jobs` instance, queue and run directory. There are no internal HTTP calls and no separate MCP daemon. No model API key is needed by the backend.

## Start locally

From the repository root:

```bash
uv run --project backend python -m backend.main
```

This installs the dependencies declared in `backend/pyproject.toml` and starts both interfaces:

- REST: `http://127.0.0.1:8000`, with the existing frontend routes unchanged.
- MCP (Streamable HTTP): `http://127.0.0.1:8000/mcp`.

Use `--port` or the existing `PORT` environment variable to change the shared port. The server binds only to `127.0.0.1`. Existing simulator-directory, runs-directory and timeout environment variables still apply.

Configure external agents to use the MCP HTTP URL. The old standalone `backend.mcp_server` command, stdio transport, `--backend-url`, port 8001 and optional `mcp` dependency extra have been removed. MCP's ASGI stack is now part of the backend dependencies. Do not start a second backend process against the same runs directory.

## Enable simulation execution explicitly

By default, MCP can inspect runs and validate designs but cannot launch or cancel simulations. To expose those two additional MCP tools:

```bash
uv run --project backend python -m backend.main --allow-execution
```

This flag authorizes MCP execution for the whole server session, not individual calls. Configure the MCP client to request confirmation for `submit_simulation` and `cancel_simulation`. Tool annotations and assistant instructions are hints, not an authorization boundary. If the client does not enforce confirmations, leave MCP execution disabled unless you explicitly trust the session to launch and cancel runs.

The flag does not disable REST submissions or cancellations: the existing frontend continues to work normally. The backend queue limit and per-run timeout remain in effect; there is no total experiment budget or automatic optimization loop.

## Tools

| Tool                     | Purpose                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `get_simulation_config`  | Defaults, supported material tables, numerical limits and challenge requirements          |
| `validate_design`        | Validate a complete structured design and preview generated input, without creating a run |
| `list_simulations`       | Paginated run summaries, newest first                                                     |
| `get_simulation`         | Status and summary for one run                                                            |
| `get_simulation_design`  | Retrieve a saved structured design for iteration                                          |
| `get_simulation_results` | Completed results; full time history is opt-in                                            |
| `get_simulation_logs`    | Last 8192 characters of logs, with truncation indicated                                   |
| `submit_simulation`      | Queue one typed design; execution flag required                                           |
| `cancel_simulation`      | Cancel one queued/running run; execution flag required                                    |

MCP design schemas include units and reject unknown fields, non-finite numbers and raw input files. Cross-field physics/input checks remain centralized in `design.generate_input`. MCP exposes no arbitrary HTTP, shell, file-path or raw-Fortran tool.

Submission returns a run ID immediately. Poll `get_simulation` later; do not hold a tool request open for the simulation duration. After a submission connection error, inspect the run list before retrying: the backend might already have accepted the request.

## Connect ChatGPT

ChatGPT needs a reachable MCP HTTP service or a supported Secure MCP Tunnel.

Preferred private development setup:

1. Start the combined backend above, initially without `--allow-execution`.
2. Follow OpenAI's [Secure MCP Tunnel setup](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) to connect the tunnel client to `http://127.0.0.1:8000/mcp`. Tunnel availability and setup permissions depend on your account/workspace. Forward only the MCP endpoint, not the REST routes or the entire local port.
3. In ChatGPT's custom MCP connection settings, select that tunnel and configure authentication as required by the tunnel setup. Keep tunnel credentials local; never commit or paste them into chat.
4. Verify tool discovery and call `get_simulation_config`, then `list_simulations`.
5. Configure write-tool confirmations before restarting the backend with `--allow-execution`; refresh the connection's discovered tools afterwards. Restarting also stops active simulation work.

If Secure MCP Tunnels are unavailable, put an authenticated HTTPS gateway with ChatGPT-compatible OAuth in front of **only `/mcp`**. Preserve the MCP service's Host/Origin protections, for example by rewriting to the trusted loopback host. Authentication, HTTPS hosting and tunnels are not implemented or provisioned by this backend.

Do not expose port 8000 or forward the whole application publicly. The backend has no authentication. Exposing REST also exposes legacy raw-input submission, regardless of the MCP execution flag. An unauthenticated MCP endpoint exposes designs, results and logs; with execution enabled, anyone who can reach it could also consume compute or cancel runs. A random URL is not authentication. Cloud assistants receive any simulation data returned by tools.

See OpenAI's [custom MCP server guide](https://developers.openai.com/api/docs/guides/custom-mcp-server) for current client settings and supported authentication.

## Suggested first prompt

> Lies die Simulationskonfiguration und vorhandene Läufe. Formuliere eine Hypothese zum Einfluss der Aluminium-Ablatordicke bei 351 nm. Schlage zwei Varianten eines geeigneten Ausgangsdesigns vor, ohne Puls oder numerische Auflösung zu ändern. Validiere die Designs, zeige die Änderungen und frage mich vor jedem Start nach Zustimmung. Vergleiche nach Abschluss die Kompression und benenne Unsicherheiten.

Input validation is not challenge certification: every result retains `challenge_validated: false`. Compression is maximized over saved output frames, not all continuous times. Compare numerical resolution and wavelength-specific energy budgets before interpreting differences. Physical plausibility and organizer-scoring compliance still need human review.

## HTTP API additions

- `POST /design/validate` with `{"design": ...}` returns `input_valid`, `challenge_validated: false`, and generated `input_text`; it does not create a job or launch the executable.
- `GET /runs/{id}/design` returns `{"design": ...}` for typed challenge runs; other run sources return HTTP 409.
