import { describe, expect, it } from "vitest";
import {
  buildTrainingRecap,
  monthPeriod,
  recapPhoto,
  recapsOffered,
  sessionsBesideLine,
  yearPeriod,
} from "@/lib/trainingRecap";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";

function workout(date: string, name: string, weightKg: number): Workout {
  return {
    id: `${date}-${name}`,
    date,
    exercises: [
      {
        exerciseId: name.toLowerCase(),
        exerciseName: name,
        sets: [{ weightKg, reps: 5 }],
      },
    ],
  } as unknown as Workout;
}

function run(day: string, distance: number): SavedRun {
  return {
    id: `run-${day}`,
    day,
    distance,
    duration: distance / 3,
    avgPace: 333,
    activityType: "easy",
  } as unknown as SavedRun;
}

describe("the period a recap covers", () => {
  it("is a calendar month, beside the one before it", () => {
    expect(monthPeriod("2027-01-15")).toEqual({
      kind: "month",
      key: "2027-01",
      start: "2027-01-01",
      end: "2027-01-31",
      name: "January",
      before: { start: "2026-12-01", end: "2026-12-31", name: "December" },
    });
    expect(monthPeriod("2028-02-10").end).toBe("2028-02-29");
  });

  it("is offered for the first week of the next month alone", () => {
    const names = (y: number, m: number, d: number, start = "2026-01-01") =>
      recapsOffered(new Date(y, m, d, 9), start).map((p) => p.name);
    expect(names(2026, 10, 1)).toEqual(["October"]);
    expect(names(2026, 10, 7)).toEqual(["October"]);
    expect(names(2026, 10, 8)).toEqual([]);
    // January offers the year as well.
    expect(names(2027, 0, 3)).toEqual(["2026", "December"]);
  });

  it("is not offered for a month that ended before the account began", () => {
    expect(recapsOffered(new Date(2027, 0, 3), "2027-01-02")).toEqual([]);
    // Nor while the account's first day is still being read.
    expect(recapsOffered(new Date(2027, 0, 3), null)).toEqual([]);
  });
});

describe("what a month's recap says", () => {
  const november = monthPeriod("2026-11-01");
  const recap = buildTrainingRecap(november, {
    earlierWorkouts: [
      workout("2026-09-20", "Squat", 90),
      workout("2026-10-20", "Squat", 100),
      workout("2026-10-20", "Row", 60),
      // A lift has bests from its third session on.
      workout("2026-09-20", "Row", 55),
      workout("2026-09-13", "Row", 55),
    ],
    workouts: [
      workout("2026-11-02", "Squat", 105),
      workout("2026-11-04", "Row", 72.5),
      workout("2026-11-09", "Squat", 110),
    ],
    earlierRuns: [run("2026-10-10", 5000)],
    runs: [run("2026-11-02", 6000), run("2026-11-14", 8000)],
  });

  it("counts its sessions, its distance and its days", () => {
    expect(recap.sessions).toBe(5);
    expect(recap.metres).toBe(14_000);
    expect(recap.tonnageKg).toBe(Math.round((105 + 72.5 + 110) * 5));
    expect(recap.days["2026-11-02"]).toEqual({ lift: true, run: true });
    expect(recap.days["2026-11-04"]).toEqual({ lift: true, run: false });
    expect(recap.days["2026-11-03"]).toBeUndefined();
  });

  it("sets them beside October's, September's left out", () => {
    expect(recap.sessionsBefore).toBe(3);
    expect(sessionsBesideLine(recap, november)).toBe("2 more than October");
    // A quieter month is not told so.
    expect(
      sessionsBesideLine({ sessions: 2, sessionsBefore: 3 }, november)
    ).toBeNull();
  });

  it("lists one best a lift, the biggest step up first, to scale", () => {
    expect(recap.bests.map((b) => b.key)).toEqual(["Row", "Squat"]);
    expect(recap.bests[0].was).toBeCloseTo(60 / 72.5, 2);
    expect(recap.bests[1].best).toMatchObject({ weight: 110 });
  });

  it("opens on the sport most of its sessions were", () => {
    expect(recapPhoto({ lifts: 8, runs: 2 }, november)).not.toBe(
      recapPhoto({ lifts: 2, runs: 8 }, november)
    );
  });

  it("puts a year's sessions in their months, with no month before", () => {
    const year = buildTrainingRecap(yearPeriod(2026), {
      earlierWorkouts: [],
      workouts: [workout("2026-03-02", "Squat", 100)],
      earlierRuns: [],
      runs: [run("2026-12-31", 5000)],
    });
    expect(year.months[2]).toEqual({ lifts: 1, runs: 0 });
    expect(year.months[11]).toEqual({ lifts: 0, runs: 1 });
    expect(year.sessionsBefore).toBeNull();
  });
});

