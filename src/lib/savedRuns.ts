/**
 * Saved runs, read one way.
 *
 * Twenty modules used to reach into `users/{uid}/runs` directly, each with
 * its own query, its own projection and its own idea of which day a run
 * belongs to. That is how two readers came to order by `createdAt`, a field
 * no saved run has, and read nothing from May to October 2026, and how
 * Lift3's start-date rule reached History and the recap but not the streak
 * or Food's burn.
 *
 * This module is the one place that knows the stored shape:
 * - day-window reads combine the stored `date` with the legacy
 *   `completedAt` window, so a run synced late still appears on its run day;
 * - how the stored timestamp becomes a `Date`, and the old field forms;
 * - the day a run belongs to: Lift3, the day it STARTED (`date`),
 *   falling back to the day it completed for
 *   runs saved before `date` existed;
 * - how runs accepted on this phone but not yet synced join the list.
 *
 * Readers ask for a window of days and get `SavedRun`s. Eligibility stays a
 * reader's call (`runStatsEligibility.ts` keeps its three policies apart on
 * purpose); every `SavedRun` carries the fields those policies read.
 */
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type DocumentData,
  type Query,
} from "firebase/firestore";
import { db } from "./firebase";
import { logger } from "./logger";
import { parseLocalDate } from "./dateHelpers";
import { pendingDocumentWrites } from "./offlineQueue";
import {
  fetchSaved,
  fetchSavedRead,
  type SavedSessionSource,
} from "./savedSessions";
import { holdRunHistory } from "./runPlacingHistory";
import {
  isRunDateKey,
  readRunExecutionTarget,
  runEvidenceDate,
  type RunExecutionTarget,
} from "./runExecutionEvidence";
import {
  KEPT_ROUTE_POINTS,
  sampleRoute,
  type RouteCoordinate,
} from "./routeSegments";
import { detectBestEfforts, hasImpossibleStep, type GPSPoint } from "./gps";
import { pinnedWorkPace, type SessionSegment } from "./runSegments";
import { isTreadmillRun } from "./runGuards";
import { elapsedSecondsOf } from "./runElapsed";
import type { RanAll, RunPlace } from "@/types/run";
import type { RunStartWeather } from "./heatAdjustment";
import { healthImportOf, type HealthImport } from "./healthRunRecord";

export interface RunSummaryItem {
  id: string;
  distance: number; // metres
  duration: number; // seconds
  avgPace: number; // sec/km
  elevationGain: number;
  calories: number;
  activityType: string;
  /** "treadmill" for a run on one (Pgm8): its stored `place`, or, for a
   *  run saved before the treadmill became a place, its `activityType:
   *  "treadmill"`. Absent for every other run. The eligibility policies
   *  and the guards read it (`isTreadmillRun`). */
  place?: RunPlace;
  completedAt: Date;
  /** When the run started, as it saved it (`startedAt`). Absent on a run
   *  saved without one. Runs are ranked in the order they started
   *  (`compareRunOrder`). */
  startedAt?: Date;
  date?: string;
  executionTarget?: RunExecutionTarget | null;
  routeQuality?: string | null;
  /** Post-run effort check-in (#1523). null when skipped. Read by the
   *  Run14 ease-week nudge (harder-streak trigger). */
  relativeEffort: "easier" | "matched" | "harder" | null;
  /** "Did you run all of it?" (`ranAllOfIt.ts`). Absent when it was skipped
   *  or never asked, as for a run from Apple Health. */
  ranAll?: RanAll;
  /** A6: persisted pace-verdict tone. null when the session had no
   *  judgeable target (freeform / custom / pre-A6 runs). Read by the
   *  adaptive-intensity trigger + post-ease bounce check. Optional so
   *  existing item builders (tests, fixtures) stay assignable — the
   *  parser always sets it. */
  paceVerdictTone?: "on" | "fast" | "easy-too-fast" | "slow" | "heat" | null;
  routePreview?: RouteCoordinate[];
  /* Validity metadata persisted by PR #480. Carried on the item so
     downstream UI (Recent Runs badges) can render transparency
     labels without re-querying. Stat aggregations consult these
     via the eligibility helpers. Optional because legacy docs
     (pre-#480) don't have the fields. */
  isInvalid?: boolean;
  savedAnyway?: boolean;
  /** Each whole kilometre's time in seconds, in order, as the run saved
   *  them (`splits[].time`; a saved run's splits are always kilometres).
   *  Empty for a run that saved none: treadmill, manual, and runs from
   *  before splits were kept. A run's time over 1, 5 or 10 km falls back
   *  to these (`runEffortSeconds`). */
  kmSplitSeconds?: number[];
  /** The quickest 1K, 5K and 10K in the trace, as the run saved them
   *  (`detectBestEfforts`): metres and seconds. Absent for a run that
   *  timed none, and for runs saved before they were kept. A new run's
   *  post compares its own with them (Soc15), and Bests and the Running
   *  page list the fastest (`runEffortSeconds`). */
  bestEfforts?: { distance: number; time: number }[];
  /** Optional heart-rate zone summary saved on HR-tracked runs, read by
   *  hybrid training load (TRIMP) calculations. */
  heartRate?: {
    averageBpm: number;
    maxBpm: number;
    coverage: number;
    zoneSeconds: [number, number, number, number, number];
    belowZoneSeconds?: number;
    maxHr: number;
  };
}

