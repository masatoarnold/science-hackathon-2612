import { useEffect, useRef, useState } from "react";

import { ChallengeDesignForm } from "@/components/ChallengeDesignForm";
import { ExperimentDashboard } from "@/components/ExperimentDashboard";
import { ExperimentDetails } from "@/components/ExperimentDetails";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign } from "@/lib/challenge-design";
import { simulationApi, type SimulationRun } from "@/lib/simulation-api";

type ExperimentView = { page: "dashboard" } | { page: "new" } | { page: "details"; id: string };

export function SimulationPanel() {
  const [view, setView] = useState<ExperimentView>({ page: "dashboard" });
  const [ready, setReady] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pending, setPending] = useState(false);
  const runRevision = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      const revision = runRevision.current;
      try {
        const [health, saved] = await Promise.all([
          simulationApi.health(controller.signal),
          simulationApi.list(controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setReady(health.simulator_ready);
        // Do not overwrite local submissions or cancellations with an older snapshot.
        if (revision === runRevision.current) setRuns(saved.runs);
        setConnectionError("");
      } catch (error) {
        if (controller.signal.aborted) return;
        setReady(null);
        setConnectionError(
          error instanceof Error ? error.message : "Aktualisierung fehlgeschlagen.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(refresh, 1000);
        }
      }
    }

    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  function navigate(nextView: ExperimentView) {
    setActionError("");
    setView(nextView);
  }

  async function submit(design: ChallengeDesign) {
    setPending(true);
    setActionError("");
    try {
      const run = await simulationApi.submit({ design });
      runRevision.current += 1;
      setRuns((current) => [run, ...current.filter((saved) => saved.id !== run.id)]);
      setView({ page: "details", id: run.id });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Start fehlgeschlagen.");
    } finally {
      setPending(false);
    }
  }

  async function cancel(id: string) {
    setPending(true);
    setActionError("");
    try {
      const run = await simulationApi.cancel(id);
      runRevision.current += 1;
      setRuns((current) => current.map((saved) => (saved.id === run.id ? run : saved)));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Abbruch fehlgeschlagen.");
    } finally {
      setPending(false);
    }
  }

  const selected = view.page === "details" ? runs.find((run) => run.id === view.id) : undefined;

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        {view.page !== "dashboard" && (
          <Button type="button" variant="outline" onClick={() => navigate({ page: "dashboard" })}>
            Zur Übersicht
          </Button>
        )}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-2xl font-semibold tracking-tight outline-none"
            >
              {view.page === "dashboard"
                ? "Experimente"
                : view.page === "new"
                  ? "Neues Experiment"
                  : `Experiment ${view.id.slice(0, 8)}`}
            </h1>
            <p role="status" className="text-sm text-muted-foreground">
              {loading
                ? "Verbindung zum Backend wird geprüft …"
                : connectionError
                  ? "Keine Verbindung zum Backend."
                  : ready
                    ? "MULTI-IFE ist bereit."
                    : "MULTI-IFE ist nicht eingerichtet. Executable und Tabellen prüfen."}
            </p>
          </div>
          {view.page !== "new" && (
            <Button type="button" onClick={() => navigate({ page: "new" })} disabled={pending}>
              Neues Experiment
            </Button>
          )}
        </div>
      </header>

      {connectionError && (
        <p role="alert" className="text-sm text-destructive">
          {connectionError}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}

      {view.page === "dashboard" && (
        <ExperimentDashboard
          runs={runs}
          loading={loading}
          pending={pending}
          onSelect={(id) => navigate({ page: "details", id })}
          onCancel={(id) => void cancel(id)}
        />
      )}
      {view.page === "new" && (
        <Card className="mx-auto w-full max-w-3xl">
          <CardHeader>
            <CardTitle>
              <h2>Simulationsparameter</h2>
            </CardTitle>
            <CardDescription>
              Challenge-Design konfigurieren und als neues Experiment starten.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChallengeDesignForm ready={ready === true} pending={pending} onSubmit={submit} />
          </CardContent>
        </Card>
      )}
      {view.page === "details" &&
        (selected ? (
          <ExperimentDetails
            key={selected.id}
            run={selected}
            ready={ready === true}
            pending={pending}
            onSubmit={submit}
            onCancel={(id) => void cancel(id)}
          />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {loading
              ? "Experiment wird geladen …"
              : "Dieses Experiment ist nicht verfügbar. Bitte zur Übersicht zurückkehren."}
          </p>
        ))}
    </div>
  );
}
