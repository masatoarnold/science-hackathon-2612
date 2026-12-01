import json
import math
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from backend.jobs import Jobs
from backend.main import create_server
from backend.results import compression, read_output
from backend.simulator import parameter, prepare_input, run_simulator


INPUT = """&parameters
  igeo = 3, nfuel = 2, nreduce = 1,
/
&layer
  material = 'DT',
/
&material
  name = 'DT',
/
"""


def output_fixture(path):
    # One static vector, then scalar time/energy and interface radii per frame.
    path.write_text("\n".join([
        "3", "CMI", "CMI", "CMI", "1", "2", "3", "0", "1", "2",
        "5", "TIME", "LASER", "X", "X", "X", "0", "0", "1", "2", "3",
        "1D-9", "1.00000+013", "0", "1", "2",
        "2e-9", "2e13", "0", "0.5", "1", "",
    ]))


class ResultsTests(unittest.TestCase):
    def test_text_records_and_fortran_exponents(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "fort.10"
            output_fixture(path)
            static, frames = read_output(path)
            self.assertEqual(static["CMI"], [0, 1, 2])
            self.assertEqual(len(frames), 2)
            self.assertEqual(frames[0]["LASER"], 1e13)
            self.assertEqual(frames[1]["X"], [0, 0.5, 1])

    def test_truncated_output_fails(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "fort.10"
            output_fixture(path)
            path.write_text(path.read_text().rstrip() + "\n3e-9\n")
            with self.assertRaises(ValueError):
                read_output(path)

    def test_uniform_density_sphere(self):
        mass = 4 * math.pi / 3
        score, radius = compression([0, mass, 8 * mass], [0, 1, 2], 2)
        self.assertAlmostEqual(score, 2)
        self.assertEqual(radius, 2)

    def test_half_mass_boundary_can_beat_every_interface(self):
        score, radius = compression([0, 0.49, 1], [0, 0.01, 10], 2)
        expected = (0.01**3 + (0.5 - 0.49) / 0.51 * (10**3 - 0.01**3)) ** (1 / 3)
        self.assertAlmostEqual(radius, expected)
        self.assertAlmostEqual(score, 3 * 0.5 / (4 * math.pi * expected**2))
        self.assertGreater(score, 3 / (4 * math.pi * 100))

    def test_printed_radii_can_round_to_the_same_value(self):
        score, radius = compression([0, 0.49, 1], [0, 1, 1], 2)
        self.assertAlmostEqual(score, 3 / (4 * math.pi))
        self.assertEqual(radius, 1)


class InputTests(unittest.TestCase):
    def test_parameters_ignore_comments_and_other_blocks(self):
        self.assertEqual(parameter(INPUT + "! nfuel = 999\n", "nfuel"), 2)

    def test_reject_reduced_output_and_example_path_traversal(self):
        for payload in ({"input_text": INPUT.replace("nreduce = 1", "nreduce = 2")},
                        {"example": "../../secret"}, {"example": []}):
            with self.assertRaises(ValueError):
                prepare_input(payload, Path("."))

    def test_example_is_copied_with_full_output(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            original = INPUT.replace("nreduce = 1", "nreduce = 2")
            (root / "2015DIR.input").write_text(original)
            text, source = prepare_input({"example": "2015DIR"}, root)
            self.assertEqual(parameter(text, "nreduce"), 1)
            self.assertEqual((root / "2015DIR.input").read_text(), original)
            self.assertEqual(source, "2015DIR")


class WorkflowTests(unittest.TestCase):
    def test_api_submission_result_and_missing_job(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            installation = root / "simulator"
            installation.mkdir()
            (installation / "multi-ife").touch()
            (installation / "tables").mkdir()

            def fake_simulator(executable, folder, timeout, cancel):
                output_fixture(folder / "fort.10")
                (folder / "run.log").write_text("normal program termination")

            with patch("backend.jobs.run_simulator", side_effect=fake_simulator):
                jobs = Jobs(installation, root / "runs")
                server = create_server(jobs, port=0)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                base = f"http://127.0.0.1:{server.server_port}"
                try:
                    request = Request(base + "/runs", data=json.dumps({"input_text": INPUT}).encode())
                    with urlopen(request) as response:
                        self.assertEqual(response.status, 202)
                        submitted = json.load(response)
                    for _ in range(100):
                        job = jobs.get(submitted["id"])
                        if job["status"] not in {"queued", "running", "processing"}:
                            break
                        time.sleep(0.01)
                    self.assertEqual(job["status"], "completed")
                    self.assertFalse(job["challenge_validated"])
                    with urlopen(base + f"/runs/{job['id']}/results") as response:
                        result = json.load(response)
                    self.assertEqual(result["final_time_s"], 2e-9)
                    self.assertEqual(result["compression"]["time_s"], 2e-9)
                    with self.assertRaises(HTTPError) as error:
                        urlopen(base + "/runs/invalid")
                    self.assertEqual(error.exception.code, 404)
                finally:
                    server.shutdown()
                    server.server_close()
                    jobs.close()
                    thread.join()

    def test_failed_run_is_persisted(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            (root / "multi-ife").touch()
            (root / "tables").mkdir()
            with patch("backend.jobs.run_simulator", side_effect=RuntimeError("Testfehler")):
                jobs = Jobs(root, root / "runs")
                submitted = jobs.submit({"input_text": INPUT})
                jobs.worker.shutdown(wait=True)
                job = jobs.get(submitted["id"])
                self.assertEqual(job["status"], "failed")
                self.assertEqual(job["error"], "Testfehler")

    def test_process_without_normal_termination_fails(self):
        with tempfile.TemporaryDirectory() as name:
            with patch("backend.simulator.subprocess.Popen") as popen:
                process = popen.return_value.__enter__.return_value
                process.poll.return_value = 0
                process.returncode = 0
                with self.assertRaisesRegex(RuntimeError, "normalen Abschluss"):
                    run_simulator(Path("unused"), Path(name), 1, threading.Event())

    def test_queued_cancellation(self):
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            (root / "multi-ife").touch()
            (root / "tables").mkdir()
            with patch("backend.jobs.run_simulator") as run:
                jobs = Jobs(root, root / "runs")
                gate = threading.Event()
                jobs.worker.submit(gate.wait)
                try:
                    job = jobs.submit({"input_text": INPUT})
                    self.assertEqual(jobs.cancel(job["id"])["status"], "cancelled")
                finally:
                    gate.set()
                    jobs.close()
                run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
