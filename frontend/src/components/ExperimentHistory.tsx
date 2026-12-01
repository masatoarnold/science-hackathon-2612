import { ChevronDown, Pin, Plus } from "lucide-react";

import { ExperimentStatusBadge } from "@/components/ExperimentStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign } from "@/lib/challenge-design";
import type { SimulationRun } from "@/lib/simulation-api";

export function ExperimentHistory({
  runs,
  designs = {},
  loading,
  selectedId,
  detailsOpen = false,
  scrollable = true,
  onSelect,
  onNew,
  onCollapse,
}: {
  runs: SimulationRun[];
  designs?: Record<string, ChallengeDesign>;
  loading: boolean;
  selectedId?: string | null;
  detailsOpen?: boolean;
  scrollable?: boolean;
  onSelect: (id: string) => void;
  onNew?: () => void;
  onCollapse?: () => void;
}) {
  const chronologicalRuns = [...runs].sort(
    (first, second) =>
      first.created_at.localeCompare(second.created_at) || first.id.localeCompare(second.id),
  );
  const history = chronologicalRuns
    .map((run, index) => ({ run, number: index + 1 }))
    .reverse()
    .sort((first, second) => Number(!!second.run.pinned) - Number(!!first.run.pinned));

  return (
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle>
              <h2 id="experiment-history-title">Laufverlauf</h2>
            </CardTitle>
            <Badge variant="secondary" aria-label={`${runs.length} Läufe`}>
              {runs.length}
            </Badge>
          </div>
          {onCollapse && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Laufverlauf einklappen"
              onClick={onCollapse}
            >
              <ChevronDown aria-hidden="true" />
            </Button>
          )}
        </div>
        <CardDescription>Lauf auswählen, um Ergebnisse und Parameter zu öffnen.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          className={scrollable ? "xl:max-h-[calc(100dvh-23rem)] xl:overflow-y-auto" : undefined}
        >
          {history.length === 0 ? (
            <p role="status" className="py-8 text-center text-sm text-muted-foreground">
              {loading
                ? "Läufe werden geladen …"
                : "Noch keine Läufe. Parameter festlegen und die erste Simulation starten."}
            </p>
          ) : (
            <ol reversed className="space-y-2" aria-label="Simulationsläufe, angeheftete zuerst">
              {history.map(({ run, number }) => {
                const design = designs[run.id];
                const compression = run.status === "completed" ? run.summary?.compression : null;
                const selected = detailsOpen && run.id === selectedId;
                return (
                  <li key={run.id} value={number}>
                    <button
                      type="button"
                      aria-label={`Lauf ${number}, ${run.id.slice(0, 8)}${run.pinned ? ", angeheftet" : ""}: Details öffnen`}
                      aria-pressed={selected}
                      aria-controls="details-pane"
                      onClick={() => onSelect(run.id)}
                      className={`w-full space-y-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected || run.pinned ? "border-primary bg-accent" : "bg-background hover:bg-muted/50"}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                          Lauf {number}
                          {run.pinned && (
                            <Badge variant="outline">
                              <Pin aria-hidden="true" /> Angeheftet
                            </Badge>
                          )}
                        </span>
                        <ExperimentStatusBadge status={run.status} />
                      </div>
                      <div className="text-xs text-muted-foreground">
                        <p>
                          {design
                            ? `${design.wavelength_nm} nm · DT ${design.fuel_radius_um.toLocaleString("de-DE")} µm`
                            : run.source === "challenge"
                              ? "Challenge-Design"
                              : run.source === "custom"
                                ? "Eigene Eingabe"
                                : run.source}
                        </p>
                        <time dateTime={run.created_at}>
                          {new Date(run.created_at).toLocaleString("de-DE", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </time>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-muted-foreground">
                          {run.id.slice(0, 8)}
                        </span>
                        <span className="font-medium tabular-nums">
                          ρ̄R{" "}
                          {compression
                            ? `${compression.value_g_cm2.toLocaleString("de-DE", { maximumSignificantDigits: 4 })} g/cm²`
                            : "—"}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        {onNew && (
          <div className="space-y-2 border-t pt-4">
            <Button type="button" variant="outline" className="w-full" onClick={onNew}>
              <Plus aria-hidden="true" /> Neuer Lauf
            </Button>
            <p className="text-xs text-muted-foreground">
              Öffnet die Vorbereitung; Ihr aktueller Entwurf bleibt erhalten.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
