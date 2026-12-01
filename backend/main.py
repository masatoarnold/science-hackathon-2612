"""Serve REST and MCP together: python3 -m backend.main."""

import argparse
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Mount, Route

from .jobs import Jobs
from .mcp_server import create_mcp_server
from .service import RunConflict, SimulationService

MAX_BODY = 256 * 1024
FRONTEND_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"]
logger = logging.getLogger(__name__)


async def read_payload(request: Request) -> dict:
    message = "JSON-Eingabe muss 1 bis 262144 Bytes enthalten."
    length = request.headers.get("Content-Length")
    if length is not None and not 0 < int(length) <= MAX_BODY:
        raise HTTPException(413, message)
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY:
            raise HTTPException(413, message)
        body.extend(chunk)
    if not body:
        raise HTTPException(413, message)
    payload = json.loads(body)
    if not isinstance(payload, dict):
        raise ValueError("Ein JSON-Objekt wird erwartet.")  # noqa: TRY004 -- JSON validation errors map to HTTP 400.
    return payload


def api_error(request: Request, error: Exception) -> JSONResponse:
    if isinstance(error, RunConflict):
        payload = {"error": str(error)}
        if error.status is not None:
            payload["status"] = error.status
        return JSONResponse(payload, status_code=409)
    if isinstance(error, FileNotFoundError):
        return JSONResponse(
            {"error": "Lauf oder Datei nicht gefunden."}, status_code=404
        )
    if isinstance(error, ValueError):
        return JSONResponse({"error": str(error)}, status_code=400)
    if isinstance(error, RuntimeError):
        return JSONResponse({"error": str(error)}, status_code=503)
    if isinstance(error, HTTPException):
        return JSONResponse({"error": error.detail}, status_code=error.status_code)
    logger.error("API-Anfrage fehlgeschlagen", exc_info=error)
    return JSONResponse(
        {"error": "Interner Fehler; siehe Backend-Protokoll."}, status_code=500
    )


def create_app(jobs: Jobs, *, allow_execution: bool = False) -> Starlette:
    service = SimulationService(jobs)
    mcp = create_mcp_server(service, allow_execution=allow_execution)
    mcp_app = mcp.streamable_http_app()

    @asynccontextmanager
    async def lifespan(app: Starlette):
        async with mcp.session_manager.run():
            yield

    def health(request: Request) -> JSONResponse:
        return JSONResponse(service.health())

    def config(request: Request) -> JSONResponse:
        return JSONResponse(service.configuration())

    async def validate(request: Request) -> JSONResponse:
        payload = await read_payload(request)
        if set(payload) != {"design"}:
            raise ValueError("Genau design angeben.")
        result = await run_in_threadpool(service.validate_design, payload["design"])
        return JSONResponse(result)

    async def runs(request: Request) -> JSONResponse:
        if request.method == "GET":
            return JSONResponse({"runs": await run_in_threadpool(service.list)})
        payload = await read_payload(request)
        result = await run_in_threadpool(service.submit, payload)
        return JSONResponse(result, status_code=202)

    def run(request: Request) -> JSONResponse:
        return JSONResponse(service.get(request.path_params["run_id"]))

    def design(request: Request) -> JSONResponse:
        return JSONResponse(service.get_design(request.path_params["run_id"]))

    def scoring(request: Request) -> JSONResponse:
        return JSONResponse(service.submit_scoring(request.path_params["run_id"]), status_code=202)

    def attachment(filename: str) -> dict[str, str]:
        return {
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        }

    def submission(request: Request) -> Response:
        filename, media_type, content = service.get_submission(request.path_params["run_id"])
        return Response(content, media_type=media_type, headers=attachment(filename))

    def results(request: Request) -> JSONResponse:
        run_id = request.path_params["run_id"]
        result = service.get_results(run_id)
        if request.query_params.get("download") == "1":
            return JSONResponse(
                {**result, "run_id": run_id, "scoring_of": service.get(run_id).get("scoring_of")},
                headers=attachment(f"multi-ife-results-{run_id[:8]}.json"),
            )
        return JSONResponse(result)

    def logs(request: Request) -> JSONResponse:
        return JSONResponse(service.get_logs(request.path_params["run_id"]))

    def cancel(request: Request) -> JSONResponse:
        return JSONResponse(service.cancel(request.path_params["run_id"]))

    app = Starlette(
        routes=[
            Route("/health", health),
            Route("/design/config", config),
            Route("/design/validate", validate, methods=["POST"]),
            Route("/runs", runs, methods=["GET", "POST"]),
            Route("/runs/{run_id}", run),
            Route("/runs/{run_id}/design", design),
            Route("/runs/{run_id}/submission", submission),
            Route("/runs/{run_id}/scoring", scoring, methods=["POST"]),
            Route("/runs/{run_id}/results", results),
            Route("/runs/{run_id}/logs", logs),
            Route("/runs/{run_id}/cancel", cancel, methods=["POST"]),
            Mount("/", app=mcp_app),
        ],
        lifespan=lifespan,
        middleware=[
            Middleware(
                CORSMiddleware,
                allow_origins=FRONTEND_ORIGINS,
                allow_methods=["GET", "POST", "OPTIONS"],
                allow_headers=["Content-Type"],
                expose_headers=["Content-Disposition"],
            )
        ],
        exception_handlers={
            FileNotFoundError: api_error,
            ValueError: api_error,
            RuntimeError: api_error,
            HTTPException: api_error,
            Exception: api_error,
        },
    )
    app.state.service = service
    app.state.mcp = mcp
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="Gemeinsamer REST- und MCP-Server.")
    parser.add_argument("--port", type=int, default=os.environ.get("PORT", "8000"))
    parser.add_argument(
        "--allow-execution",
        action="store_true",
        help="MCP-Start- und Abbruchwerkzeuge für diese Sitzung freigeben.",
    )
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port muss zwischen 1 und 65535 liegen.")
    base = Path(__file__).resolve().parent
    timeout = float(os.environ.get("MULTI_IFE_TIMEOUT", "300"))
    if not 0 < timeout < float("inf"):
        raise ValueError("MULTI_IFE_TIMEOUT muss positiv und endlich sein.")
    jobs = Jobs(
        Path(os.environ.get("MULTI_IFE_DIR", str(base / ".multi-ife"))),
        Path(os.environ.get("MULTI_IFE_RUNS", str(base / "runs"))),
        timeout,
    )
    try:
        app = create_app(jobs, allow_execution=args.allow_execution)
        uvicorn.run(app, host="127.0.0.1", port=args.port, workers=1)
    finally:
        jobs.close()


if __name__ == "__main__":
    main()
