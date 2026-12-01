import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  defaultSamplingRange,
  samplingParameters,
  SOBOL_SAMPLE_COUNTS,
  sobolPreset,
  type SamplingParameter,
  type SamplingRanges,
} from "@/lib/sobol-sampling";
import type { ChallengeDesign, DesignConfiguration } from "@/lib/challenge-design";

function currentValue(parameter: SamplingParameter): string {
  if (parameter.kind === "choices") {
    return (
      parameter.options.find((option) => option.value === parameter.value)?.label ??
      String(parameter.value)
    );
  }
  return typeof parameter.value === "number"
    ? parameter.value.toLocaleString("en-US", { maximumSignificantDigits: 8 })
    : parameter.value;
}

export function SobolSamplingControls({
  design,
  configuration,
  enabled,
  ranges,
  count,
  pending,
  onEnabledChange,
  onRangesChange,
  onCountChange,
}: {
  design: ChallengeDesign;
  configuration: DesignConfiguration;
  enabled: boolean;
  ranges: SamplingRanges;
  count: number;
  pending: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onRangesChange: (ranges: SamplingRanges) => void;
  onCountChange: (count: number) => void;
}) {
  const parameters = samplingParameters(design, configuration);
  const groups = [...new Set(parameters.map((parameter) => parameter.group))];
  const dynamicCount = Object.keys(ranges).length;

  return (
    <section aria-labelledby="sampling-title" className="space-y-4 rounded-lg border p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id="sampling-title" className="text-sm font-semibold">
          Run planning
        </h3>
        <p className="text-xs text-muted-foreground">
          Fix physical design parameters individually or vary them together using Sobol sampling.
          Numerical settings remain unchanged.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={!enabled ? "secondary" : "outline"}
          aria-pressed={!enabled}
          disabled={pending}
          onClick={() => onEnabledChange(false)}
        >
          Single run
        </Button>
        <Button
          type="button"
          size="sm"
          variant={enabled ? "secondary" : "outline"}
          aria-pressed={enabled}
          disabled={pending}
          onClick={() => {
            if (!enabled && !dynamicCount) {
              onRangesChange(sobolPreset(design, configuration));
              onCountChange(16);
            }
            onEnabledChange(true);
          }}
        >
          Sobol sampling
        </Button>
      </div>
      {enabled && (
        <>
          <p role="status" className="text-sm">
            {dynamicCount} variable · {parameters.length - dynamicCount} fixed
          </p>
          <p className="text-xs text-muted-foreground">
            Fixed = exact form value while the entry remains in the design. Variable = Sobol values
            within the range or from the selected options. Numeric ranges start at ±20% within the
            constraints; integer values are sampled discretely. Cell counts, zoning, timesteps,
            maximum step count, subcycles, and output settings retain their form values. You can
            still edit them manually in the form, but they are not part of the physical
            optimization.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => onRangesChange({})}
            >
              Fix all
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                onRangesChange(
                  Object.fromEntries(
                    parameters
                      .filter((parameter) => !parameter.disabledReason)
                      .map((parameter) => [parameter.id, defaultSamplingRange(parameter)]),
                  ),
                )
              }
            >
              Vary all free physical parameters
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                onRangesChange(sobolPreset(design, configuration));
                onCountChange(16);
              }}
            >
              Geometry preset · 16 runs
            </Button>
          </div>
          <div className="space-y-3">
            {groups.map((group, groupIndex) => {
              const groupParameters = parameters.filter((parameter) => parameter.group === group);
              const groupDynamicCount = groupParameters.filter(
                (parameter) => ranges[parameter.id],
              ).length;
              return (
                <details key={group} open={groupIndex === 0} className="rounded-md border">
                  <summary className="cursor-pointer p-3 text-sm font-medium">
                    {group} · {groupDynamicCount}/{groupParameters.length} variable
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    {groupParameters.map((parameter) => {
                      const range = ranges[parameter.id];
                      return (
                        <div key={parameter.id} className="space-y-3 rounded-md border p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <p className="text-sm font-medium">{parameter.label}</p>
                              <p className="text-xs text-muted-foreground">
                                Current value: {currentValue(parameter)}
                              </p>
                              {parameter.disabledReason && (
                                <p className="text-xs text-muted-foreground">
                                  {parameter.disabledReason}
                                </p>
                              )}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant={range ? "secondary" : "outline"}
                              aria-pressed={!!range}
                              aria-label={`${parameter.label}: ${range ? "variable, switch to fixed" : "fixed, switch to variable"}`}
                              disabled={pending || (!range && !!parameter.disabledReason)}
                              onClick={() => {
                                const nextRanges = { ...ranges };
                                if (range) delete nextRanges[parameter.id];
                                else nextRanges[parameter.id] = defaultSamplingRange(parameter);
                                onRangesChange(nextRanges);
                              }}
                            >
                              {range ? "Variable" : "Fixed"}
                            </Button>
                          </div>
                          {range?.kind === "number" && parameter.kind === "number" && (
                            <div className="grid grid-cols-2 gap-3">
                              {(["min", "max"] as const).map((bound) => (
                                <div key={bound} className="space-y-2">
                                  <Label htmlFor={`sampling-${parameter.id}-${bound}`}>
                                    {bound === "min" ? "Minimum" : "Maximum"}
                                  </Label>
                                  <Input
                                    id={`sampling-${parameter.id}-${bound}`}
                                    aria-label={`${parameter.label}: ${bound === "min" ? "Minimum" : "Maximum"}`}
                                    type="number"
                                    required
                                    disabled={pending || !!parameter.disabledReason}
                                    step={parameter.integer ? 1 : "any"}
                                    min={parameter.min}
                                    max={parameter.max}
                                    value={Number.isFinite(range[bound]) ? range[bound] : ""}
                                    onChange={(event) =>
                                      onRangesChange({
                                        ...ranges,
                                        [parameter.id]: {
                                          ...range,
                                          [bound]: event.target.valueAsNumber,
                                        },
                                      })
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          )}
                          {range?.kind === "choices" && parameter.kind === "choices" && (
                            <div
                              role="group"
                              aria-label={`${parameter.label}: variable selection`}
                              className="space-y-2"
                            >
                              <p className="text-xs text-muted-foreground">
                                Select at least two options.
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {parameter.options.map((option) => {
                                  const selected = range.values.includes(option.value);
                                  return (
                                    <Button
                                      key={option.value}
                                      type="button"
                                      size="sm"
                                      variant={selected ? "secondary" : "outline"}
                                      aria-pressed={selected}
                                      disabled={pending}
                                      onClick={() =>
                                        onRangesChange({
                                          ...ranges,
                                          [parameter.id]: {
                                            kind: "choices",
                                            values: parameter.options
                                              .filter((candidate) =>
                                                candidate.value === option.value
                                                  ? !selected
                                                  : range.values.includes(candidate.value),
                                              )
                                              .map((candidate) => candidate.value),
                                          },
                                        })
                                      }
                                    >
                                      {option.label}
                                    </Button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                          {range?.kind === "order" && (
                            <p className="text-xs text-muted-foreground">
                              Sobol selects permutations of the layers in the form; all values
                              remain attached to their layer.
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </details>
              );
            })}
          </div>
          <div className="space-y-2">
            <Label htmlFor="sobol-count">Number of runs</Label>
            <Select
              value={String(count)}
              onValueChange={(value) => onCountChange(Number(value))}
              disabled={pending}
            >
              <SelectTrigger id="sobol-count" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SOBOL_SAMPLE_COUNTS.map((sampleCount) => (
                  <SelectItem key={sampleCount} value={String(sampleCount)}>
                    {sampleCount} runs
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            The form defines the maximum numbers of layers and pulse points. After reordering, the
            first N layers remain active. When using fewer pulse points, existing points are
            selected uniformly by index; the endpoints are preserved. Create larger structures in
            the form first. Values of omitted entries are not used.
          </p>
          <p className="text-xs text-muted-foreground">
            Pulse duration = end time − start time. Pulse times and powers are not adjusted
            automatically: energy must match the wavelength budget, point spacing must be at least
            0.1 ns, and power must not exceed 330 TW. Zero power at the start and end and all fixed
            challenge requirements remain mandatory. Incompatible samples prevent further starts;
            already started runs are preserved.
          </p>
          <p className="text-xs text-muted-foreground">
            Adaptive run sequence: before each run, numeric ranges for physical parameters are
            shifted at constant width around the best compatible result so far (provisional ρ̄R),
            bounded by input constraints. Compatible runs are completed runs with the same
            wavelength, material sequence, and fixed values; failed verifications are excluded.
            Without matching results, the form ranges are used. Choice and ordering options are
            preserved. Fixed values remain those from the form. Each run starts only after the
            previous one completes; keep the browser window open. Sobol points are reproducible, but
            the adaptive sequence depends on the available results. This is not a sensitivity
            analysis; a few runs only sparsely cover large parameter spaces. Discrete choices and
            omitted entries can produce identical designs. Reselect parameters after changing the
            number or order of layers or the number of pulse points in the form.
          </p>
        </>
      )}
    </section>
  );
}