/** A saved run as every reader sees it. */
export interface SavedRun extends RunSummaryItem {
  /** The local "YYYY-MM-DD" the run belongs to (Lift3): the day it started,
   *  or the day it completed for a run saved before `date` existed. Count,
   *  bucket and match a run by this, never by `completedAt`'s own day. */
  day: string;
  /** What was RUN: `actualTemplateId`, else `plannedTemplateId`, else the
   *  legacy `templateId`. Saved runs carry no plain `templateId`. */
  templateId?: string;
  /** Legacy run type, read by the claim map's race-day check. */
  type?: string;
  /** The planned run day it was started as (`scheduledRunId`, P0-6), which
   *  it fills on any day of that run's week (Eng2 call 2, C3). Absent for a
   *  run started from no planned run. */
  scheduledRunId?: string;
  /** When the run was saved, in epoch seconds: a legacy `createdAt` where
   *  one exists, else `completedAt`. Orders claims. */
  savedAtSeconds: number;
  /** The shoe the run is logged against, if any: the top-level `shoeId`
   *  every run has saved since the field existed, else the shoe its launch
   *  config named. */
  shoeId?: string;
  /** The time and distance run in the session's work segments, a tempo's
   *  blocks or an interval session's reps, as the run saved them;
   *  null for a run with none, and for runs
   *  saved before. A tempo's benchmark is read from them (Pgm8 R1). */
  workPortion?: { seconds: number; meters: number } | null;
  /** The work segments were run at a pace the plan pinned, a goal-pace
   *  tempo's race goal (A2, `pinnedWorkPace`): their pace says what the
   *  goal was, not what the runner can do. */
  workPacePinned?: boolean;
  /** Run27 (14): the run started on a hot or extreme day, as the run
   *  screen saved it with the run's config (`runConfig.hotDay`). Such a run
   *  never lowers a benchmark (`heatHoldsBenchmark`). Absent on any other
   *  day, and for a run whose weather could not be read. */
  hotDay?: boolean;
  /** Eng3 call 4: the temperature and dew point the run started in, as the
   *  run screen kept them with its config (`runConfig.startWeather`). Absent
   *  when its weather was not read, and for runs saved before it was kept. */
  startWeather?: RunStartWeather;
  /** Run28: seconds from the clock's start to the finish,
   *  `recordingEndedAt` less `recordingStartedAt` (`runElapsed.ts`); absent
   *  for a run saved without both. `duration` is the moving time. */
  elapsedSeconds?: number;
  /** Run28 call 4: the run was saved as the goal race, so it keeps its
   *  `racePrediction`, and its time is its elapsed time. */
  goalRace?: boolean;
  /** Run32 step 3: catalogue race id (`raceGoal.eventSpaceId`) kept when this
   *  run was saved as the goal race; used to match next year's race by id. */
  raceEventSpaceId?: string;
  /** Run31: the run was added from Apple Health, and what the app kept
   *  about the workout. Absent on every other run. Such a run counts for
   *  its owner as any run does, and in what other people see only when a
   *  device recorded it (`isSharedEligible`). */
  healthImport?: HealthImport;
}

