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
