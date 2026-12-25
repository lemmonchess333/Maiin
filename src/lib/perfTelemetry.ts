/**
 * Real-phone speed & resource telemetry store.
 *
 * Measures five runtime metrics directly on the device without pulling
 * Firestore or any heavy SDK into the cold-start graph:
 *   1. Cold start: navigation start → auth → profile (cache vs server) → Home data paint.
 *   2. Tab switch: tab tap → destination route commit + double-rAF paint.
 *   3. Long frames: interaction-gated rAF hitch detector (works on iOS WKWebView
 *      where Chromium's `long-animation-frame` observer does not exist, and runs
 *      zero callbacks while the user is idle).
 *   4. Callable / HTTP endpoint latency: round-trip ms and outcome bucket.
 *   5. Firestore reads & live listeners: billed server docs vs cache docs,
 *      one-shot read ops, active/peak/mounted `onSnapshot` listeners.
 *
 * Every metric is kept in memory for instant inspection on `/diagnostics`
 * (`perfReport.ts`, lazy-loaded only on that route) and delivered through
 * `perfAnalytics.ts` (which respects consent, redaction, and the Share usage
 * analytics switch).
 */
import { Capacitor } from "@capacitor/core";
import { analyticsSettled } from "./analyticsProvider";
import { redactPagePath } from "./analyticsRedaction";
import {
  track as trackPerf,
  type CallableStatusBucket,
  type PerfPlatform,
  type PerfTab,
  type ProfileBootSource,
} from "./perfAnalytics";

export type { PerfPlatform } from "./perfAnalytics";

/** Frames slower than 50 ms drop >2 frames at 60 Hz; >100 ms is a visible hitch. */
export const JANK_FRAME_MS = 50;
export const SEVERE_FRAME_MS = 100;
/** Ignore gaps larger than 2 s — those are background suspensions or debugger pauses. */
const MAX_FRAME_SAMPLE_MS = 2000;
/** Keep the rAF sampler running briefly after user interaction, then pause completely. */
const INTERACTION_WINDOW_MS = 1500;
/** Periodic frame flush cadence during sustained active use. */
const FRAME_FLUSH_INTERVAL_MS = 60_000;
const FRAME_FLUSH_MIN_SAMPLES = 10;
/** Pending tab switches older than this were abandoned (e.g. redirect / cancel). */
const MAX_TAB_SWITCH_MS = 15_000;
const MAX_RECENT_SAMPLES = 30;
const MAX_ENDPOINT_SAMPLES = 30;
const ENDPOINT_TOKEN_RE = /^[a-zA-Z0-9_-]{1,40}$/;

export interface ColdStartMetrics {
  authMs: number | null;
  profileMs: number | null;
  profileSource: ProfileBootSource | null;
  profileReconcileMs: number | null;
  homeReadyMs: number | null;
  eligible: boolean;
}

export interface TabSwitchSample {
  fromTab: PerfTab;
  toTab: PerfTab;
  switchMs: number;
}

export interface FrameMetrics {
  totalFrames: number;
  jankFrames: number;
  severeFrames: number;
  maxFrameMs: number;
  worstRoute: string | null;
}

export interface CallableSample {
  endpoint: string;
  callMs: number;
  ok: boolean;
  status: CallableStatusBucket;
}

export interface FirestoreReadMetrics {
  serverDocs: number;
  cacheDocs: number;
  readOps: number;
  activeListeners: number;
  listenerPeak: number;
  listenerMounts: number;
}

export interface EndpointBucketView {
  readonly calls: number;
  readonly errors: number;
  readonly lastMs: number;
  readonly maxMs: number;
  readonly samples: readonly number[];
}

export interface PerfRawState {
  version: number;
  platform: PerfPlatform;
  coldStart: ColdStartMetrics;
  tabSwitchCount: number;
  tabSwitchDurations: readonly number[];
  recentTabSwitches: readonly TabSwitchSample[];
  frames: FrameMetrics;
  totalCallableCount: number;
  totalCallableErrors: number;
  recentCallables: readonly CallableSample[];
  endpointBuckets: ReadonlyMap<string, EndpointBucketView>;
  firestore: FirestoreReadMetrics;
}