/**
 * Which runs a reader wants. `since` and `until` are session days (local
 * "YYYY-MM-DD", inclusive), so a window means "runs that belong to these
 * days" under the same rule every surface uses.
 */
export type RunWindow =
  | { since: string; until?: string; cap?: number }
  | { latest: number }
  | { all: true };

function toDate(value: unknown): Date | null {
  let date: Date | null = null;
  if (value instanceof Timestamp) date = value.toDate();
  else if (value instanceof Date) date = value;
  else if (typeof value === "number") date = new Date(value);
  else if (
    value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    date = (value as { toDate: () => Date }).toDate();
  } else if (
    value &&
    typeof (value as { seconds?: unknown }).seconds === "number"
  ) {
    // A Timestamp that lost its class on the way: structured clone (router
    // state) and JSON keep only `{ seconds, nanoseconds }`.
    date = new Date((value as { seconds: number }).seconds * 1000);
  }
  return date && Number.isFinite(date.getTime()) ? date : null;
}

/**
 * One saved split's time, or 0 when it cannot be read as a kilometre. A
 * kilometre's time in seconds IS its pace per km (`paceSeconds`), so a row
 * where the two disagree was cut on some other lap and would put a mile
 * into a "5K".
 */
function kmSplitSecondsOf(split: unknown): number {
  if (!split || typeof split !== "object") return 0;
  const { time, paceSeconds } = split as {
    time?: unknown;
    paceSeconds?: unknown;
  };
  if (typeof time !== "number" || !Number.isFinite(time) || time <= 0) return 0;
  if (
    typeof paceSeconds === "number" &&
    Number.isFinite(paceSeconds) &&
    paceSeconds > 0 &&
    Math.abs(paceSeconds - time) > 2
  ) {
    return 0;
  }
  return time;
}

const finite = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

const measured = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** The weather a saved run started in (Eng3 call 4), or null when it kept
 *  none or the figures aren't a temperature and a dew point a run could
 *  start in. */
function startWeatherOf(value: unknown): RunStartWeather | null {
  if (!value || typeof value !== "object") return null;
  const { temperatureC, dewPointC } = value as Record<string, unknown>;
  const plausible = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n) && n >= -60 && n <= 60;
  if (!plausible(temperatureC) || !plausible(dewPointC)) return null;
  if (dewPointC > temperatureC + 0.5) return null;
  return { temperatureC, dewPointC };
}

/** A saved run's work portion, or null when it has none or it can't be
 *  read as seconds and metres. */
function workPortionOf(
  value: unknown
): { seconds: number; meters: number } | null {
  if (!value || typeof value !== "object") return null;
  const { seconds, meters } = value as { seconds?: unknown; meters?: unknown };
  return measured(seconds) && measured(meters) ? { seconds, meters } : null;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

/** One best effort a run keeps: metres, seconds, and the name the finish
 *  gave it ("1K") where it saved one. */
export interface KeptEffort {
  distance: number;
  time: number;
  label?: string;
}

/** A saved run's best efforts, each a positive distance and time; those
 *  that can't be read are left out. */
function bestEffortsOf(value: unknown): KeptEffort[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((effort: unknown) => {
    if (!effort || typeof effort !== "object") return [];
    const { distance, time, label } = effort as {
      distance?: unknown;
      time?: unknown;
      label?: unknown;
    };
    return measured(distance) && measured(time) && distance > 0 && time > 0
      ? [{ distance, time, ...(typeof label === "string" ? { label } : {}) }]
      : [];
  });
}

/** A saved run's kept trace, when every point has a place and a time. */
function keptTrace(value: unknown): GPSPoint[] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const readable = value.every((point: unknown) => {
    const p = point as Partial<GPSPoint> | null;
    return (
      !!p &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lon) &&
      Number.isFinite(p.timestamp)
    );
  });
  return readable ? (value as GPSPoint[]) : null;
}

