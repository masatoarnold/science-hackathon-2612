import { useEffect, useState, type Ref } from "react";
import { Copy, X } from "lucide-react";

import { ExperimentStatusBadge } from "@/components/ExperimentStatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { pulseEnergy, type ChallengeDesign, type DesignConfiguration } from "@/lib/challenge-design";
import {
  hasComparableCompression,
  isActive,
  simulationApi,
  type SimulationResult,
  type SimulationRun,
} from "@/lib/simulation-api";
import { LocalRefinementControls } from "./LocalRefinementControls";
import { RunExports } from "./RunExports";

function formatNumber(value: number): string {
  return value.toLocaleString("de-DE", { maximumSignificantDigits: 5 });
}

export function ExperimentDetails({
  run,
  number,
  design,
  designError,
  configuration,
  existingRefinementDesigns,
  pending,
  ready,
  headingRef,
  onUseParameters,
  onStartScoring,
  onRefine,
  onCancel,
  onClose,
}: {
  run: SimulationRun;
  number: number;
  design?: ChallengeDesign;
  designError?: string;
  configuration: DesignConfiguration | null;
  existingRefinementDesigns: ReadonlySet<string>;
  pending: boolean;
  ready: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onUseParameters: () => void;
  onStartScoring: () => void;
  onRefine: (designs: ChallengeDesign[]) => void;
  onCancel: (id: string) => void;
  onClose?: () => void;
}) {
  const [details, setDetails] = useState<{
    result: SimulationResult | null;
    log: string;
    truncated: boolean;
  } | null>(null);
  const [detailsError, setDetailsError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setDetailsError("");

    async function refresh() {
      let refreshAgain = isActive(run.status);
      try {
        const [logs, result] = await Promise.all([
          simulationApi.logs(run.id, controller.signal),
          run.status === "completed"
            ? simulationApi.results(run.id, controller.signal)
            : Promise.resolve(null),
        ]);
        if (controller.signal.aborted) return;
        setDetails({ result, ...logs });
        setDetailsError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        refreshAgain = true;
        setDetailsError(
          error instanceof Error ? error.message : "Laufdetails konnten nicht geladen werden.",
        );
      } finally {
        if (!controller.signal.aborted && refreshAgain) timer = setTimeout(refresh, 1000);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [run.id, run.status]);

  const result = details?.result ?? run.summary;
  const score = result?.compression?.value_g_cm2;
  const canRefine =
    run.status === "completed" && score !== undefined && Number.isFinite(score) && score >= 0 &&
    result?.verification?.status !== "failed";
  const lastOutputTime = result?.last_output_time_s ?? result?.final_time_s;
  const outerRadius = design
    ? design.fuel_radius_um +
      design.ablator_layers.reduce((sum, layer) => sum + layer.thickness_um, 0)
    : null;

  return (
    <Card className="min-w-0 gap-4 border-primary/40">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-2">
            <CardTitle>
              <h2 ref={headingRef} tabIndex={-1} id="run-details-title" className="outline-none">
                Lauf {number}
              </h2>
            </CardTitle>
            <ExperimentStatusBadge status={run.status} />
          </div>
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Laufdetails schließen"
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <CardDescription>
          <time dateTime={run.created_at}>{new Date(run.created_at).toLocaleString("de-DE")}</time>
          {run.scoring_of && <span className="ml-2">· Lokaler Scoring-Lauf</span>}
          <span className="mt-1 block break-all font-mono text-xs">{run.id}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 xl:max-h-[calc(100dvh-21rem)] xl:overflow-y-auto">
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onUseParameters} disabled={pending || !design}>
            <Copy aria-hidden="true" /> Parameter übernehmen
          </Button>
          {isActive(run.status) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onCancel(run.id)}
              disabled={pending || run.status === "cancelling"}
            >
              Lauf abbrechen
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Parameter als Vorlage übernehmen und variieren. Dieser Lauf bleibt unverändert.
        </p>
        {run.error && (
          <p role="alert" className="text-sm text-destructive">
            {run.error}
          </p>
        )}
        {detailsError && (
          <p role="alert" className="text-sm text-destructive">
            {detailsError}
          </p>
        )}

        <section aria-labelledby="experiment-results-title" className="space-y-4">
          <h3 id="experiment-results-title" className="text-sm font-semibold">
            Ergebnisse
          </h3>
          <div className="rounded-lg border bg-muted/30 p-4">
            <p className="text-xs text-muted-foreground">Maximale DT-Kompression · ρ̄R</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">
              {result?.compression ? formatNumber(result.compression.value_g_cm2) : "—"}
              <span className="ml-2 text-sm font-normal text-muted-foreground">g/cm²</span>
            </p>
          </div>
          {result ? (
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">Letzte Ausgabezeit</dt>
                <dd className="mt-1 tabular-nums">
                  {lastOutputTime == null ? "—" : `${formatNumber(lastOutputTime * 1e9)} ns`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Laserenergie (MULTI)</dt>
                <dd className="mt-1 tabular-nums">
                  {result.laser_energy_erg === null
                    ? "—"
                    : `${formatNumber(result.laser_energy_erg / 1e13)} MJ`}
                </dd>
              </div>
              {result.compression && (
                <>
                  <div>
                    <dt className="text-muted-foreground">Zeitpunkt des Maximums</dt>
                    <dd className="mt-1 tabular-nums">
                      {formatNumber(result.compression.time_s * 1e9)} ns
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Radius am Maximum</dt>
                    <dd className="mt-1 tabular-nums">
                      {formatNumber(result.compression.radius_cm * 1e4)} µm
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt className="text-muted-foreground">Ausgabezeitpunkte</dt>
                <dd className="mt-1 tabular-nums">{result.frames.toLocaleString("de-DE")}</dd>
              </div>
            </dl>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {isActive(run.status)
                ? "Ergebnisse erscheinen nach Abschluss der Auswertung."
                : "Keine Ergebnisse verfügbar."}
            </p>
          )}
          {result && !result.compression && (
            <p className="text-sm text-muted-foreground">
              Keine sphärische DT-Auswertung verfügbar.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            ρ̄R = 3 M_DT / (4π R²), maximiert über Zeit und Radien, die mindestens 50 % der DT-Masse
            einschließen.
          </p>
        </section>

        {design && configuration && canRefine && (
          <LocalRefinementControls
            design={design}
            configuration={configuration}
            existing={existingRefinementDesigns}
            comparable={hasComparableCompression(result)}
            ready={ready}
            pending={pending}
            onSubmit={onRefine}
          />
        )}

        {run.status === "completed" && (
          <RunExports
            run={run}
            result={result}
            canStartScoring={ready && !pending}
            onStartScoring={onStartScoring}
          />
        )}

        <section aria-labelledby="saved-parameters-title" className="space-y-3 border-t pt-4">
          <h3 id="saved-parameters-title" className="text-sm font-semibold">
            Gespeicherte Parameter
          </h3>
          {design ? (
            <>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-muted-foreground">Wellenlänge</dt>
                  <dd>{design.wavelength_nm} nm</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Pulsenergie (Eingabe)</dt>
                  <dd>{formatNumber(pulseEnergy(design.pulse))} MJ</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">DT-Radius</dt>
                  <dd>{formatNumber(design.fuel_radius_um)} µm</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Außenradius R₀</dt>
                  <dd>{formatNumber(outerRadius!)} µm</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">DT-Tabellensatz</dt>
                  <dd>{design.fuel_material}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">DT-Zellen</dt>
                  <dd>{design.fuel_cells.toLocaleString("de-DE")}</dd>
                </div>
              </dl>
              <div className="text-sm">
                <p className="text-muted-foreground">Ablator · innen → außen</p>
                {design.ablator_layers.length ? (
                  <ol className="mt-1 list-decimal space-y-1 pl-5">
                    {design.ablator_layers.map((layer, index) => (
                      <li key={index}>
                        {layer.material} · {formatNumber(layer.thickness_um)} µm ·{" "}
                        {layer.cells.toLocaleString("de-DE")} Zellen
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>Kein Ablator</p>
                )}
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Laserpuls · {design.pulse.length} Stützpunkte
                </summary>
                <div className="mt-2 max-h-56 overflow-auto">
                  <table className="w-full text-left tabular-nums">
                    <caption className="sr-only">Gespeicherter Laserpuls</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="py-2">
                          Zeit (ns)
                        </th>
                        <th scope="col">Leistung (TW)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {design.pulse.map((point, index) => (
                        <tr key={index}>
                          <td className="py-1">{formatNumber(point.time_ns)}</td>
                          <td>{formatNumber(point.power_tw)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p
              role={designError ? "alert" : "status"}
              className={`text-sm ${designError ? "text-destructive" : "text-muted-foreground"}`}
            >
              {run.source !== "challenge"
                ? "Für diesen Lauf ist kein strukturiertes Challenge-Design gespeichert."
                : designError || "Gespeicherte Parameter werden geladen …"}
            </p>
          )}
        </section>

        <p className="rounded-md border p-3 text-xs text-muted-foreground">
          {run.challenge_validated
            ? "Challenge-Vorgaben validiert. Der offizielle Score erfordert den Scoring-Lauf der Veranstalter."
            : "Challenge-Vorgaben nicht validiert. Ein abgeschlossener Lauf bestätigt nur Ausführung und Auswertung, nicht die Gültigkeit für die Einreichung."}
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-medium">Simulationsprotokoll</summary>
          {details?.truncated && (
            <p className="mt-2 text-xs text-muted-foreground">
              Nur die letzten 64 KiB werden angezeigt.
            </p>
          )}
          <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs">
            {details?.log ||
              (details ? "Noch kein Protokoll verfügbar." : "Protokoll wird geladen …")}
          </pre>
        </details>
      </CardContent>
    </Card>
  );
}
