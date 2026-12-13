/**
 * localStorage persistence for in-flight runs. Phase B3 of the
 * Run-setup audit — closes the data-loss surface where a force-close,
 * tab crash, or long background suspend lost the entire run.
 *
 * RUN-06 (2026-07-12): persistence is now BOUNDED + INCREMENTAL.
 * Previously every 5-second write re-serialised the ENTIRE growing GPS
 * trail to one key — O(n²) work over a run and, on a marathon
 * (~14k points), a >1MB synchronous localStorage write every 5s
 * (main-thread jank + a real risk of hitting the ~5MB quota mid-run).
 * Now the trail is split into fixed-size CHUNKS: a sealed chunk is
 * never rewritten, so each write only re-serialises the small current
 * partial chunk (≤ CHUNK_SIZE points) plus a tiny meta record. A
 * marathon costs the same per write as a 5K.
 *
 * Layout (all uid-scoped):
 *   <prefix>:<uid>            → META: config, timer, phase, lastWriteAt,
 *                               pointCount, chunkCount (small, rewritten
 *                               every tick).
 *   <prefix>:<uid>:pts:<i>    → CHUNK i: a JSON array of ≤ CHUNK_SIZE
 *                               GPSPoints. Sealed chunks are immutable.
 *
 * Meta is written LAST on every save, so a chunk-write failure (quota)
 * leaves meta pointing at the previous consistent state — the read
 * path reconstructs only the committed `pointCount` prefix. A partial
 * chunk extended before a later refusal can therefore retain its old
 * committed points; any new chunk beyond `chunkCount` is ignored.
 *
 * Schema is versioned (`v: 2`); a bump invalidates every existing
 * entry on the next read (v1 was the single-blob layout), so a format
 * change ships without a migration script. The 6-hour cutoff discards an
 * abandoned active run; a finished review remains recoverable for seven days.
 *
 * Write path is best-effort: every storage op goes through `localStore`,
 * which never throws, so a quota-exceeded or private-mode environment
 * falls through to "run continues in memory, no recoverability" instead
 * of breaking the live run — and a failed chunk write returns before the
 * meta commit, so the counts never advance past chunks that persisted.
 * Absent storage (SSR / Node tests) simply reads as "nothing stored".
 */

import type { GPSPoint, Split } from "./gps";
import type { RouteQuality } from "./routeQuality";
import {
  parseLapAnchors,
  parseRunLapSplits,
  type LapAnchor,
  type RunLapSplit,
} from "./runLaps";
import {
  parseRunSessionIdentity,
  type RunSessionIdentity,
} from "./runSessionIdentity";
import { readString, remove, writeJson } from "@/lib/localStore";
import {
  parseSessionPlayerCheckpoint,
  type SessionPlayerCheckpoint,
} from "./sessionPlayerCheckpoint";
import {
  parseManualDistanceDraft,
  type ManualDistanceDraft,
} from "./manualDistanceDraft";
/* RunConfig's canonical home is runConfigDefaults.ts (pure module, no
 * UI imports — RunSetupModal only re-exports it). Importing the pure
 * module keeps storage/auth off the UI layer (2026-07-11 audit batch 3:
 * this line was the root of the auth -> runResumeStorage ->
 * RunSetupModal -> ShoeSelector -> useShoes -> auth cycles). */
import type { RunConfig } from "@/components/run/runConfigDefaults";

/** Schema version. Bump invalidates every stored entry on next read.
 *  v1 = single-blob layout; v2 = meta + chunked points (RUN-06). */
export const RUN_RESUME_SCHEMA_VERSION = 2 as const;

/** Points per chunk. A sealed chunk is never rewritten, so this is the
 *  ceiling on per-write serialisation cost. 250 GPSPoints ≈ tens of KB
 *  — cheap to rewrite every 5s, and a chunk seals roughly every ~4 min
 *  of running (1 pt/s), so the write set is ~1 chunk at any moment. */
export const RUN_RESUME_CHUNK_SIZE = 250 as const;

