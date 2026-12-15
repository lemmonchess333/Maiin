/**
 * Real-phone runtime speed telemetry — one-door analytics wrapper (`surface: "perf"`).
 *
 * Follows the exact same contract as `homeAnalytics.ts`, `foodAnalytics.ts`,
 * and `lifecycleAnalytics.ts`: every event flows through `analyticsClient.emit`,
 * which applies redaction and respects the person's Share usage analytics
 * setting and pre-notice gate. No health figures, no typed text, and no user
 * identifiers are ever declared or emitted here.
 */
import { emit } from "./analyticsClient";

export type PerfPlatform = "ios" | "android" | "web";

export type PerfTab = "home" | "train" | "food" | "social" | "progress";

export type ProfileBootSource = "cache" | "server";

export type CallableStatusBucket =
  | "ok"
  | "timeout"
  | "network"
  | "auth"
  | "quota"
  | "server"
  | "client"
  | "unknown";

export type PerfEvent =
  | "perf_cold_start"
  | "perf_tab_switch"
  | "perf_long_frames"
  | "perf_callable_latency"
  | "perf_firestore_reads";

export interface PerfEventMetadata {
  /** perf_cold_start: ms from navigation start until Home paints non-loading data. */
  bootMs?: number;
  /** perf_cold_start: ms from navigation start until Auth first resolves. */
  authMs?: number;
  /** perf_cold_start: ms from navigation start until profile first unblocks the shell. */
  profileMs?: number;
  /** perf_cold_start: whether the first unblocking profile came from local cache or server. */
  profileSource?: ProfileBootSource;
  /** Runtime shell where the timing was recorded. */
  platform?: PerfPlatform;
  /** perf_tab_switch: tab navigated away from. */
  fromTab?: PerfTab;
  /** perf_tab_switch: tab navigated to. */
  toTab?: PerfTab;
  /** perf_tab_switch: ms from tab tap until destination commits and paints. */
  switchMs?: number;
  /** perf_long_frames: interactive frames sampled during the window. */
  totalFrames?: number;
  /** perf_long_frames: sampled frames exceeding 50 ms (>2 dropped 60 Hz frames). */
  jankFrames?: number;
  /** perf_long_frames: sampled frames exceeding 100 ms (visible stutter). */
  severeFrames?: number;
  /** perf_long_frames: worst single frame gap (ms) observed in the window. */
  maxFrameMs?: number;
  /** perf_long_frames: redacted route path (`redactPagePath`) of the worst frame. */
  worstRoute?: string;
  /** perf_callable_latency: Cloud Function or lookup endpoint token (fixed ASCII identifier). */
  endpoint?: string;
  /** perf_callable_latency: round-trip ms from call start to resolution/rejection. */
  callMs?: number;
  /** perf_callable_latency: whether the call succeeded. */
  ok?: boolean;
  /** perf_callable_latency: coarse outcome/error bucket (never raw error text). */
  status?: CallableStatusBucket;
  /** perf_firestore_reads: server-sourced documents delivered (`fromCache === false`). */
  serverDocs?: number;
  /** perf_firestore_reads: cache-sourced documents delivered (`fromCache === true`). */
  cacheDocs?: number;
  /** perf_firestore_reads: one-shot getDoc/getDocs/getCountFromServer operations. */
  readOps?: number;
  /** perf_firestore_reads: `onSnapshot` subscriptions attached in this window. */
  listenerMounts?: number;
  /** perf_firestore_reads: peak concurrent `onSnapshot` listeners in this window. */
  listenerPeak?: number;
}

export function track(
  event: PerfEvent,
  metadata: PerfEventMetadata = {}
): void {
  emit("perf", event, metadata as Record<string, unknown>);
}
