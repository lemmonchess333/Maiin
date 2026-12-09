import { describe, expect, it } from "vitest";
import { Timestamp } from "firebase/firestore";
import {
  buildConsistencyCalendar,
  CONSISTENCY_WEEKS,
  LAST_MONTH_LABEL_MIN_WEEKS,
  monthLabelColumns,
} from "../consistencyCalendar";
import { parseSavedRun, type SavedRun } from "../savedRuns";
import type { Workout } from "../savedWorkouts";

const TODAY = "2026-10-15"; // Thursday

function makeWorkout(
  id: string,
  date: string,
  overrides: Partial<Workout> = {}
): Workout {
  return {
    id,
    date,
    exercises: [
      {
        exerciseId: "bench-press",
        exerciseName: "Bench Press",
        category: "chest",
        caloriesBurned: 120,
        sets: [
          { setNumber: 1, reps: 8, weightKg: 80 },
          { setNumber: 2, reps: 8, weightKg: 80 },
        ],
      },
    ],
    totalCalories: 120,
    durationMinutes: 45,
    notes: "Upper Push",
    createdAt: Timestamp.fromMillis(1_760_000_000_000),
    ...overrides,
  };
}

function makeRun(
  id: string,
  date: string,
  overrides: Record<string, unknown> = {}
): SavedRun {
  const run = parseSavedRun(id, {
    date,
    completedAt: new Date(`${date}T08:00:00`),
    startedAt: new Date(`${date}T07:25:00`),
    distance: 6200,
    duration: 1860,
    avgPace: 300,
    activityType: "easy",
    isInvalid: false,
    savedAnyway: false,
    ...overrides,
  });
  if (!run) throw new Error(`Failed to construct run fixture ${id}`);
  return run;
}

describe("buildConsistencyCalendar", () => {
  it("builds 12 Monday-anchored weeks (84 cells) ending with the week of todayKey", () => {
    const model = buildConsistencyCalendar({
      workouts: [],
      runs: [],
      todayKey: TODAY,
      distanceUnit: "km",
      liftUnit: "kg",
    });

    expect(model.weeks).toHaveLength(CONSISTENCY_WEEKS);
    expect(model.days).toHaveLength(CONSISTENCY_WEEKS * 7);
    // 2026-10-15 is Thursday -> week starts Mon 2026-10-12, ends Sun 2026-10-18.
    // 11 weeks earlier is Mon 2026-07-27.
    expect(model.weeks[0][0].dateKey).toBe("2026-07-27");
    expect(model.weeks[11][0].dateKey).toBe("2026-10-12");
    expect(model.weeks[11][3].dateKey).toBe(TODAY);
    expect(model.weeks[11][3].isToday).toBe(true);
    expect(model.weeks[11][3].inFuture).toBe(false);
    // Fri, Sat, Sun of current week are in the future
    expect(model.weeks[11][4].inFuture).toBe(true);
    expect(model.weeks[11][5].inFuture).toBe(true);
    expect(model.weeks[11][6].inFuture).toBe(true);
    expect(model.activeDays).toBe(0);
    expect(model.defaultSelectedKey).toBe(TODAY);
  });

  it("classifies lift-only, run-only, and same-day hybrid cells accurately", () => {
    const model = buildConsistencyCalendar({
      workouts: [
        makeWorkout("w1", "2026-10-12"),
        makeWorkout("w2", "2026-10-14"),
      ],
      runs: [makeRun("r1", "2026-10-13"), makeRun("r2", "2026-10-14")],
      todayKey: TODAY,
      distanceUnit: "km",
      liftUnit: "kg",
    });

    const byKey = new Map(model.days.map((d) => [d.dateKey, d]));
    expect(byKey.get("2026-10-12")?.kind).toBe("lift");
    expect(byKey.get("2026-10-13")?.kind).toBe("run");
    expect(byKey.get("2026-10-14")?.kind).toBe("hybrid");
    expect(byKey.get("2026-10-14")?.sessions).toHaveLength(2);
    expect(byKey.get("2026-10-15")?.kind).toBe("rest");

    expect(model.activeDays).toBe(3);
    expect(model.liftDays).toBe(2);
    expect(model.runDays).toBe(2);
    expect(model.hybridDays).toBe(1);
    expect(model.activeWeeks).toBe(1);
    expect(model.defaultSelectedKey).toBe("2026-10-14");
  });

  it("excludes invalid/saved-anyway runs, out-of-window dates, and duplicate IDs", () => {
    const validRun = makeRun("r-valid", "2026-10-10");
    const invalidRun = makeRun("r-invalid", "2026-10-11", { isInvalid: true });
    const savedAnywayRun = makeRun("r-anyway", "2026-10-11", {
      savedAnyway: true,
    });
    const tooOldWorkout = makeWorkout("w-old", "2026-07-26");
    const futureWorkout = makeWorkout("w-future", "2026-10-16");
    const dupWorkout = makeWorkout("w-dup", "2026-10-10");

    const model = buildConsistencyCalendar({
      workouts: [tooOldWorkout, futureWorkout, dupWorkout, dupWorkout],
      runs: [validRun, validRun, invalidRun, savedAnywayRun],
      todayKey: TODAY,
      distanceUnit: "km",
      liftUnit: "kg",
    });

    expect(model.activeDays).toBe(1);
    const oct10 = model.days.find((d) => d.dateKey === "2026-10-10");
    expect(oct10?.kind).toBe("hybrid");
    expect(oct10?.liftCount).toBe(1);
    expect(oct10?.runCount).toBe(1);
    expect(oct10?.sessions).toHaveLength(2);
  });

  it("drops a crowded week-0 month label when week 1 already opens a new month", () => {
    // 2026-10-15 -> week 0 Monday is 2026-07-27 (Jul), week 1 Monday is 2026-08-03 (Aug).
    const model = buildConsistencyCalendar({
      workouts: [],
      runs: [],
      todayKey: TODAY,
      distanceUnit: "km",
      liftUnit: "kg",
    });

    expect(model.monthLabels.map((m) => m.label)).toEqual([
      "Aug",
      "Sept",
      "Oct",
    ]);
    expect(model.monthLabels[0].weekIndex).toBe(1);
  });

  it("formats details in imperial units when miles and lbs are selected", () => {
    const model = buildConsistencyCalendar({
      workouts: [makeWorkout("w-lb", "2026-10-15")],
      runs: [makeRun("r-mi", "2026-10-15", { distance: 5000, duration: 1500 })],
      todayKey: TODAY,
      distanceUnit: "mi",
      liftUnit: "lbs",
    });

    const todayCell = model.days.find((d) => d.dateKey === TODAY);
    expect(todayCell?.sessions[0].detail).toContain("lb");
    expect(todayCell?.sessions[1].detail).toContain("mi");
    expect(todayCell?.sessions[0].href).toBe("/workout/w-lb");
    expect(todayCell?.sessions[1].href).toBe("/run/r-mi");
  });
});