/**
 * localStorage key PREFIX. Includes the schema-version suffix so a bump
 * doesn't collide with old entries lingering at the previous key. The
 * actual key is uid-scoped (`<prefix>:<uid>`) so account B on a shared
 * device never sees account A's in-flight GPS trail in the Resume
 * chooser — and can't save A's run into B's account. See `runResumeKey`.
 */
export const RUN_RESUME_KEY_PREFIX = "tropos:run:resume:v1";

/**
 * Legacy un-scoped key from before uid scoping. Dropped on the first
 * read (mirrors the offlineQueue.ts PR #820 legacy-drop pattern): we
 * have no safe way to attribute the snapshot to a uid retroactively, so
 * better to discard than to risk offering it to the wrong account.
 */
export const LEGACY_RUN_RESUME_KEY = "tropos:run:resume:v1";

/** Build the uid-scoped META key for a given user. */
export function runResumeKey(uid: string): string {
  return `${RUN_RESUME_KEY_PREFIX}:${uid}`;
}

/** Build the uid-scoped CHUNK key for chunk index `i`. */
export function runResumeChunkKey(uid: string, i: number): string {
  return `${runResumeKey(uid)}:pts:${i}`;
}

/** Max age before a stored run silently discards on read. Six hours
 *  comfortably exceeds any plausible interrupted-run gap (marathon
 *  finishers do not pause for 6h) while keeping ancient sessions out
 *  of the prompt rotation. */
export const RUN_RESUME_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** A finished run can wait for review after the app is relaunched. */
export const RUN_FINISHED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Small finish data kept beside the chunked trace until review or discard. */
export interface StoredRunFinish {
  finishedAt: number;
  watchCompanionUsed?: boolean;
  distance: number;
  elapsed: number;
  splits: Split[];
  elevationGain: number;
  intervalData?: RunConfig["intervals"];
  routeQuality: RouteQuality | null;
  workPortion: { seconds: number; meters: number } | null;
  lapSplits?: RunLapSplit[];
}

export interface StoredRun {
  /** Schema version. Hard gate — mismatch → discard on read. */
  v: typeof RUN_RESUME_SCHEMA_VERSION;
  /** Snapshot of the run config at start, including Phase B1
   *  planMetadata so the resumed run keeps its plan adherence. */
  config: RunConfig;
  /** Present for new runs; older in-flight snapshots can resume without it. */
  identity?: RunSessionIdentity;
  /** Watch command revision retained through app death. */
  watchRevision?: number;
  /** ms epoch when the run originally started. */
  startedAt: number;
  /** First timer start, after GPS acquisition/countdown. Omitted while the
   *  run is still preparing or on snapshots made before this field existed. */
  recordingStartedAt?: number;
  /** Cumulative elapsed seconds at last write — what
   *  `useRunTimer.accumulatedRef` held. Combined with `isRunning`
   *  and `lastWriteAt` on rehydrate. */
  accumulatedSeconds: number;
  /** Was the timer actively counting at last write? `false` if the
   *  user had paused. Drives whether Resume re-arms `timer.resume()`. */
  isRunning: boolean;
  /** Full GPS points buffer. Down-sampling happens at save time
   *  (RunSummary), not here — Resume needs the full trail to render
   *  the live map accurately. Reconstructed from chunks on read. */
  points: GPSPoint[];
  /** ms epoch of the most recent write. Drives the 6h cutoff. */
  lastWriteAt: number;
  /** Run phase at write time. A finished snapshot carries the review data;
   *  `/run` routes it to RunSummary instead of restarting its timer. */
  phase: "active" | "paused" | "finished";
  /** Present exactly when Finish has produced a recoverable review. */
  finish?: StoredRunFinish;
  /** Undefined on legacy snapshots; null means optional coaching was invalid. */
  playerCheckpoint?: SessionPlayerCheckpoint | null;
  /** Optional raw manual/treadmill input, in the unit the runner typed. */
  manualDistanceDraft?: ManualDistanceDraft;
  /** Manual lap button presses recorded before crash/leave so laps survive resume. */
  manualLapAnchors?: LapAnchor[];
}

