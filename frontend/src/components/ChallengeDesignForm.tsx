import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { SobolSamplingControls } from "@/components/SobolSamplingControls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  insertPulsePoint,
  pulseEnergy,
  pulseError,
  type ChallengeDesign,
  type DesignConfiguration,
} from "@/lib/challenge-design";
import { simulationApi } from "@/lib/simulation-api";
import { sampleDesigns, type SamplingRanges } from "@/lib/sobol-sampling";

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

const numericalFields: {
  key: keyof ChallengeDesign["numerics"];
  label: string;
  integer?: boolean;
}[] = [
  { key: "dt_min_ps", label: "Minimaler Zeitschritt (ps)" },
  { key: "dt_initial_ps", label: "Anfangszeitschritt (ps)" },
  { key: "dt_max_ps", label: "Maximaler Zeitschritt (ps)" },
  { key: "max_steps", label: "Maximale Schrittzahl", integer: true },
  { key: "subcycles", label: "Unterzyklen", integer: true },
  { key: "output_interval_ns", label: "Ergebnis-Ausgabeintervall (ns)" },
  { key: "output_every_steps", label: "Ergebnisausgabe alle N Schritte", integer: true },
  { key: "ascii_interval_ns", label: "Protokollintervall (ns)" },
  { key: "ascii_every_steps", label: "Protokoll alle N Schritte", integer: true },
];

