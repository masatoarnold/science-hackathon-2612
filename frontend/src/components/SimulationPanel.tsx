import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, PanelLeft, PanelRight } from "lucide-react";

import { ChallengeDesignForm } from "@/components/ChallengeDesignForm";
import { CompressionProgress } from "@/components/CompressionProgress";
import { DashboardOverview } from "@/components/DashboardOverview";
import { ExperimentDetails } from "@/components/ExperimentDetails";
import { ExperimentHistory } from "@/components/ExperimentHistory";
import { WorkspacePane } from "@/components/WorkspacePane";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign, DesignConfiguration } from "@/lib/challenge-design";
import {
  hasComparableCompression,
  isActive,
  simulationApi,
  type SimulationRun,
} from "@/lib/simulation-api";
import {
  recenterSamplingRanges,
  sampleDesigns,
  samplingParameters,
  type SobolSamplingPlan,
} from "@/lib/sobol-sampling";
import { refinementDesignKey } from "../lib/local-refinement";

export function SimulationPanel({ dashboard = false }: { dashboard?: boolean }) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [configuration, setConfiguration] = useState<DesignConfiguration | null>(null);
  const [configurationError, setConfigurationError] = useState("");
  const [configurationRetry, setConfigurationRetry] = useState(0);
  const [actionError, setActionError] = useState("");
  const [submissionStatus, setSubmissionStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [optimizationActive, setOptimizationActive] = useState(false);
  const submissionController = useRef<AbortController | null>(null);
  const [parametersOpen, setParametersOpen] = useState(!dashboard);
  const [historyOpen, setHistoryOpen] = useState(!dashboard);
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
  const priorDesignIds = chronologicalRuns
    .filter(
      (run) => run.source === "challenge" && (run.status === "completed" || isActive(run.status)),
    )
    .map((run) => run.id)
    .join(",");
  const existingRefinementDesigns = useMemo(
    () =>
      new Set(
        priorDesignIds
          .split(",")
          .flatMap((id) => (designs[id] ? [refinementDesignKey(designs[id])] : [])),
      ),
    [designs, priorDesignIds],
  );
  const selected = runs.find((run) => run.id === selectedId);
  const showDetails = detailsOpen && !!selected;

  useEffect(() => () => submissionController.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    setConfigurationError("");
    simulationApi
      .designConfiguration(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setConfiguration(loaded);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setConfigurationError(
            error instanceof Error
              ? error.message
              : "Design-Konfiguration konnte nicht geladen werden.",
          );
        }
      });
    return () => controller.abort();
  }, [configurationRetry]);

  useEffect(() => {
    if (!optimizationActive && !draftIsDirty) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [optimizationActive, draftIsDirty]);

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

  function rememberRun(run: SimulationRun) {
    runRevision.current += 1;
    setRuns((current) => [run, ...current.filter((saved) => saved.id !== run.id)]);
  }

  async function queueDesign(design: ChallengeDesign) {
    const run = await simulationApi.submit({ design });
    designCache.current.set(run.id, design);
    setDesigns((current) => ({ ...current, [run.id]: design }));
    rememberRun(run);
    return run;
  }

  async function bestPreviousDesign(
    history: SimulationRun[],
    reference: ChallengeDesign,
    sampling: SobolSamplingPlan,
    signal: AbortSignal,
  ): Promise<{ design: ChallengeDesign; runId: string } | null> {
    const fixedParameters = samplingParameters(reference, sampling.configuration).filter(
      (parameter) => !sampling.ranges[parameter.id],
    );
    const candidates = history
      .filter((run) => {
        const value = run.summary?.compression?.value_g_cm2;
        return (
          run.source === "challenge" &&
          run.status === "completed" &&
          hasComparableCompression(run.summary) &&
          value !== undefined &&
          Number.isFinite(value) &&
          value >= 0
        );
      })
      .sort(
        (first, second) =>
          second.summary!.compression!.value_g_cm2 - first.summary!.compression!.value_g_cm2 ||
          first.created_at.localeCompare(second.created_at) ||
          first.id.localeCompare(second.id),
      );
    for (const run of candidates) {
      signal.throwIfAborted();
      let design = designCache.current.get(run.id);
      if (!design) {
        ({ design } = await simulationApi.design(run.id, signal));
        designCache.current.set(run.id, design);
        setDesigns((current) => ({ ...current, [run.id]: design! }));
      }
      const candidateParameters = samplingParameters(design, sampling.configuration);
      if (
        fixedParameters.every((parameter) =>
          candidateParameters.some(
            (candidate) => candidate.id === parameter.id && candidate.value === parameter.value,
          ),
        ) &&
        design.wavelength_nm === reference.wavelength_nm &&
        design.fuel_material === reference.fuel_material &&
        design.ablator_layers.length === reference.ablator_layers.length &&
        design.ablator_layers.every(
          (layer, index) => layer.material === reference.ablator_layers[index]!.material,
        )
      ) {
        return { design, runId: run.id };
      }
    }
    return null;
  }

  async function submit(design: ChallengeDesign, sampling?: SobolSamplingPlan) {
    if (pending || submissionController.current) return;
    const controller = new AbortController();
    submissionController.current = controller;
    setPending(true);
    setOptimizationActive(!!sampling);
    setActionError("");
    setSubmissionStatus("");
    const count = sampling?.count ?? 1;
    let submitted = 0;
    let submitting = false;
    try {
      for (let index = 0; index < count; index++) {
        controller.signal.throwIfAborted();
        let nextDesign = design;
        let source = "Formularwerte";
        if (sampling) {
          setSubmissionStatus(`Lauf ${index + 1}/${count}: beste Vorlage suchen …`);
          const history = await simulationApi.list(controller.signal);
          if (history.runs.filter((run) => isActive(run.status)).length >= 32) {
            throw new Error("Warteschlange voll; aktive Läufe abwarten.");
          }
          const best = await bestPreviousDesign(history.runs, design, sampling, controller.signal);
          const ranges = best
            ? recenterSamplingRanges(best.design, sampling.ranges, sampling.configuration, design)
            : sampling.ranges;
          // Fixed fields always come from the form, not a previous run.
          nextDesign = sampleDesigns(design, ranges, count, sampling.configuration, index)[0]!;
          source = best ? `Bestwert aus Lauf ${best.runId.slice(0, 8)}` : source;
          setSubmissionStatus(`Lauf ${index + 1}/${count}: Eingabeprüfung · ${source} …`);
          await simulationApi.validateDesign(nextDesign, controller.signal);
        }
        controller.signal.throwIfAborted();
        submitting = true;
        // Let an in-flight POST finish so stopping cannot hide an accepted backend run.
        let run = await queueDesign(nextDesign);
        submitted++;
        setDraftIsDirty(false);
        setWavelength(design.wavelength_nm);
        selectRun(run.id);
        if (!sampling) break;
        setSubmissionStatus(`Lauf ${index + 1}/${count} läuft · ${source}. Warte auf Ergebnis …`);
        while (isActive(run.status)) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          controller.signal.throwIfAborted();
          run = await simulationApi.get(run.id, controller.signal);
          rememberRun(run);
        }
        if (run.status !== "completed") {
          throw new Error(
            `Lauf ${run.id.slice(0, 8)} nicht abgeschlossen. ${run.error ?? "Lauffolge beendet."}`,
          );
        }
      }
      controller.signal.throwIfAborted();
      setSubmissionStatus(
        sampling ? `${submitted}/${count} adaptive Läufe abgeschlossen.` : "1 Lauf eingereiht.",
      );
    } catch (error) {
      if (controller.signal.aborted) {
        setSubmissionStatus(
          `Optimierung gestoppt · ${submitted}/${count} Läufe gestartet. Ein aktiver Backend-Lauf läuft weiter.`,
        );
      } else {
        const message = error instanceof Error ? error.message : "Start fehlgeschlagen.";
        setSubmissionStatus("");
        setActionError(
          submitting
            ? `${submitted}/${count} Läufe bestätigt. ${message} Keine weiteren automatischen Starts. Bereits eingereihte Läufe bleiben erhalten. Bei Verbindungsfehlern vor erneutem Start den Laufverlauf prüfen.`
            : message,
        );
      }
    } finally {
      submissionController.current = null;
      setOptimizationActive(false);
      setPending(false);
    }
  }

  async function queueRefinement(planned: ChallengeDesign[]) {
    if (pending || submissionController.current || !planned.length) return;
    const controller = new AbortController();
    submissionController.current = controller;
    setPending(true);
    setActionError("");
    setSubmissionStatus("");
    let submitted = 0;
    let posting = false;
    try {
      const { runs: latest } = await simulationApi.list(controller.signal);
      const available = Math.max(0, 32 - latest.filter((run) => isActive(run.status)).length);
      if (planned.length > available) {
        throw new Error(
          `Nur ${available} freie Plätze in der Warteschlange. Weniger Parameter wählen oder aktive Läufe abwarten.`,
        );
      }
      for (const [index, design] of planned.entries()) {
        setSubmissionStatus(`Verfeinerung · Eingabeprüfung ${index + 1}/${planned.length} …`);
        try {
          await simulationApi.validateDesign(design, controller.signal);
        } catch (error) {
          throw new Error(
            `Punkt ${index + 1}: ${error instanceof Error ? error.message : "Eingabeprüfung fehlgeschlagen."}`,
          );
        }
      }
      for (const design of planned) {
        controller.signal.throwIfAborted();
        posting = true;
        setSubmissionStatus(`Verfeinerung · ${submitted}/${planned.length} Läufe eingereiht …`);
        await queueDesign(design);
        submitted++;
      }
      setSubmissionStatus(
        `Verfeinerung · ${submitted} ${submitted === 1 ? "Lauf" : "Läufe"} eingereiht.`,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Start fehlgeschlagen.";
      setSubmissionStatus("");
      setActionError(
        posting
          ? `${submitted}/${planned.length} Läufe bestätigt. ${message} Vor einem erneuten Start den Laufverlauf prüfen.`
          : message,
      );
    } finally {
      submissionController.current = null;
      setPending(false);
    }
  }

  async function startScoring(id: string) {
    if (pending) return;
    setPending(true);
    setActionError("");
    setSubmissionStatus("");
    try {
      const run = await simulationApi.startScoring(id);
      rememberRun(run);
      selectRun(run.id);
      setSubmissionStatus("Lokaler Scoring-Lauf eingereiht.");
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Scoring-Lauf konnte nicht gestartet werden.",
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
    showDetails && "minmax(360px, 1.15fr)",
    "minmax(320px, 0.9fr)",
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
  const detailsPane = (
    <WorkspacePane
      dashboard={dashboard}
      id="details-pane"
      labelledBy="run-details-title"
      title="Laufdetails"
      description={
        selected
          ? `Lauf ${chronologicalRuns.findIndex((run) => run.id === selected.id) + 1} · Ergebnisse, Parameterübernahme, Abbruch und Protokoll.`
          : "Zuerst einen Lauf im Graphen oder Laufverlauf auswählen."
      }
      open={showDetails}
      disabled={!selected}
      onToggle={() => setDetailsOpen((open) => !open)}
      toggleRef={detailsToggleRef}
    >
      {selected && showDetails && (
        <ExperimentDetails
          key={selected.id}
          run={selected}
          number={chronologicalRuns.findIndex((run) => run.id === selected.id) + 1}
          design={designs[selected.id]}
          designError={designErrors[selected.id]}
          configuration={configuration}
          existingRefinementDesigns={existingRefinementDesigns}
          pending={pending}
          ready={ready === true}
          headingRef={detailsHeadingRef}
          onUseParameters={() => useParameters(selected)}
          onStartScoring={() => void startScoring(selected.id)}
          onRefine={(planned) => void queueRefinement(planned)}
          onCancel={(id) => void cancel(id)}
          onClose={
            dashboard
              ? undefined
              : () => {
                  setDetailsOpen(false);
                  detailsToggleRef.current?.focus();
                }
          }
        />
      )}
    </WorkspacePane>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {dashboard ? "DT-Kompression · Dashboard" : "DT-Kompression"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Parameter variieren. Läufe vergleichen. ρ̄R maximieren.
          </p>
        </div>
        <div className="space-y-2 text-sm sm:text-right">
          <nav aria-label="Ansicht">
            <Button asChild variant="outline" size="sm">
              <a href={dashboard ? "/" : "/dashboard"}>
                {dashboard ? "Zur Arbeitsansicht" : "Zum Dashboard"}
              </a>
            </Button>
          </nav>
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

      {!dashboard && (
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
            <PanelLeft aria-hidden="true" /> Parameter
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
      )}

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
      {optimizationActive && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Button
            type="button"
            variant="outline"
            onClick={() => submissionController.current?.abort()}
          >
            Optimierung stoppen
          </Button>
          <span className="text-muted-foreground">
            Keine weiteren Starts; ein aktiver Backend-Lauf läuft weiter. Seite geöffnet lassen.
          </span>
        </div>
      )}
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

      {dashboard && (
        <DashboardOverview
          runs={chronologicalRuns}
          designs={designs}
          loading={loading}
          designsLoading={designsLoading}
          wavelength={wavelength}
          selectedId={showDetails ? selectedId : null}
          onWavelengthChange={setWavelength}
          onSelect={selectRun}
        />
      )}

      <div
        className={
          dashboard ? "space-y-4" : "grid items-start gap-4 xl:grid-cols-(--workspace-columns)"
        }
        style={
          dashboard ? undefined : ({ "--workspace-columns": columns || "1fr" } as CSSProperties)
        }
      >
        <WorkspacePane
          dashboard={dashboard}
          id="parameters-pane"
          labelledBy="parameters-title"
          title="Parameter & Sobol"
          description={
            draftIsDirty
              ? "Ungestartete Änderungen · Entwurf bleibt beim Einklappen erhalten."
              : "Einzellauf oder adaptive Sobol-Lauffolge vorbereiten und starten."
          }
          open={parametersOpen}
          onToggle={() => setParametersOpen((open) => !open)}
          toggleRef={parametersToggleRef}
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
                    {dashboard ? "Nächsten Lauf vorbereiten" : "Parameter"}
                  </h2>
                </CardTitle>
                {!dashboard && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Parameter einklappen"
                    onClick={() => {
                      setParametersOpen(false);
                      parametersToggleRef.current?.focus();
                    }}
                  >
                    <PanelLeft aria-hidden="true" />
                  </Button>
                )}
              </div>
              <CardDescription>
                Feste Vorgaben: höchstens 330 TW · Pulsfenster 0–15 ns.
              </CardDescription>
            </CardHeader>
            {/* Contain absolutely positioned form controls within the scrolling panel. */}
            <CardContent
              className={
                dashboard
                  ? "relative space-y-5"
                  : "relative space-y-5 xl:max-h-[calc(100dvh-19rem)] xl:overflow-y-auto"
              }
            >
              <div className="space-y-1">
                {!dashboard && <h3 className="text-sm font-semibold">Nächsten Lauf vorbereiten</h3>}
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
                configuration={configuration}
                loadError={configurationError}
                onRetryConfiguration={() => setConfigurationRetry((attempt) => attempt + 1)}
                ready={ready === true}
                pending={pending}
                initialDesign={draftSource?.design}
                onDirtyChange={setDraftIsDirty}
                onSubmit={submit}
              />
            </CardContent>
          </Card>
        </WorkspacePane>

        {!dashboard && detailsPane}

        <div
          className={
            dashboard
              ? undefined
              : "flex min-w-0 flex-col gap-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:w-full xl:max-w-2xl xl:justify-self-end xl:[&>section]:static xl:[&>section]:min-h-0 xl:[&>section]:overflow-y-auto"
          }
        >
          {!dashboard && (
            <Card className="shrink-0">
              <CardContent>
                <CompressionProgress
                  runs={chronologicalRuns}
                  designs={designs}
                  wavelength={wavelength}
                  selectedId={showDetails ? selectedId : null}
                  loading={loading || designsLoading}
                  compactControls
                  onWavelengthChange={setWavelength}
                  onSelect={selectRun}
                />
              </CardContent>
            </Card>
          )}
          <WorkspacePane
            dashboard={dashboard}
            id="history-pane"
            labelledBy="experiment-history-title"
            title="Laufverlauf"
            description={`${runs.length} Läufe · Lauf auswählen, um Ergebnisse, Parameter und Protokoll zu öffnen.`}
            open={historyOpen}
            onToggle={() => setHistoryOpen((open) => !open)}
            toggleRef={historyToggleRef}
          >
            <ExperimentHistory
              runs={chronologicalRuns}
              designs={designs}
              loading={loading}
              selectedId={selectedId}
              detailsOpen={showDetails}
              onSelect={selectRun}
              scrollable={dashboard}
              onNew={dashboard ? undefined : prepareRun}
              onCollapse={
                dashboard
                  ? undefined
                  : () => {
                      setHistoryOpen(false);
                      historyToggleRef.current?.focus();
                    }
              }
            />
          </WorkspacePane>
        </div>
        {dashboard && detailsPane}
      </div>
    </div>
  );
}
