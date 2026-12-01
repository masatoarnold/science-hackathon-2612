import { useId } from "react";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ChallengeDesign } from "@/lib/challenge-design";
import { buildCompressionProgress, type CompressionPoint } from "@/lib/experiment-progress";
import type { SimulationRun } from "@/lib/simulation-api";

const categories = [
  { wavelength: 351, energy: "1.0" },
  { wavelength: 527, energy: "1.5" },
  { wavelength: 1053, energy: "2.0" },
];

function verificationLabel(point: CompressionPoint): string {
  if (point.comparable) return "Required checks passed";
  return point.run.summary?.verification?.status === "failed"
    ? "Technical verification failed"
    : "Technical verification incomplete or missing";
}

export function CompressionProgress({
  runs,
  designs,
  wavelength,
  selectedId,
  loading,
  compactControls = false,
  onWavelengthChange,
  onSelect,
}: {
  runs: SimulationRun[];
  designs: Record<string, ChallengeDesign>;
  wavelength: number;
  selectedId: string | null;
  loading: boolean;
  compactControls?: boolean;
  onWavelengthChange: (wavelength: number) => void;
  onSelect: (id: string) => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const points = buildCompressionProgress(runs, designs, wavelength);
  const best = points.at(-1)?.best;
  const maximum = best ? best * 1.15 : 1;
  const firstNumber = points[0]?.number ?? 1;
  const lastNumber = points.at(-1)?.number ?? 1;
  const x = (number: number) =>
    firstNumber === lastNumber
      ? 310
      : 82 + ((number - firstNumber) / (lastNumber - firstNumber)) * 466;
  const y = (value: number) => 220 - (value / maximum) * 172;
  const bestPath = points
    .map((point, index) =>
      index === 0
        ? `M ${x(point.number)} ${y(point.best)}`
        : `H ${x(point.number)} V ${y(point.best)}`,
    )
    .join(" ");
  const ticks = [...new Set([firstNumber, Math.round((firstNumber + lastNumber) / 2), lastNumber])];

  return (
    <section
      aria-labelledby={titleId}
      className={compactControls ? "space-y-4" : "space-y-4 border-b pb-5"}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={titleId} className="text-sm font-semibold">
            Optimization progress
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Objective: maximize DT compression ρ̄R
          </p>
        </div>
        <p className="text-right text-lg font-semibold tabular-nums">
          {best === undefined ? "—" : best.toLocaleString("en-US", { maximumSignificantDigits: 5 })}
          <span className="ml-1 text-xs font-normal text-muted-foreground">
            g/cm² · provisional best
          </span>
        </p>
      </div>
      {compactControls ? (
        <Select
          value={String(wavelength)}
          onValueChange={(value) => onWavelengthChange(Number(value))}
        >
          <SelectTrigger aria-label="Wavelength category" className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((category) => (
              <SelectItem key={category.wavelength} value={String(category.wavelength)}>
                {category.wavelength} nm · {category.energy} MJ
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <div role="group" aria-label="Wavelength category" className="flex flex-wrap gap-2">
          {categories.map((category) => (
            <Button
              key={category.wavelength}
              type="button"
              size="sm"
              variant={wavelength === category.wavelength ? "secondary" : "ghost"}
              aria-pressed={wavelength === category.wavelength}
              onClick={() => onWavelengthChange(category.wavelength)}
            >
              {category.wavelength} nm · {category.energy} MJ
            </Button>
          ))}
        </div>
      )}
      {points.length ? (
        <>
          <svg
            viewBox="0 0 580 275"
            role="group"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            className="w-full overflow-visible text-muted-foreground"
          >
            <desc id={descriptionId}>
              Maximum provisional ρ̄R per completed run at {wavelength} nm. The step line shows the
              provisional best of all displayed runs, regardless of verification status. Select a
              point to open run details.
            </desc>
            <text x="82" y="19" fill="currentColor" fontSize="12">
              ρ̄R (g/cm²) ↑
            </text>
            {[0, 0.5, 1].map((fraction) => (
              <g key={fraction}>
                <line
                  x1="82"
                  x2="548"
                  y1={y(maximum * fraction)}
                  y2={y(maximum * fraction)}
                  stroke="currentColor"
                  strokeOpacity="0.2"
                  strokeDasharray="3 4"
                />
                <text
                  x="72"
                  y={y(maximum * fraction) + 4}
                  textAnchor="end"
                  fill="currentColor"
                  fontSize="12"
                >
                  {(maximum * fraction).toLocaleString("en-US", { maximumSignificantDigits: 3 })}
                </text>
              </g>
            ))}
            {ticks.map((number) => (
              <text
                key={number}
                x={x(number)}
                y="241"
                textAnchor="middle"
                fill="currentColor"
                fontSize="12"
              >
                {number}
              </text>
            ))}
            <text x="315" y="266" textAnchor="middle" fill="currentColor" fontSize="12">
              Run number
            </text>
            <path
              d={bestPath}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className="text-primary"
            />
            {points.map((point) => (
              <g
                key={point.run.id}
                role="button"
                tabIndex={0}
                aria-label={`Run ${point.number}: provisional ${point.value.toLocaleString("en-US")} g/cm². ${verificationLabel(point)}. Open details.`}
                aria-pressed={selectedId === point.run.id}
                onClick={() => onSelect(point.run.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(point.run.id);
                  }
                }}
                className="group/point cursor-pointer outline-none"
              >
                <title>{`Run ${point.number}: provisional ${point.value.toLocaleString("en-US")} g/cm² · ${verificationLabel(point)}`}</title>
                <circle
                  cx={x(point.number)}
                  cy={y(point.value)}
                  r="12"
                  fill="transparent"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-ring opacity-0 group-focus-visible/point:opacity-100 group-hover/point:opacity-100"
                />
                <circle
                  cx={x(point.number)}
                  cy={y(point.value)}
                  r={selectedId === point.run.id ? 6 : 4}
                  stroke="currentColor"
                  strokeWidth="2"
                  className="fill-background text-primary"
                />
              </g>
            ))}
          </svg>
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground" aria-hidden="true">
            <span className="flex items-center gap-2">
              <span className="size-2 rounded-full border-2 border-primary" />
              Einzellauf
            </span>
            <span className="flex items-center gap-2">
              <span className="w-5 border-t-2 border-primary" />
              Provisional best
            </span>
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">
              View chart as a data table
            </summary>
            <div className="mt-2 max-h-48 overflow-auto">
              <table className="w-full text-left tabular-nums">
                <caption className="sr-only">
                  Provisional DT compression at {wavelength} nm by run number
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Run</th>
                    <th scope="col">ρ̄R (g/cm²)</th>
                    <th scope="col">Provisional best (g/cm²)</th>
                    <th scope="col">Technical verification</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((point) => (
                    <tr key={point.run.id}>
                      <td>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          onClick={() => onSelect(point.run.id)}
                        >
                          {point.number}
                        </Button>
                      </td>
                      <td>
                        {point.value.toLocaleString("en-US", { maximumSignificantDigits: 5 })}
                      </td>
                      <td>{point.best.toLocaleString("en-US", { maximumSignificantDigits: 5 })}</td>
                      <td>{verificationLabel(point)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : (
        <p
          role="status"
          className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground"
        >
          {loading
            ? "Loading runs and wavelength assignments …"
            : `No completed runs with DT results at ${wavelength} nm yet.`}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Provisional local values, not official scores. The best-value line includes all displayed
        runs regardless of verification status.
      </p>
    </section>
  );
}