interface PendingTabSwitch {
  fromTab: PerfTab;
  toTab: PerfTab;
  startedAt: number;
}

interface MutableEndpointBucket {
  calls: number;
  errors: number;
  lastMs: number;
  maxMs: number;
  samples: number[];
}

function nowMs(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  )
    return performance.now();
  return Date.now();
}

export function detectPerfPlatform(): PerfPlatform {
  if (typeof window === "undefined") return "web";
  try {
    const p = Capacitor.getPlatform();
    if (p === "ios" || p === "android") return p;
    return "web";
  } catch {
    return "web";
  }
}

export function tabFromPath(pathname: string): PerfTab | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === "/") return "home";
  if (p === "/program" || p.startsWith("/program/")) return "train";
  if (p === "/food" || p.startsWith("/food/")) return "food";
  if (p === "/history" || p.startsWith("/history/")) return "progress";
  if (
    p === "/social" ||
    p.startsWith("/social/") ||
    p === "/league" ||
    p.startsWith("/space/")
  ) {
    return "social";
  }
  return null;
}

export function sanitizeEndpoint(endpoint: string): string {
  return ENDPOINT_TOKEN_RE.test(endpoint) ? endpoint : "unknown";
}

export function classifyCallableError(err: unknown): CallableStatusBucket {
  if (err && typeof err === "object") {
    const code = String((err as { code?: unknown }).code ?? "").toLowerCase();
    const name = String((err as { name?: unknown }).name ?? "");
    if (name === "AbortError" || code.includes("deadline-exceeded"))
      return "timeout";
    if (code.includes("unauthenticated") || code.includes("permission-denied"))
      return "auth";
    if (code.includes("resource-exhausted")) return "quota";
    if (code.includes("unavailable") || name === "TypeError") return "network";
    if (
      code.includes("invalid-argument") ||
      code.includes("failed-precondition") ||
      code.includes("not-found") ||
      code.includes("already-exists") ||
      code.includes("out-of-range")
    )
      return "client";
    if (code.includes("internal") || code.includes("data-loss"))
      return "server";
  }
  return "unknown";
}

export function classifyHttpStatus(status: number): CallableStatusBucket {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 403) return "auth";
  if (status === 408 || status === 504) return "timeout";
  if (status === 429) return "quota";
  if (status >= 500) return "server";
  if (status >= 400) return "client";
  return "unknown";
}

/** The app opened on Home, in view. */
export function initialPathIsHome(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof document !== "undefined" && document.visibilityState === "hidden")
    return false;
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/+$/, "");
  let path = window.location.pathname;
  if (base && path.startsWith(base)) path = path.slice(base.length) || "/";
  return path === "/" || path === "" || path === "/index.html";
}

function currentRedactedRoute(): string {
  if (typeof window === "undefined") return "/";
  const base = (import.meta.env.BASE_URL ?? "/").replace(/\/+$/, "");
  let path = window.location.pathname;
  if (base && path.startsWith(base)) path = path.slice(base.length) || "/";
  return redactPagePath(path);
}

/* ── Mutable session state ────────────────────────────────────────────────── */

let stateVersion = 0;

let coldStart: ColdStartMetrics = {
  authMs: null,
  profileMs: null,
  profileSource: null,
  profileReconcileMs: null,
  homeReadyMs: null,
  eligible: initialPathIsHome(),
};
let coldStartEmitted = false;

let pendingTabSwitch: PendingTabSwitch | null = null;
let tabSwitchCount = 0;
let tabSwitchDurations: number[] = [];
let recentTabSwitches: TabSwitchSample[] = [];

let framesTotal: FrameMetrics = {
  totalFrames: 0,
  jankFrames: 0,
  severeFrames: 0,
  maxFrameMs: 0,
  worstRoute: null,
};
let framesDelta: FrameMetrics = {
  totalFrames: 0,
  jankFrames: 0,
  severeFrames: 0,
  maxFrameMs: 0,
  worstRoute: null,
};

let totalCallableCount = 0;
let totalCallableErrors = 0;
let recentCallables: CallableSample[] = [];
let endpointBuckets = new Map<string, MutableEndpointBucket>();

