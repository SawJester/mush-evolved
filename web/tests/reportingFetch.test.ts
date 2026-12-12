import { afterEach, describe, expect, it, vi } from "vitest";

const showError = vi.fn();
vi.mock("../src/Toasts.tsx", () => ({ showError: (m: string) => showError(m) }));
const { reportingFetch } = await import("../src/account/api.ts");

const answer = (status: number) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status }));

afterEach(() => {
  vi.restoreAllMocks();
  showError.mockClear();
});

describe("reportingFetch", () => {
  it("toasts a 5xx and a 400, and still returns the response", async () => {
    answer(503);
    expect((await reportingFetch("/api/me")).status).toBe(503);
    answer(400);
    await reportingFetch("/api/me");
    expect(showError).toHaveBeenCalledTimes(2);
  });

  it("leaves 2xx and the 4xx callers handle (401, 403, 404, 409, 429) to the caller", async () => {
    for (const status of [200, 401, 403, 404, 409, 429]) {
      answer(status);
      await reportingFetch("/api/me");
    }
    expect(showError).not.toHaveBeenCalled();
  });

  it("toasts no answer and rethrows, but not an abort", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(reportingFetch("/api/me")).rejects.toThrow(TypeError);
    expect(showError).toHaveBeenCalledTimes(1);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(reportingFetch("/api/me")).rejects.toThrow();
    expect(showError).toHaveBeenCalledTimes(1);
  });
});
