# Marvel Fusion Challenge: Laser Compression of a DT Sphere

## Objective

Optimize the laser-driven compression of a solid cryogenic deuterium–tritium (DT) sphere using **1D radiation hydrodynamics in MULTI-IFE**. Maximize the fuel's **volume-averaged density times radius, ρ̄R**, and submit one design for each of three laser wavelengths with different energy budgets.

Also explain **which wavelength is most efficient and whether the additional laser energy available at longer wavelengths pays off**, using a short, physically justified comparison.

## The problem

Lasers irradiate a spherical fuel target directly, driving its compression. The target consists of a solid DT sphere surrounded by ablator layers. Spherical symmetry allows the target's evolution to be simulated in one radial dimension.

The design space includes the sphere size, ablator materials and layer structure, and the full laser power history. The challenge is to find physically sensible configurations that achieve the highest compression within the specified laser and simulation constraints.

## Laser requirements

Submit a separate optimized design for each wavelength:

| Laser wavelength | Total delivered laser energy |
| ---------------- | ---------------------------- |
| 351 nm           | 1.0 MJ                       |
| 527 nm           | 1.5 MJ                       |
| 1053 nm          | 2.0 MJ                       |

The different energy budgets account for energy lost during frequency conversion.

All three designs must satisfy these requirements:

| Parameter                         | Requirement                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Maximum instantaneous laser power | 330 TW at all times                                                                                              |
| Pulse window                      | 0–15 ns; laser off afterwards                                                                                    |
| Simulation duration               | Run to 100 ns                                                                                                    |
| Power history                     | Any shape, with any number of pulses and pauses, within the energy, power, and timing constraints                |
| Pulse table                       | Starts and ends at zero power; adjacent points separated by at least 0.1 ns; linear interpolation between points |

The wavelength-dependent critical density is **n_c = 1.115 × 10²¹ / [λ (µm)]² cm⁻³**.

## Target requirements

| Parameter           | Requirement or design freedom                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Fuel                | Cryogenic DT ice                                                                                               |
| Structure           | Solid DT sphere with any number of ablator layers; no gas region, no gaps, and no other material inside the DT |
| Outer sphere radius | Free to choose, including the ablator                                                                          |
| Ablator materials   | Any material with existing MULTI tables or custom tables, except CH and HDC                                    |
| Layer arrangement   | Number, order, and thicknesses are free to choose                                                              |

All choices must be realistic and physically justifiable. Designs whose results depend on physically unreasonable assumptions will not be scored.

## Required simulation configuration

Use **MULTI-IFE m150304**, with **unmodified source code and a standard build**.

| Setting                   | Required value                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------ |
| Geometry                  | Spherical 1D: `igeo = 3`                                                             |
| Thermal conduction        | Spitzer–Härm with `flf = 0.06`                                                       |
| Model settings            | `model = 0`; `zmin = 0.1`                                                            |
| Radiation transport       | Multigroup diffusion: `iradia = 1`                                                   |
| Laser absorption          | 3D ray tracing using `pulse_3d`, `itype = 4`                                         |
| Ray-tracing configuration | 100 rays; super-Gaussian 8; `fwhm = 1.78 × R0`; `rmax = 3.55 × R0`, with radii in cm |
| Inner boundary            | Symmetric center: `ileft = 1`                                                        |
| Outer boundary            | Free: `iright = 0`; no radiation bath                                                |

EOS, opacity, and ionisation tables may come from MULTI or be created by the team. Listed available materials/tables include **DT, DT20keV, Carbon, Al, and Be** in the distribution, and **W/Tungsten2015** in the material library. Organizers check custom tables for physical plausibility.

Zoning, time step, and output settings are free to choose for the team's own runs. For scoring, organizers rerun every design with **400 uniform DT cells** and **ablator cells no thicker than 0.15 µm**.

## Compression metric

The scored quantity is **volume-averaged DT density times radius**, rather than the line integral of density:

```text
ρ̄R(R, t) = 3 M_DT(R, t) / (4π R²)

M_DT(R, t) = DT mass enclosed within radius R at time t
```

An eligible radius must:

- Lie within the DT sphere: **R ≤ the DT radius**.
- Enclose **at least 50% of the total DT mass**.

The design's score is the **maximum eligible ρ̄R over radius and simulation time**, evaluated in the organizers' scoring run.

## Physicist interface and AI workflow

The accompanying presentation also asks for an AI-assisted working environment that connects a physicist's hypotheses to simulations and results:

1. Accept ideas and hypotheses in plain language.
2. Use AI agents to configure and launch MULTI-IFE runs, with machine learning supporting exploration where useful.
3. Visualize and track results for comparison.
4. Allow the physicist to intervene and steer subsequent exploration.

The presentation highlights the usefulness of this interface and workflow, along with how the approach could scale to more parameters, computing resources, and autonomy. The detailed brief specifies the submission and overall ranking below.

## Submission and evaluation

Submit:

- **One MULTI-IFE input file for each of the three wavelength designs.**
- **Any custom material tables** required by those designs.
- **A short, physically justified answer** comparing wavelength efficiency and whether the extra laser energy at longer wavelengths pays off.

Every design is checked and rerun using the prescribed scoring zoning. Energy and power are determined from **what MULTI reports in that scoring run**. Organizers check energy, power, pulse window, wavelength, materials, thicknesses, radius, and all fixed settings; deviations make a design invalid.

Overall ranking combines **placements in the three wavelength categories** with the jury's assessment of the efficiency comparison.
