/**
 * healthKit.ts runs only inside the iOS app, so nothing in the unit suite
 * reached it: every function returns at its `isNativePlatform()` guard on
 * the web. These drive both sides of that guard with the platform, the
 * `@capgo/capacitor-health` plugin and the app's own WatchRun plugin mocked,
 * so what the phone does is pinned here rather than found on a device.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { capacitorPlugin } from "@/test/capacitorPlugin";

const native = vi.fn(() => true);
vi.mock("../platform", () => ({ isNativePlatform: () => native() }));

const plugin = {
  isAvailable: vi.fn(),
  requestAuthorization: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
  queryWorkouts: vi.fn(),
};
vi.mock("@capgo/capacitor-health", () => {
  return { Health: capacitorPlugin(plugin) };
});

/* The settings link is the app's own WatchRun plugin: the Health plugin
   opens nothing on iOS. */
const watchRun = {
  openAppSettings: vi.fn(),
  isWorkoutWriteAvailable: vi.fn(),
  requestWorkoutWritePermission: vi.fn(),
  getWorkoutWriteAuthorization: vi.fn(),
};
const registered: string[] = [];
vi.mock("@capacitor/core", () => ({
  registerPlugin: (name: string) => {
    registered.push(name);
    return capacitorPlugin(watchRun);
  },
}));

import {
  getTodayStepTotal,
  isHealthAvailable,
  openHealthSettings,
  readDailyAverages,
  readDailyStepTotals,
  readRunningWorkouts,
  readSleepSamples,
  requestBodySignalsReadPermission,
  requestStepsReadPermission,
  requestWorkoutsReadPermission,
  isWorkoutWriteAvailable,
  requestWorkoutWritePermission,
  getWorkoutWriteAuthorization,
} from "../healthKit";

beforeEach(() => {
  vi.clearAllMocks();
  native.mockReturnValue(true);
});

describe("on the web", () => {
  it("never reaches the plugin, and answers as unavailable", async () => {
    native.mockReturnValue(false);
    expect(await isHealthAvailable()).toBe(false);
    expect(await requestStepsReadPermission()).toBe("denied");
    expect(await getTodayStepTotal()).toBeNull();
    expect(await requestBodySignalsReadPermission()).toBe("denied");
    expect(await readSleepSamples(new Date(), new Date())).toBeNull();
    expect(
      await readDailyAverages("restingHeartRate", new Date(), new Date())
    ).toBeNull();
    expect(await readDailyStepTotals(new Date(), new Date())).toBeNull();
    expect(await requestWorkoutsReadPermission()).toBe("denied");
    expect(await readRunningWorkouts(new Date(), new Date())).toBeNull();
    await openHealthSettings();
    expect(await isWorkoutWriteAvailable()).toBe(false);
    expect(await requestWorkoutWritePermission()).toBe(false);
    expect(await getWorkoutWriteAuthorization()).toBe("unavailable");
    for (const fn of Object.values(plugin)) expect(fn).not.toHaveBeenCalled();
    expect(watchRun.openAppSettings).not.toHaveBeenCalled();
    expect(watchRun.isWorkoutWriteAvailable).not.toHaveBeenCalled();
  });
});

