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
  const scoringRun =
    run.scoring_of ||
    result?.verification?.checks.some(
      (check) => check.id === "scoring_zoning" && check.status === "passed",
    );
  const energy = result?.laser_energy_erg;
  const failedChecks = scoringRun
    ? (result?.verification?.checks.filter((check) => check.status === "failed") ?? [])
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
      setError(error instanceof Error ? error.message : "Download failed.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section aria-labelledby="run-exports-title" className="space-y-3 rounded-lg border p-4">
      <h3 id="run-exports-title" className="text-sm font-semibold">
        Export
      </h3>
      {structured && (
        <p className="text-xs text-muted-foreground">
          The submission file uses 400 uniform DT cells and ablator cells no thicker than 0.15 µm.
          Referenced nonstandard material tables are included in the ZIP.
        </p>
      )}
      {scoringRun && (
        <dl className="space-y-2 text-xs">
          <div>
            <dt className="font-medium">Laser energy in the local scoring run (MULTI)</dt>
            <dd className="text-muted-foreground tabular-nums">
              {energy == null
                ? "No output available"
                : `${(energy / 1e13).toLocaleString("en-US", { maximumSignificantDigits: 8 })} MJ`}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Peak power in the local scoring run (MULTI)</dt>
            <dd className="text-muted-foreground">Not directly reported by m150304.</dd>
          </div>
        </dl>
      )}
      {failedChecks.length > 0 && (
        <ul className="space-y-1 text-xs text-destructive">
          {failedChecks.map((check) => (
            <li key={check.id}>{check.message}</li>
          ))}
        </ul>
      )}
      {structured && (
        <p className="text-xs text-muted-foreground">
          Scoring uses the values reported by MULTI in the organizers’ scoring run.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {structured && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!!downloading}
            onClick={() => void download("submission")}
          >
            <Download aria-hidden="true" />{" "}
            {downloading === "submission" ? "Exporting …" : "Download submission file"}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!!downloading}
          onClick={() => void download("results")}
        >
          <Download aria-hidden="true" />{" "}
          {downloading === "results" ? "Exporting …" : "Download results as JSON"}
        </Button>
        {structured && !scoringRun && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canStartScoring}
            onClick={onStartScoring}
          >
            Start local scoring run
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