/**
 * The best efforts a saved run is timed by, on Bests, the Running page,
 * the run's page and its placings, and whether its kilometre splits may
 * stand in where it saved none (`runEffortSeconds`).
 *
 * What the finish saved, unless the trace the run kept has a step faster
 * than any runner (`hasImpossibleStep`). Until 2 Nov 2026 the
 * finish timed efforts across such a step, the catch-up the smoothing made
 * after a gap in the fixes, so a 2.85 km run at 8:51 /km kept a "1K 4:29"
 * and held Fastest 1K on Bests above its own Best pace (owner, 23 Nov
 * 2026). Its kilometres were cut from the same trace, so they do not stand
 * in either. A trace kept whole (under `KEPT_ROUTE_POINTS`) is the one the
 * finish read, and is timed again by the rule as it is now, which refuses
 * the step; a thinned one can only time a stretch slow (`RunDetail`), so
 * the run times nothing.
 */
export function keptBestEfforts(data: DocumentData): {
  efforts: KeptEffort[];
  splitsStandIn: boolean;
} {
  const saved = bestEffortsOf(data.bestEfforts);
  const trace = keptTrace(data.points);
  if (!trace || !hasImpossibleStep(trace))
    return { efforts: saved, splitsStandIn: true };
  return {
    efforts:
      trace.length < KEPT_ROUTE_POINTS
        ? detectBestEfforts(trace, finite(data.distance))
        : [],
    splitsStandIn: false,
  };
}

/**
 * A stored run document as a `SavedRun`, or null when it has no readable
 * completion time (such a document cannot be windowed or dated).
 */
export function parseSavedRun(id: string, data: DocumentData): SavedRun | null {
  const completedAt = toDate(data.completedAt);
  if (!completedAt) return null;
  const startedAt = toDate(data.startedAt);
  const date = isRunDateKey(data.date) ? data.date : undefined;
  const savedAt = toDate(data.createdAt) ?? completedAt;
  const kept = keptBestEfforts(data);
  const bestEfforts = kept.efforts.map(({ distance, time }) => ({
    distance,
    time,
  }));
  const elapsedSeconds = elapsedSecondsOf(
    data.recordingStartedAt,
    data.recordingEndedAt
  );

  return {
    id,
    distance: finite(data.distance),
    duration: finite(data.duration),
    avgPace: finite(data.avgPace),
    elevationGain: finite(data.elevationGain),
    calories: finite(data.calories),
    activityType: data.activityType || "freerun",
    ...(isTreadmillRun(data) ? { place: "treadmill" as const } : {}),
    completedAt,
    ...(startedAt ? { startedAt } : {}),
    date,
    day: runEvidenceDate({ date, completedAt }),
    executionTarget: readRunExecutionTarget(data),
    routeQuality:
      typeof data.routeQuality?.confidence === "string"
        ? data.routeQuality.confidence
        : typeof data.routeQuality === "string"
          ? data.routeQuality
          : null,
    relativeEffort:
      data.relativeEffort === "easier" ||
      data.relativeEffort === "matched" ||
      data.relativeEffort === "harder"
        ? data.relativeEffort
        : null,
    ...(data.ranAll === "all" ||
    data.ranAll === "some" ||
    data.ranAll === "short"
      ? { ranAll: data.ranAll }
      : {}),
    paceVerdictTone:
      data.paceVerdictTone === "on" ||
      data.paceVerdictTone === "fast" ||
      data.paceVerdictTone === "easy-too-fast" ||
      data.paceVerdictTone === "slow" ||
      data.paceVerdictTone === "heat"
        ? data.paceVerdictTone
        : null,
    isInvalid: data.isInvalid === true,
    savedAnyway: data.savedAnyway === true,
    kmSplitSeconds:
      kept.splitsStandIn && Array.isArray(data.splits)
        ? (data.splits as unknown[]).map(kmSplitSecondsOf)
        : [],
    routePreview:
      data.points?.length > 1
        ? sampleRoute(data.points as RouteCoordinate[], 20).map((p) => ({
            lat: p.lat,
            lon: p.lon,
            ...(p.breakBefore ? { breakBefore: true } : {}),
          }))
        : data.routePreview,
    templateId:
      text(data.actualTemplateId) ??
      text(data.plannedTemplateId) ??
      text(data.templateId),
    type: text(data.type),
    ...(text(data.scheduledRunId)
      ? { scheduledRunId: text(data.scheduledRunId) }
      : {}),
    savedAtSeconds: Math.floor(savedAt.getTime() / 1000),
    shoeId: text(data.shoeId) ?? text(data.runConfig?.shoeId),
    workPortion: workPortionOf(data.workPortion),
    workPacePinned:
      Array.isArray(data.runConfig?.segments) &&
      pinnedWorkPace(data.runConfig.segments as SessionSegment[]) !== null,
    ...(data.runConfig?.hotDay === true ? { hotDay: true } : {}),
    ...(startWeatherOf(data.runConfig?.startWeather)
      ? { startWeather: startWeatherOf(data.runConfig?.startWeather)! }
      : {}),
    ...(bestEfforts.length > 0 ? { bestEfforts } : {}),
    ...(elapsedSeconds !== null ? { elapsedSeconds } : {}),
    ...(data.racePrediction?.v === 1 ? { goalRace: true } : {}),
    ...(text(data.raceEventSpaceId)
      ? { raceEventSpaceId: text(data.raceEventSpaceId) }
      : {}),
    ...(healthImportOf(data.healthImport)
      ? { healthImport: healthImportOf(data.healthImport)! }
      : {}),
    ...(heartRateSummaryOf(data.heartRate)
      ? { heartRate: heartRateSummaryOf(data.heartRate)! }
      : {}),
  };
}

