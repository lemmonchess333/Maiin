/**
 * HealthKit bridges: `@capgo/capacitor-health` reads daily steps for the
 * activity level offer on Food (whole-app grill Q31) and Settings → Apple
 * Health, and the running workouts the app adds as runs once the person has
 * said yes (Run31), while the app's WatchRun plugin writes opted-in,
 * server-confirmed run workouts and opens the app's page in Settings.
 *
 * Web never reads steps or writes workouts: every native call guards on
 * `isNativePlatform()` and returns unavailable on web. The plugins load via
 * dynamic `import()` so its chunk never ships in the web bundle, and there
 * are no top-level side effects (lazy-init like `nativeLocationSource`'s
 * `getPlugin()`).
 *
 * Plugin: `@capgo/capacitor-health` (peer `@capacitor/core >=8`), which
 * replaced `capacitor-health` on 13 November 2026 (the owner, whole-app
 * grill Q75) because it can also read sleep, resting heart rate and heart
 * rate variability; the old one read none of them. It ships a JS entry that
 * `registerPlugin`s the `Health` bridge, so we import it, lazily, inside
 * `getPlugin()`. It has no iOS settings link, so `openHealthSettings` goes
 * through WatchRun's `openAppSettings`, which opens the same page the old
 * plugin did.
 *
 * HealthKit STEP READ permission quirk (the plugin's own docs confirm it): on iOS
 * the OS NEVER tells an app whether the user granted or denied a READ scope —
 * `requestAuthorization` resolves identically either way, and a denied
 * read simply returns zero samples. So we never invent a "denied" signal the
 * OS won't give: a completed request is treated as "granted" (the assumption
 * the plugin documents), and the connected-but-zero case is surfaced upstream
 * as the *ambiguous* state, not an error.
 */
import { isNativePlatform } from "./platform";
import { localDateString } from "./dateHelpers";
import type { DailyValue, SleepSampleLike } from "./bodySignals";
import type { HealthPlugin } from "@capgo/capacitor-health";
import type { Plugin } from "@capacitor/core";
import { HEALTH_WORKOUT_EXPORT_RELEASED } from "./healthWorkoutExportRelease";

export interface NativeWorkoutExportPlugin extends Plugin {
  isWorkoutWriteAvailable(): Promise<{ available: boolean }>;
  requestWorkoutWritePermission(): Promise<{ granted: boolean }>;
  getWorkoutWriteAuthorization(): Promise<{
    status: "authorized" | "denied" | "notDetermined";
  }>;
  getWorkoutExportStatus(options: { runId: string }): Promise<{
    status: "absent" | "present" | "unverified";
    workoutId?: string;
    revision?: string;
    /** On "absent": native has write access, and with it HealthKit shows
     *  the app every sample it saved, so none found means none there. */
    verified?: boolean;
  }>;
  exportWorkout(options: {
    runId: string;
    revision: string;
    startMs: number;
    endMs: number;
    /** Active phone timer seconds, excluding pauses and GPS wait. */
    durationSeconds: number;
    distanceMeters: number;
    energyKcal?: number;
  }): Promise<{
    status: "created" | "present";
    workoutId: string;
    revision: string;
  }>;
  deleteWorkout(options: { runId: string }): Promise<{
    status: "deleted" | "absent";
    /** On "absent": checked with write access, so the workout is gone (the
     *  person may have removed it in Health), not merely unreadable. */
    verified?: boolean;
  }>;
  /** The app's own page in iOS Settings, where Health access is reached. */
  openAppSettings(): Promise<void>;
}

/* Plugins are held, never resolved with: a Capacitor plugin is a Proxy that
   answers every property, `then` included, so a promise resolved with one
   calls its `then` on the native side and never settles (revenuecat.ts).
   "HealthPlugin.then() is not implemented on ios" on the first TestFlight
   builds was this. */
let workoutPluginPromise: Promise<{
  plugin: NativeWorkoutExportPlugin;
}> | null = null;
/** The workout writer is the app's WatchRun plugin, not the Health plugin. */
export async function getNativeWorkoutExportPlugin(): Promise<{
  plugin: NativeWorkoutExportPlugin;
} | null> {
  if (!HEALTH_WORKOUT_EXPORT_RELEASED) return null;
  return getNativeWorkoutCleanupPlugin();
}

