"""Run with: python3 -m backend.main (from the repository root)."""

import json
import logging
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from .design import configuration
from .jobs import Jobs

MAX_BODY = 256 * 1024
FRONTEND_ORIGINS = {"http://localhost:3000", "http://127.0.0.1:3000"}


def create_server(
    jobs: Jobs, host: str = "127.0.0.1", port: int = 8000
) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def send_json(self, status: int, data: dict) -> None:
            body = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            origin = self.headers.get("Origin")
            if origin in FRONTEND_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            origin = self.headers.get("Origin")
            if origin in FRONTEND_ORIGINS:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self) -> None:
            self.dispatch()

        def do_POST(self) -> None:
            self.dispatch()

        def dispatch(self) -> None:
            try:
                self.route()
            except FileNotFoundError:
                self.send_json(404, {"error": "Lauf oder Datei nicht gefunden."})
            except (ValueError, UnicodeError) as error:
                self.send_json(400, {"error": str(error)})
            except RuntimeError as error:
                self.send_json(503, {"error": str(error)})
            except Exception:
                logging.exception("API-Anfrage fehlgeschlagen")
                self.send_json(
                    500, {"error": "Interner Fehler; siehe Backend-Protokoll."}
                )

        def route(self) -> None:
            parts = urlsplit(self.path).path.strip("/").split("/")
            if self.command == "GET" and parts == ["health"]:
                self.send_json(
                    200,
                    {
                        "status": "ok",
                        "simulator_ready": jobs.executable.is_file()
                        and (jobs.installation / "tables").is_dir(),
                    },
                )
            elif self.command == "GET" and parts == ["design", "config"]:
                self.send_json(200, configuration(jobs.installation))
            elif self.command == "GET" and parts == ["runs"]:
                self.send_json(200, {"runs": jobs.list()})
            elif self.command == "POST" and parts == ["runs"]:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= MAX_BODY:
                    self.send_json(
                        413,
                        {"error": "JSON-Eingabe muss 1 bis 262144 Bytes enthalten."},
                    )
                    return
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError("Ein JSON-Objekt wird erwartet.")
                self.send_json(202, jobs.submit(payload))
            elif len(parts) in (2, 3) and parts[0] == "runs":
                run_id = parts[1]
                job = jobs.get(run_id)
                folder = jobs.folder(run_id)
                if self.command == "GET" and len(parts) == 2:
                    self.send_json(200, job)
                elif self.command == "GET" and parts[2:] == ["results"]:
                    if job["status"] != "completed":
                        self.send_json(
                            409,
                            {
                                "error": "Ergebnisse sind noch nicht verfügbar.",
                                "status": job["status"],
                            },
                        )
                    else:
                        self.send_json(
                            200, json.loads((folder / "results.json").read_text())
                        )
                elif self.command == "GET" and parts[2:] == ["logs"]:
                    path = folder / "run.log"
                    size = path.stat().st_size if path.exists() else 0
                    log = ""
                    if size:
                        with path.open("rb") as stream:
                            stream.seek(max(0, size - 65536))
                            log = stream.read().decode(errors="replace")
                    self.send_json(200, {"log": log, "truncated": size > 65536})
                elif self.command == "POST" and parts[2:] == ["cancel"]:
                    self.send_json(200, jobs.cancel(run_id))
                else:
                    self.send_json(404, {"error": "Endpunkt nicht gefunden."})
            else:
                self.send_json(404, {"error": "Endpunkt nicht gefunden."})

    return ThreadingHTTPServer((host, port), Handler)


def main() -> None:
    base = Path(__file__).resolve().parent
    timeout = float(os.environ.get("MULTI_IFE_TIMEOUT", "300"))
    if not 0 < timeout < float("inf"):
        raise ValueError("MULTI_IFE_TIMEOUT muss positiv und endlich sein.")
    jobs = Jobs(
        Path(os.environ.get("MULTI_IFE_DIR", str(base / ".multi-ife"))),
        Path(os.environ.get("MULTI_IFE_RUNS", str(base / "runs"))),
        timeout,
    )
    server = create_server(jobs, port=int(os.environ.get("PORT", "8000")))
    print(f"Backend bereit: http://127.0.0.1:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        jobs.close()


if __name__ == "__main__":
    main()
