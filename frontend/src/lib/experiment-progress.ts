import type { ChallengeDesign } from "./challenge-design";
import { hasComparableCompression, type SimulationRun } from "./simulation-api";

export type CompressionPoint = {
  run: SimulationRun;
  number: number;
  value: number;
  best: number;
  comparable: boolean;
};

// Run numbers include failed and pending runs, so chart labels match the history.
export function buildCompressionProgress(
  chronologicalRuns: SimulationRun[],
  designs: Record<string, ChallengeDesign>,
  wavelength: number,
): CompressionPoint[] {
  let best = 0;
  return chronologicalRuns.flatMap((run, index) => {
    const value = run.summary?.compression?.value_g_cm2;
    if (
      run.status !== "completed" ||
      designs[run.id]?.wavelength_nm !== wavelength ||
      value === undefined ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      return [];
    }
    best = Math.max(best, value);
    return [
      {
        run,
        number: index + 1,
        value,
        best,
        comparable: hasComparableCompression(run.summary),
      },
    ];
  });
}