/** Existing app-owned workouts still need deletion after a release rollback.
 * Native `deleteWorkout` remains available when new Watch/export work is off. */
export async function getNativeWorkoutCleanupPlugin(): Promise<{
  plugin: NativeWorkoutExportPlugin;
} | null> {
  if (!isNativePlatform()) return null;
  try {
    workoutPluginPromise ??= import("@capacitor/core").then(
      ({ registerPlugin }) => ({
        plugin: registerPlugin<NativeWorkoutExportPlugin>("WatchRun"),
      })
    );
    return await workoutPluginPromise;
  } catch {
    return null;
  }
}

/** Actual native writer availability; web and older shells return false. */
export async function isWorkoutWriteAvailable(): Promise<boolean> {
  const plugin = (await getNativeWorkoutExportPlugin())?.plugin;
  if (!plugin) return false;
  try {
    return (await plugin.isWorkoutWriteAvailable()).available === true;
  } catch {
    return false;
  }
}

/** HealthKit WRITE access has a readable grant state, unlike READ access. */
export async function requestWorkoutWritePermission(): Promise<boolean> {
  const plugin = (await getNativeWorkoutExportPlugin())?.plugin;
  if (!plugin) return false;
  try {
    return (await plugin.requestWorkoutWritePermission()).granted === true;
  } catch {
    return false;
  }
}

/** Readable workout WRITE status for Settings and a revoked-access recovery. */
export async function getWorkoutWriteAuthorization(): Promise<
  "authorized" | "denied" | "notDetermined" | "unavailable"
