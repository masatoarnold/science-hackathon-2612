# MULTI-IFE challenge contract audit

Scope: supplied `multi_base/archive/MULTI-IFE-2015`, its unmodified `m150304.f95`,
`multi_base/doc/2015-MULTI-IFE.pdf`, and the backend contract. Source references
below are **line numbers inside that archive member**, not temporary extraction paths.
Manual references are PDF pages. Requirements come from `CHALLENGE.md:15–85,106`.

## Input contract

| Requirement | Field / units | Authoritative reference | Verification |
| --- | --- | --- | --- |
| Stock m150304, standard build | Source and executable identity | Source `print_heading:3776–3814`; distribution `README:12–20` | Supplied source SHA-256 `286b4cff18759e7d593ae1cacb233cab50150ddd65ce7a453a97a40c35732bb9`. Hash source, executable and tables before/after execution. Matching adjacent source does **not** prove binary provenance or build flags; build certification remains open. |
| Units | CGS: cm, g, s, erg; temperature and radiation frequency in **eV** | Manual §1.3, p.6; source constants `55–66`, EOS loading `2959–2965` | 1 µm = 1e-4 cm; 1 nm = 1e-7 cm; 1 ns = 1e-9 s; 1 ps = 1e-12 s; 1 TW = 1e19 erg/s; 1 MJ = 1e13 erg. |
| Spherical solid DT sphere | `igeo=3`, `xmin=0`; first layer DT or DT20keV; `nfuel=first_layer.nc` | Source `init_state:3237–3309`; manual pp.21,23–24 | Generated layers are contiguous, ordered center outward, with positive thickness/density and no inserted gas or foreign fuel layers. `nfuel` defines reacting cells; it does not identify material chemically. |
| Conduction / collisions | `model=0`, `flf=0.06`, `zmin=0.1` | Source `heat:750–792`, `collfreq:1983–2005`, `eosall:2153–2165`; manual p.22 | Compare parsed binary64 values with required values, not a guessed physical tolerance. `fheat=8`, `fei=2`, `flaser=26` are inactive with model 0. |
| Multigroup radiation | `iradia=1`; groups derived from loaded opacity tables | Source `schritt:529–539`, `frequencies:3345–3388`; manual pp.22–23 | Generated materials supply Planck and Rosseland tables. Unused material declarations also affect frequency groups; generator emits only used materials. |
| Mechanical boundaries | `ileft=1`, `iright=0`; center at zero | Source `hydro:1043–1058`; manual p.21 | Rigid innermost interface at radius zero is the symmetric center; free outer interface. |
| No radiation bath | `trad=0`, `betal=betar=0`; generated `alphal=alphar=0`, general `itype=2`, `tau=0` | Source `group:1123–1150`; manual pp.21–22 | General `parameters.itype` controls the radiation bath, **not** laser shape. With `trad=0`, external bath flux is zero. Boundary thermal-radiation output is not incident laser power. |
| 3D laser | Exactly one `pulse_3d`; `itype=4`, `nr=100`, `bexp=8`; no `pulse_wkb` / `pulse_maxwell` | Source `laser:1411–1451`, `read_laser_3d:2588–2611`; manual pp.11,25 | Canonical generated input enables only 3D refraction/ray tracing. |
| Wavelength | `wl = wavelength_nm * 1e-7` cm | Source `laser_3d:1791–1794`; manual pp.6,25 | 351/527/1053 nm become 3.51e-5/5.27e-5/1.053e-4 cm. Source constants give approximately `1.114818e21 / λ_um²` cm⁻³, consistent with the brief's rounded `1.115e21`; do not patch constants. |
| Beam dimensions | `R0 = (fuel_radius_um + sum(ablator_thickness_um))*1e-4`; `fwhm=1.78*R0`, `rmax=3.55*R0` | Source `laser_3d:1813–1830`; manual §4.6, p.25 | **fwhm is a diameter**, rmax a radius. No extra factor of two or multiplication by target area. Ray impact parameters are `i*rmax/nr`, i=1…nr, with weights `b*exp(-ln(2)*(2b/fwhm)^8)`. Normalization includes rays missing the target; delivered and absorbed energy therefore differ. |
| Pulse interpolation / scales | `pitime=1e-9`, `pimax=1e19`, raw `ttab` in ns and `ptab` numerically in TW; `mtab=1`, `expo=1` | Source `pulse:1910–1976`; manual §§4.4,4.7, pp.23,25 | MULTI multiplies, it does **not** normalize to peak or unit integral. Thus values larger than one are intentional. Trapezoidal table energy in MJ is `sum(Δt_ns*(P_left+P_right)/2)/1000`. |
| Pulse exterior / constraints | Scaled points within 0–15 ns, nonnegative, ≤330 TW, ≥0.1 ns apart, zero endpoint powers | Source `pulse:1940–1969` | Outside the table, MULTI **holds endpoint power**, rather than extrapolating or automatically switching off. Zero endpoints guarantee zero outside. Linear interpolation proves the requested cap between knots. It does not measure an independently reported instantaneous power. |
| Duration | `texit=100e-9` s; `nexit` is an independent step cap | Source `integrate:359–399`, `step:432–442` | Check both requested duration and actual termination. Steps are not clipped to texit: slight overshoot is possible. |
| Uniform zoning | Per layer `zonpar=1` means equal initial **radial thickness**, not equal mass | Source `zoning:3312–3342`, initial masses `3297–3304`; manual p.24 | For q>0, successive cell thicknesses have ratio q. Reconstruct each layer's widths when checking nonuniform meshes; do not use mean thickness to bound its thickest cell. |
| Scoring zoning | 400 uniform radial DT cells; each initial ablator width ≤1.5e-5 cm | Challenge p.68; source zoning above | A coarse exploration mesh is not an invalid design, but its score is not the organizer scoring run. Automatic scoring-zoning confirmation currently supports uniform ablator layers; other meshes remain unverified. |

