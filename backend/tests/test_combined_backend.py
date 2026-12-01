import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.design import MATERIALS, default_design
from backend.jobs import Jobs
from backend.service import RunConflict, SimulationService


class SimulationFixture:
    def prepare_backend(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        installation = self.base / "installation"
        tables = installation / "tables"
        tables.mkdir(parents=True)
        for material in MATERIALS.values():
            for filename, _ in material["tables"].values():
                (tables / filename).touch()
        self.jobs = Jobs(installation, self.base / "runs")
        self.addCleanup(self.jobs.close)
        self.service = SimulationService(self.jobs)
        self.design = default_design()

    def save_run(self, status="completed", source="challenge"):
        run_id = "a" * 32
        folder = self.jobs.runs / run_id
        folder.mkdir()
        job = {
            "id": run_id,
            "status": status,
            "source": source,
            "created_at": "2026-12-01T00:00:00+00:00",
            "summary": None,
            "challenge_validated": False,
        }
        (folder / "job.json").write_text(json.dumps(job))
        if source == "challenge":
            (folder / "design.json").write_text(json.dumps(self.design))
        return run_id, folder


class SharedServiceTests(SimulationFixture, unittest.TestCase):
    def setUp(self):
        self.prepare_backend()

    def test_configuration_uses_the_existing_jobs_instance(self):
        self.assertIs(self.service.jobs, self.jobs)
        self.assertEqual(self.service.configuration()["default_design"], self.design)
        self.assertFalse(self.service.health()["simulator_ready"])

    def test_validation_does_not_launch_or_create_a_run(self):
        before = sorted(self.base.rglob("*"))
        result = self.service.validate_design(self.design)
        self.assertTrue(result["input_valid"])
        self.assertFalse(result["challenge_validated"])
        self.assertIn("&pulse_3d", result["input_text"])
        self.assertEqual(self.jobs.list(), [])
        self.assertEqual(sorted(self.base.rglob("*")), before)

    def test_invalid_energy_is_rejected(self):
        self.design["pulse"][1]["power_tw"] = 0
        with self.assertRaisesRegex(ValueError, "Pulsenergie"):
            self.service.validate_design(self.design)

    def test_unknown_fields_are_rejected(self):
        self.design["input_text"] = "raw input"
        with self.assertRaises(ValueError):
            self.service.validate_design(self.design)

    def test_saved_design_is_shared_with_job_storage(self):
        run_id, _ = self.save_run()
        self.assertEqual(self.service.get_design(run_id), {"design": self.design})
        self.assertEqual(self.service.get(run_id), self.jobs.get(run_id))
        self.assertEqual(self.service.list(), self.jobs.list())

    def test_legacy_run_has_no_structured_design(self):
        run_id, _ = self.save_run(source="custom")
        with self.assertRaises(RunConflict):
            self.service.get_design(run_id)

    def test_unfinished_results_preserve_the_status(self):
        run_id, _ = self.save_run(status="running")
        with self.assertRaises(RunConflict) as raised:
            self.service.get_results(run_id)
        self.assertEqual(raised.exception.status, "running")

    def test_completed_results_are_read_from_the_shared_run(self):
        run_id, folder = self.save_run()
        result = {"compression": {"value_g_cm2": 1.2}, "history": []}
        (folder / "results.json").write_text(json.dumps(result))
        self.assertEqual(self.service.get_results(run_id), result)

    def test_logs_remain_bounded(self):
        run_id, folder = self.save_run()
        self.assertEqual(self.service.get_logs(run_id), {"log": "", "truncated": False})
        (folder / "run.log").write_text("x" * 70000)
        result = self.service.get_logs(run_id)
        self.assertEqual(len(result["log"]), 65536)
        self.assertTrue(result["truncated"])

    def test_submit_and_cancel_use_the_existing_queue(self):
        job = {"id": "b" * 32, "status": "queued"}
        payload = {"design": self.design}
        with patch.object(self.jobs, "submit", return_value=job) as submit:
            self.assertEqual(self.service.submit(payload), job)
            submit.assert_called_once_with(payload)
        with patch.object(self.jobs, "cancel", return_value=job) as cancel:
            self.assertEqual(self.service.cancel(job["id"]), job)
            cancel.assert_called_once_with(job["id"])

    def test_invalid_run_id_cannot_access_other_files(self):
        with self.assertRaises(FileNotFoundError):
            self.service.get_design("../outside")


HAS_SERVER_DEPENDENCIES = all(
    importlib.util.find_spec(name) is not None
    for name in ("mcp", "starlette", "uvicorn", "pydantic", "httpx")
)


@unittest.skipUnless(
    HAS_SERVER_DEPENDENCIES, "Backend ASGI/MCP dependencies not installed"
)
class CombinedServerTests(SimulationFixture, unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import httpx
        from backend.main import create_app

        self.prepare_backend()
        self.app = create_app(self.jobs)
        self.lifespan = self.app.router.lifespan_context(self.app)
        await self.lifespan.__aenter__()
        self.addAsyncCleanup(self.lifespan.__aexit__, None, None, None)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url="http://127.0.0.1:8000",
        )
        self.addAsyncCleanup(self.client.aclose)
        self.request_id = 0

    async def rpc(self, method, params=None, client=None):
        self.request_id += 1
        response = await (client or self.client).post(
            "/mcp",
            headers={
                "Accept": "application/json, text/event-stream",
                "MCP-Protocol-Version": "2025-03-26",
            },
            json={
                "jsonrpc": "2.0",
                "id": self.request_id,
                "method": method,
                "params": params or {},
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertNotIn("error", body)
        return body["result"]

    async def tool(self, name, arguments=None, client=None):
        result = await self.rpc(
            "tools/call", {"name": name, "arguments": arguments or {}}, client
        )
        self.assertFalse(result.get("isError", False), result)
        if "structuredContent" in result:
            return result["structuredContent"]
        return json.loads(result["content"][0]["text"])

    async def test_rest_and_mcp_share_the_same_live_queue(self):
        run_id, _ = self.save_run(status="running")
        rest = await self.client.get("/runs")
        mcp = await self.tool("list_simulations")
        self.assertEqual(rest.json()["runs"], mcp["runs"])
        self.assertEqual(mcp["runs"][0]["status"], "running")
        self.assertEqual(
            (await self.tool("get_simulation", {"run_id": run_id}))["status"], "running"
        )
        self.assertIs(self.app.state.service.jobs, self.jobs)

    async def test_mcp_execution_is_disabled_by_default(self):
        tools = await self.rpc("tools/list")
        names = {tool["name"] for tool in tools["tools"]}
        self.assertIn("validate_design", names)
        self.assertNotIn("submit_simulation", names)
        self.assertNotIn("cancel_simulation", names)

    async def test_mcp_submission_is_visible_through_rest(self):
        import httpx
        from backend.main import create_app

        app = create_app(self.jobs, allow_execution=True)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://127.0.0.1:8000",
            ) as client,
        ):
            tools = await self.rpc("tools/list", client=client)
            self.assertIn(
                "submit_simulation", {tool["name"] for tool in tools["tools"]}
            )
            self.jobs.executable.touch()
            with patch.object(self.jobs, "_work", return_value=None):
                job = await self.tool(
                    "submit_simulation", {"design": self.design}, client
                )
            response = await client.get("/runs/" + job["id"])
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["id"], job["id"])
            self.assertEqual(self.jobs.get(job["id"])["status"], "queued")

    async def test_rest_validation_errors_and_size_limit_are_preserved(self):
        response = await self.client.post(
            "/design/validate", json={"design": self.design}
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["challenge_validated"])
        for payload in ({"input_text": "raw"}, [self.design]):
            response = await self.client.post("/design/validate", json=payload)
            self.assertEqual(response.status_code, 400)
        response = await self.client.post("/design/validate", content=b"{")
        self.assertEqual(response.status_code, 400)
        response = await self.client.post("/runs", content=b"x" * (256 * 1024 + 1))
        self.assertEqual(response.status_code, 413)

    async def test_frontend_cors_remains_available(self):
        response = await self.client.get(
            "/health", headers={"Origin": "http://localhost:3000"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.headers["access-control-allow-origin"], "http://localhost:3000"
        )

    async def test_main_owns_and_closes_exactly_one_jobs_instance(self):
        from backend.main import main

        with (
            patch("sys.argv", ["backend.main"]),
            patch("backend.main.Jobs", return_value=self.jobs) as jobs_factory,
            patch.object(self.jobs, "close") as close,
            patch(
                "backend.main.uvicorn.run", side_effect=RuntimeError("server stopped")
            ),
        ):
            with self.assertRaisesRegex(RuntimeError, "server stopped"):
                main()
            jobs_factory.assert_called_once()
            close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