function heartRateSummaryOf(
  value: unknown
): RunSummaryItem["heartRate"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const hr = value as {
    averageBpm?: unknown;
    maxBpm?: unknown;
    coverage?: unknown;
    zoneSeconds?: unknown;
    belowZoneSeconds?: unknown;
    maxHr?: unknown;
  };
  if (
    !measured(hr.coverage) ||
    !Array.isArray(hr.zoneSeconds) ||
    hr.zoneSeconds.length !== 5 ||
    !hr.zoneSeconds.every((z) => measured(z))
  ) {
    return undefined;
  }
  return {
    averageBpm: finite(hr.averageBpm),
    maxBpm: finite(hr.maxBpm),
    coverage: hr.coverage,
    zoneSeconds: hr.zoneSeconds as [number, number, number, number, number],
    ...(measured(hr.belowZoneSeconds)
      ? { belowZoneSeconds: hr.belowZoneSeconds }
      : {}),
    maxHr: finite(hr.maxHr),
  };
}

/** Whether a run belongs to the window's days. */
export function inRunWindow(run: SavedRun, window: RunWindow): boolean {
  if (!("since" in window)) return true;
  return (
    run.day >= window.since && (window.until == null || run.day <= window.until)
  );
}

function dayStart(key: string): Date {
  return parseLocalDate(key);
}

/**
 * Legacy completion-time query. Modern runs also need an event-day query:
 * a run saved or synced days later may have `completedAt` outside a bounded
 * history window. The companion query below supplies it; this one retains
 * older documents without `date`.
 */
export function savedRunsQuery(uid: string, window: RunWindow): Query {
  const runs = collection(db, "users", uid, "runs");
  if ("latest" in window) {
    return query(runs, orderBy("completedAt", "desc"), limit(window.latest));
  }
  if ("all" in window) return query(runs, orderBy("completedAt", "desc"));
  const lower = where(
    "completedAt",
    ">=",
    Timestamp.fromDate(dayStart(window.since))
  );
  const capped = window.cap != null ? [limit(window.cap)] : [];
  if (window.until == null)
    return query(runs, lower, orderBy("completedAt", "desc"), ...capped);
  const afterUntil = dayStart(window.until);
  afterUntil.setDate(afterUntil.getDate() + 2);
  return query(
    runs,
    lower,
    where("completedAt", "<", Timestamp.fromDate(afterUntil)),
    orderBy("completedAt", "desc"),
    ...capped
  );
}