describe("in the iOS app", () => {
  it("reports what the plugin says about availability, and false when it throws", async () => {
    plugin.isAvailable.mockResolvedValueOnce({ available: true });
    expect(await isHealthAvailable()).toBe(true);
    plugin.isAvailable.mockResolvedValueOnce({ available: false });
    expect(await isHealthAvailable()).toBe(false);
    plugin.isAvailable.mockRejectedValueOnce(new Error("no bridge"));
    expect(await isHealthAvailable()).toBe(false);
  });

  it("asks for step reads alone, and calls a completed request granted", async () => {
    // iOS never says whether a read was refused, so a request that
    // completes is all there is to go on.
    plugin.requestAuthorization.mockResolvedValueOnce({
      readAuthorized: [],
      readDenied: [],
      writeAuthorized: [],
      writeDenied: [],
    });
    expect(await requestStepsReadPermission()).toBe("granted");
    expect(plugin.requestAuthorization).toHaveBeenCalledWith({
      read: ["steps"],
    });
    plugin.requestAuthorization.mockRejectedValueOnce(new Error("x"));
    expect(await requestStepsReadPermission()).toBe("denied");
  });

  it("totals today's steps from local midnight, rounded", async () => {
    plugin.queryAggregated.mockResolvedValueOnce({
      samples: [{ value: 4120.4 }, { value: 1000.3 }, {}],
    });
    expect(await getTodayStepTotal()).toBe(5121);

    const query = plugin.queryAggregated.mock.calls[0][0];
    expect(query).toMatchObject({
      dataType: "steps",
      bucket: "day",
      aggregation: "sum",
    });
    const start = new Date(query.startDate);
    const now = new Date();
    // Local midnight of the local day, whatever the zone: a UTC midnight
    // would count a day that starts hours off the person's own.
    expect([start.getHours(), start.getMinutes(), start.getSeconds()]).toEqual([
      0, 0, 0,
    ]);
    expect(start.getDate()).toBe(new Date(query.endDate).getDate());
    expect(new Date(query.endDate).getTime()).toBeLessThanOrEqual(
      now.getTime()
    );
  });

  it("reads 0 for a day with no samples, and null when the query throws", async () => {
    plugin.queryAggregated.mockResolvedValueOnce({});
    expect(await getTodayStepTotal()).toBe(0);
    plugin.queryAggregated.mockRejectedValueOnce(new Error("x"));
    expect(await getTodayStepTotal()).toBeNull();
  });

  it("totals each day's steps by local day for the activity level offer", async () => {
    // Q31: a week of day buckets from one statistics query, which counts
    // a step the phone and a Watch both saw once. A day with nothing is
    // left out, so the offer reads it as no reading.
    const monday = new Date(2026, 10, 2, 0, 0, 0);
    const sunday = new Date(2026, 10, 8, 0, 0, 0);
    plugin.queryAggregated.mockResolvedValueOnce({
      samples: [
        { startDate: monday.toISOString(), value: 8123.6 },
        { startDate: sunday.toISOString(), value: 0 },
        { startDate: "2026-11-05", value: 10400 },
      ],
    });
    const end = new Date(2026, 10, 9, 0, 0, 0);
    expect(await readDailyStepTotals(monday, end)).toEqual([
      { dateKey: "2026-11-02", value: 8124 },
      { dateKey: "2026-11-05", value: 10400 },
    ]);
    expect(plugin.queryAggregated).toHaveBeenLastCalledWith({
      dataType: "steps",
      startDate: monday.toISOString(),
      endDate: end.toISOString(),
      bucket: "day",
      aggregation: "sum",
    });
    plugin.queryAggregated.mockRejectedValueOnce(new Error("x"));
    expect(await readDailyStepTotals(monday, end)).toBeNull();
  });

  it("opens the app's settings page through WatchRun, and swallows a refusal", async () => {
    await openHealthSettings();
    expect(watchRun.openAppSettings).toHaveBeenCalledTimes(1);
    expect(registered).toContain("WatchRun");
    watchRun.openAppSettings.mockRejectedValueOnce(new Error("x"));
    await expect(openHealthSettings()).resolves.toBeUndefined();
  });

  it("asks WatchRun for workout write without the Watch companion gate", async () => {
    watchRun.isWorkoutWriteAvailable.mockResolvedValueOnce({ available: true });
    expect(await isWorkoutWriteAvailable()).toBe(true);
    watchRun.getWorkoutWriteAuthorization.mockResolvedValueOnce({
      status: "notDetermined",
    });
    expect(await getWorkoutWriteAuthorization()).toBe("notDetermined");
    watchRun.requestWorkoutWritePermission.mockResolvedValueOnce({
      granted: true,
    });
    expect(await requestWorkoutWritePermission()).toBe(true);
  });
});

