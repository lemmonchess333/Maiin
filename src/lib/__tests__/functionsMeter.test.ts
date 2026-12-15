import { describe, it, expect, vi, beforeEach } from "vitest";
import * as perfAnalytics from "../perfAnalytics";
import { getPerfSnapshot } from "../perfReport";
import { resetPerfTelemetryForTests } from "../perfTelemetry";

const mockHttpsCallable = vi.fn();

vi.mock("firebase/functions", () => ({
  httpsCallable: (...args: unknown[]) => mockHttpsCallable(...args),
}));

import { httpsCallable } from "../functionsMeter";

describe("functionsMeter", () => {
  const trackSpy = vi
    .spyOn(perfAnalytics, "track")
    .mockImplementation(() => {});

  beforeEach(() => {
    vi.clearAllMocks();
    resetPerfTelemetryForTests();
  });

  it("records latency and returns the callable result on success", async () => {
    const inner = vi.fn().mockResolvedValue({ data: { ok: true } });
    mockHttpsCallable.mockReturnValue(inner);
    const nowSpy = vi.spyOn(performance, "now");
    nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(1275);

    const call = httpsCallable({} as never, "configurePlan");
    const result = await call({ days: 4 });

    expect(result).toEqual({ data: { ok: true } });
    expect(inner).toHaveBeenCalledWith({ days: 4 });
    expect(trackSpy).toHaveBeenCalledWith("perf_callable_latency", {
      endpoint: "configurePlan",
      callMs: 275,
      ok: true,
      status: "ok",
      platform: "web",
    });
    expect(getPerfSnapshot().callables.totalCalls).toBe(1);
    expect(getPerfSnapshot().callables.totalErrors).toBe(0);
  });

  it("records classified error latency and rethrows the original error", async () => {
    const err = Object.assign(new Error("timed out"), {
      code: "functions/deadline-exceeded",
    });
    mockHttpsCallable.mockReturnValue(vi.fn().mockRejectedValue(err));
    const nowSpy = vi.spyOn(performance, "now");
    nowSpy.mockReturnValueOnce(2000).mockReturnValueOnce(2650);

    const call = httpsCallable({} as never, "applyProgramCommand");
    await expect(call({})).rejects.toBe(err);

    expect(trackSpy).toHaveBeenCalledWith("perf_callable_latency", {
      endpoint: "applyProgramCommand",
      callMs: 650,
      ok: false,
      status: "timeout",
      platform: "web",
    });
    expect(getPerfSnapshot().callables.totalErrors).toBe(1);
  });
});