/** Read the event day as well as the legacy completion window. A saved run
 *  has carried `date` for years, but older records may lack it. Neither
 *  query alone can provide complete history across both document shapes. */
export function savedRunsQueries(uid: string, window: RunWindow): Query[] {
  const legacy = savedRunsQuery(uid, window);
  if (!("since" in window)) return [legacy];
  const runs = collection(db, "users", uid, "runs");
  const capped = window.cap != null ? [limit(window.cap)] : [];
  const upper = window.until == null ? [] : [where("date", "<=", window.until)];
  const byDay = query(
    runs,
    where("date", ">=", window.since),
    ...upper,
    orderBy("date", "desc"),
    ...capped
  );
  return [byDay, legacy];
}

/** Fields that, when a queued merge write touches none of them, leave the
 *  run's launch target as it was. A queued effort or shoe update must not
 *  erase what the run was planned to be. */
const EXECUTION_FIELDS = [
  "runConfig",
  "planMode",
  "planSource",
  "matchedPlanExact",
  "offPlan",
  "scheduledRunId",
  "activityType",
];

/**
 * The runs a reader loaded, with the runs this phone has accepted but not
 * yet synced laid over them, kept to the window and newest first. A run
 * saved offline is the user's run from the moment Save is tapped: every
 * surface shows it, not only the one that saved it.
 */
export function withQueuedRuns(
  uid: string | null | undefined,
  loaded: readonly SavedRun[],
  window: RunWindow
): SavedRun[] {
  const byId = new Map(loaded.map((run) => [run.id, run]));
  if (uid) {
    for (const entry of pendingDocumentWrites(uid, `users/${uid}/runs`)) {
      const base = entry.merge ? byId.get(entry.id) : undefined;
      if (entry.merge && !base) continue;
      const run = parseSavedRun(entry.id, { ...base, ...entry.data });
      if (!run) continue;
      if (base) {
        // A parsed run is not a stored document: what the parser derived
        // from fields the merge write did not touch is carried over as-is.
        const touched = (key: string) => Object.hasOwn(entry.data, key);
        if (!EXECUTION_FIELDS.some(touched))
          run.executionTarget = base.executionTarget ?? null;
        if (!touched("runConfig")) {
          run.workPacePinned = base.workPacePinned ?? false;
          if (base.hotDay) run.hotDay = true;
          if (base.startWeather) run.startWeather = base.startWeather;
        }
        if (!touched("splits")) run.kmSplitSeconds = base.kmSplitSeconds;
        if (!touched("createdAt") && !touched("completedAt"))
          run.savedAtSeconds = base.savedAtSeconds;
      }
      byId.set(entry.id, run);
    }
  }
  const runs = [...byId.values()]
    .filter((run) => inRunWindow(run, window))
    .sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime());
  if ("latest" in window) return runs.slice(0, window.latest);
  return "cap" in window && window.cap != null
    ? runs.slice(0, window.cap)
    : runs;
}

/** Parse a query's documents, dropping any that cannot be read. */
export function parseSavedRunDocs(
  docs: readonly { id: string; data: () => DocumentData }[]
): SavedRun[] {
  const runs: SavedRun[] = [];
  for (const d of docs) {
    const run = parseSavedRun(d.id, d.data());
    if (run) runs.push(run);
  }
  return runs;
}

/** A stable key for a window: a live query restarts only when it changes. */
export function runWindowKey(window: RunWindow): string {
  if ("latest" in window) return `latest:${window.latest}`;
  if ("all" in window) return "all";
  return `days:${window.since}:${window.until ?? ""}:${window.cap ?? ""}`;
}

/** Saved runs as a session source, for `useSavedSessions` and `fetchSaved`. */
export const SAVED_RUNS: SavedSessionSource<SavedRun, RunWindow> = {
  collection: "runs",
  windowKey: runWindowKey,
  query: savedRunsQuery,
  queries: savedRunsQueries,
  parseDocs: parseSavedRunDocs,
  inWindow: inRunWindow,
  withQueued: withQueuedRuns,
};

