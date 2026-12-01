import {
  numericalFields,
  pulseError,
  type ChallengeDesign,
  type DesignConfiguration,
} from "./challenge-design";
import { SOBOL_DIRECTIONS } from "./sobol-directions";

type SamplingValue = number | string;
export type SamplingRange =
  | { kind: "number"; min: number; max: number }
  | { kind: "choices"; values: SamplingValue[] }
  | { kind: "order" };
export type SamplingRanges = Record<string, SamplingRange>;
export type SobolSamplingPlan = {
  ranges: SamplingRanges;
  count: number;
  configuration: DesignConfiguration;
};

type ParameterDetails = {
  id: string;
  label: string;
  group: string;
  disabledReason?: string;
};
export type SamplingParameter = ParameterDetails &
  (
    | {
        kind: "number";
        value: number;
        min: number;
        max: number;
        integer?: boolean;
        structural?: boolean;
        apply: (design: ChallengeDesign, value: number) => void;
      }
    | {
        kind: "choices";
        value: SamplingValue;
        options: { value: SamplingValue; label: string }[];
        apply: (design: ChallengeDesign, value: SamplingValue) => void;
      }
    | {
        kind: "order";
        value: string;
        apply: (design: ChallengeDesign, value: number) => void;
      }
  );

export const SOBOL_SAMPLE_COUNTS = [4, 8, 16, 32] as const;

function numberParameter(
  id: string,
  label: string,
  group: string,
  value: number,
  [min, max]: [number, number],
  apply: (design: ChallengeDesign, value: number) => void,
  integer = false,
): Extract<SamplingParameter, { kind: "number" }> {
  return {
    id,
    label,
    group,
    kind: "number",
    value,
    min,
    max,
    apply,
    integer,
    disabledReason:
      min === max ? "Keine freie Auswahl innerhalb der Vorgaben." : undefined,
  };
}

function reorderLayers(design: ChallengeDesign, fraction: number) {
  const remaining = [...design.ablator_layers];
  design.ablator_layers = [];
  // Factoradic unranking maps one Sobol coordinate to a permutation.
  while (remaining.length) {
    const scaled = fraction * remaining.length;
    const index = Math.min(remaining.length - 1, Math.floor(scaled));
    fraction = scaled - index;
    design.ablator_layers.push(remaining.splice(index, 1)[0]!);
  }
}

