import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, PanelLeft, PanelRight } from "lucide-react";

import { ChallengeDesignForm } from "@/components/ChallengeDesignForm";
import { CompressionProgress } from "@/components/CompressionProgress";
import { ExperimentDetails } from "@/components/ExperimentDetails";
import { ExperimentHistory } from "@/components/ExperimentHistory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign } from "@/lib/challenge-design";
import { isActive, simulationApi, type SimulationRun } from "@/lib/simulation-api";

export function SimulationPanel() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [actionError, setActionError] = useState("");
  const [submissionStatus, setSubmissionStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [parametersOpen, setParametersOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wavelength, setWavelength] = useState(351);
  const [draftSource, setDraftSource] = useState<{ design: ChallengeDesign; runId: string } | null>(
    null,
  );
  const [draftIsDirty, setDraftIsDirty] = useState(false);
  const [designs, setDesigns] = useState<Record<string, ChallengeDesign>>({});
  const [designErrors, setDesignErrors] = useState<Record<string, string>>({});
  const [designRetry, setDesignRetry] = useState(0);
  const designCache = useRef(new Map<string, ChallengeDesign>());
  const runRevision = useRef(0);
  const detailsHeadingRef = useRef<HTMLHeadingElement>(null);
  const parametersHeadingRef = useRef<HTMLHeadingElement>(null);
  const parametersToggleRef = useRef<HTMLButtonElement>(null);
  const historyToggleRef = useRef<HTMLButtonElement>(null);
  const detailsToggleRef = useRef<HTMLButtonElement>(null);
  const chronologicalRuns = useMemo(
    () =>
      [...runs].sort(
        (first, second) =>
          first.created_at.localeCompare(second.created_at) || first.id.localeCompare(second.id),
      ),
    [runs],
  );
  const challengeRunIds = chronologicalRuns
    .filter((run) => run.source === "challenge")
    .map((run) => run.id)
    .join(",");
  const selected = runs.find((run) => run.id === selectedId);
  const showDetails = detailsOpen && !!selected;

  useEffect(() => {
    if (showDetails) detailsHeadingRef.current?.focus();
  }, [selectedId, showDetails]);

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

  useEffect(() => {
    const controller = new AbortController();
    const ids = challengeRunIds ? challengeRunIds.split(",") : [];
    setDesignErrors({});
    // Saved designs are immutable. Cache them rather than reloading them on every poll.
    for (const id of ids) {
      if (designCache.current.has(id)) continue;
      void simulationApi
        .design(id, controller.signal)
        .then(({ design }) => {
          if (controller.signal.aborted) return;
          designCache.current.set(id, design);
          setDesigns((current) => ({ ...current, [id]: design }));
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setDesignErrors((current) => ({
            ...current,
            [id]:
              error instanceof Error ? error.message : "Parameter konnten nicht geladen werden.",
          }));
        });
    }
    return () => controller.abort();
  }, [challengeRunIds, designRetry]);

  function selectRun(id: string) {
    setActionError("");
    setSelectedId(id);
    setDetailsOpen(true);
    const design = designCache.current.get(id);
    if (design) setWavelength(design.wavelength_nm);
  }

  function prepareRun() {
    setParametersOpen(true);
    setActionError("");
    requestAnimationFrame(() => parametersHeadingRef.current?.focus());
  }

  function useParameters(run: SimulationRun) {
    const design = designs[run.id];
    if (!design || pending) return;
    if (
      draftIsDirty &&
      !window.confirm("Ungestartete Parameteränderungen durch die Parameter dieses Laufs ersetzen?")
    )
      return;
    setDraftSource({ design: structuredClone(design), runId: run.id });
    setDraftIsDirty(false);
    prepareRun();
  }

  async function submit(plannedDesigns: ChallengeDesign[]) {
    if (pending || !plannedDesigns.length) return;
    setPending(true);
    setActionError("");
    setSubmissionStatus("");
    let submitted = 0;
    let submitting = false;
    try {
      const availableSlots = Math.max(0, 32 - runs.filter((run) => isActive(run.status)).length);
      if (plannedDesigns.length > availableSlots) {
        throw new Error(
          `Nur ${availableSlots} freie Plätze in der Warteschlange; weniger Läufe wählen oder aktive Läufe abwarten.`,
        );
      }
      if (plannedDesigns.length > 1) {
        for (const [index, design] of plannedDesigns.entries()) {
          setSubmissionStatus(`Eingabeprüfung ${index + 1}/${plannedDesigns.length} …`);
          try {
            await simulationApi.validateDesign(design);
          } catch (error) {
            throw new Error(
              `Stichprobe ${index + 1}: ${error instanceof Error ? error.message : "Eingabeprüfung fehlgeschlagen."}`,
            );
          }
        }
      }
      submitting = true;
      let lastRun: SimulationRun | undefined;
      for (const design of plannedDesigns) {
        setSubmissionStatus(`${submitted}/${plannedDesigns.length} Läufe eingereiht …`);
        const run = await simulationApi.submit({ design });
        submitted++;
        runRevision.current += 1;
        designCache.current.set(run.id, design);
        setDesigns((current) => ({ ...current, [run.id]: design }));
        setRuns((current) => [run, ...current.filter((saved) => saved.id !== run.id)]);
        lastRun = run;
      }
      setDraftIsDirty(false);
      setWavelength(plannedDesigns[0]!.wavelength_nm);
      if (lastRun) selectRun(lastRun.id);
      setSubmissionStatus(`${submitted} ${submitted === 1 ? "Lauf" : "Läufe"} eingereiht.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Start fehlgeschlagen.";
      setSubmissionStatus("");
      setActionError(
        submitting
          ? `${submitted}/${plannedDesigns.length} Läufe bestätigt. ${message} Bereits eingereihte Läufe bleiben erhalten. Bei Verbindungsfehlern vor erneutem Start den Laufverlauf prüfen.`
          : message,
      );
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

  const columns = [
    parametersOpen && "minmax(360px, 1.2fr)",
    historyOpen && "minmax(240px, 0.65fr)",
    showDetails && "minmax(360px, 1.15fr)",
  ]
    .filter(Boolean)
    .join(" ");
  const sourceNumber = draftSource
    ? chronologicalRuns.findIndex((run) => run.id === draftSource.runId) + 1
    : 0;
  const designsLoading = chronologicalRuns.some(
    (run) => run.source === "challenge" && !designs[run.id] && !designErrors[run.id],
  );
  const activeCount = runs.filter((run) => isActive(run.status)).length;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">DT-Kompression</h1>
          <p className="text-sm text-muted-foreground">
            Parameter variieren. Läufe vergleichen. ρ̄R maximieren.
          </p>
        </div>
        <div className="space-y-2 text-sm sm:text-right">
          <Badge variant={ready && !connectionError ? "secondary" : "outline"}>
            {loading
              ? "Verbindung wird geprüft …"
              : connectionError
                ? "Backend nicht erreichbar"
                : ready
                  ? "MULTI-IFE bereit"
                  : "MULTI-IFE nicht eingerichtet"}
          </Badge>
          <p className="text-xs text-muted-foreground">
            {runs.length} Läufe · {activeCount} aktiv · Simulation bis 100 ns
          </p>
        </div>
      </header>

      <nav aria-label="Arbeitsbereiche" className="flex flex-wrap gap-2">
        <Button
          ref={parametersToggleRef}
          type="button"
          size="sm"
          variant={parametersOpen ? "secondary" : "outline"}
          aria-expanded={parametersOpen}
          aria-controls="parameters-pane"
          onClick={() => setParametersOpen((open) => !open)}
        >
          <PanelLeft aria-hidden="true" /> Übersicht & Parameter
        </Button>
        <Button
          ref={historyToggleRef}
          type="button"
          size="sm"
          variant={historyOpen ? "secondary" : "outline"}
          aria-expanded={historyOpen}
          aria-controls="history-pane"
          onClick={() => setHistoryOpen((open) => !open)}
        >
          <ChevronDown aria-hidden="true" /> Laufverlauf
        </Button>
        <Button
          ref={detailsToggleRef}
          type="button"
          size="sm"
          variant={showDetails ? "secondary" : "outline"}
          disabled={!selected}
          aria-expanded={showDetails}
          aria-controls="details-pane"
          onClick={() => setDetailsOpen((open) => !open)}
        >
          <PanelRight aria-hidden="true" /> Laufdetails
        </Button>
      </nav>

      {connectionError && (
        <p role="alert" className="text-sm text-destructive">
          {connectionError}
        </p>
      )}
      {!loading && !connectionError && ready === false && (
        <p role="status" className="text-sm text-muted-foreground">
          Executable und Materialtabellen prüfen, bevor ein Lauf gestartet werden kann.
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground empty:hidden">
        {submissionStatus}
      </p>
      {Object.keys(designErrors).length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert" className="text-destructive">
            Für {Object.keys(designErrors).length} Läufe fehlen gespeicherte Parameter. Diese Läufe
            fehlen im Graphen.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDesignRetry((current) => current + 1)}
          >
            Parameter erneut laden
          </Button>
        </div>
      )}

      <div
        className="grid items-start gap-4 xl:grid-cols-(--workspace-columns)"
        style={{ "--workspace-columns": columns || "1fr" } as CSSProperties}
      >
        <section
          id="parameters-pane"
          aria-labelledby="parameters-title"
          hidden={!parametersOpen}
          className="min-w-0 xl:sticky xl:top-4"
        >
          <Card className="gap-4">
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <CardTitle>
                  <h2
                    ref={parametersHeadingRef}
                    tabIndex={-1}
                    id="parameters-title"
                    className="outline-none"
                  >
                    Übersicht & Parameter
                  </h2>
                </CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Übersicht und Parameter einklappen"
                  onClick={() => {
                    setParametersOpen(false);
                    parametersToggleRef.current?.focus();
                  }}
                >
                  <PanelLeft aria-hidden="true" />
                </Button>
              </div>
              <CardDescription>
                Feste Vorgaben: höchstens 330 TW · Pulsfenster 0–15 ns.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 xl:max-h-[calc(100dvh-19rem)] xl:overflow-y-auto">
              <CompressionProgress
                runs={chronologicalRuns}
                designs={designs}
                wavelength={wavelength}
                selectedId={showDetails ? selectedId : null}
                loading={loading || designsLoading}
                onWavelengthChange={setWavelength}
                onSelect={selectRun}
              />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Nächsten Lauf vorbereiten</h3>
                <p className="text-xs text-muted-foreground">
                  {draftSource
                    ? `Vorlage: Lauf ${sourceNumber || draftSource.runId.slice(0, 8)}.`
                    : "Vorlage: Challenge-Startwerte."}{" "}
                  {draftIsDirty
                    ? "Ungestartete Änderungen."
                    : "Jeder Start erzeugt einen eigenen Lauf."}
                </p>
              </div>
              <ChallengeDesignForm
                ready={ready === true}
                pending={pending}
                initialDesign={draftSource?.design}
                onDirtyChange={setDraftIsDirty}
                onSubmit={submit}
              />
            </CardContent>
          </Card>
        </section>

        <section
          id="history-pane"
          aria-labelledby="experiment-history-title"
          hidden={!historyOpen}
          className="min-w-0 xl:sticky xl:top-4"
        >
          <ExperimentHistory
            runs={chronologicalRuns}
            designs={designs}
            loading={loading}
            selectedId={selectedId}
            detailsOpen={showDetails}
            onSelect={selectRun}
            onNew={prepareRun}
            onCollapse={() => {
              setHistoryOpen(false);
              historyToggleRef.current?.focus();
            }}
          />
        </section>

        <section
          id="details-pane"
          aria-labelledby="run-details-title"
          hidden={!showDetails}
          className="min-w-0 xl:sticky xl:top-4"
        >
          {selected && showDetails && (
            <ExperimentDetails
              key={selected.id}
              run={selected}
              number={chronologicalRuns.findIndex((run) => run.id === selected.id) + 1}
              design={designs[selected.id]}
              designError={designErrors[selected.id]}
              pending={pending}
              headingRef={detailsHeadingRef}
              onUseParameters={() => useParameters(selected)}
              onCancel={(id) => void cancel(id)}
              onClose={() => {
                setDetailsOpen(false);
                detailsToggleRef.current?.focus();
              }}
            />
          )}
        </section>
      </div>
      {!parametersOpen && !historyOpen && !showDetails && (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          Alle Bereiche sind eingeklappt. Oben einen Arbeitsbereich öffnen.
        </p>
      )}
    </div>
  );
}