/* Most people open their first "Your 2027" with no sessions from before it.
   Every best then had nothing behind it, so all of them tied on no gain and
   the lift logged first was shown as the year's best moment (the owner's own
   recap, 1 January 2027: a bench press with no "It was" under it). */
describe("a first year, with nothing before it", () => {
  const firstYear = (
    workouts: Workout[],
    runs: SavedRun[] = []
  ): ReturnType<typeof buildTrainingRecap> =>
    buildTrainingRecap(yearPeriod(2026), {
      earlierWorkouts: [],
      workouts,
      earlierRuns: [],
      runs,
    });
  const every = (name: string, weights: number[], month = 2) =>
    weights.map((w, i) =>
      workout(`2026-0${month}-${String(i * 7 + 1).padStart(2, "0")}`, name, w)
    );

  it("opens on the lift that came furthest from where it began", () => {
    const { bests } = firstYear([
      ...every("Bench Press", [50, 50, 50, 52.5]),
      ...every("Deadlift", [60, 70, 80, 100], 3),
    ]);
    expect(bests.map((b) => b.key)).toEqual(["Deadlift", "Bench Press"]);
    expect(bests[0].best).toMatchObject({
      weight: 100,
      previous: { weight: 60, reps: 5, date: "2026-03-01" },
    });
    expect(bests[0].was).toBeCloseTo(60 / 100, 2);
  });

  it("reads newest first as well as oldest first", () => {
    const sessions = every("Deadlift", [60, 70, 80, 100]);
    expect(firstYear([...sessions].reverse()).bests).toEqual(
      firstYear(sessions).bests
    );
  });

  it("measures from the first session with a set that counts", () => {
    const warmUp = workout("2026-01-05", "Deadlift", 20);
    warmUp.exercises[0].sets[0].type = "warmup";
    const { bests } = firstYear([
      warmUp,
      ...every("Deadlift", [60, 70, 80, 100]),
    ]);
    expect(bests[0].best.previous).toMatchObject({ weight: 60 });
  });

  it("keeps the best from before the year where there is one", () => {
    const year = buildTrainingRecap(yearPeriod(2026), {
      earlierWorkouts: [workout("2025-12-20", "Deadlift", 90)],
      workouts: every("Deadlift", [60, 70, 80, 100]),
      earlierRuns: [],
      runs: [],
    });
    expect(year.bests[0].best.previous).toMatchObject({ weight: 90 });
  });

  it("holds the longest run to the first three, as the finish screen does", () => {
    const runs = [
      run("2026-04-01", 3000),
      run("2026-04-08", 5000),
      run("2026-04-15", 4000),
    ];
    expect(firstYear([], runs).bests).toEqual([]);
    const { bests, bestCount } = firstYear(
      [],
      [...runs, run("2026-05-02", 10_000)]
    );
    expect(bestCount).toBe(1);
    expect(bests).toHaveLength(1);
    expect(bests[0].best).toMatchObject({
      metric: "longestRun",
      meters: 10_000,
      previous: { meters: 5000, date: "2026-04-08" },
    });
    expect(bests[0].was).toBeCloseTo(0.5, 5);
  });

  it("measures a distance's fastest time against the first one run", () => {
    const paced = (day: string, seconds: number): SavedRun =>
      ({
        ...run(day, 5000),
        duration: seconds,
        avgPace: seconds / 5,
        bestEfforts: [{ distance: 5000, time: seconds }],
      }) as unknown as SavedRun;
    const { bests } = firstYear(
      [],
      [
        paced("2026-04-01", 1800),
        paced("2026-06-01", 1700),
        paced("2026-09-01", 1500),
      ]
    );
    expect(bests[0].best).toMatchObject({
      metric: "fastestEffort",
      meters: 5000,
      seconds: 1500,
      date: "2026-09-01",
      previous: { seconds: 1800, date: "2026-04-01" },
    });
  });
});