/**
 * Every saved run, and whether the read is the whole history (`known`):
 * made online and answered by the server. A failed read, or one answered
 * from this phone's cache, could miss older runs, and a first claimed from
 * it would call a seasoned runner's half marathon their first (as
 * `earlierSessions` guards in firstSession.ts). The read is left with the
 * run placings' held history (`runPlacingHistory.ts`), so a run's page
 * ranks from it without reading again.
 */
async function readWholeHistory(
  uid: string
): Promise<{ runs: SavedRun[]; known: boolean }> {
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  const { items, fromCache } = await fetchSavedRead(SAVED_RUNS, uid, {
    all: true,
  });
  const known = online && !fromCache;
  holdRunHistory(uid, items, known);
  return { runs: items, known };
}

/**
 * Every saved run, for a finished run's pace badges and its post's firsts
 * and bests (RunSummary), and for a run's page to place it. `known` is
 * whether the read is the whole history (`readWholeHistory`). The runs are
 * returned either way, for what can use a partial history; a failed read
 * returns none.
 */
export async function readRunHistory(
  uid: string
): Promise<{ runs: SavedRun[]; known: boolean }> {
  try {
    return await readWholeHistory(uid);
  } catch (err) {
    logger.error("[savedRuns] run history not read", err);
    return { runs: [], known: false };
  }
}

/**
 * One read of a window, for readers that do not stay subscribed. Runs saved
 * on this phone and not yet synced are included when `uid` is the signed-in
 * account (another account has none queued here). A read of every run is
 * also held for the run placings (`readWholeHistory`).
 */
export async function fetchSavedRuns(
  uid: string,
  window: RunWindow
): Promise<SavedRun[]> {
  if ("all" in window) return (await readWholeHistory(uid)).runs;
  return fetchSaved(SAVED_RUNS, uid, window);
}

/** A saved run with the trace it kept (up to `KEPT_ROUTE_POINTS` points,
 *  each with its place and time). */
export interface TracedRun extends SavedRun {
  points: GPSPoint[];
}

/** The runs whose saved distance lies in `band` (metres, both ends
 *  included): one range on `distance`, which every saved run has, answered
 *  from the field's own index. */
export function savedRunsInDistanceQuery(
  uid: string,
  band: { min: number; max: number }
): Query {
  return query(
    collection(db, "users", uid, "runs"),
    where("distance", ">=", band.min),
    where("distance", "<=", band.max)
  );
}

/**
 * The runs of a distance, each with its kept trace, for the ghost (Run32):
 * the runs that could be on the same route as one of that distance, read
 * without reading every run the account has. Runs this phone has accepted
 * and not yet synced are laid over them, as every reader does. A run with
 * no trace that can be read is left out.
 *
 * `known` is whether the read could have missed none: made online and
 * answered by the server, not this phone's cache alone, as for the run
 * placings. A failed read returns no runs.
 */
export async function readRunTraces(
  uid: string,
  band: { min: number; max: number }
): Promise<{ runs: TracedRun[]; known: boolean }> {
  try {
    const online =
      typeof navigator === "undefined" || navigator.onLine !== false;
    const snap = await getDocs(savedRunsInDistanceQuery(uid, band));
    const byId = new Map<string, DocumentData>(
      snap.docs.map((d) => [d.id, d.data()])
    );
    for (const entry of pendingDocumentWrites(uid, `users/${uid}/runs`)) {
      const base = byId.get(entry.id);
      if (entry.merge && !base) continue;
      byId.set(entry.id, entry.merge ? { ...base, ...entry.data } : entry.data);
    }
    const runs: TracedRun[] = [];
    for (const [id, data] of byId) {
      const distance = data.distance;
      if (
        typeof distance !== "number" ||
        distance < band.min ||
        distance > band.max
      )
        continue;
      const points = keptTrace(data.points);
      const run = points ? parseSavedRun(id, data) : null;
      if (run && points) runs.push({ ...run, points });
    }
    return {
      runs,
      known: online && snap.metadata?.fromCache !== true,
    };
  } catch (err) {
    logger.error("[savedRuns] run traces not read", err);
    return { runs: [], known: false };
  }
}

