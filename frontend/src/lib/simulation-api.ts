import type { ChallengeDesign, DesignConfiguration } from "./challenge-design";

export type RunStatus =
  | "queued"
  | "running"
  | "processing"
  | "completed"
  | "failed"
  | "cancelling"
  | "cancelled";

export type SimulationResult = {
  final_time_s: number | null;
  last_output_time_s?: number;
  laser_energy_erg: number | null;
  absorbed_laser_energy_erg?: number | null;
  termination?: {
    reason: "time_limit" | "step_limit" | "unknown" | "inconsistent";
    reached_requested_time: boolean | null;
    final_state_saved: boolean;
  };
  verification?: {
    status: "passed" | "failed" | "incomplete";
    checks: {
      id: string;
      status: "passed" | "failed" | "incomplete";
      message: string;
    }[];
  };
  frames: number;
  compression: {
    value_g_cm2: number;
    time_s: number;
    radius_cm: number;
  } | null;
};

export type SimulationRun = {
  id: string;
  status: RunStatus;
  source: string;
  created_at: string;
  error: string | null;
  challenge_validated: boolean;
  scoring_of?: string;
  pinned?: boolean;
  summary: SimulationResult | null;
};

export type SimulationInput =
  { design: ChallengeDesign } | { example: string } | { input_text: string };

export const API_URL = "http://127.0.0.1:8000";

async function fetchResponse(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      signal: AbortSignal.any([
        AbortSignal.timeout(10_000),
        ...(options.signal ? [options.signal] : []),
      ]),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error(
      "Cannot reach the backend. Start the Python server on port 8000.",
    );
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? `API error (${response.status}).`);
  }
  return response;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  return (await fetchResponse(path, options)).json() as Promise<T>;
}

export const simulationApi = {
  designConfiguration: (signal?: AbortSignal) =>
    request<DesignConfiguration>("/design/config", { signal }),
  design: (id: string, signal?: AbortSignal) =>
    request<{ design: ChallengeDesign }>(
      `/runs/${encodeURIComponent(id)}/design`,
      {
        signal,
      },
    ),
  validateDesign: (design: ChallengeDesign, signal?: AbortSignal) =>
    request<{ input_valid: boolean }>("/design/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ design }),
      signal,
    }),
  health: (signal?: AbortSignal) =>
    request<{ status: string; simulator_ready: boolean }>("/health", {
      signal,
    }),
  list: (signal?: AbortSignal) =>
    request<{ runs: SimulationRun[] }>("/runs", { signal }),
  get: (id: string, signal?: AbortSignal) =>
    request<SimulationRun>(`/runs/${encodeURIComponent(id)}`, { signal }),
  submit: (input: SimulationInput) =>
    request<SimulationRun>("/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  cancel: (id: string) =>
    request<SimulationRun>(`/runs/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    }),
  startScoring: (id: string) =>
    request<SimulationRun>(`/runs/${encodeURIComponent(id)}/scoring`, {
      method: "POST",
    }),
  download: async (id: string, kind: "submission" | "results") => {
    const path = kind === "submission" ? "submission" : "results?download=1";
    const response = await fetchResponse(
      `/runs/${encodeURIComponent(id)}/${path}`,
    );
    const filename = response.headers
      .get("Content-Disposition")
      ?.match(/filename="([^"]+)"/)?.[1];
    if (!filename)
      throw new Error("The backend did not provide a file to download.");
    return { filename, content: await response.blob() };
  },
  results: (id: string, signal?: AbortSignal) =>
    request<SimulationResult>(`/runs/${encodeURIComponent(id)}/results`, {
      signal,
    }),
  logs: (id: string, signal?: AbortSignal) =>
    request<{ log: string; truncated: boolean }>(
      `/runs/${encodeURIComponent(id)}/logs`,
      { signal },
    ),
};

export const statusLabels: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Simulation running",
  processing: "Processing results",
  completed: "Completed",
  failed: "Failed",
  cancelling: "Cancelling",
  cancelled: "Cancelled",
};

export function hasComparableCompression(
  result: SimulationResult | null | undefined,
): boolean {
  if (!result?.compression || result.verification?.status === "failed")
    return false;
  const requiredChecks = [
    "generated_input",
    "duration",
    "termination",
    "final_output",
    "time_sampling",
    "output_integrity",
    "output_precision",
    "stock_source",
    "material_tables",
    "unchanged_artifacts",
  ];
  return requiredChecks.every((id) =>
    result.verification?.checks.some(
      (check) => check.id === id && check.status === "passed",
    ),
  );
}

export function isActive(status: RunStatus): boolean {
  return ["queued", "running", "processing", "cancelling"].includes(status);
}
