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
    ? parameter.value.toLocaleString("de-DE", { maximumSignificantDigits: 8 })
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
          Laufplanung
        </h3>
        <p className="text-xs text-muted-foreground">
          Physikalische Designparameter einzeln fixieren oder gemeinsam mit Sobol variieren.
          Numerische Einstellungen bleiben unverändert.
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
          Einzellauf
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
          Sobol-Stichprobe
        </Button>
      </div>
      {enabled && (
        <>
          <p role="status" className="text-sm">
            {dynamicCount} dynamisch · {parameters.length - dynamicCount} fixiert
          </p>
          <p className="text-xs text-muted-foreground">
            Fixiert = exakter Formularwert, solange der Eintrag im Design enthalten ist. Dynamisch =
            Sobol-Werte im Bereich oder aus der gewählten Auswahl. Zahlenbereiche starten mit ±20 %
            innerhalb der Vorgaben; ganzzahlige Werte werden diskret abgetastet. Zellzahlen,
            Zonierung, Zeitschritte, maximale Schrittzahl, Unterzyklen und Ausgabeeinstellungen
            bleiben auf ihren Formularwerten. Sie sind dort weiterhin manuell änderbar, aber nicht
            Teil der physikalischen Optimierung.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => onRangesChange({})}
            >
              Alle fixieren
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
              Alle freien physikalischen Parameter dynamisch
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
              Geometrievoreinstellung · 16 Läufe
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
                    {group} · {groupDynamicCount}/{groupParameters.length} dynamisch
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
                                Aktueller Wert: {currentValue(parameter)}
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
                              aria-label={`${parameter.label}: ${range ? "dynamisch, auf fixiert umstellen" : "fixiert, auf dynamisch umstellen"}`}
                              disabled={pending || (!range && !!parameter.disabledReason)}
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
                              aria-label={`${parameter.label}: dynamische Auswahl`}
                              className="space-y-2"
                            >
                              <p className="text-xs text-muted-foreground">
                                Mindestens zwei Optionen wählen.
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
                              Sobol wählt Permutationen der Formularschichten; alle Werte bleiben an
                              ihrer Schicht.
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
            Das Formular definiert die maximale Schicht- und Pulspunktzahl. Nach einer Umordnung
            bleiben die ersten N Schichten aktiv. Bei weniger Pulspunkten werden vorhandene Punkte
            gleichmäßig nach Index ausgewählt; Anfang und Ende bleiben erhalten. Größere Strukturen
            zuerst im Formular anlegen. Werte entfallener Einträge werden nicht verwendet.
          </p>
          <p className="text-xs text-muted-foreground">
            Pulsdauer = Endzeit − Anfangszeit. Keine automatische Anpassung von Pulszeiten oder
            Leistungen: Die Energie muss zur jeweiligen Wellenlänge passen, der Punktabstand
            mindestens 0,1 ns betragen und die Leistung höchstens 330 TW. Nullleistung am Anfang und
            Ende sowie alle festen Challenge-Vorgaben bleiben unveränderlich. Inkompatible
            Stichproben verhindern weitere Starts; bereits gestartete Läufe bleiben erhalten.
          </p>
          <p className="text-xs text-muted-foreground">
            Adaptive Lauffolge: Vor jedem Lauf werden Zahlenbereiche physikalischer Parameter bei
            gleichbleibender Breite um den bisherigen kompatiblen Bestwert (vorläufiges ρ̄R)
            verschoben, begrenzt durch Eingabevorgaben. Kompatibel sind abgeschlossene Läufe mit
            gleicher Wellenlänge, Materialfolge und fixierten Werten; fehlgeschlagene Verifikationen
            zählen nicht. Ohne passende Ergebnisse gelten die Formularbereiche. Auswahl- und
            Reihenfolgeoptionen bleiben erhalten. Fixierte Werte bleiben aus dem Formular erhalten.
            Der nächste Lauf startet erst nach Abschluss des vorherigen; das Browserfenster muss
            geöffnet bleiben. Sobol-Punkte sind reproduzierbar, die adaptive Folge hängt von den
            verfügbaren Ergebnissen ab. Keine Sensitivitätsanalyse; wenige Läufe decken große
            Parameterräume nur grob ab. Diskrete Auswahl und entfallene Einträge können gleiche
            Designs erzeugen. Nach Änderungen an Anzahl oder Reihenfolge der Formularschichten
            beziehungsweise Pulspunktzahl Parameter neu wählen.
          </p>
        </>
      )}
    </section>
  );
}