Additional generated presets, **not challenge-mandated physics**: `ihydro=1`,
`iheation=1`, `inegpre=1`, `iwctrl=1`; fixed starting densities DT 0.224, Al 2.7,
Be 1.85 g/cm³ and electron/ion temperature **1.55e-3 eV ≈18 K**. These require
physical justification. Very large zoning ratios/cell counts can overflow or
collapse MULTI's geometric mesh construction; successful input generation alone
is not proof of a usable mesh.

### Material assignments

All paths are relative to `tables/`. Electron/ion EOS identifiers must not be swapped.
Assignments were checked against actual table headers and `tables/README` in the archive.

| Preset | electron EOS | ion EOS | Planck | Rosseland | ionization |
| --- | --- | --- | --- | --- | --- |
| DT | `DT:52711` | `DT:52712` | `DT:10003000` (20 groups) | `DT:10004000` (20 groups) | `z_id=-1`, Z=1, A=2.5 |
| DT20keV | `DT:52711` | `DT:52712` | `DT20keV.PLANCK:20143000` (30 groups) | `DT20keV.ROSS:20144000` (30 groups) | `z_id=-1`, Z=1, A=2.5 |
| Al | `Al:10000304` | `Al:10000305` | `Al:10003000` (20 groups) | `Al:10004000` (20 groups) | `Al:10002000`, Z≤13, A=27 |
| Be | `BE_eos_e:304` | `BE_eos_i:305` | `Be20keV.PLANCK:20143000` (30 groups) | `Be20keV.ROSS:20144000` (30 groups) | `z_id=-1`, Z=4, A=9 |

All presets use `eps_id=-1`: LTE emission, **not zero emission**.
`z_id=-1` means full ionization, not ionization fixed to zmin. Source
`load_table:2886–2904`, `eosall:2153–2165`, `opacit:2234 onward`; manual p.23.
Original DT opacity is documented as a pure-deuterium approximation. Be's EOS
was separated using A=9.012; the preset uses A=9. These are physical assumptions,
not silently certified table choices. Carbon's supplied file includes forbidden
CH/DLC EOS choices; the form deliberately does not expose it. W/custom tables
are not implemented by the form. Nonmatching tables are left for manual review,
not automatically declared physically invalid.

## Output and termination contract

| Requirement | Authoritative output | Source reference | Verification method / limit |
| --- | --- | --- | --- |
| Delivered laser energy | `fort.10:LASER`, final `run.log: laser = … (laser energy)`; erg | `update_energies:1400`; `write_output_record:3525`; `print_energies:4263` | Use final log value for the completed execution, not automatically the last saved snapshot. Report MJ by dividing by 1e13. Do not substitute DELAS or energy-balance deposition. |
| Absorbed laser energy | `fort.10:DELAS`, final log `delas = … (laser)`; erg | `update_energies:1403`; `write_output_record:3533`; `print_energies:4250` | Track separately; it is deposited energy, not the challenge's delivered-energy budget. |
| Instantaneous delivered power | Internal `e%power`, **not directly written** in fort.10, fort.11, or the standard log | `laser_3d:1796`; `schritt:505–508`; output list `3523–3567` | Reconstruct requested P(t) from echoed input. With every-step energy output, ΔLASER/ΔTIME estimates the power used for accounting but is cancellation-prone and is not a general peak-power proof. No existing output switch adds a POWER variable. Organizer reporting convention remains open. |
| Actual end time | Final record's TIME **only if its step is the final valid step**; otherwise last accepted log line gives start time and dt | `step:428,432–435`, `schritt:549`; `print_int_line:3840–3850`; `print_energies:4231–4232` | Log step lines show the **start**, not end, of an accepted step; ignore rejected attempts. Use exact final `istep (valid)`, not narrow step-column text. Store last_output_time separately. Missing final dump means final_time is null; derived time bounds are evidence, not an exact timestamp. |
| Termination reason | No explicit reason code; derive from normal banner, texit, nexit, final valid step and time bounds | `integrate:391–392`; `finish:2528–2540`; `print_tail:3817–3827` | Both time and step exits print `normal program termination`. Time is tested first. Normal return with final step <nexit implies time exit unless output contradicts it. At the step cap: time clearly below texit → step exit; clearly at/above → time exit; rounding overlap → unknown. |
| Enclosed fuel mass | Static `CMI` cumulative initial Lagrange mass, g; `NI` interface numbering | `init_state:3297–3304`; `write_output_record:3471–3478,3511–3512` | With nreduce=1 and N fuel cells: Python `CMI[N]` is total initial fuel mass; Fortran interface N+1. CMI includes all materials outside fuel: never maximize over those cells. |
| Fuel interface radius | `X[N]` in Python, `X(N+1)` in Fortran; cm | `write_output_record:3560` | Do not confuse X with XC (cell centers), R (density), or beam rmax. Check dimensions, positive masses/densities, nondecreasing printed radii and finite numbers. |
| Compression score | Compute `3*M/(4*pi*r²)` in g/cm² from CMI/X | Challenge `70–85`; backend `results.compression` | Within initial fuel cells and at least half initial fuel mass. For constant cell density, interpolate mass linearly in r³; evaluate eligible interfaces plus the exact half-mass radius. This is a **local reconstruction convention** pending organizer confirmation, and only maximizes over saved times. |
| Built-in RHORDT | `sum(rho*Δr)` | `compute_rhor:3696–3708`; manual p.14 | **Not the challenge metric.** Do not use it as ρ̄R. |
| Numerical health | All spatial frames; final log energy-balance `error`; failed step log lines | `step:418–428`; `print_energies:4224,4267` | Retain diagnostics. At dtmin, the stock integrator can accept excessive variation or a failed-density attempt; normal termination is not numerical-quality certification. No organizer energy-balance threshold has been specified. |

