import { ExperimentStatusBadge } from "@/components/ExperimentStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isActive, type SimulationRun } from "@/lib/simulation-api";

type ExperimentHistoryProps = {
  runs: SimulationRun[];

  loading: boolean;
  onSelect: (id: string) => void;
};

export function ExperimentHistory({ runs, loading, onSelect }: ExperimentHistoryProps) {
  const history = runs
    .filter((run) => !isActive(run.status))
    .sort((first, second) => second.created_at.localeCompare(first.created_at));

  return (
    <Card role="region" aria-labelledby="experiment-history-title" className="min-w-0">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>
            <h2 id="experiment-history-title">Experimentverlauf</h2>
          </CardTitle>
          <Badge variant="secondary" aria-label={`${history.length} beendete Läufe`}>
            {history.length}
          </Badge>
        </div>
        <CardDescription>
          Beendete Läufe, neueste zuerst. Experiment auswählen, um Parameter und Ergebnisse zu
          öffnen.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {history.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {loading ? "Läufe werden geladen …" : "Noch keine beendeten Experimente."}
          </p>
        ) : (
          <Table>
            <TableCaption className="sr-only">
              Beendete Simulationen und maximale DT-Kompression
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Experiment</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  ρ̄R (g/cm²)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.map((run) => (
                <TableRow
                  key={run.id}
                  className="cursor-pointer"

                  onClick={() => onSelect(run.id)}
                >
                  <TableCell>
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 font-mono text-xs"
                      aria-label={`Experiment ${run.id.slice(0, 8)} öffnen`}
                    >
                      {run.id.slice(0, 8)}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      {run.source === "challenge"
                        ? "Challenge-Design"
                        : run.source === "custom"
                          ? "Eigene Eingabe"
                          : run.source}
                    </p>
                    <time dateTime={run.created_at} className="text-xs text-muted-foreground">
                      {new Date(run.created_at).toLocaleString("de-DE", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </time>
                  </TableCell>
                  <TableCell>
                    <ExperimentStatusBadge status={run.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {run.status === "completed" && run.summary?.compression ? (
                      run.summary.compression.value_g_cm2.toLocaleString("de-DE", {
                        maximumSignificantDigits: 5,
                      })
                    ) : (
                      <span aria-label="Nicht verfügbar" className="text-muted-foreground">
                        —
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
