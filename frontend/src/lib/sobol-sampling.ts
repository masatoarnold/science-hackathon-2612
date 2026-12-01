import {
  pulseEnergy,
  pulseError,
  type ChallengeDesign,
} from "./challenge-design";

export type SamplingRange = { min: number; max: number };
export type SamplingRanges = Record<string, SamplingRange>;
export type SamplingParameter = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
} & (
  | { kind: "fuel_radius" }
  | { kind: "ablator_thickness"; layerIndex: number }
  | { kind: "pulse_duration" }
);

export const SOBOL_SAMPLE_COUNTS = [4, 8, 16, 32] as const;

export function samplingParameters(
  design: ChallengeDesign,
): SamplingParameter[] {
  const firstTime = design.pulse[0]!.time_ns;
  return [
    {
      id: "fuel_radius_um",
      kind: "fuel_radius",
      label: "DT-Radius (µm)",
      value: design.fuel_radius_um,
      min: 1e-6,
      max: 1e8,
    },
    ...design.ablator_layers.map((layer, layerIndex): SamplingParameter => ({
      id: `ablator_thickness_${layerIndex}`,
      kind: "ablator_thickness",
      layerIndex,
      label: `Schicht ${layerIndex + 1}: Dicke (µm)`,
      value: layer.thickness_um,
      min: 1e-6,
      max: 1e8,
    })),
    {
      id: "pulse_duration_ns",
      kind: "pulse_duration",
      label: "Pulsdauer (ns)",
      value: design.pulse.at(-1)!.time_ns - firstTime,
      min: Number(((design.pulse.length - 1) * 0.1).toFixed(12)),
      max: 15 - firstTime,
    },
  ];
}

export function defaultSamplingRange(
  parameter: SamplingParameter,
): SamplingRange {
  return {
    min: Math.max(parameter.min, parameter.value * 0.8),
    max: Math.min(parameter.max, parameter.value * 1.2),
  };
}

export function sobolPreset(design: ChallengeDesign): SamplingRanges {
  const parameters = samplingParameters(design);
  const selected = [
    parameters.find((parameter) => parameter.kind === "fuel_radius")!,
    parameters.find((parameter) => parameter.kind === "ablator_thickness"),
    parameters.find((parameter) => parameter.kind === "pulse_duration")!,
  ].filter((parameter): parameter is SamplingParameter => !!parameter);
  return Object.fromEntries(
    selected.map((parameter) => [
      parameter.id,
      defaultSamplingRange(parameter),
    ]),
  );
}

export function sobolPoints(dimensions: number, count: number): number[][] {
  if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > 3) {
    throw new Error("Ein bis drei dynamische Parameter auswählen.");
  }
  if (!SOBOL_SAMPLE_COUNTS.some((allowed) => allowed === count)) {
    throw new Error("Sobol-Stichprobe: 4, 8, 16 oder 32 Läufe wählen.");
  }
  // Direction numbers for the first three Sobol dimensions (x + 1, x² + x + 1).
  // Five bits suffice for the supported base-2 sample counts, including the origin.
  const directions = [[16, 8, 4, 2, 1], [16], [16, 24]];
  for (let bit = 1; bit < 5; bit++) {
    const previous = directions[1]![bit - 1]!;
    directions[1]![bit] = previous ^ (previous >> 1);
    if (bit >= 2) {
      const earlier = directions[2]![bit - 2]!;
      directions[2]![bit] = earlier ^ (earlier >> 2) ^ directions[2]![bit - 1]!;
    }
  }
  const state = Array<number>(dimensions).fill(0);
  return Array.from({ length: count }, (_, index) => {
    if (index > 0) {
      let bit = 0;
      let remainder = index;
      while (remainder % 2 === 0) {
        bit++;
        remainder /= 2;
      }
      for (let dimension = 0; dimension < dimensions; dimension++) {
        state[dimension] = state[dimension]! ^ directions[dimension]![bit]!;
      }
    }
    return state.map((value) => value / 32);
  });
}

function resizePulse(design: ChallengeDesign, duration: number) {
  const firstTime = design.pulse[0]!.time_ns;
  const oldDuration = design.pulse.at(-1)!.time_ns - firstTime;
  if (duration === oldDuration) return;
  const minimumDuration = (design.pulse.length - 1) * 0.1;
  const oldSlack = oldDuration - minimumDuration;
  const newSlack = Math.max(0, duration - minimumDuration);
  const oldEnergy = pulseEnergy(design.pulse);
  // Stretch only the gaps beyond 0.1 ns, retaining the mandatory point spacing.
  const resized = design.pulse.map((point, index) => {
    const slackFraction =
      oldSlack > 1e-12
        ? Math.max(0, point.time_ns - firstTime - index * 0.1) / oldSlack
        : index / (design.pulse.length - 1);
    const time = firstTime + index * 0.1 + slackFraction * newSlack;
    return {
      ...point,
      time_ns: index === 0 ? firstTime : Number(time.toFixed(12)),
    };
  });
  const energy = pulseEnergy(resized);
  if (!Number.isFinite(energy) || energy <= 0) {
    throw new Error("Pulsdauer ergibt keine positive Pulsenergie.");
  }
  design.pulse = resized.map((point) => ({
    ...point,
    power_tw: (point.power_tw * oldEnergy) / energy,
  }));
}

export function sampleDesigns(
  design: ChallengeDesign,
  ranges: SamplingRanges,
  count: number,
  energyMj: number,
): ChallengeDesign[] {
  const parameters = samplingParameters(design);
  const selected = Object.entries(ranges).map(([id, range]) => {
    const parameter = parameters.find((candidate) => candidate.id === id);
    if (!parameter)
      throw new Error("Parameterauswahl nach Schichtänderungen erneuern.");
    if (
      !Number.isFinite(range.min) ||
      !Number.isFinite(range.max) ||
      range.min >= range.max
    ) {
      throw new Error(
        `${parameter.label}: endliche Grenzen mit Minimum < Maximum eingeben.`,
      );
    }
    if (range.min < parameter.min || range.max > parameter.max) {
      throw new Error(
        `${parameter.label}: Bereich muss zwischen ${parameter.min.toLocaleString("de-DE")} und ${parameter.max.toLocaleString("de-DE")} liegen.`,
      );
    }
    return { parameter, range };
  });
  return sobolPoints(selected.length, count).map((point, sampleIndex) => {
    const sampled = structuredClone(design);
    selected.forEach(({ parameter, range }, dimension) => {
      const value = range.min + point[dimension]! * (range.max - range.min);
      switch (parameter.kind) {
        case "fuel_radius":
          sampled.fuel_radius_um = value;
          break;
        case "ablator_thickness":
          sampled.ablator_layers[parameter.layerIndex]!.thickness_um = value;
          break;
        case "pulse_duration":
          resizePulse(sampled, value);
          break;
      }
    });
    const error = pulseError(sampled.pulse, energyMj);
    if (error) throw new Error(`Stichprobe ${sampleIndex + 1}: ${error}`);
    return sampled;
  });
}