export function samplingParameters(
  design: ChallengeDesign,
  configuration: DesignConfiguration,
): SamplingParameter[] {
  const materialOptions = (fuel: boolean) =>
    configuration.materials
      .filter((material) => material.fuel === fuel && material.available)
      .map((material) => ({ value: material.id, label: material.label }));
  const parameters: SamplingParameter[] = [
    {
      id: "wavelength_nm",
      label: "Wellenlängenkategorie",
      group: "Grundlagen",
      kind: "choices",
      value: design.wavelength_nm,
      options: configuration.wavelengths.map((category) => ({
        value: category.wavelength_nm,
        label: `${category.wavelength_nm} nm · ${category.energy_mj.toLocaleString("de-DE")} MJ`,
      })),
      apply: (sampled, value) => {
        sampled.wavelength_nm = Number(value);
      },
    },
    numberParameter(
      "fuel_radius_um",
      "DT-Radius (µm)",
      "Grundlagen",
      design.fuel_radius_um,
      [1e-6, 1e8],
      (sampled, value) => {
        sampled.fuel_radius_um = value;
      },
    ),
    {
      id: "fuel_material",
      label: "DT-Tabellensatz",
      group: "Grundlagen",
      kind: "choices",
      value: design.fuel_material,
      options: materialOptions(true),
      apply: (sampled, value) => {
        sampled.fuel_material = String(value);
      },
    },
    numberParameter(
      "fuel_cells",
      "DT-Zellen",
      "Grundlagen",
      design.fuel_cells,
      [1, 1_000_000],
      (sampled, value) => {
        sampled.fuel_cells = value;
      },
      true,
    ),
    numberParameter(
      "fuel_zoning_ratio",
      "DT-Zonierungsfaktor",
      "Grundlagen",
      design.fuel_zoning_ratio,
      [1e-6, 1e6],
      (sampled, value) => {
        sampled.fuel_zoning_ratio = value;
      },
    ),
    {
      ...numberParameter(
        "layer_count",
        "Anzahl aktiver Ablatorschichten",
        "Schichtaufbau",
        design.ablator_layers.length,
        [0, design.ablator_layers.length],
        (sampled, value) => {
          sampled.ablator_layers = sampled.ablator_layers.slice(0, value);
        },
        true,
      ),
      structural: true,
    },
    {
      id: "layer_order",
      label: "Schichtreihenfolge",
      group: "Schichtaufbau",
      kind: "order",
      value: "Formularreihenfolge (innen → außen)",
      disabledReason:
        design.ablator_layers.length < 2
          ? "Mindestens zwei Schichten im Formular anlegen."
          : undefined,
      apply: reorderLayers,
    },
  ];

  design.ablator_layers.forEach((layer, index) => {
    const prefix = `Schicht ${index + 1}`;
    parameters.push(
      {
        id: `ablator_material_${index}`,
        label: `${prefix}: Material`,
        group: "Ablatorschichten",
        kind: "choices",
        value: layer.material,
        options: materialOptions(false),
        apply: (sampled, value) => {
          sampled.ablator_layers[index]!.material = String(value);
        },
      },
      numberParameter(
        `ablator_thickness_${index}`,
        `${prefix}: Dicke (µm)`,
        "Ablatorschichten",
        layer.thickness_um,
        [1e-6, 1e8],
        (sampled, value) => {
          sampled.ablator_layers[index]!.thickness_um = value;
        },
      ),
      numberParameter(
        `ablator_cells_${index}`,
        `${prefix}: Zellen`,
        "Ablatorschichten",
        layer.cells,
        [1, 1_000_000],
        (sampled, value) => {
          sampled.ablator_layers[index]!.cells = value;
        },
        true,
      ),
      numberParameter(
        `ablator_zoning_${index}`,
        `${prefix}: Zonierungsfaktor`,
        "Ablatorschichten",
        layer.zoning_ratio,
        [1e-6, 1e6],
        (sampled, value) => {
          sampled.ablator_layers[index]!.zoning_ratio = value;
        },
      ),
    );
  });

  parameters.push({
    ...numberParameter(
      "pulse_count",
      "Anzahl aktiver Pulspunkte",
      "Laserpuls",
      design.pulse.length,
      [2, design.pulse.length],
      (sampled, count) => {
        const points = sampled.pulse;
        // Keep existing points, including both endpoints; never interpolate fixed values.
        sampled.pulse = Array.from(
          { length: count },
          (_, index) =>
            points[Math.round((index * (points.length - 1)) / (count - 1))]!,
        );
      },
      true,
    ),
    structural: true,
  });
  design.pulse.forEach((point, index) => {
    const endpoint = index === 0 || index === design.pulse.length - 1;
    parameters.push(
      numberParameter(
        `pulse_time_${index}`,
        `Pulspunkt ${index + 1}: Zeit (ns)`,
        "Laserpuls",
        point.time_ns,
        [0, 15],
        (sampled, value) => {
          sampled.pulse[index]!.time_ns = value;
        },
      ),
      {
        ...numberParameter(
          `pulse_power_${index}`,
          `Pulspunkt ${index + 1}: Leistung (TW)`,
          "Laserpuls",
          point.power_tw,
          [0, endpoint ? 0 : 330],
          (sampled, value) => {
            sampled.pulse[index]!.power_tw = value;
          },
        ),
        disabledReason: endpoint
          ? "Challenge-Vorgabe: Nullleistung am Pulsanfang und -ende."
          : undefined,
      },
    );
  });

  numericalFields.forEach(({ key, label, integer }) => {
    parameters.push(
      numberParameter(
        `numerics_${key}`,
        label,
        "Simulationsparameter",
        design.numerics[key],
        configuration.numerical_limits[key],
        (sampled, value) => {
          sampled.numerics[key] = value;
        },
        integer,
      ),
    );
  });
  return parameters.map((parameter) => {
    if (
      parameter.id === "fuel_cells" ||
      parameter.id === "fuel_zoning_ratio" ||
      parameter.id.startsWith("ablator_cells_") ||
      parameter.id.startsWith("ablator_zoning_") ||
      parameter.id.startsWith("numerics_")
    ) {
      return {
        ...parameter,
        disabledReason:
          "Numerische Einstellung: bei Sobol fixiert; im Formular manuell änderbar.",
      };
    }
    return parameter.kind === "choices" && parameter.options.length < 2
      ? {
          ...parameter,
          disabledReason: "Weniger als zwei verfügbare Optionen.",
        }
      : parameter;
  });
}

