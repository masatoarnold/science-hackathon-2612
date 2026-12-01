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
  type SamplingRanges,
} from "@/lib/sobol-sampling";
import type { ChallengeDesign } from "@/lib/challenge-design";

export function SobolSamplingControls({
  design,
  enabled,
  ranges,
  count,
  pending,
  onEnabledChange,
  onRangesChange,
  onCountChange,
}: {
  design: ChallengeDesign;
  enabled: boolean;
  ranges: SamplingRanges;
  count: number;
  pending: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onRangesChange: (ranges: SamplingRanges) => void;
  onCountChange: (count: number) => void;
}) {
  const parameters = samplingParameters(design);
  const dynamicCount = Object.keys(ranges).length;

  return (
    <section aria-labelledby="sampling-title" className="space-y-4 rounded-lg border p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id="sampling-title" className="text-sm font-semibold">
          Laufplanung
        </h3>
        <p className="text-xs text-muted-foreground">
          Ein Design starten oder bis zu drei Parameter gemeinsam mit Sobol variieren.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={!enabled ? "secondary" : "outline"}
          aria-pressed={!enabled}
          onClick={() => onEnabledChange(false)}
        >
          Einzellauf
        </Button>
        <Button
          type="button"
          size="sm"
          variant={enabled ? "secondary" : "outline"}
          aria-pressed={enabled}
          onClick={() => {
            onRangesChange(sobolPreset(design));
            onCountChange(16);
            onEnabledChange(true);
          }}
        >
          Sobol-Voreinstellung · 16 Läufe
        </Button>
      </div>
      {enabled && (
        <>
          <p role="status" className="text-sm">
            {dynamicCount}/3 dynamisch · {parameters.length - dynamicCount} Geometrie-/Pulsparameter
            fixiert
          </p>
          <p className="text-xs text-muted-foreground">
            Fixiert = aktueller Formularwert in jedem Lauf. Dynamisch = Sobol-Werte im gewählten
            Bereich; die Voreinstellung nutzt ±20 %, begrenzt durch Eingabevorgaben.
          </p>
          <div className="space-y-3">
            {parameters.map((parameter) => {
              const range = ranges[parameter.id];
              return (
                <div key={parameter.id} className="space-y-3 rounded-md border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium">{parameter.label}</p>
                      <p className="text-xs text-muted-foreground">
                        Aktueller Wert:{" "}
                        {parameter.value.toLocaleString("de-DE", { maximumFractionDigits: 6 })}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={range ? "secondary" : "outline"}
                      aria-pressed={!!range}
                      aria-label={`${parameter.label}: ${range ? "dynamisch, auf fixiert umstellen" : "fixiert, auf dynamisch umstellen"}`}
                      disabled={pending || (!range && dynamicCount >= 3)}
                      onClick={() => {
                        const nextRanges = { ...ranges };
                        if (range) delete nextRanges[parameter.id];
                        else nextRanges[parameter.id] = defaultSamplingRange(parameter);
                        onRangesChange(nextRanges);
                      }}
                    >
                      {range ? "Dynamisch" : "Fixiert"}
                    </Button>
                  </div>
                  {range && (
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
                            step="any"
                            min={parameter.min}
                            max={parameter.max}
                            value={Number.isFinite(range[bound]) ? range[bound] : ""}
                            onChange={(event) =>
                              onRangesChange({
                                ...ranges,
                                [parameter.id]: { ...range, [bound]: event.target.valueAsNumber },
                              })
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="space-y-2">
            <Label htmlFor="sobol-count">Anzahl der Läufe</Label>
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
                    {sampleCount} Läufe
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            Reproduzierbare Sobol-Punkte, gleichmäßig im Parameterraum verteilt; keine
            Sensitivitätsanalyse. Materialien, Zellgitter und Simulationsparameter bleiben
            unverändert. Bei dynamischer Pulsdauer werden die Punktabstände angepasst (mindestens
            0,1 ns) und alle Leistungen gemeinsam auf konstante Pulsenergie skaliert; höchstens 330
            TW. Der Pulsbeginn bleibt unverändert.
          </p>
          <p className="text-xs text-muted-foreground">
            Jeder Punkt erzeugt einen eigenen Simulationslauf. Alle Eingaben werden vor dem Start
            geprüft; Läufe werden nacheinander berechnet. Erneutes Starten wiederholt dieselben
            Punkte. Nach Änderungen an Schichtanzahl oder -reihenfolge Parameter neu wählen.
          </p>
        </>
      )}
    </section>
  );
}
