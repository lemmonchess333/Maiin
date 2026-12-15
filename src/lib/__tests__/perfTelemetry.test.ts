// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as perfAnalytics from "../perfAnalytics";
import * as analyticsProvider from "../analyticsProvider";
import { formatPerfReport, getPerfSnapshot, percentile } from "../perfReport";
import {
  classifyCallableError,
  classifyHttpStatus,
  completeTabSwitch,
  flushFirestoreMetrics,
  flushFrameMetrics,
  markTabSwitchStart,
  recordAuthResolved,
  recordCallableLatency,
  recordFirestoreRead,
  recordFrameSample,
  recordHomeReady,
  recordListenerAttach,
  recordListenerDetach,
  recordProfileReady,
  resetPerfTelemetryForTests,
  sanitizeEndpoint,
  startPerfMonitors,
  tabFromPath,
} from "../perfTelemetry";

describe("perfTelemetry", () => {
  let trackSpy: ReturnType<typeof vi.spyOn>;
  let settledSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    trackSpy = vi.spyOn(perfAnalytics, "track").mockImplementation(() => {});
    settledSpy = vi
      .spyOn(analyticsProvider, "analyticsSettled")
      .mockResolvedValue(true);
    resetPerfTelemetryForTests({ coldStartEligible: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records cold start milestones and waits for analyticsSettled before emitting", async () => {
    let resolveSettled!: (active: boolean) => void;
    settledSpy.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveSettled = resolve;
      })
    );

    const perfNow = vi.spyOn(performance, "now");
    perfNow.mockReturnValueOnce(120);
    recordAuthResolved(true);
    perfNow.mockReturnValueOnce(240);
    recordProfileReady("cache");
    perfNow.mockReturnValueOnce(510);
    recordProfileReady("server");
    perfNow.mockReturnValueOnce(640);
    recordHomeReady();
    // Second call is a no-op.
    perfNow.mockReturnValueOnce(999);
    recordHomeReady();

    // Snapshot is immediately available for /diagnostics before analytics settles.
    const snap = getPerfSnapshot();
    expect(snap.coldStart).toMatchObject({
      authMs: 120,
      profileMs: 240,
      profileSource: "cache",
      profileReconcileMs: 510,
      homeReadyMs: 640,
    });
    expect(trackSpy).not.toHaveBeenCalled();

    resolveSettled(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(trackSpy).toHaveBeenCalledTimes(1);
    expect(trackSpy).toHaveBeenCalledWith("perf_cold_start", {
      bootMs: 640,
      authMs: 120,
      profileMs: 240,
      profileSource: "cache",
      platform: "web",
    });
  });

  it("drops perf_cold_start emission when analyticsSettled resolves false", async () => {
    settledSpy.mockResolvedValue(false);
    vi.spyOn(performance, "now").mockReturnValue(400);
    recordAuthResolved(true);
    recordProfileReady("server");
    recordHomeReady();

    await Promise.resolve();
    await Promise.resolve();

    expect(getPerfSnapshot().coldStart.homeReadyMs).toBe(400);
    expect(trackSpy).not.toHaveBeenCalled();
  });

  it("invalidates cold start if the person switches tabs before Home finishes", async () => {
    const perfNow = vi.spyOn(performance, "now");
    perfNow.mockReturnValueOnce(100);
    recordAuthResolved(true);
    perfNow.mockReturnValueOnce(200);
    markTabSwitchStart("/", "/food");
    perfNow.mockReturnValueOnce(500);
    recordHomeReady();

    await Promise.resolve();
    expect(getPerfSnapshot().coldStart.homeReadyMs).toBeNull();
    expect(getPerfSnapshot().coldStart.eligible).toBe(false);
    expect(trackSpy).not.toHaveBeenCalled();
  });

  it("measures tab switch latency across double-rAF paint and ignores same-tab taps", () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const perfNow = vi.spyOn(performance, "now");

    // Same-tab click is ignored (does not consume performance.now).
    markTabSwitchStart("/", "/");
    completeTabSwitch("/");
    expect(trackSpy).not.toHaveBeenCalled();

    // Real tab switch: Home -> Food.
    perfNow.mockReturnValueOnce(1000);
    markTabSwitchStart("/", "/food");
    const cancel = completeTabSwitch("/food");
    expect(rafQueue).toHaveLength(1);
    rafQueue.shift()!(1050);
    expect(rafQueue).toHaveLength(1);
    perfNow.mockReturnValueOnce(1142);
    rafQueue.shift()!(1142);
    cancel();

    expect(trackSpy).toHaveBeenCalledWith("perf_tab_switch", {
      fromTab: "home",
      toTab: "food",
      switchMs: 142,
      platform: "web",
    });
    const snap = getPerfSnapshot();
    expect(snap.tabSwitches.count).toBe(1);
    expect(snap.tabSwitches.medianMs).toBe(142);
    expect(snap.tabSwitches.p95Ms).toBe(142);
  });

  it("tracks long frames, redacts worstRoute, ignores >2s background gaps, and flushes deltas", () => {
    recordFrameSample(16.6, "/food");
    recordFrameSample(62, "/user/secretUserId123");
    recordFrameSample(128, "/user/secretUserId123");
    recordFrameSample(5000, "/food"); // background suspension — ignored

    const snap = getPerfSnapshot();
    expect(snap.frames).toEqual({
      totalFrames: 3,
      jankFrames: 2,
      severeFrames: 1,
      maxFrameMs: 128,
      worstRoute: "/user/:id",
    });

    // Non-forced flush waits for >= 10 frames.
    flushFrameMetrics(false);
    expect(trackSpy).not.toHaveBeenCalled();

    // Forced flush (e.g. visibilitychange) sends the delta and resets it.
    flushFrameMetrics(true);
    expect(trackSpy).toHaveBeenCalledWith("perf_long_frames", {
      totalFrames: 3,
      jankFrames: 2,
      severeFrames: 1,
      maxFrameMs: 128,
      worstRoute: "/user/:id",
      platform: "web",
    });

    // Session totals remain intact for /diagnostics; second flush is a no-op.
    expect(getPerfSnapshot().frames.totalFrames).toBe(3);
    trackSpy.mockClear();
    flushFrameMetrics(true);
    expect(trackSpy).not.toHaveBeenCalled();
  });

  it("aggregates callable latencies, sanitizes endpoints, and classifies errors", () => {
    recordCallableLatency({ endpoint: "configurePlan", callMs: 210, ok: true });
    recordCallableLatency({ endpoint: "configurePlan", callMs: 430, ok: true });
    recordCallableLatency({
      endpoint: "bad endpoint with spaces!",
      callMs: 90,
      ok: false,
      status: "network",
    });

    const snap = getPerfSnapshot();
    expect(snap.callables.totalCalls).toBe(3);
    expect(snap.callables.totalErrors).toBe(1);
    expect(snap.callables.byEndpoint[0]).toMatchObject({
      endpoint: "configurePlan",
      calls: 2,
      errors: 0,
      medianMs: 210,
      p95Ms: 430,
      maxMs: 430,
    });
    expect(snap.callables.byEndpoint[1]).toMatchObject({
      endpoint: "unknown",
      calls: 1,
      errors: 1,
    });

    expect(sanitizeEndpoint("analyzeFoodText")).toBe("analyzeFoodText");
    expect(sanitizeEndpoint("chicken & rice")).toBe("unknown");
    expect(classifyCallableError({ code: "functions/unauthenticated" })).toBe(
      "auth"
    );
    expect(classifyCallableError({ code: "deadline-exceeded" })).toBe(
      "timeout"
    );
    expect(classifyCallableError({ code: "resource-exhausted" })).toBe("quota");
    expect(classifyCallableError({ code: "unavailable" })).toBe("network");
    expect(classifyCallableError({ code: "internal" })).toBe("server");
    expect(classifyCallableError({ code: "invalid-argument" })).toBe("client");
    expect(classifyHttpStatus(200)).toBe("ok");
    expect(classifyHttpStatus(429)).toBe("quota");
    expect(classifyHttpStatus(503)).toBe("server");
  });

  it("tracks Firestore reads, listener peak/detach bounds, and flushes deltas", () => {
    recordListenerAttach();
    recordListenerAttach();
    recordFirestoreRead({ source: "server", docs: 5, isQueryOp: true });
    recordFirestoreRead({ source: "cache", docs: 12, isQueryOp: false });
    recordListenerDetach();
    recordListenerDetach();
    recordListenerDetach(); // extra detach clamps at 0

    expect(getPerfSnapshot().firestore).toEqual({
      serverDocs: 5,
      cacheDocs: 12,
      readOps: 1,
      activeListeners: 0,
      listenerPeak: 2,
      listenerMounts: 2,
    });

    flushFirestoreMetrics();
    expect(trackSpy).toHaveBeenCalledWith("perf_firestore_reads", {
      serverDocs: 5,
      cacheDocs: 12,
      readOps: 1,
      listenerMounts: 2,
      listenerPeak: 2,
      platform: "web",
    });

    trackSpy.mockClear();
    flushFirestoreMetrics();
    expect(trackSpy).not.toHaveBeenCalled();
  });

  it("flushes frame and Firestore deltas on pagehide via startPerfMonitors", () => {
    const stop = startPerfMonitors();
    recordFrameSample(65, "/program");
    recordFirestoreRead({ source: "server", docs: 3, isQueryOp: true });

    window.dispatchEvent(new Event("pagehide"));

    expect(trackSpy).toHaveBeenCalledWith(
      "perf_long_frames",
      expect.objectContaining({ totalFrames: 1, jankFrames: 1 })
    );
    expect(trackSpy).toHaveBeenCalledWith(
      "perf_firestore_reads",
      expect.objectContaining({ serverDocs: 3, readOps: 1 })
    );
    stop();
  });

  it("computes percentiles, maps tab routes, and formats a plain-text report", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([10, 50, 20, 40, 30], 50)).toBe(30);
    expect(percentile([10, 50, 20, 40, 30], 95)).toBe(50);
    expect(tabFromPath("/")).toBe("home");
    expect(tabFromPath("/program/lift")).toBe("train");
    expect(tabFromPath("/food")).toBe("food");
    expect(tabFromPath("/space/123")).toBe("social");
    expect(tabFromPath("/history")).toBe("progress");
    expect(tabFromPath("/diagnostics")).toBeNull();

    recordCallableLatency({ endpoint: "analyzeFood", callMs: 850, ok: true });
    const report = formatPerfReport("1.2.0");
    expect(report).toContain("Tropos Speed Report (v1.2.0, web)");
    expect(report).toContain("Cold start:");
    expect(report).toContain("Tab switches:");
    expect(report).toContain("Long frames:");
    expect(report).toContain("Firestore:");
    expect(report).toContain("analyzeFood: 1x, p50=850 ms");
  });
});