let firestoreTotal: FirestoreReadMetrics = {
  serverDocs: 0,
  cacheDocs: 0,
  readOps: 0,
  activeListeners: 0,
  listenerPeak: 0,
  listenerMounts: 0,
};
let firestoreDelta = {
  serverDocs: 0,
  cacheDocs: 0,
  readOps: 0,
  listenerMounts: 0,
  listenerPeak: 0,
};

const snapshotListeners = new Set<() => void>();

function notify(): void {
  stateVersion += 1;
  for (const listener of snapshotListeners) listener();
}

export function subscribePerfSnapshot(listener: () => void): () => void {
  snapshotListeners.add(listener);
  return () => {
    snapshotListeners.delete(listener);
  };
}

export function getPerfRawState(): PerfRawState {
  return {
    version: stateVersion,
    platform: detectPerfPlatform(),
    coldStart,
    tabSwitchCount,
    tabSwitchDurations,
    recentTabSwitches,
    frames: framesTotal,
    totalCallableCount,
    totalCallableErrors,
    recentCallables,
    endpointBuckets,
    firestore: firestoreTotal,
  };
}

/* ── 1. Cold start ────────────────────────────────────────────────────────── */

export function invalidateColdStart(): void {
  if (!coldStart.eligible) return;
  coldStart = { ...coldStart, eligible: false };
  notify();
}

export function recordAuthResolved(signedIn: boolean): void {
  if (coldStart.authMs !== null) return;
  const authMs = Math.max(0, Math.round(nowMs()));
  coldStart = {
    ...coldStart,
    authMs,
    eligible: coldStart.eligible && signedIn,
  };
  notify();
}

export function recordProfileReady(source: ProfileBootSource): void {
  const elapsed = Math.max(0, Math.round(nowMs()));
  if (coldStart.profileMs === null) {
    coldStart = {
      ...coldStart,
      profileMs: elapsed,
      profileSource: source,
    };
    notify();
    return;
  }
  if (source === "server" && coldStart.profileReconcileMs === null) {
    coldStart = { ...coldStart, profileReconcileMs: elapsed };
    notify();
  }
}

export function recordHomeReady(): void {
  if (coldStartEmitted || !coldStart.eligible) return;
  if (
    typeof document !== "undefined" &&
    document.visibilityState === "hidden"
  ) {
    invalidateColdStart();
    return;
  }
  coldStartEmitted = true;
  const bootMs = Math.max(0, Math.round(nowMs()));
  coldStart = { ...coldStart, homeReadyMs: bootMs };
  notify();

  const payload = {
    bootMs,
    ...(coldStart.authMs !== null ? { authMs: coldStart.authMs } : {}),
    ...(coldStart.profileMs !== null ? { profileMs: coldStart.profileMs } : {}),
    ...(coldStart.profileSource !== null
      ? { profileSource: coldStart.profileSource }
      : {}),
    platform: detectPerfPlatform(),
  };

  // Cold start often lands before async native/web analytics init finishes.
  // Waiting on analyticsSettled() preserves the exact captured timestamps while
  // still dropping silently whenever the person hasn't consented or opted out.
  void analyticsSettled()
    .then((active) => {
      if (active) trackPerf("perf_cold_start", payload);
    })
    .catch(() => {});
}

/* ── 2. Tab switching ─────────────────────────────────────────────────────── */

let pokeFrameWindow: (() => void) | null = null;

export function markTabSwitchStart(
  fromPath: string | null,
  toPath: string
): void {
  const fromTab = fromPath ? tabFromPath(fromPath) : null;
  const toTab = tabFromPath(toPath);
  if (toTab && toTab !== "home" && !coldStartEmitted) {
    invalidateColdStart();
  }
  if (!fromTab || !toTab || fromTab === toTab) {
    pendingTabSwitch = null;
    return;
  }
  pendingTabSwitch = { fromTab, toTab, startedAt: nowMs() };
  pokeFrameWindow?.();
}

/**
 * Complete a pending tab switch once the destination route commits inside
 * `<Suspense>`. Waits two animation frames so layout + compositor paint are
 * included in `switchMs`. Returns a cancel callback for unmount cleanup.
 */
