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
  final_time_s: number;
  laser_energy_erg: number;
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
  summary: SimulationResult | null;
};

export type SimulationInput =
  { design: ChallengeDesign } | { example: string } | { input_text: string };

export const API_URL = "http://127.0.0.1:8000";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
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
      "Backend nicht erreichbar. Bitte den Python-Server auf Port 8000 starten.",
    );
  }
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error ?? `API-Fehler (${response.status}).`);
  }
  return body as T;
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
  health: (signal?: AbortSignal) =>
    request<{ status: string; simulator_ready: boolean }>("/health", {
      signal,
    }),
  list: (signal?: AbortSignal) =>
    request<{ runs: SimulationRun[] }>("/runs", { signal }),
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
  queued: "In Warteschlange",
  running: "Simulation läuft",
  processing: "Auswertung läuft",
  completed: "Abgeschlossen",
  failed: "Fehlgeschlagen",
  cancelling: "Wird abgebrochen",
  cancelled: "Abgebrochen",
};

export function isActive(status: RunStatus): boolean {
  return ["queued", "running", "processing", "cancelling"].includes(status);
}