describe("readiness's sleep and heart, in the iOS app", () => {
  it("asks to read sleep, resting heart rate and HRV, and nothing else", async () => {
    plugin.requestAuthorization.mockResolvedValueOnce({
      readAuthorized: [],
      readDenied: [],
      writeAuthorized: [],
      writeDenied: [],
    });
    expect(await requestBodySignalsReadPermission()).toBe("granted");
    expect(plugin.requestAuthorization).toHaveBeenCalledWith({
      read: ["sleep", "restingHeartRate", "heartRateVariability"],
    });
    plugin.requestAuthorization.mockRejectedValueOnce(new Error("x"));
    expect(await requestBodySignalsReadPermission()).toBe("denied");
  });

  it("reads sleep samples oldest first, keeping only times and stage", async () => {
    plugin.readSamples.mockResolvedValueOnce({
      samples: [
        {
          dataType: "sleep",
          value: 120,
          unit: "minute",
          startDate: "2026-11-12T23:00:00.000Z",
          endDate: "2026-11-13T01:00:00.000Z",
          sleepState: "deep",
          sourceName: "Watch",
        },
      ],
    });
    const start = new Date("2026-10-15T18:00:00.000Z");
    const end = new Date("2026-11-13T09:00:00.000Z");
    expect(await readSleepSamples(start, end)).toEqual([
      {
        startDate: "2026-11-12T23:00:00.000Z",
        endDate: "2026-11-13T01:00:00.000Z",
        sleepState: "deep",
      },
    ]);
    expect(plugin.readSamples).toHaveBeenCalledWith(
      expect.objectContaining({
        dataType: "sleep",
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        ascending: true,
      })
    );
    plugin.readSamples.mockRejectedValueOnce(new Error("x"));
    expect(await readSleepSamples(start, end)).toBeNull();
  });

  it("reads a day's average by local day, and drops empty days", async () => {
    const day = new Date(2026, 10, 12, 0, 0, 0);
    plugin.queryAggregated.mockResolvedValueOnce({
      samples: [
        { startDate: day.toISOString(), value: 54.4, values: {}, unit: "bpm" },
        { startDate: day.toISOString(), value: 0, values: {}, unit: "bpm" },
      ],
    });
    expect(
      await readDailyAverages("restingHeartRate", day, new Date())
    ).toEqual([{ dateKey: "2026-11-12", value: 54.4 }]);
    expect(plugin.queryAggregated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dataType: "restingHeartRate",
        bucket: "day",
        aggregation: "average",
      })
    );
    // A bare-day bucket from queryAggregated is that day in every timezone.
    plugin.queryAggregated.mockResolvedValueOnce({
      samples: [
        { startDate: "2026-11-12", value: 52, values: {}, unit: "bpm" },
      ],
    });
    expect(
      await readDailyAverages("restingHeartRate", day, new Date())
    ).toEqual([{ dateKey: "2026-11-12", value: 52 }]);

    // HRV is not aggregatable by @capgo/capacitor-health; readDailyAverages
    // reads raw samples and averages them by local day, dropping zeros.
    plugin.readSamples.mockResolvedValueOnce({
      samples: [
        {
          startDate: new Date(2026, 10, 12, 6, 0, 0).toISOString(),
          value: 38,
          unit: "ms",
        },
        {
          startDate: new Date(2026, 10, 12, 8, 0, 0).toISOString(),
          value: 44,
          unit: "ms",
        },
        {
          startDate: new Date(2026, 10, 12, 9, 0, 0).toISOString(),
          value: 0,
          unit: "ms",
        },
        { startDate: "2026-11-13", value: 51, unit: "ms" },
      ],
    });
    expect(
      await readDailyAverages("heartRateVariability", day, new Date())
    ).toEqual([
      { dateKey: "2026-11-12", value: 41 },
      { dateKey: "2026-11-13", value: 51 },
    ]);
    expect(plugin.readSamples).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dataType: "heartRateVariability",
        ascending: true,
      })
    );
  });
});

