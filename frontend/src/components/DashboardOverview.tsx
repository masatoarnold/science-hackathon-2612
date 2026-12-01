import { CompressionProgress } from "@/components/CompressionProgress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChallengeDesign } from "@/lib/challenge-design";
import { isActive, statusLabels, type RunStatus, type SimulationRun } from "@/lib/simulation-api";

const statuses: RunStatus[] = [
  "queued",
  "running",
  "processing",
  "cancelling",
  "completed",
  "failed",
  "cancelled",
];

export function DashboardOverview({
  runs,
  designs,
  loading,
  designsLoading,
  wavelength,
  selectedId,
  onWavelengthChange,
  onSelect,
}: {
  runs: SimulationRun[];
  designs: Record<string, ChallengeDesign>;
  loading: boolean;
  designsLoading: boolean;
  wavelength: number;
  selectedId: string | null;
  onWavelengthChange: (wavelength: number) => void;
  onSelect: (id: string) => void;
}) {
  const counts = statuses.map((status) => ({
    status,
    count: runs.filter((run) => run.status === status).length,
  }));
  const metrics = [
    { label: "Läufe insgesamt", value: runs.length },
    { label: "Aktive Läufe", value: runs.filter((run) => isActive(run.status)).length },
    { label: "Abgeschlossen", value: runs.filter((run) => run.status === "completed").length },
    {
      label: "Fehlgeschlagen / abgebrochen",
      value: runs.filter((run) => run.status === "failed" || run.status === "cancelled").length,
    },
  ];

  return (
    <div className="space-y-4">
      <section aria-label="Laufübersicht" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.label} className="min-w-0 gap-2">
            <CardHeader>
              <CardDescription>{metric.label}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">
                {loading ? "—" : metric.value.toLocaleString("de-DE")}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardContent>
            <CompressionProgress
              runs={runs}
              designs={designs}
              wavelength={wavelength}
              selectedId={selectedId}
              loading={loading || designsLoading}
              compactControls
              onWavelengthChange={onWavelengthChange}
              onSelect={onSelect}
            />
          </CardContent>
        </Card>
        <Card className="min-w-0" role="region" aria-labelledby="run-status-chart-title">
          <CardHeader>
            <CardTitle>
              <h2 id="run-status-chart-title">Laufstatus</h2>
            </CardTitle>
            <CardDescription>
              Anzahl und Anteil an allen Läufen, über alle Wellenlängen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading || runs.length === 0 ? (
              <p role="status" className="py-8 text-center text-sm text-muted-foreground">
                {loading
                  ? "Läufe werden geladen …"
                  : "Noch keine Läufe. Unter „Parameter & Sobol“ beginnen."}
              </p>
            ) : (
              <dl className="space-y-4">
                {counts.map(({ status, count }) => {
                  const fraction = count / runs.length;
                  return (
                    <div key={status} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
                      <dt>{statusLabels[status]}</dt>
                      <dd className="text-right tabular-nums">
                        {count.toLocaleString("de-DE")}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {fraction.toLocaleString("de-DE", {
                            style: "percent",
                            maximumFractionDigits: 0,
                          })}
                        </span>
                      </dd>
                      <div
                        aria-hidden="true"
                        className="col-span-2 h-2 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className={`h-full rounded-full ${status === "failed" ? "bg-destructive" : "bg-primary"}`}
                          style={{ width: `${fraction * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </dl>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
