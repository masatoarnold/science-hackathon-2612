import { useEffect, useState } from "react";

import { ChallengeDesignForm } from "@/components/ChallengeDesignForm";
import { ExperimentStatusBadge } from "@/components/ExperimentStatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign } from "@/lib/challenge-design";
import {
  isActive,
  simulationApi,
  type SimulationResult,
  type SimulationRun,
} from "@/lib/simulation-api";

type ExperimentDetailsProps = {
  run: SimulationRun;
  ready: boolean;
  pending: boolean;
  onSubmit: (design: ChallengeDesign) => Promise<void>;
  onCancel: (id: string) => void;
};

function formatNumber(value: number): string {
  return value.toLocaleString("de-DE", { maximumSignificantDigits: 5 });
}

export function ExperimentDetails({
  run,
  ready,
  pending,
  onSubmit,
  onCancel,
}: ExperimentDetailsProps) {
  const [savedDesign, setSavedDesign] = useState<ChallengeDesign | null>(null);
  const [designError, setDesignError] = useState("");
  const [designRetry, setDesignRetry] = useState(0);
  const [details, setDetails] = useState<{
    result: SimulationResult | null;
    log: string;
    truncated: boolean;
  } | null>(null);
  const [detailsError, setDetailsError] = useState("");

  useEffect(() => {
    if (run.source !== "challenge") return;
    const controller = new AbortController();
    setSavedDesign(null);
    setDesignError("");
    simulationApi
      .design(run.id, controller.signal)
      .then(({ design }) => {
        if (!controller.signal.aborted) setSavedDesign(design);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setDesignError(
            error instanceof Error ? error.message : "Design konnte nicht geladen werden.",
          );
        }
      });
    return () => controller.abort();
  }, [run.id, run.source, designRetry]);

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

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card role="region" aria-labelledby="experiment-parameters-title" className="min-w-0">
        <CardHeader>
          <CardTitle>
            <h2 id="experiment-parameters-title">Simulationsparameter</h2>
          </CardTitle>
          <CardDescription>
            Gespeichertes Design dieses Experiments. Änderungen werden als neues Experiment
            gestartet; der ursprüngliche Lauf bleibt unverändert.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {run.source !== "challenge" ? (
            <p className="text-sm text-muted-foreground">
              Für diesen Lauf ist kein strukturiertes Challenge-Design gespeichert. Über „Neues
              Experiment“ kann ein neues Design angelegt werden.
            </p>
          ) : designError ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-destructive">
                {designError}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDesignRetry((current) => current + 1)}
              >
                Design erneut laden
              </Button>
            </div>
          ) : savedDesign ? (
            <ChallengeDesignForm
              ready={ready}
              pending={pending}
              initialDesign={savedDesign}
              submitLabel="Als neues Experiment starten"
              onSubmit={onSubmit}
            />
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Gespeicherte Parameter werden geladen …
            </p>
          )}
        </CardContent>
      </Card>

      <Card role="region" aria-labelledby="run-details-title" className="min-w-0">
        <CardHeader>
          <CardTitle>
            <h2 id="run-details-title">Laufübersicht</h2>
          </CardTitle>
          <CardDescription>
            Erstellt am{" "}
            <time dateTime={run.created_at}>
              {new Date(run.created_at).toLocaleString("de-DE")}
            </time>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ExperimentStatusBadge status={run.status} />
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
          <p className="break-all font-mono text-xs text-muted-foreground">{run.id}</p>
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
          <section aria-labelledby="experiment-results-title" className="space-y-3">
            <h3 id="experiment-results-title" className="text-sm font-semibold">
              Ergebnisse
            </h3>
            {result ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Letzte Ausgabezeit</dt>
                  <dd>{formatNumber(result.final_time_s * 1e9)} ns</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Laserenergie</dt>
                  <dd>{formatNumber(result.laser_energy_erg / 1e13)} MJ</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Maximale DT-Kompression (ρ̄R)</dt>
                  <dd>
                    {result.compression
                      ? `${formatNumber(result.compression.value_g_cm2)} g/cm²`
                      : "Nicht verfügbar (keine sphärische DT-Auswertung)"}
                  </dd>
                </div>
                {result.compression && (
                  <div>
                    <dt className="text-muted-foreground">Zeitpunkt maximaler Kompression</dt>
                    <dd>{formatNumber(result.compression.time_s * 1e9)} ns</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                {isActive(run.status)
                  ? "Ergebnisse sind nach Abschluss des Laufs verfügbar."
                  : "Keine Ergebnisse verfügbar."}
              </p>
            )}
          </section>
          <p className="text-sm text-muted-foreground">
            {run.challenge_validated
              ? "Challenge-Vorgaben validiert."
              : "Challenge-Vorgaben nicht validiert. Ein abgeschlossener Lauf bestätigt nur Ausführung und Auswertung."}
          </p>
          <details>
            <summary className="cursor-pointer text-sm font-medium">Simulationsprotokoll</summary>
            {details?.truncated && (
              <p className="mt-2 text-sm text-muted-foreground">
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
    </div>
  );
}
