/**
 * Diagnostics snapshot & plain-text report builder for real-phone speed telemetry.
 *
 * Kept separate from `perfTelemetry.ts` so percentile calculation and report
 * formatting stay off the cold-start `index` chunk and load only when the
 * operator opens `/diagnostics`.
 */
import {
  getPerfRawState,
  type CallableSample,
  type ColdStartMetrics,
  type FirestoreReadMetrics,
  type FrameMetrics,
  type PerfPlatform,
  type TabSwitchSample,
} from "./perfTelemetry";

export interface EndpointStats {
  endpoint: string;
  calls: number;
  errors: number;
  lastMs: number;
  maxMs: number;
  medianMs: number;
  p95Ms: number;
}

export interface PerfSnapshot {
  platform: PerfPlatform;
  coldStart: ColdStartMetrics;
  tabSwitches: {
    count: number;
    medianMs: number | null;
    p95Ms: number | null;
    recent: readonly TabSwitchSample[];
  };
  frames: FrameMetrics;
  callables: {
    totalCalls: number;
    totalErrors: number;
    recent: readonly CallableSample[];
    byEndpoint: readonly EndpointStats[];
  };
  firestore: FirestoreReadMetrics;
}

/** Nearest-rank percentile on a positive sample list (`p` in 0..100). */
export function percentile(
  values: readonly number[],
  p: number
): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((Math.min(100, Math.max(0, p)) / 100) * sorted.length);
  const idx = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[idx];
}

let cachedVersion = -1;
let cachedSnapshot: PerfSnapshot | null = null;

/** Cached snapshot suitable for React's `useSyncExternalStore`. */
export function getPerfSnapshot(): PerfSnapshot {
  const raw = getPerfRawState();
  if (cachedSnapshot && cachedVersion === raw.version) {
    return cachedSnapshot;
  }

  const byEndpoint: EndpointStats[] = [...raw.endpointBuckets.entries()]
    .map(([endpoint, bucket]) => ({
      endpoint,
      calls: bucket.calls,
      errors: bucket.errors,
      lastMs: bucket.lastMs,
      maxMs: bucket.maxMs,
      medianMs: percentile(bucket.samples, 50) ?? bucket.lastMs,
      p95Ms: percentile(bucket.samples, 95) ?? bucket.maxMs,
    }))
    .sort((a, b) => b.p95Ms - a.p95Ms);

  cachedVersion = raw.version;
  cachedSnapshot = {
    platform: raw.platform,
    coldStart: { ...raw.coldStart },
    tabSwitches: {
      count: raw.tabSwitchCount,
      medianMs: percentile(raw.tabSwitchDurations, 50),
      p95Ms: percentile(raw.tabSwitchDurations, 95),
      recent: raw.recentTabSwitches,
    },
    frames: { ...raw.frames },
    callables: {
      totalCalls: raw.totalCallableCount,
      totalErrors: raw.totalCallableErrors,
      recent: raw.recentCallables,
      byEndpoint,
    },
    firestore: { ...raw.firestore },
  };
  return cachedSnapshot;
}

export function formatPerfReport(version: string): string {
  const s = getPerfSnapshot();
  const lines: string[] = [
    `Tropos Speed Report (v${version}, ${s.platform})`,
    `Cold start: home=${s.coldStart.homeReadyMs !== null ? `${s.coldStart.homeReadyMs} ms` : "n/a"}, auth=${s.coldStart.authMs !== null ? `${s.coldStart.authMs} ms` : "n/a"}, profile=${s.coldStart.profileMs !== null ? `${s.coldStart.profileMs} ms (${s.coldStart.profileSource ?? "?"})` : "n/a"}${s.coldStart.profileReconcileMs !== null ? `, reconcile=${s.coldStart.profileReconcileMs} ms` : ""}`,
    `Tab switches: ${s.tabSwitches.count} (p50=${s.tabSwitches.medianMs !== null ? `${s.tabSwitches.medianMs} ms` : "n/a"}, p95=${s.tabSwitches.p95Ms !== null ? `${s.tabSwitches.p95Ms} ms` : "n/a"})`,
    `Long frames: ${s.frames.totalFrames} sampled, ${s.frames.jankFrames} >50 ms (${s.frames.totalFrames > 0 ? ((s.frames.jankFrames / s.frames.totalFrames) * 100).toFixed(1) : "0.0"}%), ${s.frames.severeFrames} >100 ms, worst=${s.frames.maxFrameMs} ms${s.frames.worstRoute ? ` (${s.frames.worstRoute})` : ""}`,
    `Firestore: ${s.firestore.serverDocs} server docs, ${s.firestore.cacheDocs} cache docs, ${s.firestore.readOps} reads, ${s.firestore.activeListeners} active listeners (peak ${s.firestore.listenerPeak}, ${s.firestore.listenerMounts} mounts)`,
    `Callables: ${s.callables.totalCalls} calls (${s.callables.totalErrors} errors)`,
  ];
  for (const ep of s.callables.byEndpoint.slice(0, 8)) {
    lines.push(
      `  - ${ep.endpoint}: ${ep.calls}x, p50=${ep.medianMs} ms, p95=${ep.p95Ms} ms, max=${ep.maxMs} ms${ep.errors > 0 ? `, ${ep.errors} err` : ""}`
    );
  }
  return lines.join("\n");
}
