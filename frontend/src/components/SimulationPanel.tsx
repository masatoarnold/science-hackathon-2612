import { useEffect, useState } from "react";

import { ChallengeDesignForm } from "@/components/ChallengeDesignForm";
import type { ChallengeDesign } from "@/lib/challenge-design";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  isActive,
  simulationApi,
  statusLabels,
  type SimulationResult,
  type SimulationRun,
} from "@/lib/simulation-api";

function formatNumber(value: number): string {
  return value.toLocaleString("de-DE", { maximumSignificantDigits: 5 });
}

export function SimulationPanel() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<{
    id: string;
    result: SimulationResult | null;
    log: string;
    truncated: boolean;
  } | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      try {
        const [health, saved] = await Promise.all([
          simulationApi.health(controller.signal),
          simulationApi.list(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setReady(health.simulator_ready);
        setRuns(saved.runs);
        setSelectedId((current) => current ?? saved.runs[0]?.id ?? null);
        const selected = saved.runs.find((run) => run.id === selectedId);
        if (selected) {
          const [logs, result] = await Promise.all([
            simulationApi.logs(selected.id, controller.signal),
            selected.status === "completed"
              ? simulationApi.results(selected.id, controller.signal)
              : Promise.resolve(null),
          ]);
          if (controller.signal.aborted) return;
          setDetails({ id: selected.id, result, ...logs });
        }
        setConnectionError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setReady(null);
        setConnectionError(
          error instanceof Error ? error.message : "Aktualisierung fehlgeschlagen.",
        );
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 1000);
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selectedId]);

  const selected = runs.find((run) => run.id === selectedId);
  const selectedDetails = details?.id === selectedId ? details : null;
  const result = selectedDetails?.result;

  async function submit(design: ChallengeDesign) {
    setPending(true);
    setActionError("");
    try {
      const run = await simulationApi.submit({ design });
      setRuns((current) => [run, ...current.filter((saved) => saved.id !== run.id)]);
      setSelectedId(run.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Start fehlgeschlagen.");
    } finally {
      setPending(false);
    }
  }

  async function cancel() {
    if (!selected) return;
    setPending(true);
    setActionError("");
    try {
      const run = await simulationApi.cancel(selected.id);
      setRuns((current) => current.map((saved) => (saved.id === run.id ? run : saved)));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Abbruch fehlgeschlagen.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="w-full max-w-3xl">
      <CardHeader>
        <CardTitle>Simulationen</CardTitle>
        <CardDescription role="status">
          {ready === null
            ? "Verbindung zum Backend wird geprüft …"
            : ready
              ? "MULTI-IFE ist bereit."
              : "MULTI-IFE ist nicht eingerichtet. Executable und Tabellen prüfen."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {connectionError && (
          <p role="alert" className="text-sm text-destructive">
            {connectionError}
          </p>
        )}
        <ChallengeDesignForm ready={ready === true} pending={pending} onSubmit={submit} />
        {actionError && (
          <p role="alert" className="text-sm text-destructive">
            {actionError}
          </p>
        )}

        <div className="space-y-2">
          <Label htmlFor="simulation-run">Gespeicherte Läufe</Label>
          <Select value={selectedId ?? ""} onValueChange={setSelectedId} disabled={!runs.length}>
            <SelectTrigger id="simulation-run" className="w-full">
              <SelectValue placeholder="Noch keine Läufe" />
            </SelectTrigger>
            <SelectContent>
              {runs.map((run) => (
                <SelectItem key={run.id} value={run.id}>
                  {run.source === "challenge"
                    ? "Challenge-Design"
                    : run.source === "custom"
                      ? "Eigene Eingabe"
                      : run.source}{" "}
                  · {new Date(run.created_at).toLocaleString("de-DE")} · {run.id.slice(0, 8)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selected && (
          <section aria-label="Laufdetails" className="space-y-4 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-sm font-medium">
                {statusLabels[selected.status]}
              </p>
              {isActive(selected.status) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={cancel}
                  disabled={pending || selected.status === "cancelling"}
                >
                  Lauf abbrechen
                </Button>
              )}
            </div>
            <p className="break-all font-mono text-xs text-muted-foreground">{selected.id}</p>
            {selected.error && (
              <p role="alert" className="text-sm text-destructive">
                {selected.error}
              </p>
            )}
            {result && (
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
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
            )}
            <p className="text-sm text-muted-foreground">
              {selected.challenge_validated
                ? "Challenge-Vorgaben validiert."
                : "Challenge-Vorgaben nicht validiert. Ein abgeschlossener Lauf bestätigt nur Ausführung und Auswertung."}
            </p>
            <details>
              <summary className="cursor-pointer text-sm font-medium">Simulationsprotokoll</summary>
              {selectedDetails?.truncated && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Nur die letzten 64 KiB werden angezeigt.
                </p>
              )}
              <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs">
                {selectedDetails?.log || "Noch kein Protokoll verfügbar."}
              </pre>
            </details>
          </section>
        )}
      </CardContent>
    </Card>
  );
}