export function completeTabSwitch(pathname: string): () => void {
  const pending = pendingTabSwitch;
  if (!pending) return () => {};
  const currentTab = tabFromPath(pathname);
  if (currentTab !== pending.toTab) {
    pendingTabSwitch = null;
    return () => {};
  }

  let cancelled = false;
  let raf1 = 0;
  let raf2 = 0;

  const finish = () => {
    if (cancelled) return;
    if (pendingTabSwitch !== pending) return;
    pendingTabSwitch = null;
    const elapsed = Math.round(nowMs() - pending.startedAt);
    if (elapsed < 0 || elapsed > MAX_TAB_SWITCH_MS) return;

    const sample: TabSwitchSample = {
      fromTab: pending.fromTab,
      toTab: pending.toTab,
      switchMs: elapsed,
    };
    tabSwitchCount += 1;
    tabSwitchDurations = [...tabSwitchDurations, elapsed].slice(-100);
    recentTabSwitches = [...recentTabSwitches, sample].slice(
      -MAX_RECENT_SAMPLES
    );
    notify();

    trackPerf("perf_tab_switch", {
      fromTab: sample.fromTab,
      toTab: sample.toTab,
      switchMs: sample.switchMs,
      platform: detectPerfPlatform(),
    });
  };

  if (typeof requestAnimationFrame === "function") {
    raf1 = requestAnimationFrame(() => {
      if (cancelled) return;
      raf2 = requestAnimationFrame(finish);
    });
  } else {
    finish();
  }

  return () => {
    cancelled = true;
    if (typeof cancelAnimationFrame === "function") {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    }
  };
}

/* ── 3. Interactive long-frame monitor (iOS WKWebView + Web) ─────────────── */

export function recordFrameSample(dtMs: number, route?: string): void {
  if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > MAX_FRAME_SAMPLE_MS) return;
  const rounded = Math.round(dtMs);
  const isJank = dtMs > JANK_FRAME_MS;
  const isSevere = dtMs > SEVERE_FRAME_MS;
  // Read for a new worst frame only: this runs on every frame after a tap.
  const nextRoute =
    rounded > framesTotal.maxFrameMs || rounded > framesDelta.maxFrameMs
      ? route
        ? redactPagePath(route)
        : currentRedactedRoute()
      : null;

  framesTotal = {
    totalFrames: framesTotal.totalFrames + 1,
    jankFrames: framesTotal.jankFrames + (isJank ? 1 : 0),
    severeFrames: framesTotal.severeFrames + (isSevere ? 1 : 0),
    maxFrameMs:
      rounded > framesTotal.maxFrameMs ? rounded : framesTotal.maxFrameMs,
    worstRoute:
      rounded > framesTotal.maxFrameMs ? nextRoute : framesTotal.worstRoute,
  };
  framesDelta = {
    totalFrames: framesDelta.totalFrames + 1,
    jankFrames: framesDelta.jankFrames + (isJank ? 1 : 0),
    severeFrames: framesDelta.severeFrames + (isSevere ? 1 : 0),
    maxFrameMs:
      rounded > framesDelta.maxFrameMs ? rounded : framesDelta.maxFrameMs,
    worstRoute:
      rounded > framesDelta.maxFrameMs ? nextRoute : framesDelta.worstRoute,
  };
  stateVersion += 1;
}

export function flushFrameMetrics(force = false): void {
  if (framesDelta.totalFrames === 0) return;
  if (!force && framesDelta.totalFrames < FRAME_FLUSH_MIN_SAMPLES) return;

  const snap = framesDelta;
  framesDelta = {
    totalFrames: 0,
    jankFrames: 0,
    severeFrames: 0,
    maxFrameMs: 0,
    worstRoute: null,
  };
  notify();

  trackPerf("perf_long_frames", {
    totalFrames: snap.totalFrames,
    jankFrames: snap.jankFrames,
    severeFrames: snap.severeFrames,
    maxFrameMs: snap.maxFrameMs,
    ...(snap.worstRoute ? { worstRoute: snap.worstRoute } : {}),
    platform: detectPerfPlatform(),
  });
}

