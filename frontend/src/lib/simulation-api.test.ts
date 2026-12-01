import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  API_URL,
  isActive,
  simulationApi,
  statusLabels,
} from "./simulation-api";

const fetchMock = spyOn(globalThis, "fetch");

afterEach(() => {
  fetchMock.mockReset();
});

afterAll(() => {
  fetchMock.mockRestore();
});

describe("simulation API", () => {
  test("checks simulator readiness", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ status: "ok", simulator_ready: true }),
    );
    expect((await simulationApi.health()).simulator_ready).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${API_URL}/health`);
  });

  test("loads saved runs", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ runs: [] }));
    expect(await simulationApi.list()).toEqual({ runs: [] });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${API_URL}/runs`);
  });

  test.each([{ example: "2015DIR" }, { input_text: "&parameters\n/" }])(
    "submits JSON input: %j",
    async (input) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ id: "test-run", status: "queued" }, { status: 202 }),
      );
      expect((await simulationApi.submit(input)).status).toBe("queued");
      const [url, options] = fetchMock.mock.calls[0]!;
      expect(url).toBe(`${API_URL}/runs`);
      expect(options?.method).toBe("POST");
      expect(options?.headers).toEqual({ "Content-Type": "application/json" });
      expect(JSON.parse(options?.body as string)).toEqual(input);
    },
  );

  test("requests cancellation, results, and logs", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({}));
    fetchMock.mockResolvedValueOnce(Response.json({}));
    fetchMock.mockResolvedValueOnce(Response.json({}));
    await simulationApi.cancel("test-run");
    await simulationApi.results("test-run");
    await simulationApi.logs("test-run");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${API_URL}/runs/test-run/cancel`,
      `${API_URL}/runs/test-run/results`,
      `${API_URL}/runs/test-run/logs`,
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  test("preserves backend validation errors", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { error: "Für die Auswertung nreduce = 1 setzen." },
        { status: 400 },
      ),
    );
    await expect(
      simulationApi.submit({ input_text: "invalid" }),
    ).rejects.toThrow("nreduce = 1");
  });

  test("explains connection failures", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(simulationApi.health()).rejects.toThrow(
      "Backend nicht erreichbar",
    );
  });

  test("preserves cancellation on unmount", async () => {
    const controller = new AbortController();
    controller.abort();
    fetchMock.mockRejectedValueOnce(controller.signal.reason);
    await expect(simulationApi.health(controller.signal)).rejects.toMatchObject(
      { name: "AbortError" },
    );
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  test("maps lifecycle states to German labels", () => {
    for (const status of [
      "queued",
      "running",
      "processing",
      "cancelling",
    ] as const) {
      expect(isActive(status)).toBe(true);
      expect(statusLabels[status]).toBeTruthy();
    }
    for (const status of ["completed", "failed", "cancelled"] as const) {
      expect(isActive(status)).toBe(false);
      expect(statusLabels[status]).toBeTruthy();
    }
  });
});