export function ChallengeDesignForm({
  ready,
  pending,
  onSubmit,
  initialDesign,
  onDirtyChange,
  submitLabel = "Simulation starten",
}: {
  ready: boolean;
  pending: boolean;
  onSubmit: (designs: ChallengeDesign[]) => Promise<void>;
  initialDesign?: ChallengeDesign;
  onDirtyChange?: (dirty: boolean) => void;
  submitLabel?: string;
}) {
  const [configuration, setConfiguration] = useState<DesignConfiguration | null>(null);
  const [design, setDesign] = useState<ChallengeDesign | null>(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [samplingEnabled, setSamplingEnabled] = useState(false);
  const [samplingRanges, setSamplingRanges] = useState<SamplingRanges>({});
  const [sampleCount, setSampleCount] = useState(16);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    simulationApi
      .designConfiguration(controller.signal)
      .then((configuration) => {
        if (controller.signal.aborted) return;
        setConfiguration(configuration);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Design-Konfiguration konnte nicht geladen werden.",
          );
        }
      });
    return () => controller.abort();
  }, [retry]);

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
            <Button
              type="button"
              variant="outline"
              onClick={() => setRetry((current) => current + 1)}
            >
              Konfiguration erneut laden
            </Button>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Challenge-Parameter werden geladen …
          </p>
        )}
      </div>
    );
  }

  const currentDesign = design;
  const energy = pulseEnergy(design.pulse);
  const budget = configuration.wavelengths.find(
    (category) => category.wavelength_nm === design.wavelength_nm,
  )!.energy_mj;
  const pulseValidation = pulseError(design.pulse, budget);
  const selectedMaterials = [
    design.fuel_material,
    ...design.ablator_layers.map((layer) => layer.material),
  ];
  const missingMaterials = configuration.materials.filter(
    (material) => selectedMaterials.includes(material.id) && !material.available,
  );
  const outerRadius =
    design.fuel_radius_um +
    design.ablator_layers.reduce((total, layer) => total + layer.thickness_um, 0);
  const timeStepsValid =
    design.numerics.dt_min_ps <= design.numerics.dt_initial_ps &&
    design.numerics.dt_initial_ps <= design.numerics.dt_max_ps;

  let plannedDesigns = [design];
  let samplingError = "";
  if (samplingEnabled && !pulseValidation) {
    try {
      plannedDesigns = sampleDesigns(design, samplingRanges, sampleCount, budget);
    } catch (error) {
      samplingError = error instanceof Error ? error.message : "Ungültige Sobol-Konfiguration.";
    }
  }

  function update<K extends keyof ChallengeDesign>(key: K, value: ChallengeDesign[K]) {
    if (
      key === "ablator_layers" &&
      Array.isArray(value) &&
      value.length !== currentDesign.ablator_layers.length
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
    void onSubmit(plannedDesigns);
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
        <legend className="sr-only">Challenge-Parameter</legend>
        <SobolSamplingControls
          design={design}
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
          title="1. Grundlagen"
          description={`${design.wavelength_nm} nm · ${budget.toLocaleString("de-DE")} MJ · DT-Radius ${design.fuel_radius_um.toLocaleString("de-DE")} µm`}
          initiallyOpen
        >
          <div className="space-y-2">
            <RadioField
              id="design-wavelength"
              label="Wellenlängenkategorie und feste Energie"
              value={String(design.wavelength_nm)}
              onValueChange={(value) => update("wavelength_nm", Number(value))}
              disabled={pending}
              options={configuration.wavelengths.map((category) => ({
                value: String(category.wavelength_nm),
                label: `${category.wavelength_nm} nm · ${category.energy_mj.toLocaleString("de-DE")} MJ`,
              }))}
            />
            <p className="text-xs text-muted-foreground">
              Kritische Dichte: {(1.115e21 / (design.wavelength_nm / 1000) ** 2).toExponential(4)}{" "}
              cm⁻³ (abgeleitet).
            </p>
          </div>

          <fieldset className="min-w-0 space-y-3 border-t pt-4">
            <legend className="pr-2 text-sm font-medium">Massive DT-Kugel</legend>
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
                label="DT-Zellen"
                value={design.fuel_cells}
                integer
                min={1}
                max={1_000_000}
                onChange={(value) => update("fuel_cells", value)}
              />
              <NumericField
                id="design-fuel-zoning"
                label="DT-Zonierungsfaktor (1 = gleichmäßig)"
                value={design.fuel_zoning_ratio}
                min={1e-6}
                max={1e6}
                onChange={(value) => update("fuel_zoning_ratio", value)}
              />
            </div>
            <RadioField
              id="design-fuel-material"
              label="DT-Tabellensatz"
              value={design.fuel_material}
              onValueChange={(value) => update("fuel_material", value)}
              disabled={pending}
              options={configuration.materials
                .filter((material) => material.fuel)
                .map((material) => ({
                  value: material.id,
                  label: `${material.label}${!material.available ? " (Tabellen fehlen)" : ""}`,
                  disabled: !material.available,
                }))}
            />
          </fieldset>
        </FormSection>

        <FormSection
          title="2. Materialschichten"
          description={`${design.ablator_layers.length} Ablatorschichten · Außenradius ${outerRadius.toLocaleString("de-DE", { maximumFractionDigits: 4 })} µm`}
        >
          <p className="text-sm text-muted-foreground">Ablatorschichten von innen nach außen.</p>
          {design.ablator_layers.length === 0 && (
            <p className="text-sm text-muted-foreground">Kein Ablator: reine DT-Kugel.</p>
          )}
          {design.ablator_layers.map((layer, index) => (
            <div key={index} className="space-y-3 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-sm font-medium">Schicht {index + 1}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Schicht ${index + 1} nach innen verschieben`}
                  disabled={index === 0}
                  onClick={() => moveLayer(index, -1)}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Schicht ${index + 1} nach außen verschieben`}
                  disabled={index === design.ablator_layers.length - 1}
                  onClick={() => moveLayer(index, 1)}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Schicht ${index + 1} entfernen`}
                  onClick={() =>
                    update(
                      "ablator_layers",
                      design.ablator_layers.filter((_, position) => position !== index),
                    )
                  }
                >
                  Entfernen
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
                    label: `${material.label}${!material.available ? " (Tabellen fehlen)" : ""}`,
                    disabled: !material.available,
                  }))}
              />
              <div className="grid grid-cols-1 gap-3 @sm/design:grid-cols-2">
                <NumericField
                  id={`layer-thickness-${index}`}
                  label="Dicke (µm)"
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
                  label="Zellen"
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
                  label="Zonierungsfaktor (1 = gleichmäßig)"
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
            Schicht hinzufügen
          </Button>
          <p className="text-sm text-muted-foreground">
            Außenradius R₀: {outerRadius.toLocaleString("de-DE", { maximumFractionDigits: 4 })} µm
            (DT-Radius + Schichtdicken).
          </p>
        </FormSection>

        <FormSection
          title="3. Laserpuls"
          description={`${design.pulse.length} Pulspunkte · Energie ${Number.isFinite(energy) ? energy.toLocaleString("de-DE", { maximumFractionDigits: 4 }) : "—"} / ${budget.toLocaleString("de-DE")} MJ`}
        >
          <p className="text-sm text-muted-foreground">
            Lineare Interpolation; Pausen durch aufeinanderfolgende Nullleistungspunkte. Mehrere
            Pulse sind möglich.
          </p>
          {design.pulse.map((point, index) => (
            <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <NumericField
                id={`pulse-time-${index}`}
                label={`Zeit ${index + 1} (ns)`}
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
                label={`Leistung ${index + 1} (TW)`}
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
                aria-label={`Pulspunkt ${index + 1} entfernen`}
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
              Pulspunkt hinzufügen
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
              Auf Zielenergie skalieren
            </Button>
          </div>
          <p className="text-sm">
            Berechnete Eingabeenergie:{" "}
            {Number.isFinite(energy)
              ? energy.toLocaleString("de-DE", { maximumFractionDigits: 6 })
              : "—"}{" "}
            MJ / Ziel: {budget.toLocaleString("de-DE")} MJ
          </p>
        </FormSection>

        <FormSection
          title="4. Simulationsparameter"
          description="Zeitschritte, Rechenschritte und Ausgabeintervalle (frei wählbar)"
        >
          {[
            { title: "Zeitintegration", fields: numericalFields.slice(0, 5) },
            { title: "Ergebnisausgabe", fields: numericalFields.slice(5, 7) },
            { title: "Protokollausgabe", fields: numericalFields.slice(7) },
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
            Ausgabe erfolgt beim Zeit- oder Schrittintervall, je nachdem, was zuerst erreicht wird.
            Die maximale Schrittzahl kann einen Lauf vor 100 ns beenden; Abschlusszeit im Protokoll
            prüfen.
          </p>
        </FormSection>
      </fieldset>

      <FormSection
        title="Challenge-Vorgaben"
        description="Feste Rahmenbedingungen (nicht editierbar)"
      >
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          {configuration.fixed_constraints.map((constraint) => (
            <li key={constraint}>{constraint}</li>
          ))}
        </ul>
      </FormSection>
      <FormSection
        title="Materialannahmen und technische Grenzen"
        description="Materialtabellen, Dichten und Ressourcenlimits"
      >
        <p className="text-sm text-muted-foreground">{configuration.preset_note}</p>
        <ul className="list-disc space-y-2 pl-5 text-xs text-muted-foreground">
          {configuration.materials.map((material) => (
            <li key={material.id}>
              {material.label}: {material.density_g_cm3.toLocaleString("de-DE")} g/cm³; Tabellen:{" "}
              {material.files.join(", ")}
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {configuration.implementation_limits} Lokales Ressourcenlimit: 1.000.000 Zellen insgesamt.
        </p>
      </FormSection>
      <div className="space-y-4 rounded-lg border bg-muted/30 p-4 sm:p-5">
        {pulseValidation && (
          <p role="alert" className="text-sm text-destructive">
            Laserpuls: {pulseValidation}
          </p>
        )}
        {samplingError && (
          <p role="alert" className="text-sm text-destructive">
            Sobol-Stichprobe: {samplingError}
          </p>
        )}
        {!timeStepsValid && (
          <p role="alert" className="text-sm text-destructive">
            Simulationsparameter: Zeitschritte müssen Minimum ≤ Anfang ≤ Maximum erfüllen.
          </p>
        )}
        {missingMaterials.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Materialtabellen fehlen: {missingMaterials.map((material) => material.label).join(", ")}
            .
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Startwerte sind nicht optimiert. Der Backend-Generator prüft Eingaberegeln und setzt feste
          Einstellungen; die physikalische Eignung und die Werte aus dem tatsächlichen Scoring-Lauf
          sind damit nicht zertifiziert.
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
            ? "Anfrage läuft …"
            : samplingEnabled
              ? `${sampleCount} Sobol-Läufe starten`
              : submitLabel}
        </Button>
      </div>
    </form>
  );
}