/* ── 4. Callable & HTTP endpoint latency ──────────────────────────────────── */

export function recordCallableLatency(entry: {
  endpoint: string;
  callMs: number;
  ok: boolean;
  status?: CallableStatusBucket;
}): void {
  const endpoint = sanitizeEndpoint(entry.endpoint);
  const callMs = Math.max(0, Math.round(entry.callMs));
  const status: CallableStatusBucket =
    entry.status ?? (entry.ok ? "ok" : "unknown");

  totalCallableCount += 1;
  if (!entry.ok) totalCallableErrors += 1;

  const sample: CallableSample = { endpoint, callMs, ok: entry.ok, status };
  recentCallables = [...recentCallables, sample].slice(-MAX_RECENT_SAMPLES);

  const existing = endpointBuckets.get(endpoint);
  if (existing) {
    existing.calls += 1;
    if (!entry.ok) existing.errors += 1;
    existing.lastMs = callMs;
    if (callMs > existing.maxMs) existing.maxMs = callMs;
    existing.samples.push(callMs);
    if (existing.samples.length > MAX_ENDPOINT_SAMPLES) {
      existing.samples.shift();
    }
  } else {
    endpointBuckets.set(endpoint, {
      calls: 1,
      errors: entry.ok ? 0 : 1,
      lastMs: callMs,
      maxMs: callMs,
      samples: [callMs],
    });
  }
  notify();

  trackPerf("perf_callable_latency", {
    endpoint,
    callMs,
    ok: entry.ok,
    status,
    platform: detectPerfPlatform(),
  });
}

/* ── 5. Firestore reads & live listeners ──────────────────────────────────── */

export function recordFirestoreRead(entry: {
  source: "server" | "cache";
  docs: number;
  isQueryOp: boolean;
}): void {
  const docs = Math.max(0, Math.round(entry.docs));
  const ops = entry.isQueryOp ? 1 : 0;
  firestoreTotal = {
    ...firestoreTotal,
    serverDocs:
      firestoreTotal.serverDocs + (entry.source === "server" ? docs : 0),
    cacheDocs: firestoreTotal.cacheDocs + (entry.source === "cache" ? docs : 0),
    readOps: firestoreTotal.readOps + ops,
  };
  firestoreDelta = {
    ...firestoreDelta,
    serverDocs:
      firestoreDelta.serverDocs + (entry.source === "server" ? docs : 0),
    cacheDocs: firestoreDelta.cacheDocs + (entry.source === "cache" ? docs : 0),
    readOps: firestoreDelta.readOps + ops,
  };
  notify();
}

export function recordListenerAttach(): void {
  const nextActive = firestoreTotal.activeListeners + 1;
  firestoreTotal = {
    ...firestoreTotal,
    activeListeners: nextActive,
    listenerMounts: firestoreTotal.listenerMounts + 1,
    listenerPeak: Math.max(firestoreTotal.listenerPeak, nextActive),
  };
  firestoreDelta = {
    ...firestoreDelta,
    listenerMounts: firestoreDelta.listenerMounts + 1,
    listenerPeak: Math.max(firestoreDelta.listenerPeak, nextActive),
  };
  notify();
}

export function recordListenerDetach(): void {
  const nextActive = Math.max(0, firestoreTotal.activeListeners - 1);
  firestoreTotal = {
    ...firestoreTotal,
    activeListeners: nextActive,
  };
  notify();
}

export function flushFirestoreMetrics(): void {
  if (
    firestoreDelta.serverDocs === 0 &&
    firestoreDelta.cacheDocs === 0 &&
    firestoreDelta.readOps === 0 &&
    firestoreDelta.listenerMounts === 0
  ) {
    return;
  }

  const snap = firestoreDelta;
  firestoreDelta = {
    serverDocs: 0,
    cacheDocs: 0,
    readOps: 0,
    listenerMounts: 0,
    listenerPeak: firestoreTotal.activeListeners,
  };

  trackPerf("perf_firestore_reads", {
    serverDocs: snap.serverDocs,
    cacheDocs: snap.cacheDocs,
    readOps: snap.readOps,
    listenerMounts: snap.listenerMounts,
    listenerPeak: snap.listenerPeak,
    platform: detectPerfPlatform(),
  });
}