/** The small record stored at the META key — everything in StoredRun
 *  except the points, plus the counts needed to reconstruct them. */
interface StoredMeta {
  v: typeof RUN_RESUME_SCHEMA_VERSION;
  config: RunConfig;
  identity?: unknown;
  watchRevision?: unknown;
  startedAt: number;
  recordingStartedAt?: number;
  accumulatedSeconds: number;
  isRunning: boolean;
  lastWriteAt: number;
  phase: "active" | "paused" | "finished";
  finish?: unknown;
  pointCount: number;
  chunkCount: number;
  playerCheckpoint?: unknown;
  manualDistanceDraft?: unknown;
  manualLapAnchors?: unknown;
}

function chunkCountFor(pointCount: number): number {
  return Math.ceil(pointCount / RUN_RESUME_CHUNK_SIZE);
}

/** Best-effort read of the raw meta record (no age/version gating) —
 *  used by the write path to decide same-run vs fresh. */
function readMetaRaw(uid: string): StoredMeta | null {
  const raw = readString(runResumeKey(uid));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidMeta(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Defensive write — a storage failure (quota mid-write, private-mode
 * Safari, no storage at all in SSR / Node) reports false and never
 * propagates: the live run is more important than recoverability.
 *
 * Incremental: only chunks from the previous partial chunk onward are
 * rewritten; sealed chunks are left untouched. Meta is written LAST, and
 * the first failed chunk write returns before it, so a mid-write quota
 * failure never advances the counts past the chunks that actually
 * persisted.
 *
 * Returns true on success so call sites can debounce / log failures.
 */
export function writeStoredRun(uid: string, snapshot: StoredRun): boolean {
  if (!uid) return false;
  const prior = readMetaRaw(uid);
  const newCount = snapshot.points.length;
  const newChunks = chunkCountFor(newCount);

  // Same run only when the meta is the current version, the start
  // timestamp matches, and the trail hasn't shrunk (a shrink means a
  // reset / different run reusing the key). Otherwise: fresh — wipe
  // the prior run's chunks and write every chunk from scratch.
  const sameRun =
    prior !== null &&
    prior.startedAt === snapshot.startedAt &&
    (prior.identity === undefined && snapshot.identity === undefined
      ? true
      : parseRunSessionIdentity(prior.identity, uid)?.sessionId ===
        snapshot.identity?.sessionId) &&
    newCount >= prior.pointCount;

  if (!sameRun && prior) {
    for (let i = 0; i < prior.chunkCount; i++) {
      remove(runResumeChunkKey(uid, i));
    }
  }

  // Only the previous partial chunk and any brand-new chunks are dirty
  // during an active/paused append; on finish, moving-time reconciliation can
  // stamp pausedMs onto points in earlier sealed chunks, so rewrite from 0.
  const firstDirty =
    sameRun && snapshot.phase !== "finished"
      ? Math.floor(prior!.pointCount / RUN_RESUME_CHUNK_SIZE)
      : 0;
  for (let i = firstDirty; i < newChunks; i++) {
    const slice = snapshot.points.slice(
      i * RUN_RESUME_CHUNK_SIZE,
      (i + 1) * RUN_RESUME_CHUNK_SIZE
    );
    if (!writeJson(runResumeChunkKey(uid, i), slice)) return false;
  }
  // In the same-run path a shrink is impossible (guarded above), so
  // there are never stale trailing chunks to remove here.

  // Meta LAST — the commit point. Until this lands the read path
  // still sees the previous consistent (pointCount, chunkCount).
  const meta: StoredMeta = {
    v: RUN_RESUME_SCHEMA_VERSION,
    config: snapshot.config,
    ...(snapshot.identity ? { identity: snapshot.identity } : {}),
    ...(snapshot.watchRevision !== undefined
      ? { watchRevision: snapshot.watchRevision }
      : {}),
    startedAt: snapshot.startedAt,
    ...(snapshot.recordingStartedAt !== undefined
      ? { recordingStartedAt: snapshot.recordingStartedAt }
      : {}),
    accumulatedSeconds: snapshot.accumulatedSeconds,
    isRunning: snapshot.isRunning,
    lastWriteAt: snapshot.lastWriteAt,
    phase: snapshot.phase,
    ...(snapshot.finish ? { finish: snapshot.finish } : {}),
    pointCount: newCount,
    chunkCount: newChunks,
    ...(snapshot.playerCheckpoint !== undefined
      ? { playerCheckpoint: snapshot.playerCheckpoint }
      : {}),
    ...(snapshot.manualDistanceDraft !== undefined
      ? { manualDistanceDraft: snapshot.manualDistanceDraft }
      : {}),
    ...(snapshot.manualLapAnchors && snapshot.manualLapAnchors.length > 0
      ? { manualLapAnchors: snapshot.manualLapAnchors }
      : {}),
  };
  return writeJson(runResumeKey(uid), meta);
}

/**
 * Reads + validates + reconstructs. Returns null when:
 *   - localStorage unavailable
 *   - no stored entry
 *   - JSON malformed
 *   - schema version mismatch
 *   - older than RUN_RESUME_MAX_AGE_MS
 *   - missing required fields (defensive)
 *   - a points chunk is missing / corrupt (partial trail is not a safe
 *     recovery — discard the whole run rather than resume a gap)
 *
 * Side effect: any discard branch clears the entry (meta + chunks) so
 * subsequent reads don't keep trying. Also drops the legacy un-scoped
 * key on every read (one-time migration — see LEGACY_RUN_RESUME_KEY).
 */
export function readStoredRun(
  uid: string,
  now: number = Date.now()
): StoredRun | null {
  // Drop the legacy un-scoped entry on first read so a pre-scoping
  // snapshot can never surface in the chooser under the wrong account.
  dropLegacyKey();
  if (!uid) return null;

  const raw = readString(runResumeKey(uid));
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearStoredRun(uid);
    return null;
  }

  if (!isValidMeta(parsed)) {
    clearStoredRun(uid);
    return null;
  }
  if (parsed.v !== RUN_RESUME_SCHEMA_VERSION) {
    clearStoredRun(uid);
    return null;
  }
  const maxAge =
    parsed.phase === "finished"
      ? RUN_FINISHED_MAX_AGE_MS
      : RUN_RESUME_MAX_AGE_MS;
  if (now - parsed.lastWriteAt > maxAge) {
    clearStoredRun(uid);
    return null;
  }
  const identity =
    parsed.identity === undefined
      ? null
      : parseRunSessionIdentity(parsed.identity, uid);
  if (parsed.identity !== undefined && !identity) {
    clearStoredRun(uid);
    return null;
  }
  const finish = parseStoredRunFinish(parsed.finish);
  if (parsed.phase === "finished" && !finish) {
    clearStoredRun(uid);
    return null;
  }

  // Reconstruct the trail from its chunks. Any missing / corrupt chunk
  // makes the trail non-contiguous → unsafe to resume → discard.
  const points: GPSPoint[] = [];
  for (let i = 0; i < parsed.chunkCount; i++) {
    const chunkRaw = readString(runResumeChunkKey(uid, i));
    if (chunkRaw === null) {
      clearStoredRun(uid);
      return null;
    }
    try {
      const chunk = JSON.parse(chunkRaw) as unknown;
      // An append can extend the previous partial chunk before a later
      // chunk or META write is refused. META still commits the old prefix,
      // which remains complete: ignore only its uncommitted tail. Every
      // sealed chunk must still contain all 250 points, and a short or
      // oversized chunk is corruption rather than an interrupted append.
      const expectedCount = Math.min(
        RUN_RESUME_CHUNK_SIZE,
        parsed.pointCount - points.length
      );
      if (
        !Array.isArray(chunk) ||
        expectedCount <= 0 ||
        chunk.length < expectedCount ||
        chunk.length > RUN_RESUME_CHUNK_SIZE
      ) {
        clearStoredRun(uid);
        return null;
      }
      points.push(...(chunk.slice(0, expectedCount) as GPSPoint[]));
    } catch {
      clearStoredRun(uid);
      return null;
    }
  }
  // Belt-and-braces: the reconstructed length must match the committed
  // pointCount (a torn write would fail here).
  if (points.length !== parsed.pointCount) {
    clearStoredRun(uid);
    return null;
  }

  const manualDistanceDraft = parseManualDistanceDraft(
    parsed.manualDistanceDraft
  );
  const manualLapAnchors = parseLapAnchors(parsed.manualLapAnchors);

  return {
    v: parsed.v,
    config: parsed.config,
    ...(identity ? { identity } : {}),
    ...(typeof parsed.watchRevision === "number"
      ? { watchRevision: parsed.watchRevision }
      : {}),
    startedAt: parsed.startedAt,
    ...(parsed.recordingStartedAt !== undefined
      ? { recordingStartedAt: parsed.recordingStartedAt }
      : {}),
    accumulatedSeconds: parsed.accumulatedSeconds,
    isRunning: parsed.isRunning,
    points,
    lastWriteAt: parsed.lastWriteAt,
    phase: parsed.phase,
    ...(finish ? { finish } : {}),
    ...(parsed.playerCheckpoint !== undefined
      ? {
          playerCheckpoint: parseSessionPlayerCheckpoint(
            parsed.playerCheckpoint
          ),
        }
      : {}),
    ...(manualDistanceDraft ? { manualDistanceDraft } : {}),
    ...(manualLapAnchors.length > 0 ? { manualLapAnchors } : {}),
  };
}

/** What a screen outside the run needs to offer it back: the run without
 *  its trail. */
export type StoredRunSummary = Omit<StoredRun, "points" | "playerCheckpoint">;

/**
 * The stored run, without its trail, for the screens that offer it back
 * (Home's and Train's In progress strip). Reads the small META record
 * only, so a marathon's chunks are never parsed off the run page, and
 * changes nothing: the run page's own read (`readStoredRun`) still
 * validates the trail and discards a broken one when the run is opened.
 */
export function readStoredRunSummary(
  uid: string,
  now: number = Date.now()
): StoredRunSummary | null {
  if (!uid) return null;
  const meta = readMetaRaw(uid);
  if (!meta || meta.v !== RUN_RESUME_SCHEMA_VERSION) return null;
  const maxAge =
    meta.phase === "finished" ? RUN_FINISHED_MAX_AGE_MS : RUN_RESUME_MAX_AGE_MS;
  if (now - meta.lastWriteAt > maxAge) return null;
  const identity =
    meta.identity === undefined
      ? null
      : parseRunSessionIdentity(meta.identity, uid);
  if (meta.identity !== undefined && !identity) return null;
  const finish = parseStoredRunFinish(meta.finish);
  if (meta.phase === "finished" && !finish) return null;
  const manualDistanceDraft = parseManualDistanceDraft(
    meta.manualDistanceDraft
  );
  return {
    v: meta.v,
    config: meta.config,
    ...(identity ? { identity } : {}),
    ...(typeof meta.watchRevision === "number"
      ? { watchRevision: meta.watchRevision }
      : {}),
    startedAt: meta.startedAt,
    ...(meta.recordingStartedAt !== undefined
      ? { recordingStartedAt: meta.recordingStartedAt }
      : {}),
    accumulatedSeconds: meta.accumulatedSeconds,
    isRunning: meta.isRunning,
    lastWriteAt: meta.lastWriteAt,
    phase: meta.phase,
    ...(finish ? { finish } : {}),
    ...(manualDistanceDraft ? { manualDistanceDraft } : {}),
  };
}

/**
 * Best-effort removal of the legacy un-scoped key. Idempotent; never
 * throws. The legacy key has no `:uid` suffix so it can never collide
 * with a scoped key — this only removes the pre-scoping global entry.
 */
function dropLegacyKey(): void {
  remove(LEGACY_RUN_RESUME_KEY);
}

/**
 * Idempotent delete of meta + every chunk. Safe to call from
 * save-success, discard, and cancel paths without checking whether
 * anything was stored. Uses the meta's chunkCount when available; also
 * sweeps forward defensively (bounded) so orphan chunks from a corrupt
 * meta can't linger.
 */
export function clearStoredRun(uid: string): void {
  if (!uid) return;
  const meta = readMetaRaw(uid);
  remove(runResumeKey(uid));
  const known = meta?.chunkCount ?? 0;
  // Remove the known chunks, then keep sweeping until the first gap so
  // a stale run with more chunks than a corrupt meta claims is still
  // fully cleaned. Hard cap guards against an unbounded loop.
  const CAP = 100_000;
  for (let i = 0; i < CAP; i++) {
    const key = runResumeChunkKey(uid, i);
    if (readString(key) === null && i >= known) break;
    remove(key);
  }
  if (meta) announceClear();
}

/* A stored run going away is announced: saved, discarded or expired. The
   week rollover waits on a run from last week still on this phone
   (`useProgram`), and once it goes it reads the recent runs again, so a
   run saved just after midnight counts for the week it was started in.
   Announced after the call, never inside it: a read that discards an
   expired run can run while a page renders, and a listener that set state
   there would update another component mid-render. */
const clearListeners = new Set<() => void>();
let clears = 0;

function announceClear(): void {
  clears++;
  queueMicrotask(() => clearListeners.forEach((listener) => listener()));
}

/** For `useSyncExternalStore`, with `storedRunClears`. */
export function subscribeStoredRunClears(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => {
    clearListeners.delete(listener);
  };
}

/** How many stored runs have gone on this device, for
 *  `useSyncExternalStore`. */
export const storedRunClears = () => clears;

// ─── Internal validation ────────────────────────────────────────────

/**
 * Defensive shape check for the META record. Doesn't deep-validate
 * RunConfig — if that type drifts, the stored entry would also have
 * been written by the same drifted code, so it stays internally
 * consistent. Only the top-level keys the read path dereferences are
 * checked.
 */
function isValidMeta(value: unknown): value is StoredMeta {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  if (typeof r.v !== "number") return false;
  if (typeof r.startedAt !== "number") return false;
  if (
    r.recordingStartedAt !== undefined &&
    (!Number.isFinite(r.recordingStartedAt) ||
      (r.recordingStartedAt as number) <= 0)
  )
    return false;
  if (typeof r.accumulatedSeconds !== "number") return false;
  if (typeof r.isRunning !== "boolean") return false;
  if (typeof r.lastWriteAt !== "number") return false;
  if (typeof r.pointCount !== "number") return false;
  if (typeof r.chunkCount !== "number") return false;
  if (
    r.watchRevision !== undefined &&
    (!Number.isSafeInteger(r.watchRevision) || (r.watchRevision as number) < 0)
  )
    return false;
  if (r.phase !== "active" && r.phase !== "paused" && r.phase !== "finished")
    return false;
  if (!r.config || typeof r.config !== "object") return false;
  return true;
}

function parseStoredRunFinish(value: unknown): StoredRunFinish | null {
  if (!value || typeof value !== "object") return null;
  const finish = value as Record<string, unknown>;
  if (
    !Number.isFinite(finish.finishedAt) ||
    !Number.isFinite(finish.distance) ||
    !Number.isFinite(finish.elapsed) ||
    !Array.isArray(finish.splits) ||
    !Number.isFinite(finish.elevationGain)
  )
    return null;
  const parsedLaps =
    finish.lapSplits !== undefined
      ? parseRunLapSplits(finish.lapSplits)
      : undefined;
  return {
    ...(value as StoredRunFinish),
    ...(parsedLaps && parsedLaps.length > 0 ? { lapSplits: parsedLaps } : {}),
  };
}