export function defaultSamplingRange(
  parameter: SamplingParameter,
): SamplingRange {
  if (parameter.kind === "order") return { kind: "order" };
  if (parameter.kind === "choices") {
    return {
      kind: "choices",
      values: parameter.options.map((option) => option.value),
    };
  }
  const width =
    Math.abs(parameter.value) * 0.2 ||
    Math.min(1, parameter.max - parameter.min);
  let min = Math.max(parameter.min, parameter.value - width);
  let max = Math.min(parameter.max, parameter.value + width);
  if (parameter.integer) {
    min = Math.max(parameter.min, Math.floor(min));
    max = Math.min(parameter.max, Math.ceil(max));
  }
  return { kind: "number", min, max };
}

export function sobolPreset(
  design: ChallengeDesign,
  configuration: DesignConfiguration,
): SamplingRanges {
  const parameters = samplingParameters(design, configuration);
  // A pulse-independent preset remains valid without modifying fixed laser powers.
  return Object.fromEntries(
    ["fuel_radius_um", "ablator_thickness_0"]
      .map((id) => parameters.find((parameter) => parameter.id === id))
      .filter(
        (parameter): parameter is SamplingParameter =>
          !!parameter && !parameter.disabledReason,
      )
      .map((parameter) => [parameter.id, defaultSamplingRange(parameter)]),
  );
}

export function sobolPoints(dimensions: number, count: number): number[][] {
  if (
    !Number.isInteger(dimensions) ||
    dimensions < 1 ||
    dimensions > SOBOL_DIRECTIONS.length
  ) {
    throw new Error(
      `1 bis ${SOBOL_DIRECTIONS.length} dynamische Parameter auswählen oder Einzellauf wählen.`,
    );
  }
  if (!SOBOL_SAMPLE_COUNTS.some((allowed) => allowed === count)) {
    throw new Error("Sobol-Stichprobe: 4, 8, 16 oder 32 Läufe wählen.");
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
        state[dimension] =
          state[dimension]! ^ SOBOL_DIRECTIONS[dimension]![bit]!;
      }
    }
    return state.map((value) => value / 32);
  });
}

function validateRange(parameter: SamplingParameter, range: SamplingRange) {
  if (parameter.disabledReason)
    throw new Error(`${parameter.label}: ${parameter.disabledReason}`);
  if (parameter.kind === "number" && range.kind === "number") {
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
    if (
      parameter.integer &&
      (!Number.isInteger(range.min) || !Number.isInteger(range.max))
    ) {
      throw new Error(`${parameter.label}: ganzzahlige Grenzen eingeben.`);
    }
  } else if (parameter.kind === "choices" && range.kind === "choices") {
    if (
      new Set(range.values).size < 2 ||
      new Set(range.values).size !== range.values.length ||
      range.values.some(
        (value) => !parameter.options.some((option) => option.value === value),
      )
    ) {
      throw new Error(
        `${parameter.label}: mindestens zwei verschiedene verfügbare Optionen wählen.`,
      );
    }
  } else if (parameter.kind !== "order" || range.kind !== "order") {
    throw new Error(`${parameter.label}: Parameterauswahl erneuern.`);
  }
}

export function validateSample(
  design: ChallengeDesign,
  configuration: DesignConfiguration,
) {
  if (design.ablator_layers.length > 99)
    throw new Error("Höchstens 99 Ablatorschichten möglich.");
  for (const parameter of samplingParameters(design, configuration)) {
    if (
      parameter.kind === "number" &&
      (!Number.isFinite(parameter.value) ||
        parameter.value < parameter.min ||
        parameter.value > parameter.max ||
        (parameter.integer && !Number.isInteger(parameter.value)))
    ) {
      throw new Error(
        `${parameter.label}: Wert außerhalb der erlaubten Grenzen.`,
      );
    }
    if (
      parameter.kind === "choices" &&
      !parameter.options.some((option) => option.value === parameter.value)
    ) {
      throw new Error(
        `${parameter.label}: ungültige Auswahl oder Materialtabellen fehlen.`,
      );
    }
  }
  if (
    design.fuel_cells +
      design.ablator_layers.reduce((total, layer) => total + layer.cells, 0) >
    1_000_000
  ) {
    throw new Error(
      "Lokales Ressourcenlimit: höchstens 1.000.000 Zellen insgesamt.",
    );
  }
  if (!(
    design.numerics.dt_min_ps <= design.numerics.dt_initial_ps &&
    design.numerics.dt_initial_ps <= design.numerics.dt_max_ps
  )) {
    throw new Error("Zeitschritte müssen Minimum ≤ Anfang ≤ Maximum erfüllen.");
  }
  const energyMj = configuration.wavelengths.find(
    (category) => category.wavelength_nm === design.wavelength_nm,
  )!.energy_mj;
  const error = pulseError(design.pulse, energyMj);
  if (error) throw new Error(error);
}