/* ── Lifecycle monitor bootstrap ──────────────────────────────────────────── */

let monitorsStarted = false;

/**
 * Start the passive interaction-gated frame monitor and visibility/pagehide
 * flush hooks. Safe to call once from `main.tsx`; returns a teardown callback.
 */
export function startPerfMonitors(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  if (monitorsStarted) return () => {};
  monitorsStarted = true;

  let rafId = 0;
  let lastTs = 0;
  let activeUntil = 0;
  let flushedSinceActivity = false;

  const stopLoop = () => {
    if (rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = 0;
    lastTs = 0;
  };

  const tick = (ts: number) => {
    rafId = 0;
    if (document.visibilityState === "hidden") {
      lastTs = 0;
      return;
    }
    if (lastTs > 0) {
      recordFrameSample(ts - lastTs);
      flushedSinceActivity = false;
    }
    lastTs = ts;
    if (ts < activeUntil && typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(tick);
    } else {
      lastTs = 0;
      if (!flushedSinceActivity) {
        flushedSinceActivity = true;
        notify();
      }
    }
  };

  const poke = () => {
    if (document.visibilityState === "hidden") return;
    activeUntil = nowMs() + INTERACTION_WINDOW_MS;
    if (!rafId && typeof requestAnimationFrame === "function") {
      lastTs = 0;
      rafId = requestAnimationFrame(tick);
    }
  };
  pokeFrameWindow = poke;

  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      if (!coldStartEmitted) invalidateColdStart();
      stopLoop();
      flushFrameMetrics(true);
      flushFirestoreMetrics();
    } else {
      lastTs = 0;
    }
  };

  const onPageHide = () => {
    stopLoop();
    flushFrameMetrics(true);
    flushFirestoreMetrics();
  };

  const interactionEvents: readonly (keyof WindowEventMap)[] = [
    "pointerdown",
    "touchstart",
    "touchmove",
    "wheel",
    "keydown",
  ];
  for (const ev of interactionEvents) {
    window.addEventListener(ev, poke, { passive: true });
  }
  window.addEventListener("scroll", poke, { passive: true, capture: true });
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);

  const flushTimer = window.setInterval(() => {
    flushFrameMetrics(false);
  }, FRAME_FLUSH_INTERVAL_MS);

  return () => {
    monitorsStarted = false;
    pokeFrameWindow = null;
    stopLoop();
    window.clearInterval(flushTimer);
    for (const ev of interactionEvents) {
      window.removeEventListener(ev, poke);
    }
    window.removeEventListener("scroll", poke, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", onPageHide);
  };
}

/** Test-only reset helper so unit tests start from a clean slate. */
export function resetPerfTelemetryForTests(opts?: {
  coldStartEligible?: boolean;
}): void {
  stateVersion += 1;
  coldStart = {
    authMs: null,
    profileMs: null,
    profileSource: null,
    profileReconcileMs: null,
    homeReadyMs: null,
    eligible: opts?.coldStartEligible ?? true,
  };
  coldStartEmitted = false;
  pendingTabSwitch = null;
  tabSwitchCount = 0;
  tabSwitchDurations = [];
  recentTabSwitches = [];
  framesTotal = {
    totalFrames: 0,
    jankFrames: 0,
    severeFrames: 0,
    maxFrameMs: 0,
    worstRoute: null,
  };
  framesDelta = {
    totalFrames: 0,
    jankFrames: 0,
    severeFrames: 0,
    maxFrameMs: 0,
    worstRoute: null,
  };
  totalCallableCount = 0;
  totalCallableErrors = 0;
  recentCallables = [];
  endpointBuckets = new Map();
  firestoreTotal = {
    serverDocs: 0,
    cacheDocs: 0,
    readOps: 0,
    activeListeners: 0,
    listenerPeak: 0,
    listenerMounts: 0,
  };
  firestoreDelta = {
    serverDocs: 0,
    cacheDocs: 0,
    readOps: 0,
    listenerMounts: 0,
    listenerPeak: 0,
  };
  monitorsStarted = false;
  pokeFrameWindow = null;
}