describe("runs from Apple Health, in the iOS app (Run31)", () => {
  const start = new Date("2026-11-18T00:00:00Z");
  const end = new Date("2026-12-18T00:00:00Z");
  const workout = (n: number) => ({
    workoutType: "running",
    platformId: `5F0C2B1E-0000-4000-8000-00000000000${n}`,
    startDate: `2026-12-0${n}T07:00:00.000Z`,
    endDate: `2026-12-0${n}T07:26:00.000Z`,
    duration: 1500,
    totalDistance: 5000,
    totalEnergyBurned: 410,
    sourceName: "Apple Watch",
    sourceId: "com.apple.health.ABC",
    metadata: { HKIndoorWorkout: "0" },
  });

  it("asks to read workouts and nothing else, and to write nothing", async () => {
    plugin.requestAuthorization.mockResolvedValueOnce({});
    expect(await requestWorkoutsReadPermission()).toBe("granted");
    expect(plugin.requestAuthorization).toHaveBeenCalledWith({
      read: ["workouts"],
    });
    plugin.requestAuthorization.mockRejectedValueOnce(new Error("no"));
    expect(await requestWorkoutsReadPermission()).toBe("denied");
  });

  it("reads running workouts alone, oldest first, and never their energy", async () => {
    plugin.queryWorkouts.mockResolvedValueOnce({
      workouts: [workout(1), workout(2)],
    });
    const read = await readRunningWorkouts(start, end);
    expect(plugin.queryWorkouts).toHaveBeenCalledTimes(1);
    expect(plugin.queryWorkouts).toHaveBeenCalledWith({
      workoutType: "running",
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      limit: 100,
      ascending: true,
    });
    expect(read).toEqual([
      {
        platformId: workout(1).platformId,
        startDate: workout(1).startDate,
        endDate: workout(1).endDate,
        duration: 1500,
        totalDistance: 5000,
        sourceName: "Apple Watch",
        sourceId: "com.apple.health.ABC",
        metadata: { HKIndoorWorkout: "0" },
      },
      expect.objectContaining({ platformId: workout(2).platformId }),
    ]);
    // Calories are Tropos's own estimate: Health's figure is not kept.
    expect(read?.[0]).not.toHaveProperty("totalEnergyBurned");
  });

  it("follows the anchor to the next page, and stops when it has none", async () => {
    plugin.queryWorkouts
      .mockResolvedValueOnce({ workouts: [workout(1)], anchor: "a1" })
      .mockResolvedValueOnce({ workouts: [workout(2)], anchor: "a2" })
      .mockResolvedValueOnce({ workouts: [workout(3)] });
    const read = await readRunningWorkouts(start, end);
    expect(read?.map((w) => w.platformId)).toEqual([
      workout(1).platformId,
      workout(2).platformId,
      workout(3).platformId,
    ]);
    expect(plugin.queryWorkouts).toHaveBeenCalledTimes(3);
    expect(plugin.queryWorkouts.mock.calls[1][0]).toMatchObject({
      anchor: "a1",
    });
    expect(plugin.queryWorkouts.mock.calls[2][0]).toMatchObject({
      anchor: "a2",
    });
  });

  it("ends on an anchor that repeats, and after five pages whatever it is told", async () => {
    plugin.queryWorkouts
      .mockResolvedValueOnce({ workouts: [workout(1)], anchor: "same" })
      .mockResolvedValueOnce({ workouts: [workout(2)], anchor: "same" });
    expect(await readRunningWorkouts(start, end)).toHaveLength(2);
    expect(plugin.queryWorkouts).toHaveBeenCalledTimes(2);

    plugin.queryWorkouts.mockReset();
    let page = 0;
    plugin.queryWorkouts.mockImplementation(async () => ({
      workouts: [workout(1)],
      anchor: `page-${page++}`,
    }));
    expect(await readRunningWorkouts(start, end)).toHaveLength(5);
    expect(plugin.queryWorkouts).toHaveBeenCalledTimes(5);
    plugin.queryWorkouts.mockReset();
  });

  it("is null, never an empty list, when Health could not be read", async () => {
    plugin.queryWorkouts.mockRejectedValueOnce(new Error("not authorised"));
    expect(await readRunningWorkouts(start, end)).toBeNull();
    // A page that fails part way is a failed read too: half a month is not
    // the month.
    plugin.queryWorkouts
      .mockResolvedValueOnce({ workouts: [workout(1)], anchor: "a1" })
      .mockRejectedValueOnce(new Error("bridge gone"));
    expect(await readRunningWorkouts(start, end)).toBeNull();
    // No workouts is an answer.
    plugin.queryWorkouts.mockResolvedValueOnce({ workouts: [] });
    expect(await readRunningWorkouts(start, end)).toEqual([]);
  });
});
