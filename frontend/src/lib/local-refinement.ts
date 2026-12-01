import {
  pulseEnergy,
  type ChallengeDesign,
  type DesignConfiguration,
} from "./challenge-design";
import {
  samplingParameters,
  validateSample,
  type SamplingParameter,
} from "./sobol-sampling";

export type RefinementMethod = "coordinate" | "grid";
type NumericParameter = Extract<SamplingParameter, { kind: "number" }>;
type ParameterValue = readonly [NumericParameter, number];

export const DEFAULT_REFINEMENT_PARAMETERS = [
  "fuel_radius_um",
  "ablator_thickness_0",
  "pulse_duration_ns",
] as const;

const TICKS_PER_NS = 1e12;
const MIN_GAP_TICKS = TICKS_PER_NS / 10;

function resizePulse(design: ChallengeDesign, duration: number) {
  const first = design.pulse[0]!.time_ns;
  const last = design.pulse.at(-1)!.time_ns;
  const gaps = design.pulse.length - 1;
  if (duration === last - first) return;

  // Keep a fixed start and exact decimal 0.1 ns gaps in the serialized input.
  let start = Math.ceil(first * TICKS_PER_NS);
  if (start / TICKS_PER_NS < first) start++;
  const earliestEnd = start + gaps * MIN_GAP_TICKS;
  const end = Math.min(
    15 * TICKS_PER_NS,
    Math.max(earliestEnd, Math.round((first + duration) * TICKS_PER_NS)),
  );
  if (end < earliestEnd)
    throw new Error(
      "The pulse window is too short for the minimum point spacing.",
    );

  const oldSlack = last - first - gaps / 10;
  const newSlack = end - earliestEnd;
  const energy = pulseEnergy(design.pulse);
  let precedingSlack = 0;
  const pulse = design.pulse.map((point, index) => {
    if (index === 0) return point;
    if (index === gaps) return { ...point, time_ns: end / TICKS_PER_NS };
    const fraction =
      oldSlack > 1e-12
        ? (point.time_ns - first - index / 10) / oldSlack
        : index / gaps;
    precedingSlack = Math.min(
      newSlack,
      Math.max(precedingSlack, Math.round(fraction * newSlack)),
    );
    return {
      ...point,
      time_ns: (start + index * MIN_GAP_TICKS + precedingSlack) / TICKS_PER_NS,
    };
  });
  if (
    pulse.every(
      (point, index) => point.time_ns === design.pulse[index]!.time_ns,
    )
  )
    return;
  const resizedEnergy = pulseEnergy(pulse);
  if (!(resizedEnergy > 0))
    throw new Error(
      "The selected pulse duration does not produce positive energy.",
    );
  design.pulse = pulse.map((point) => ({
    ...point,
    power_tw: (point.power_tw * energy) / resizedEnergy,
  }));
}

export function refinementParameters(
  design: ChallengeDesign,
  configuration: DesignConfiguration,
): NumericParameter[] {
  const parameters = samplingParameters(design, configuration).filter(
    (parameter): parameter is NumericParameter =>
      parameter.kind === "number" &&
      !parameter.structural &&
      !parameter.disabledReason &&
      !parameter.id.startsWith("pulse_"),
  );
  const first = design.pulse[0]!.time_ns;
  const min = (design.pulse.length - 1) / 10;
  const max = 15 - first;
  if (min < max) {
    parameters.push({
      kind: "number",
      id: "pulse_duration_ns",
      label: "Pulse duration (ns)",
      group: "Laser pulse",
      value: design.pulse.at(-1)!.time_ns - first,
      min,
      max,
      apply: resizePulse,
    });
  }
  return parameters;
}

export function refinementDesignKey(design: ChallengeDesign): string {
  // Keys can be ordered differently in designs saved by REST and MCP clients.
  return JSON.stringify(design, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
        )
      : value,
  );
}

export function planRefinement(
  seed: ChallengeDesign,
  parameters: NumericParameter[],
  method: RefinementMethod,
  stepPercent: number,
  configuration: DesignConfiguration,
  existing: ReadonlySet<string>,
): {
  designs: ChallengeDesign[];
  invalid: number;
  invalidReason: string;
  repeated: number;
} {
  if (parameters.length < 1 || parameters.length > 3) {
    throw new Error("Select one to three parameters for refinement.");
  }
  if (!(stepPercent > 0 && stepPercent <= 100)) {
    throw new Error("Enter a step size greater than 0 and no more than 100%.");
  }
  const levels = parameters.map((parameter) => {
    const { value, min, max } = parameter;
    const relativeStep = Math.abs(value) * (stepPercent / 100);
    const step = parameter.integer
      ? Math.max(1, Math.round(relativeStep))
      : relativeStep;
    return [
      ...new Set([
        value,
        Math.max(min, value - step),
        Math.min(max, value + step),
      ]),
    ].map((level): ParameterValue => [parameter, level]);
  });
  const points =
    method === "coordinate"
      ? levels.flatMap((levelsOnAxis) =>
          levelsOnAxis.slice(1).map((level) => [level]),
        )
      : levels
          .reduce<ParameterValue[][]>(
            (prefixes, levelsOnAxis) =>
              prefixes.flatMap((prefix) =>
                levelsOnAxis.map((level) => [...prefix, level]),
              ),
            [[]],
          )
          .slice(1); // The first point is the saved center.

  const designs: ChallengeDesign[] = [];
  const seen = new Set([refinementDesignKey(seed)]);
  let invalid = 0;
  let invalidReason = "";
  let repeated = 0;
  for (const point of points) {
    const candidate = structuredClone(seed);
    try {
      for (const [parameter, value] of point) parameter.apply(candidate, value);
      validateSample(candidate, configuration);
    } catch (error) {
      invalid++;
      invalidReason ||=
        error instanceof Error ? error.message : "Invalid design.";
      continue;
    }
    const key = refinementDesignKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    if (existing.has(key)) repeated++;
    else designs.push(candidate);
  }
  return { designs, invalid, invalidReason, repeated };
}