export function recenterSamplingRanges(
  bestDesign: ChallengeDesign,
  ranges: SamplingRanges,
  configuration: DesignConfiguration,
  referenceDesign: ChallengeDesign,
): SamplingRanges {
  const bestParameters = samplingParameters(bestDesign, configuration);
  const referenceParameters = samplingParameters(
    referenceDesign,
    configuration,
  );
  return Object.fromEntries(
    Object.entries(ranges).map(([id, range]) => {
      if (range.kind !== "number") return [id, range];
      // Subset selection changes point identities; do not recenter by mismatched indices.
      if (
        id.startsWith("pulse_") &&
        id !== "pulse_count" &&
        bestDesign.pulse.length !== referenceDesign.pulse.length
      ) {
        return [id, range];
      }
      if (
        id.startsWith("ablator_") &&
        bestDesign.ablator_layers.length !==
          referenceDesign.ablator_layers.length
      ) {
        return [id, range];
      }
      const best = bestParameters.find((parameter) => parameter.id === id);
      const reference = referenceParameters.find(
        (parameter) => parameter.id === id,
      );
      if (
        best?.kind !== "number" ||
        reference?.kind !== "number" ||
        !Number.isFinite(best.value)
      )
        return [id, range];
      const width = Math.min(
        range.max - range.min,
        reference.max - reference.min,
      );
      let min = Math.max(
        reference.min,
        Math.min(best.value - width / 2, reference.max - width),
      );
      if (reference.integer) min = Math.floor(min);
      const max = Math.min(reference.max, min + width);
      return [id, min < max ? { kind: "number", min, max } : range];
    }),
  );
}

export function sampleDesigns(
  design: ChallengeDesign,
  ranges: SamplingRanges,
  count: number,
  configuration: DesignConfiguration,
  sampleIndex?: number,
): ChallengeDesign[] {
  const parameters = samplingParameters(design, configuration);
  const selected = Object.entries(ranges).map(([id, range]) => {
    const parameter = parameters.find((candidate) => candidate.id === id);
    if (!parameter)
      throw new Error("Parameterauswahl nach Strukturänderungen erneuern.");
    validateRange(parameter, range);
    return { parameter, range };
  });
  const points = sobolPoints(selected.length, count);
  if (
    sampleIndex !== undefined &&
    (!Number.isInteger(sampleIndex) || sampleIndex < 0 || sampleIndex >= count)
  ) {
    throw new Error("Ungültiger Sobol-Stichprobenindex.");
  }
  const indexedPoints = points.map((point, index) => ({ point, index }));
  return (
    sampleIndex === undefined ? indexedPoints : [indexedPoints[sampleIndex]!]
  ).map(({ point, index }) => {
    const sampled = structuredClone(design);
    const applyParameter = (
      { parameter, range }: (typeof selected)[number],
      dimension: number,
    ) => {
      // Adaptive points use cell centers instead of repeating the incumbent at 0.5.
      const coordinate =
        point[dimension]! + (sampleIndex === undefined ? 0 : 0.5 / count);
      if (parameter.kind === "number" && range.kind === "number") {
        const value = parameter.integer
          ? Math.min(
              range.max,
              range.min + Math.floor(coordinate * (range.max - range.min + 1)),
            )
          : range.min + coordinate * (range.max - range.min);
        parameter.apply(sampled, value);
      } else if (parameter.kind === "choices" && range.kind === "choices") {
        parameter.apply(
          sampled,
          range.values[Math.floor(coordinate * range.values.length)]!,
        );
      } else if (parameter.kind === "order") {
        parameter.apply(sampled, coordinate);
      }
    };
    // Keep template indices stable: values first, then order, then subset selection.
    selected.forEach((selection, dimension) => {
      if (
        selection.parameter.kind !== "order" &&
        !(
          selection.parameter.kind === "number" &&
          selection.parameter.structural
        )
      ) {
        applyParameter(selection, dimension);
      }
    });
    selected.forEach((selection, dimension) => {
      if (selection.parameter.kind === "order")
        applyParameter(selection, dimension);
    });
    selected.forEach((selection, dimension) => {
      if (
        selection.parameter.kind === "number" &&
        selection.parameter.structural
      )
        applyParameter(selection, dimension);
    });
    try {
      validateSample(sampled, configuration);
    } catch (error) {
      throw new Error(
        `Stichprobe ${index + 1}: ${error instanceof Error ? error.message : "Ungültiges Design."}`,
      );
    }
    return sampled;
  });
}