describe("monthLabelColumns", () => {
  const at = (...pairs: [number, string][]) =>
    pairs.map(([weekIndex, label]) => ({ weekIndex, label }));

  it("gives each name its month's weeks, up to the next name", () => {
    const cols = monthLabelColumns(at([1, "Sept"], [5, "Oct"], [9, "Nov"]));
    expect(cols.map((c) => [c.start, c.end, c.alignEnd])).toEqual([
      [1, 5, false],
      [5, 9, false],
      [9, CONSISTENCY_WEEKS, false],
    ]);
  });

  it("widens a month that starts in the last week back into the one before, set at the end", () => {
    const cols = monthLabelColumns(
      at([2, "Sept"], [6, "Oct"], [CONSISTENCY_WEEKS - 1, "Dec"])
    );
    const dec = cols[2];
    expect(dec.end - dec.start).toBe(LAST_MONTH_LABEL_MIN_WEEKS);
    expect(dec.alignEnd).toBe(true);
    // The month before gives up what the last one took, and no box overlaps.
    expect(cols[1].end).toBe(dec.start);
    expect(cols[1].end - cols[1].start).toBe(
      CONSISTENCY_WEEKS - LAST_MONTH_LABEL_MIN_WEEKS - 6
    );
  });

  it("never moves the last name back past the one before it", () => {
    const cols = monthLabelColumns(at([10, "Nov"], [11, "Dec"]));
    expect(cols[1].start).toBe(11);
    expect(cols[0].end).toBe(11);
  });

  it("places the model's own labels without gaps or overlaps", () => {
    const model = buildConsistencyCalendar({
      workouts: [],
      runs: [],
      todayKey: "2026-12-08",
      distanceUnit: "km",
      liftUnit: "kg",
    });
    const cols = monthLabelColumns(model.monthLabels);
    expect(cols.at(-1)?.end).toBe(CONSISTENCY_WEEKS);
    for (let i = 1; i < cols.length; i += 1)
      expect(cols[i].start).toBe(cols[i - 1].end);
    for (const c of cols) expect(c.end).toBeGreaterThan(c.start);
  });
});
