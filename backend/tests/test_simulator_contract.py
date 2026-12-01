import math
import tempfile
import unittest
from pathlib import Path

from backend.design import MATERIALS, default_design, generate_input
from backend.results import compression, read_output, summarize
from backend.simulator import parameter
from backend.verification import (
    printed_interval,
    read_run_log,
    scalar_parameters,
    termination,
)


class ContractTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        tables = self.folder / "tables"
        tables.mkdir()
        for material in MATERIALS.values():
            for filename, _ in material["tables"].values():
                (tables / filename).touch()
        self.design = default_design()
        self.design["fuel_cells"] = 2
        self.design["ablator_layers"] = []

    def output(self, times, *, steps=None, radii=None, densities=None):
        steps = steps or list(range(1, len(times) + 1))
        static = [("CMI", [0, 1, 2]), ("NI", [1, 2, 3])]
        dynamic = [
            ("TIME", None),
            ("ISTEP", None),
            ("LASER", None),
            ("DELAS", None),
            ("X", [0, 1, 2]),
            ("R", [1, 1]),
        ]

        def header(fields):
            names, indices = [], []
            for name, values in fields:
                names.extend([name] * (len(values) if values is not None else 1))
                indices.extend(range(1, len(values) + 1) if values is not None else [0])
            return [str(len(names)), *names, *map(str, indices)]

        lines = header(static)
        lines.extend(f"{value:.4e}" for _, values in static for value in values)
        lines.extend(header(dynamic))
        for time, step in zip(times, steps):
            values = [
                time,
                step,
                step * 1e12,
                step * 5e11,
                *(radii or [0, 1, 2]),
                *(densities or [1, 1]),
            ]
            lines.extend(f"{value:.4e}" for value in values)
        path = self.folder / "fort.10"
        path.write_text("\n".join(lines) + "\n")
        return path

    def log(self, steps, start, dt):
        (self.folder / "run.log").write_text(
            f"{steps:6d} {start:.4e} {dt:.4e} 0.10000e+00\n"
            f" istep = {steps} (valid)\n"
            " laser = 0.100000E+14 (laser energy)\n"
            " delas = 0.500000E+13 (laser)\n"
            " error = 0.100000E-08 (relative error in energy)\n"
            " normal program termination\n"
        )

    def summarize(self, path):
        text = generate_input(self.design, self.folder)
        return summarize(
            path, 2, True, input_text=text, design=self.design, installation=self.folder
        )

    def test_temperature_is_ev_and_default_output_is_per_step(self):
        text = generate_input(self.design, self.folder)
        self.assertRegex(text, r"te0 = 0\.00155")
        self.assertRegex(text, r"ti0 = 0\.00155")
        self.assertEqual(parameter(text, "ns_bout"), 1)

    def test_beam_uses_entire_initial_target_and_correct_units(self):
        for wavelength, energy in ((351, 1), (527, 1.5), (1053, 2)):
            design = default_design()
            design["wavelength_nm"] = wavelength
            for point in design["pulse"]:
                point["power_tw"] *= energy
            text = generate_input(design, self.folder)
            self.assertIn(f"wl = {wavelength * 1e-7:.17g}", text)
            self.assertIn(f"fwhm = {1.78 * 520 * 1e-4:.17g}", text)
            self.assertIn(f"rmax = {3.55 * 520 * 1e-4:.17g}", text)
            self.assertIn("pimax = 1e+19", text)
            self.assertIn("mtab = 1", text)
            self.assertIn("expo = 1", text)

    def test_spacing_uses_decimal_input_without_hidden_tolerance(self):
        self.design["pulse"][1]["time_ns"] = 0.0999999999999
        with self.assertRaisesRegex(ValueError, "auseinanderliegen"):
            generate_input(self.design, self.folder)

    def test_fractional_and_duplicate_integer_parameters_rejected(self):
        for text in ("&parameters nfuel=1.5 /", "&parameters nfuel=1, nfuel=2 /"):
            with self.assertRaises(ValueError):
                parameter(text, "nfuel")
        self.assertEqual(parameter("&parameters nfuel=4d2 /", "nfuel"), 400)

    def test_normal_step_limit_is_not_completion_to_100_ns(self):
        self.design["numerics"]["max_steps"] = 3
        path = self.output([1e-9, 2e-9, 3e-9])
        self.log(3, 2e-9, 1e-9)
        result = self.summarize(path)
        self.assertEqual(result["termination"]["reason"], "step_limit")
        self.assertFalse(result["termination"]["reached_requested_time"])
        self.assertEqual(result["verification"]["status"], "failed")
        self.assertFalse(result["challenge_validated"])
        self.assertIsNotNone(result["compression"])

    def test_success_keeps_unknown_organizer_rules_incomplete(self):
        path = self.output([50e-9, 100e-9])
        self.log(2, 50e-9, 50e-9)
        result = self.summarize(path)
        checks = {item["id"]: item for item in result["verification"]["checks"]}
        self.assertTrue(result["termination"]["reached_requested_time"])
        self.assertEqual(result["final_time_s"], 100e-9)
        self.assertEqual(checks["generated_input"]["status"], "passed")
        self.assertEqual(checks["duration"]["status"], "passed")
        self.assertEqual(checks["parameter_flf"]["status"], "passed")
        self.assertEqual(checks["delivered_energy"]["status"], "incomplete")
        self.assertEqual(result["verification"]["status"], "incomplete")
        self.assertEqual(result["laser_energy_erg"], 1e13)
        self.assertEqual(result["absorbed_laser_energy_erg"], 5e12)

    def test_sparse_last_frame_is_not_claimed_as_final(self):
        self.design["numerics"]["output_every_steps"] = 10
        path = self.output([50e-9])
        self.log(2, 50e-9, 50e-9)
        result = self.summarize(path)
        self.assertIsNone(result["final_time_s"])
        self.assertEqual(result["last_output_time_s"], 50e-9)
        self.assertFalse(result["termination"]["final_state_saved"])
        self.assertTrue(result["termination"]["reached_requested_time"])
        self.assertEqual(result["laser_energy_erg"], 1e13)

    def test_rounded_boundary_does_not_guess_termination_reason(self):
        self.design["numerics"]["max_steps"] = 2
        path = self.output([50e-9, 100e-9])
        self.log(2, 50e-9, 50e-9)
        result = self.summarize(path)
        self.assertEqual(result["termination"]["reason"], "unknown")
        self.assertIsNone(result["termination"]["reached_requested_time"])

    def test_printed_time_collisions_are_flagged_not_rejected(self):
        path = self.output([100e-9, 100e-9])
        self.log(2, 99e-9, 1e-9)
        result = self.summarize(path)
        checks = {item["id"]: item for item in result["verification"]["checks"]}
        self.assertEqual(checks["output_precision"]["status"], "incomplete")

    def test_bad_spatial_grid_or_density_is_rejected(self):
        for radii, densities in (([0, 2, 1], [1, 1]), ([0, 1, 2], [1, -1])):
            path = self.output([1e-9], radii=radii, densities=densities)
            with self.assertRaises(ValueError):
                self.summarize(path)

    def test_truncated_or_nonfinite_output_rejected(self):
        path = self.output([1e-9])
        text = path.read_text()
        path.write_text(text.rsplit("\n", 2)[0] + "\n")
        with self.assertRaises(ValueError):
            read_output(path)
        path.write_text(text.replace("1.0000e-09", "NaN"))
        with self.assertRaises(ValueError):
            read_output(path)

    def test_half_mass_boundary_and_fuel_boundary(self):
        score, radius = compression([0, 1, 4, 100], [0, 1, 10, 11], 2)
        expected_radius = 334 ** (1 / 3)
        self.assertAlmostEqual(radius, expected_radius)
        self.assertAlmostEqual(score, 6 / (4 * math.pi * expected_radius**2))
        self.assertLessEqual(radius, 10)

    def test_rounded_interval_is_format_precision_not_policy(self):
        lower, upper = printed_interval("0.100000E+14")
        self.assertEqual(float(upper - lower), 1e8)

    def test_missing_log_cannot_certify_end_time_or_energy(self):
        path = self.output([100e-9])
        result = self.summarize(path)
        self.assertIsNone(result["final_time_s"])
        self.assertIsNone(result["laser_energy_erg"])
        self.assertEqual(result["termination"]["reason"], "unknown")

    def test_overflowed_step_column_uses_exact_final_counter(self):
        self.log(1_000_000, 99e-9, 1e-9)
        path = self.folder / "run.log"
        path.write_text(path.read_text().replace("1000000 ", "****** ", 1))
        log = read_run_log(path)
        self.assertEqual(log["istep"], 1_000_000)
        self.assertIsNotNone(log["last_step"])
        ending = termination(
            scalar_parameters("&parameters nexit=2000000, texit=1e-7 /"),
            log,
            {"TIME": 100e-9, "ISTEP": 1_000_000},
            1,
        )
        self.assertFalse(ending["final_state_saved"])


if __name__ == "__main__":
    unittest.main()
