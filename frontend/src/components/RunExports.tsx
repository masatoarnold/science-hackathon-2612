import { useState } from "react";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { simulationApi, type SimulationResult, type SimulationRun } from "@/lib/simulation-api";

export function RunExports({
  run,
  result,
  canStartScoring,
  onStartScoring,
}: {
  run: SimulationRun;
  result: SimulationResult | null;
  canStartScoring: boolean;
  onStartScoring: () => void;
}) {
  const [downloading, setDownloading] = useState<"submission" | "results" | null>(null);
  const [error, setError] = useState("");
  const structured = run.source === "challenge";
  const scoringRun = run.scoring_of || result?.verification?.checks.some(
    (check) => check.id === "scoring_zoning" && check.status === "passed",
  );
  const energy = result?.laser_energy_erg;
  const failedChecks = scoringRun
    ? result?.verification?.checks.filter((check) => check.status === "failed") ?? []
    : [];

  async function download(kind: "submission" | "results") {
    setDownloading(kind);
    setError("");
    try {
      const { filename, content } = await simulationApi.download(run.id, kind);
      const url = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Download fehlgeschlagen.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section aria-labelledby="run-exports-title" className="space-y-3 rounded-lg border p-4">
      <h3 id="run-exports-title" className="text-sm font-semibold">Export</h3>
      {structured && (
        <p className="text-xs text-muted-foreground">
          Die Abgabedatei verwendet 400 gleichmäßige DT-Zellen und Ablatorzellen bis 0,15 µm.
          Abweichende referenzierte Materialtabellen werden im ZIP mitgeliefert.
        </p>
      )}
      {scoringRun && (
        <dl className="space-y-2 text-xs">
          <div>
            <dt className="font-medium">Laserenergie im lokalen Scoring-Lauf (MULTI)</dt>
            <dd className="text-muted-foreground tabular-nums">
              {energy == null
                ? "Keine Ausgabe verfügbar"
                : `${(energy / 1e13).toLocaleString("de-DE", { maximumSignificantDigits: 8 })} MJ`}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Spitzenleistung im lokalen Scoring-Lauf (MULTI)</dt>
            <dd className="text-muted-foreground">Keine direkte Ausgabe in m150304.</dd>
          </div>
        </dl>
      )}
      {failedChecks.length > 0 && (
        <ul className="space-y-1 text-xs text-destructive">
          {failedChecks.map((check) => <li key={check.id}>{check.message}</li>)}
        </ul>
      )}
      {structured && (
        <p className="text-xs text-muted-foreground">
          Für die Wertung zählen die von MULTI gemeldeten Werte im Scoring-Lauf der Veranstalter.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {structured && (
          <Button type="button" size="sm" variant="outline" disabled={!!downloading} onClick={() => void download("submission")}>
            <Download aria-hidden="true" /> {downloading === "submission" ? "Export läuft …" : "Abgabedatei herunterladen"}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={!!downloading} onClick={() => void download("results")}>
          <Download aria-hidden="true" /> {downloading === "results" ? "Export läuft …" : "Ergebnisse als JSON"}
        </Button>
        {structured && !scoringRun && (
          <Button type="button" size="sm" variant="outline" disabled={!canStartScoring} onClick={onStartScoring}>
            Lokalen Scoring-Lauf starten
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </section>
  );
}
