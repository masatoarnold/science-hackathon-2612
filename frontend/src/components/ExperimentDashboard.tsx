import { ExperimentHistory } from "@/components/ExperimentHistory";
import { ExperimentQueue } from "@/components/ExperimentQueue";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { hasComparableCompression, isActive, type SimulationRun } from "@/lib/simulation-api";

type ExperimentDashboardProps = {
  runs: SimulationRun[];
  loading: boolean;
  pending: boolean;
  onSelect: (id: string) => void;
  onCancel: (id: string) => void;
};

export function ExperimentDashboard({
  runs,
  loading,
  pending,
  onSelect,
  onCancel,
}: ExperimentDashboardProps) {
  const completed = runs.filter((run) => run.status === "completed");
  const compressionValues = completed.flatMap((run) =>
    hasComparableCompression(run.summary) && run.summary?.compression
      ? [run.summary.compression.value_g_cm2]
      : [],
  );
  const bestCompression = compressionValues.length ? Math.max(...compressionValues) : null;
  const metrics = [
    { label: "Experimente insgesamt", value: runs.length.toLocaleString("de-DE") },
    {
      label: "Aktive Läufe",
      value: runs.filter((run) => isActive(run.status)).length.toLocaleString("de-DE"),
    },
    { label: "Abgeschlossen", value: completed.length.toLocaleString("de-DE") },
    {
      label: "Beste vorläufige DT-Kompression (ρ̄R)",
      value:
        bestCompression === null
          ? "—"
          : `${bestCompression.toLocaleString("de-DE", { maximumSignificantDigits: 5 })} g/cm²`,
    },
  ];

  return (
    <div className="space-y-6">
      <section aria-label="Zusammenfassung" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.label} className="min-w-0 gap-3">
            <CardHeader>
              <CardDescription>{metric.label}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold tabular-nums">{loading ? "—" : metric.value}</p>
            </CardContent>
          </Card>
        ))}
      </section>
      <ExperimentQueue
        runs={runs}
        loading={loading}
        pending={pending}
        onSelect={onSelect}
        onCancel={onCancel}
      />
      <ExperimentHistory runs={runs} loading={loading} onSelect={onSelect} />
    </div>
  );
}