> {
  const plugin = (await getNativeWorkoutExportPlugin())?.plugin;
  if (!plugin) return "unavailable";
  try {
    const { status } = await plugin.getWorkoutWriteAuthorization();
    return status === "authorized" ||
      status === "denied" ||
      status === "notDetermined"
      ? status
      : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Lazily imported so this module has no side effects and the plugin chunk
 *  stays out of the web bundle (dynamic import → own chunk, native only). */
let pluginPromise: Promise<{ plugin: HealthPlugin }> | null = null;
async function getPlugin(): Promise<{ plugin: HealthPlugin }> {
  if (!pluginPromise) {
    pluginPromise = import("@capgo/capacitor-health").then((m) => ({
      plugin: m.Health,
    }));
  }
  return pluginPromise;
}

/** False on web and on simulators / devices where Health isn't available. */
export async function isHealthAvailable(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    const { available } = await (await getPlugin()).plugin.isAvailable();
    return available;
  } catch {
    return false;
  }
}

/**
 * Request reading steps only. Returns "granted" on any completed
 * request (see the read-permission quirk above — iOS won't reveal a denial),
 * "denied" only when the request itself throws or we're not native.
 */
export async function requestStepsReadPermission(): Promise<
  "granted" | "denied"
> {
  if (!isNativePlatform()) return "denied";
  try {
    await (await getPlugin()).plugin.requestAuthorization({ read: ["steps"] });
    return "granted";
  } catch {
    return "denied";
  }
}

/** What readiness reads from Health for a Pro account (whole-app grill
 *  Q39-Q43): sleep, resting heart rate and heart rate variability. Read
 *  on the phone each time and never stored or sent (`bodySignals.ts`). */
export const BODY_SIGNAL_TYPES = [
  "sleep",
  "restingHeartRate",
  "heartRateVariability",
] as const;

/**
 * Ask to read sleep and heart. As with steps, iOS never says whether a read
 * was refused, so a request that completes is "granted"; a refused read
 * simply returns nothing, and readiness then says nothing about sleep or
 * heart.
 */
export async function requestBodySignalsReadPermission(): Promise<
  "granted" | "denied"
> {
  if (!isNativePlatform()) return "denied";
  try {
    await (
      await getPlugin()
    ).plugin.requestAuthorization({ read: [...BODY_SIGNAL_TYPES] });
    return "granted";
  } catch {
    return "denied";
  }
}

/** Every sleep sample between two instants, oldest first. Null on the web
 *  or when the read fails. */
export async function readSleepSamples(
  start: Date,
  end: Date
): Promise<SleepSampleLike[] | null> {
  if (!isNativePlatform()) return null;
  try {
    const { samples } = await (
      await getPlugin()
    ).plugin.readSamples({
      dataType: "sleep",
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      limit: 5000,
      ascending: true,
    });
    return (samples ?? []).map((s) => ({
      startDate: s.startDate,
      endDate: s.endDate,
      sleepState: s.sleepState,
    }));
  } catch {
    return null;
  }
}

/** The local day a day bucket starts on. The plugin gives an instant
 *  ("2026-11-11T23:00:00.000Z" for a local midnight an hour ahead of UTC),
 *  read as local time; a bare "YYYY-MM-DD" is already the day, and parsing
 *  it as an instant would make it UTC midnight, the day before for anyone
 *  west of Greenwich. */
function bucketDayKey(startDate: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return startDate;
  return localDateString(new Date(Date.parse(startDate)));
}

/** One value a day (the day's average) for a daily reading, keyed by the
 *  LOCAL day its bucket starts on. Null on the web or when the read fails.
 *
 *  `@capgo/capacitor-health` rejects `queryAggregated` for
 *  `heartRateVariability` ("Use readSamples instead"), so HRV reads raw
 *  samples and averages per local day here; `restingHeartRate` uses
 *  HealthKit's own daily statistics query. */
export async function readDailyAverages(
  dataType: "restingHeartRate" | "heartRateVariability",
  start: Date,
  end: Date
): Promise<DailyValue[] | null> {
  if (!isNativePlatform()) return null;
  try {
    const { plugin } = await getPlugin();
    if (dataType === "heartRateVariability") {
      const { samples } = await plugin.readSamples({
        dataType: "heartRateVariability",
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        limit: 5000,
        ascending: true,
      });
      const totals = new Map<string, { sum: number; count: number }>();
      for (const s of samples ?? []) {
        if (!Number.isFinite(s.value) || s.value <= 0) continue;
        const key = bucketDayKey(s.startDate);
        const cur = totals.get(key) ?? { sum: 0, count: 0 };
        cur.sum += s.value;
        cur.count += 1;
        totals.set(key, cur);
      }
      return Array.from(totals.entries(), ([dateKey, { sum, count }]) => ({
        dateKey,
        value: sum / count,
      }));
    }
    const { samples } = await plugin.queryAggregated({
      dataType,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      bucket: "day",
      aggregation: "average",
    });
    return (samples ?? [])
      .filter((s) => Number.isFinite(s.value) && s.value > 0)
      .map((s) => ({ dateKey: bucketDayKey(s.startDate), value: s.value }));
  } catch {
    return null;
  }
}

/**
 * Each local day's step total between two instants, keyed by the local day
 * its bucket starts on, for the activity level offer (`stepActivity.ts`,
 * whole-app grill Q31). Health's day buckets come from a statistics query,
 * which counts a step the iPhone and a Watch both saw once; raw samples
 * would count it twice. A day with nothing recorded is left out, and the
 * caller reads a missing day as no reading. Null on the web or when the
 * read fails.
 */
export async function readDailyStepTotals(
  start: Date,
  end: Date
): Promise<DailyValue[] | null> {
  if (!isNativePlatform()) return null;
  try {
    const { samples } = await (
      await getPlugin()
    ).plugin.queryAggregated({
      dataType: "steps",
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      bucket: "day",
      aggregation: "sum",
    });
    return (samples ?? [])
      .filter((s) => Number.isFinite(s.value) && s.value > 0)
      .map((s) => ({
        dateKey: bucketDayKey(s.startDate),
        value: Math.round(s.value),
      }));
  } catch {
    return null;
  }
}

/**
 * Today's step total via a day-aligned aggregated query anchored at LOCAL
 * midnight (never mix local-date and UTC — we build the local-midnight
 * instant and let `toISOString()` convert it). `null` when unavailable /
 * on web / on error. A genuine zero and a denied-read zero are
 * indistinguishable by design (the OS quirk) — both return 0 here and are
 * disambiguated as "ambiguous" one layer up.
 */
export async function getTodayStepTotal(): Promise<number | null> {
  if (!isNativePlatform()) return null;
  try {
    const { plugin } = await getPlugin();
    const start = new Date();
    start.setHours(0, 0, 0, 0); // local midnight
    const end = new Date();
    const res = await plugin.queryAggregated({
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      dataType: "steps",
      bucket: "day",
      aggregation: "sum",
    });
    const total = (res.samples ?? []).reduce(
      (sum, sample) => sum + (sample.value ?? 0),
      0
    );
    return Math.round(total);
  } catch {
    return null;
  }
}

/** One running workout as Health holds it: the fields the app reads when
 *  it adds runs from Apple Health (Run31, `healthRunImport.ts`). The plugin
 *  gives no route and no device. */
export interface HealthRunningWorkout {
  /** The workout's HealthKit id. */
  platformId?: string;
  startDate: string;
  endDate: string;
  /** Seconds, with pauses taken out, as HealthKit keeps a workout's. */
  duration: number;
  /** Metres. Absent when the workout has no distance. */
  totalDistance?: number;
  sourceName?: string;
  /** The bundle id of the app or device that wrote it. */
  sourceId?: string;
  /** HealthKit's metadata, strings and numbers only, as strings. */
  metadata?: Record<string, string>;
}

/**
 * Ask to read workouts. As with steps, iOS never says whether a read was
 * refused: a request that completes is "granted", and a refused read
 * returns no workouts.
 */
export async function requestWorkoutsReadPermission(): Promise<
  "granted" | "denied"
> {
  if (!isNativePlatform()) return "denied";
  try {
    await (
      await getPlugin()
    ).plugin.requestAuthorization({ read: ["workouts"] });
    return "granted";
  } catch {
    return "denied";
  }
}

/** The most pages one read walks: 500 runs between two instants is more
 *  than a month holds, and a loop on a repeated anchor must end. */
const WORKOUT_PAGES = 5;
const WORKOUT_PAGE_SIZE = 100;

/**
 * Every running workout that starts between two instants, oldest first.
 * Null on the web, and when the read fails (which includes a phone that
 * has not been asked for the permission yet): the caller adds nothing on
 * a null, since "could not read" is not "there are none".
 */
export async function readRunningWorkouts(
  start: Date,
  end: Date
): Promise<HealthRunningWorkout[] | null> {
  if (!isNativePlatform()) return null;
  try {
    const { plugin } = await getPlugin();
    const workouts: HealthRunningWorkout[] = [];
    let anchor: string | undefined;
    for (let page = 0; page < WORKOUT_PAGES; page++) {
      const result = await plugin.queryWorkouts({
        workoutType: "running",
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        limit: WORKOUT_PAGE_SIZE,
        ascending: true,
        ...(anchor ? { anchor } : {}),
      });
      for (const w of result.workouts ?? []) {
        workouts.push({
          platformId: w.platformId,
          startDate: w.startDate,
          endDate: w.endDate,
          duration: w.duration,
          totalDistance: w.totalDistance,
          sourceName: w.sourceName,
          sourceId: w.sourceId,
          metadata: w.metadata,
        });
      }
      if (!result.anchor || result.anchor === anchor) break;
      anchor = result.anchor;
    }
    return workouts;
  } catch {
    return null;
  }
}

/**
 * Deep-link to the OS settings for the app so the user can grant Health data
 * access. Only the app's own settings page can be opened (iOS gives no
 * direct link to Settings → Health → Data Access & Devices → Tropos), so the
 * recovery banner spells out the manual path. The Health plugin has no iOS
 * settings link, so this goes through the app's own WatchRun plugin, which
 * is registered in every build. No-op on web.
 */
export async function openHealthSettings(): Promise<void> {
  try {
    const held = await getNativeWorkoutCleanupPlugin();
    if (!held) return;
    await held.plugin.openAppSettings();
  } catch {
    /* best-effort — nothing actionable if the bridge rejects */
  }
}