/** Most recent runs, newest first, for pre-start route discovery (Run32
 *  step 2): one bounded read on `completedAt`, capped so an account with
 *  hundreds of runs never fetches all of them on opening `/run`. */
export function savedRecentRunTracesQuery(uid: string, cap = 60): Query {
  return query(
    collection(db, "users", uid, "runs"),
    orderBy("completedAt", "desc"),
    limit(cap)
  );
}

/**
 * The runner's most recent runs with their kept traces, for offering a ghost
 * at the start of a repeated route before Start (Run32 step 2). Pending
 * offline saves are merged on top, as in `readRunTraces`.
 */
export async function readRecentRunTraces(
  uid: string,
  cap = 60
): Promise<{ runs: TracedRun[]; known: boolean }> {
  try {
    const online =
      typeof navigator === "undefined" || navigator.onLine !== false;
    const snap = await getDocs(savedRecentRunTracesQuery(uid, cap));
    const byId = new Map<string, DocumentData>(
      snap.docs.map((d) => [d.id, d.data()])
    );
    for (const entry of pendingDocumentWrites(uid, `users/${uid}/runs`)) {
      const base = byId.get(entry.id);
      if (entry.merge && !base) continue;
      byId.set(entry.id, entry.merge ? { ...base, ...entry.data } : entry.data);
    }
    const runs: TracedRun[] = [];
    for (const [id, data] of byId) {
      const points = keptTrace(data.points);
      const run = points ? parseSavedRun(id, data) : null;
      if (run && points) runs.push({ ...run, points });
    }
    return {
      runs,
      known: online && snap.metadata?.fromCache !== true,
    };
  } catch (err) {
    logger.error("[savedRuns] recent run traces not read", err);
    return { runs: [], known: false };
  }
}

/** Single-field equality query on `raceEventSpaceId` for a runner's own
 *  past runs of a catalogue race (Run32 step 3, docs/data-model.md). Uses
 *  Firestore's automatic single-field index and reads only that race's
 *  documents. */
export function savedRunsForRaceQuery(
  uid: string,
  eventSpaceId: string
): Query {
  return query(
    collection(db, "users", uid, "runs"),
    where("raceEventSpaceId", "==", eventSpaceId)
  );
}

/**
 * The runner's own saved runs for one catalogue race (`raceEventSpaceId`),
 * merging pending offline writes so a just-saved race is included at once.
 * `known` is false when offline, from cache, or on error (same honesty rule
 * as `readRunTraces` / `readRunHistory`).
 */
export async function readRaceRuns(
  uid: string,
  eventSpaceId: string
): Promise<{ runs: SavedRun[]; known: boolean }> {
  if (!eventSpaceId) return { runs: [], known: true };
  try {
    const online =
      typeof navigator === "undefined" || navigator.onLine !== false;
    const snap = await getDocs(savedRunsForRaceQuery(uid, eventSpaceId));
    const byId = new Map<string, DocumentData>(
      snap.docs.map((d) => [d.id, d.data()])
    );
    for (const entry of pendingDocumentWrites(uid, `users/${uid}/runs`)) {
      const base = byId.get(entry.id);
      if (entry.merge && !base) continue;
      const merged = entry.merge ? { ...base, ...entry.data } : entry.data;
      if (merged.raceEventSpaceId === eventSpaceId) {
        byId.set(entry.id, merged);
      }
    }
    const runs: SavedRun[] = [];
    for (const [id, data] of byId) {
      if (data.raceEventSpaceId !== eventSpaceId) continue;
      const run = parseSavedRun(id, data);
      if (run) runs.push(run);
    }
    return {
      runs,
      known: online && snap.metadata?.fromCache !== true,
    };
  } catch (err) {
    logger.error("[savedRuns] race runs not read", err);
    return { runs: [], known: false };
  }
}