Important stock-code accounting behavior: each subcycle evaluates the laser at
`t_start + (j-0.5)*dt/msplit`, overwriting `e%power`. `update_energies` then adds
**the last subcycle's power times the full dt**, not the mean of subcycle powers
(source `505–508,1400`). Thus exact trapezoidal input energy and reported LASER
need not agree even with linear pulses. Keep the code unmodified; check reported
energy and study timestep dependence rather than silently renormalizing results.

## Existing output settings and remaining ambiguities

- `ns_bout=1`, `nreduce=1` writes every accepted step and every interface. This is
  the new default for structured designs. It guarantees a final dump on normal
  loop exit and supports step-sampled compression checks, but can produce large
  files. Summarization streams spatial frames instead of retaining them all.
- `dt_bout` and `ns_bout` are OR conditions, evaluated **after** each step. A time
  interval is not an exact output time grid. Sparse output remains selectable;
  it cannot guarantee a final dump or capture every compression peak. There is
  no automatic final or t=0 state dump (`integrate:375–396`).
- `ns_aout=1` similarly enables every-step fort.11 (`ascii_output:3437–3445`). Its
  E14.6 positions/time have one extra significant digit but do not add delivered
  power or an explicit termination reason. It is optional, not enabled by default.
- fort.10 uses E12.5 (five significant digits), log step values E13.5, final log
  energies G16.6. Equal printed times/radii can be rounding collisions. Large
  ISTEP values also lose precision; counting all records is exact with ns_bout=1.
  Half a printed last digit is used only to bound rounding, **not as a compliance
  tolerance** (`write_vect:3615–3625`, `print_int_line:3849`, `prf:4307`).
- Organizer energy equality/budget interpretation and energy/power tolerances are
  unspecified. The existing **local input-only** energy tolerances remain
  rel=1e-6 and abs=1e-9 MJ; they do not certify delivered energy. Backend point
  spacing now uses exact decimal input comparisons, with no spacing tolerance.
- Organizer radius/time interpolation, treatment of the final timestep's
  overshoot, and whether “DT mass” means original fuel-material mass or remaining
  unburned fuel are unspecified. CMI is immutable; dynamic F is tritium molar
  fraction, not cumulative fuel mass. Do not silently replace one convention.
- Neither denser output nor a file hash proves physical plausibility, continuous
  time maxima, binary build provenance, or organizer acceptance.

## Backend/UI behavior

`completed` continues to mean execution and parsing completed. `verification`
contains individually identified passed/failed/incomplete checks and evidence.
Known early step-limit exits fail verification while retaining diagnostic results.
Unknown reporting/scoring/physics/build rules keep overall verification incomplete;
`challenge_validated` remains false. Raw/legacy inputs get scalar and execution
checks but no full namelist/material certification. Old saved results are not
rewritten or retroactively certified.

`execution.json` fingerprints input, executable, adjacent source, archive and
explicitly referenced table files before/after execution; it is an evidence
receipt, not a cryptographic proof of which binary or table bytes the OS used.
The UI distinguishes delivered/absorbed energy, saved-output/final time, and
provisional compression. Failed, sparse, legacy or otherwise unverified technical
run data are excluded from aggregate best-value comparisons; diagnostic scores
remain visible in details. Even comparable local scores are not official scores.

The original distribution archive must remain unchanged. Temporary audit files,
PDF-reader dependencies and isolated smoke-run artifacts are removed after validation.
