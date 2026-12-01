export type AblatorLayer = {
  material: string;
  thickness_um: number;
  cells: number;
  zoning_ratio: number;
};

export type PulsePoint = { time_ns: number; power_tw: number };

export type ChallengeDesign = {
  wavelength_nm: number;
  fuel_radius_um: number;
  fuel_material: string;
  fuel_cells: number;
  fuel_zoning_ratio: number;
  ablator_layers: AblatorLayer[];
  pulse: PulsePoint[];
  numerics: {
    dt_min_ps: number;
    dt_initial_ps: number;
    dt_max_ps: number;
    max_steps: number;
    subcycles: number;
    output_interval_ns: number;
    output_every_steps: number;
    ascii_interval_ns: number;
    ascii_every_steps: number;
  };
};

export type DesignConfiguration = {
  default_design: ChallengeDesign;
  wavelengths: { wavelength_nm: number; energy_mj: number }[];
  materials: {
    id: string;
    label: string;
    density_g_cm3: number;
    fuel: boolean;
    files: string[];
    available: boolean;
  }[];
  numerical_limits: Record<keyof ChallengeDesign["numerics"], [number, number]>;
  fixed_constraints: string[];
  preset_note: string;
  implementation_limits: string;
};

export const numericalFields: {
  key: keyof ChallengeDesign["numerics"];
  label: string;
  integer?: boolean;
}[] = [
  { key: "dt_min_ps", label: "Minimum timestep (ps)" },
  { key: "dt_initial_ps", label: "Initial timestep (ps)" },
  { key: "dt_max_ps", label: "Maximum timestep (ps)" },
  { key: "max_steps", label: "Maximum step count", integer: true },
  { key: "subcycles", label: "Subcycles", integer: true },
  { key: "output_interval_ns", label: "Result output interval (ns)" },
  {
    key: "output_every_steps",
    label: "Write results every N steps",
    integer: true,
  },
  { key: "ascii_interval_ns", label: "Log output interval (ns)" },
  {
    key: "ascii_every_steps",
    label: "Write logs every N steps",
    integer: true,
  },
];

export function pulseEnergy(pulse: PulsePoint[]): number {
  return pulse.slice(1).reduce((energy, point, index) => {
    const previous = pulse[index]!;
    return (
      energy +
      ((point.time_ns - previous.time_ns) *
        (point.power_tw + previous.power_tw)) /
        2000
    );
  }, 0);
}

export function pulseError(pulse: PulsePoint[], energyMj: number): string {
  if (pulse.length < 2 || pulse.length > 100)
    return "2 to 100 pulse points are required.";
  if (
    pulse.some(
      (point) =>
        !Number.isFinite(point.time_ns) || !Number.isFinite(point.power_tw),
    )
  ) {
    return "Enter all pulse times and powers.";
  }
  if (
    pulse.some(
      (point) =>
        point.time_ns < 0 ||
        point.time_ns > 15 ||
        point.power_tw < 0 ||
        point.power_tw > 330,
    )
  ) {
    return "Pulse time: 0–15 ns; power: 0–330 TW.";
  }
  if (pulse[0]!.power_tw !== 0 || pulse.at(-1)!.power_tw !== 0) {
    return "The pulse must start and end at zero power.";
  }
  if (
    pulse
      .slice(1)
      .some(
        (point, index) => point.time_ns - pulse[index]!.time_ns < 0.1 - 1e-12,
      )
  ) {
    return "Pulse points must be in ascending order and at least 0.1 ns apart.";
  }
  if (
    Math.abs(pulseEnergy(pulse) - energyMj) > Math.max(1e-9, energyMj * 1e-6)
  ) {
    return `Pulse energy must be ${energyMj.toLocaleString("en-US")} MJ (relative input tolerance: 10⁻⁶).`;
  }
  return "";
}

export function insertPulsePoint(pulse: PulsePoint[]): PulsePoint[] {
  if (pulse.length >= 100) return pulse;
  let insertionIndex = -1;
  let largestGap = 0.2 - 1e-12;
  for (let index = 1; index < pulse.length; index++) {
    const gap = pulse[index]!.time_ns - pulse[index - 1]!.time_ns;
    if (gap >= largestGap) {
      largestGap = gap;
      insertionIndex = index;
    }
  }
  if (insertionIndex < 0) return pulse;
  const left = pulse[insertionIndex - 1]!;
  const right = pulse[insertionIndex]!;
  return [
    ...pulse.slice(0, insertionIndex),
    {
      time_ns: (left.time_ns + right.time_ns) / 2,
      power_tw: (left.power_tw + right.power_tw) / 2,
    },
    ...pulse.slice(insertionIndex),
  ];
}
