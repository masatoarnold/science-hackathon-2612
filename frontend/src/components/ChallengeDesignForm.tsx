import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { SobolSamplingControls } from "@/components/SobolSamplingControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  insertPulsePoint,
  numericalFields,
  pulseEnergy,
  pulseError,
  type ChallengeDesign,
  type DesignConfiguration,
} from "@/lib/challenge-design";
import { sampleDesigns, type SamplingRanges, type SobolSamplingPlan } from "@/lib/sobol-sampling";

function FormSection({
  title,
  description,
  children,
  initiallyOpen = false,
}: {
  title: string;
  description: string;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  return (
    <details open={initiallyOpen} className="group/section min-w-0 rounded-lg border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-4 rounded-lg p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden sm:p-5">
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-sm text-muted-foreground">{description}</span>
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open/section:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-4 border-t p-4 sm:p-5">{children}</div>
    </details>
  );
}

function RadioField({
  id,
  label,
  value,
  onValueChange,
  options,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { value: string; label: string; disabled?: boolean }[];
  disabled: boolean;
}) {
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend id={`${id}-label`} className="text-sm font-medium">
        {label}
      </legend>
      <RadioGroup
        name={id}
        aria-labelledby={`${id}-label`}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        className="grid gap-3 @sm/design:grid-cols-2"
      >
        {options.map((option) => (
          <div key={option.value} className="flex items-center gap-3">
            <RadioGroupItem
              id={`${id}-${option.value}`}
              value={option.value}
              disabled={disabled || option.disabled}
              className="peer"
            />
            <Label
              htmlFor={`${id}-${option.value}`}
              className="cursor-pointer leading-snug peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
            >
              {option.label}
            </Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

type NumericFieldProps = {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  readOnly?: boolean;
};

function NumericField({
  id,
  label,
  value,
  onChange,
  min = 0,
  max,
  integer,
  readOnly,
}: NumericFieldProps) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        required
        min={min}
        max={max}
        step={integer ? 1 : "any"}
        readOnly={readOnly}
        value={Number.isFinite(value) ? value : ""}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </div>
  );
}

export function ChallengeDesignForm({
  configuration,
  loadError,
  onRetryConfiguration,
  ready,
  pending,
  onSubmit,
  initialDesign,
  onDirtyChange,
  submitLabel = "Start simulation",
}: {
  configuration: DesignConfiguration | null;
  loadError: string;
  onRetryConfiguration: () => void;
  ready: boolean;
  pending: boolean;
  onSubmit: (design: ChallengeDesign, sampling?: SobolSamplingPlan) => Promise<void>;
  initialDesign?: ChallengeDesign;
  onDirtyChange?: (dirty: boolean) => void;
  submitLabel?: string;
}) {
  const [design, setDesign] = useState<ChallengeDesign | null>(null);
  const [samplingEnabled, setSamplingEnabled] = useState(false);
  const [samplingRanges, setSamplingRanges] = useState<SamplingRanges>({});
  const [sampleCount, setSampleCount] = useState(16);

  useEffect(() => {
    setDesign(initialDesign ?? configuration?.default_design ?? null);
    setSamplingEnabled(false);
    setSamplingRanges({});
    setSampleCount(16);
    onDirtyChange?.(false);
  }, [initialDesign, configuration, onDirtyChange]);

  if (!configuration || !design) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-2">
        {loadError ? (
          <>
            <p role="alert" className="text-sm text-destructive">
              {loadError}
            </p>
            <Button type="button" variant="outline" onClick={onRetryConfiguration}>
              Reload configuration
            </Button>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Loading challenge parameters …
          </p>
        )}
      </div>
    );
  }

  const currentDesign = design;
  const currentConfiguration = configuration;
  const energy = pulseEnergy(design.pulse);
  const budget = configuration.wavelengths.find(
    (category) => category.wavelength_nm === design.wavelength_nm,
  )!.energy_mj;
  const pulseValidation = samplingEnabled ? "" : pulseError(design.pulse, budget);
  const selectedMaterials = [
    design.fuel_material,
    ...design.ablator_layers.map((layer) => layer.material),
  ];
  const missingMaterials = samplingEnabled
    ? []
    : configuration.materials.filter(
        (material) => selectedMaterials.includes(material.id) && !material.available,
      );
  const outerRadius =
    design.fuel_radius_um +
    design.ablator_layers.reduce((total, layer) => total + layer.thickness_um, 0);
  const timeStepsValid =
    samplingEnabled ||
    (design.numerics.dt_min_ps <= design.numerics.dt_initial_ps &&
      design.numerics.dt_initial_ps <= design.numerics.dt_max_ps);

  let samplingError = "";
  if (samplingEnabled) {
    try {
      sampleDesigns(design, samplingRanges, sampleCount, configuration);
    } catch (error) {
      samplingError = error instanceof Error ? error.message : "Invalid Sobol configuration.";
    }
  }

  function update<K extends keyof ChallengeDesign>(key: K, value: ChallengeDesign[K]) {
    if (
      Array.isArray(value) &&
      ((key === "ablator_layers" && value.length !== currentDesign.ablator_layers.length) ||
        (key === "pulse" && value.length !== currentDesign.pulse.length))
    ) {
      setSamplingRanges({});
    }
    setDesign((current) => (current ? { ...current, [key]: value } : current));
    onDirtyChange?.(true);
  }

  function moveLayer(index: number, direction: number) {
    const layers = [...currentDesign.ablator_layers];
    const otherIndex = index + direction;
    [layers[index], layers[otherIndex]] = [layers[otherIndex]!, layers[index]!];
    setSamplingRanges({});
    update("ablator_layers", layers);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      pulseValidation ||
      samplingError ||
      missingMaterials.length ||
      !timeStepsValid ||
      !ready ||
      pending
    )
      return;
    void onSubmit(
      currentDesign,
      samplingEnabled
        ? { ranges: samplingRanges, count: sampleCount, configuration: currentConfiguration }
        : undefined,
    );
  }

  return (
    <form
      onSubmit={submit}
      onInvalidCapture={(event) => {
        // Reveal invalid inputs before the browser tries to focus them.
        let section = (event.target as HTMLElement).closest("details");
        while (section) {
          section.open = true;
          section = section.parentElement?.closest("details") ?? null;
        }
      }}
      className="@container/design mx-auto w-full max-w-3xl space-y-4"
    >
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <legend className="sr-only">Challenge parameters</legend>
        <SobolSamplingControls
          design={design}
          configuration={configuration}
          enabled={samplingEnabled}
          ranges={samplingRanges}
          count={sampleCount}
          pending={pending}
          onEnabledChange={(enabled) => {
            setSamplingEnabled(enabled);
            onDirtyChange?.(true);
          }}
          onRangesChange={(ranges) => {
            setSamplingRanges(ranges);
            onDirtyChange?.(true);
          }}
          onCountChange={(count) => {
            setSampleCount(count);
            onDirtyChange?.(true);
          }}
        />
        <FormSection
          title="1. Basics"
          description={`${design.wavelength_nm} nm · ${budget.toLocaleString("en-US")} MJ · DT-Radius ${design.fuel_radius_um.toLocaleString("en-US")} µm`}
          initiallyOpen
        >
          <div className="space-y-2">
            <RadioField
              id="design-wavelength"
              label="Wavelength category and fixed energy"
              value={String(design.wavelength_nm)}
              onValueChange={(value) => update("wavelength_nm", Number(value))}
              disabled={pending}
              options={configuration.wavelengths.map((category) => ({
                value: String(category.wavelength_nm),
                label: `${category.wavelength_nm} nm · ${category.energy_mj.toLocaleString("en-US")} MJ`,
              }))}
            />
            <p className="text-xs text-muted-foreground">
              Critical density: {(1.115e21 / (design.wavelength_nm / 1000) ** 2).toExponential(4)}{" "}
              cm⁻³ (derived).
            </p>
          </div>

          <fieldset className="min-w-0 space-y-3 border-t pt-4">
            <legend className="pr-2 text-sm font-medium">Solid DT sphere</legend>
            <div className="grid grid-cols-1 gap-3 @sm/design:grid-cols-2">
              <NumericField
                id="design-fuel-radius"
                label="DT-Radius (µm)"
                value={design.fuel_radius_um}
                min={1e-6}
                max={1e8}
                onChange={(value) => update("fuel_radius_um", value)}
              />
              <NumericField
                id="design-fuel-cells"
                label="DT cells"
                value={design.fuel_cells}
                integer
                min={1}
                max={1_000_000}
                onChange={(value) => update("fuel_cells", value)}
              />
              <NumericField
                id="design-fuel-zoning"
                label="DT zoning ratio (1 = uniform)"
                value={design.fuel_zoning_ratio}
                min={1e-6}
                max={1e6}
                onChange={(value) => update("fuel_zoning_ratio", value)}
              />
            </div>
            <RadioField
              id="design-fuel-material"
              label="DT table set"
              value={design.fuel_material}
              onValueChange={(value) => update("fuel_material", value)}
              disabled={pending}
              options={configuration.materials
                .filter((material) => material.fuel)
                .map((material) => ({
                  value: material.id,
                  label: `${material.label}${!material.available ? " (missing tables)" : ""}`,
                  disabled: !material.available,
                }))}
            />
          </fieldset>
        </FormSection>

        <FormSection
          title="2. Material layers"
          description={`${design.ablator_layers.length} ablator layers · outer radius ${outerRadius.toLocaleString("en-US", { maximumFractionDigits: 4 })} µm`}
        >
          <p className="text-sm text-muted-foreground">Ablator layers from inside to outside.</p>
          {design.ablator_layers.length === 0 && (
            <p className="text-sm text-muted-foreground">No ablator: pure DT sphere.</p>
          )}
          {design.ablator_layers.map((layer, index) => (
            <div key={index} className="space-y-3 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium">Layer {index + 1}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Move layer ${index + 1} inward`}
                  disabled={index === 0}
                  onClick={() => moveLayer(index, -1)}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Move layer ${index + 1} outward`}
                  disabled={index === design.ablator_layers.length - 1}
                  onClick={() => moveLayer(index, 1)}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove layer ${index + 1}`}
                  onClick={() =>
                    update(
                      "ablator_layers",
                      design.ablator_layers.filter((_, position) => position !== index),
                    )
                  }
                >
                  Remove
                </Button>
              </div>
              <RadioField
                id={`layer-material-${index}`}
                label="Material"
                value={layer.material}
                disabled={pending}
                onValueChange={(value) =>
                  update(
                    "ablator_layers",
                    design.ablator_layers.map((entry, position) =>
                      position === index ? { ...entry, material: value } : entry,
                    ),
                  )
                }
                options={configuration.materials
                  .filter((material) => !material.fuel)
                  .map((material) => ({
                    value: material.id,
                    label: `${material.label}${!material.available ? " (missing tables)" : ""}`,
                    disabled: !material.available,
                  }))}
              />
              <div className="grid grid-cols-1 gap-3 @sm/design:grid-cols-2">
                <NumericField
                  id={`layer-thickness-${index}`}
                  label="Thickness (µm)"
                  min={1e-6}
                  max={1e8}
                  value={layer.thickness_um}
                  onChange={(value) =>
                    update(
                      "ablator_layers",
                      design.ablator_layers.map((entry, position) =>
                        position === index ? { ...entry, thickness_um: value } : entry,
                      ),
                    )
                  }
                />
                <NumericField
                  id={`layer-cells-${index}`}
                  label="Cells"
                  min={1}
                  max={1_000_000}
                  integer
                  value={layer.cells}
                  onChange={(value) =>
                    update(
                      "ablator_layers",
                      design.ablator_layers.map((entry, position) =>
                        position === index ? { ...entry, cells: value } : entry,
                      ),
                    )
                  }
                />
                <NumericField
                  id={`layer-zoning-${index}`}
                  label="Zoning ratio (1 = uniform)"
                  min={1e-6}
                  max={1e6}
                  value={layer.zoning_ratio}
                  onChange={(value) =>
                    update(
                      "ablator_layers",
                      design.ablator_layers.map((entry, position) =>
                        position === index ? { ...entry, zoning_ratio: value } : entry,
                      ),
                    )
                  }
                />
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={design.ablator_layers.length >= 99}
            onClick={() =>
              update("ablator_layers", [
                ...design.ablator_layers,
                { material: "Al", thickness_um: 10, cells: 20, zoning_ratio: 1 },
              ])
            }
          >
            Add layer
          </Button>
          <p className="text-sm text-muted-foreground">
            Outer radius R₀: {outerRadius.toLocaleString("en-US", { maximumFractionDigits: 4 })} µm
            (DT radius + layer thicknesses).
          </p>
        </FormSection>

        <FormSection
          title="3. Laser pulse"
          description={`${design.pulse.length} pulse points · energy ${Number.isFinite(energy) ? energy.toLocaleString("en-US", { maximumFractionDigits: 4 }) : "—"} / ${budget.toLocaleString("en-US")} MJ`}
        >
          <p className="text-sm text-muted-foreground">
            Linear interpolation; consecutive zero-power points create pauses. Multiple pulses are
            supported.
          </p>
          {design.pulse.map((point, index) => (
            <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <NumericField
                id={`pulse-time-${index}`}
                label={`Time ${index + 1} (ns)`}
                max={15}
                value={point.time_ns}
                onChange={(value) =>
                  update(
                    "pulse",
                    design.pulse.map((entry, position) =>
                      position === index ? { ...entry, time_ns: value } : entry,
                    ),
                  )
                }
              />
              <NumericField
                id={`pulse-power-${index}`}
                label={`Power ${index + 1} (TW)`}
                readOnly={index === 0 || index === design.pulse.length - 1}
                max={330}
                value={point.power_tw}
                onChange={(value) =>
                  update(
                    "pulse",
                    design.pulse.map((entry, position) =>
                      position === index ? { ...entry, power_tw: value } : entry,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`Remove pulse point ${index + 1}`}
                disabled={index === 0 || index === design.pulse.length - 1}
                onClick={() =>
                  update(
                    "pulse",
                    design.pulse.filter((_, position) => position !== index),
                  )
                }
              >
                ×
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={insertPulsePoint(design.pulse) === design.pulse}
              onClick={() => update("pulse", insertPulsePoint(design.pulse))}
            >
              Add pulse point
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!Number.isFinite(energy) || energy <= 0}
              onClick={() =>
                update(
                  "pulse",
                  design.pulse.map((point) => ({
                    ...point,
                    power_tw: (point.power_tw * budget) / energy,
                  })),
                )
              }
            >
              Scale to target energy
            </Button>
          </div>
          <p className="text-sm">
            Calculated input energy:{" "}
            {Number.isFinite(energy)
              ? energy.toLocaleString("en-US", { maximumFractionDigits: 6 })
              : "—"}{" "}
            MJ / Target: {budget.toLocaleString("en-US")} MJ
          </p>
        </FormSection>

        <FormSection
          title="4. Simulation settings"
          description="Timesteps, step counts, and output intervals (freely configurable)"
        >
          {[
            { title: "Time integration", fields: numericalFields.slice(0, 5) },
            { title: "Result output", fields: numericalFields.slice(5, 7) },
            { title: "Log output", fields: numericalFields.slice(7) },
          ].map(({ title, fields }) => (
            <fieldset key={title} className="min-w-0 space-y-3">
              <legend className="mb-3 text-sm font-medium">{title}</legend>
              <div className="grid grid-cols-1 gap-4 @sm/design:grid-cols-2">
                {fields.map(({ key, label, integer }) => (
                  <NumericField
                    key={key}
                    id={`numerics-${key}`}
                    label={label}
                    integer={integer}
                    value={design.numerics[key]}
                    min={configuration.numerical_limits[key][0]}
                    max={configuration.numerical_limits[key][1]}
                    onChange={(value) => update("numerics", { ...design.numerics, [key]: value })}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <p className="text-xs text-muted-foreground">
            Output is written at the time or step interval, whichever comes first. The maximum step
            count can end a run before 100 ns; check the completion time in the log.
          </p>
        </FormSection>
      </fieldset>

      <FormSection title="Challenge requirements" description="Fixed constraints (read-only)">
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          {configuration.fixed_constraints.map((constraint) => (
            <li key={constraint}>{constraint}</li>
          ))}
        </ul>
      </FormSection>
      <FormSection
        title="Material assumptions and technical limits"
        description="Material tables, densities, and resource limits"
      >
        <p className="text-sm text-muted-foreground">{configuration.preset_note}</p>
        <ul className="list-disc space-y-2 pl-5 text-xs text-muted-foreground">
          {configuration.materials.map((material) => (
            <li key={material.id}>
              {material.label}: {material.density_g_cm3.toLocaleString("en-US")} g/cm³; tables:{" "}
              {material.files.join(", ")}
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {configuration.implementation_limits} Local resource limit: 1,000,000 cells in total.
        </p>
      </FormSection>
      <div className="space-y-4 rounded-lg border bg-muted/30 p-4 sm:p-5">
        {pulseValidation && (
          <p role="alert" className="text-sm text-destructive">
            Laser pulse: {pulseValidation}
          </p>
        )}
        {samplingError && (
          <p role="alert" className="text-sm text-destructive">
            Sobol sample: {samplingError}
          </p>
        )}
        {!timeStepsValid && (
          <p role="alert" className="text-sm text-destructive">
            Simulation settings: timesteps must satisfy minimum ≤ initial ≤ maximum.
          </p>
        )}
        {missingMaterials.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Missing material tables: {missingMaterials.map((material) => material.label).join(", ")}
            .
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Initial values are not optimized. The backend generator checks input rules and applies
          fixed settings; this does not certify physical suitability or the values from the actual
          scoring run.
        </p>
        <Button
          type="submit"
          className="w-full"
          disabled={
            !ready ||
            pending ||
            !!pulseValidation ||
            !!samplingError ||
            !!missingMaterials.length ||
            !timeStepsValid
          }
        >
          {pending
            ? "Submitting …"
            : samplingEnabled
              ? `Start ${sampleCount} adaptive Sobol runs`
              : submitLabel}
        </Button>
      </div>
    </form>
  );
}
