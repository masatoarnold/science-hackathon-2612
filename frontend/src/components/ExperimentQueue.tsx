import { ExperimentStatusBadge } from "@/components/ExperimentStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isActive, type SimulationRun } from "@/lib/simulation-api";

type ExperimentQueueProps = {
  runs: SimulationRun[];

  loading: boolean;
  pending: boolean;
  onSelect: (id: string) => void;
  onCancel: (id: string) => void;
};

export function ExperimentQueue({
  runs,

  loading,
  pending,
  onSelect,
  onCancel,
}: ExperimentQueueProps) {
  const activeRuns = runs
    .filter((run) => isActive(run.status))
    .sort((first, second) => first.created_at.localeCompare(second.created_at));
  const executing = activeRuns.filter((run) => run.status !== "queued");
  const waiting = activeRuns.filter((run) => run.status === "queued");

  return (
    <Card role="region" aria-labelledby="experiment-queue-title" className="min-w-0">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>
            <h2 id="experiment-queue-title">Queue</h2>
          </CardTitle>
          <Badge variant="secondary" aria-label={`${activeRuns.length} active runs`}>
            {activeRuns.length}
          </Badge>
        </div>
        <CardDescription>
          {activeRuns.length
            ? `${executing.length} in progress · ${waiting.length} queued. Runs start in submission order.`
            : "Experiments are executed in order."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {activeRuns.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {loading
              ? "Loading runs …"
              : "No active experiments. Start a simulation using “New experiment”."}
          </p>
        ) : (
          <ol className="space-y-3">
            {[...executing, ...waiting].map((run, index) => (
              <li
                key={run.id}
                className="cursor-pointer space-y-3 rounded-md border p-3 transition-colors hover:bg-muted/50"
                onClick={() => onSelect(run.id)}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ExperimentStatusBadge status={run.status} />
                  {run.status === "queued" && (
                    <span className="text-xs text-muted-foreground">
                      Queue position {index - executing.length + 1}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0 font-mono text-xs"
                    aria-label={`Open experiment ${run.id.slice(0, 8)}`}
                  >
                    Run {run.id.slice(0, 8)}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Cancel run ${run.id.slice(0, 8)}`}
                    disabled={pending || run.status === "cancelling"}
                    onClick={(event) => {
                      event.stopPropagation();
                      onCancel(run.id);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
