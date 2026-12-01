import { useEffect, useState, type FormEvent } from "react";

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
  insertPulsePoint,
  pulseEnergy,
  pulseError,
  type ChallengeDesign,
  type DesignConfiguration,
} from "@/lib/challenge-design";
import { simulationApi } from "@/lib/simulation-api";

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
}: {
  ready: boolean;
  pending: boolean;
  onSubmit: (design: ChallengeDesign) => Promise<void>;
}) {
  const [configuration, setConfiguration] = useState<DesignConfiguration | null>(null);
  const [design, setDesign] = useState<ChallengeDesign | null>(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError("");
    simulationApi
      .designConfiguration(controller.signal)
      .then((configuration) => {
        if (controller.signal.aborted) return;
        setConfiguration(configuration);
        setDesign(configuration.default_design);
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

  if (!configuration || !design) {
    return (
      <div className="space-y-2">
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

  function update<K extends keyof ChallengeDesign>(key: K, value: ChallengeDesign[K]) {
    setDesign((current) => (current ? { ...current, [key]: value } : current));
  }

  function moveLayer(index: number, direction: number) {
    const layers = [...currentDesign.ablator_layers];
    const otherIndex = index + direction;
    [layers[index], layers[otherIndex]] = [layers[otherIndex]!, layers[index]!];
    update("ablator_layers", layers);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pulseValidation || missingMaterials.length || !timeStepsValid || !ready || pending) return;
    void onSubmit(currentDesign);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={pending} className="min-w-0 space-y-5">
        <legend className="mb-3 text-sm font-medium">Challenge-Design</legend>
        <div className="space-y-2">
          <Label htmlFor="design-wavelength">Wellenlängenkategorie und feste Energie</Label>
          <Select
            value={String(design.wavelength_nm)}
            onValueChange={(value) => update("wavelength_nm", Number(value))}
            disabled={pending}
          >
            <SelectTrigger id="design-wavelength" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {configuration.wavelengths.map((category) => (
                <SelectItem key={category.wavelength_nm} value={String(category.wavelength_nm)}>
                  {category.wavelength_nm} nm · {category.energy_mj.toLocaleString("de-DE")} MJ
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Kritische Dichte: {(1.115e21 / (design.wavelength_nm / 1000) ** 2).toExponential(4)}{" "}
            cm⁻³ (abgeleitet).
          </p>
        </div>

        <fieldset className="min-w-0 space-y-3 border-t pt-3">
          <legend className="text-sm font-medium">Massive DT-Kugel</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
            <div className="space-y-2">
              <Label htmlFor="design-fuel-material">DT-Tabellensatz</Label>
              <Select
                value={design.fuel_material}
                onValueChange={(value) => update("fuel_material", value)}
                disabled={pending}
              >
                <SelectTrigger id="design-fuel-material" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {configuration.materials
                    .filter((material) => material.fuel)
                    .map((material) => (
                      <SelectItem
                        key={material.id}
                        value={material.id}
                        disabled={!material.available}
                      >
                        {material.label}
                        {!material.available ? " (Tabellen fehlen)" : ""}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-3 border-t pt-3">
          <legend className="text-sm font-medium">Ablatorschichten (von innen nach außen)</legend>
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
              <div className="space-y-2">
                <Label htmlFor={`layer-material-${index}`}>Material</Label>
                <Select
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
                >
                  <SelectTrigger id={`layer-material-${index}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {configuration.materials
                      .filter((material) => !material.fuel)
                      .map((material) => (
                        <SelectItem
                          key={material.id}
                          value={material.id}
                          disabled={!material.available}
                        >
                          {material.label}
                          {!material.available ? " (Tabellen fehlen)" : ""}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        </fieldset>

        <fieldset className="min-w-0 space-y-3 border-t pt-3">
          <legend className="text-sm font-medium">Laserpuls</legend>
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
          {pulseValidation && (
            <p role="alert" className="text-sm text-destructive">
              {pulseValidation}
            </p>
          )}
        </fieldset>

        <details className="space-y-3 border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">
            Numerik und Ausgabe (frei wählbar)
          </summary>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {numericalFields.map(({ key, label, integer }) => (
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
          <p className="text-xs text-muted-foreground">
            Ausgabe erfolgt beim Zeit- oder Schrittintervall, je nachdem, was zuerst erreicht wird.
            Die maximale Schrittzahl kann einen Lauf vor 100 ns beenden; Abschlusszeit im Protokoll
            prüfen.
          </p>
          {!timeStepsValid && (
            <p role="alert" className="text-sm text-destructive">
              Zeitschritte müssen Minimum ≤ Anfang ≤ Maximum erfüllen.
            </p>
          )}
        </details>
      </fieldset>

      <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer text-sm font-medium">
          Feste Challenge-Vorgaben (nicht editierbar)
        </summary>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          {configuration.fixed_constraints.map((constraint) => (
            <li key={constraint}>{constraint}</li>
          ))}
        </ul>
      </details>
      <details className="space-y-3">
        <summary className="cursor-pointer text-sm font-medium">
          Materialannahmen und technische Grenzen
        </summary>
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
      </details>
      {missingMaterials.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          Materialtabellen fehlen: {missingMaterials.map((material) => material.label).join(", ")}.
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Startwerte sind nicht optimiert. Der Backend-Generator prüft Eingaberegeln und setzt feste
        Einstellungen; die physikalische Eignung und die Werte aus dem tatsächlichen Scoring-Lauf
        sind damit nicht zertifiziert.
      </p>
      <Button
        type="submit"
        disabled={
          !ready || pending || !!pulseValidation || !!missingMaterials.length || !timeStepsValid
        }
      >
        {pending ? "Anfrage läuft …" : "Simulation starten"}
      </Button>
    </form>
  );
}
