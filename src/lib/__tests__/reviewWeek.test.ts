import { describe, expect, it } from "vitest";
import { HOME_PHOTOS } from "@/lib/homePhotos";
import { reviewPhoto } from "@/lib/reviewPhoto";
import {
  MUSCLE_GROUPS,
  mostWorkedLine,
  reviewSessions,
  weekPrintSessions,
  workedWords,
} from "@/lib/reviewWeek";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";
import type { SessionMuscleRow } from "@/lib/sessionMuscleMap";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

const lift = (id: string, date: string, notes = "", exerciseId = "squat") =>
  ({
    id,
    date,
    notes,
    exercises: [
      {
        exerciseId,
        exerciseName: "Barbell Squat",
        sets: [{ reps: 5, weightKg: 60 }],
      },
    ],
  }) as unknown as Workout;
const run = (id: string, day: string, over = {}) =>
  ({
    id,
    day,
    distance: 5000,
    duration: 1800,
    activityType: "easy",
    ...over,
  }) as unknown as SavedRun;

describe("reviewSessions", () => {
  it("lists the week in order, the lift first on a day with both", () => {
    const sessions = reviewSessions(
      [
        lift("b", "2027-01-06"),
        lift("a", "2027-01-04", "Push — Programme Week 1"),
      ],
      [run("r", "2027-01-06")]
    );
    expect(sessions.map((s) => s.key)).toEqual(["lift:a", "lift:b", "run:r"]);
    expect(sessions[0]).toMatchObject({ title: "Push", to: "/workout/a" });
    expect(sessions[2]).toMatchObject({ sport: "run", to: "/run/r" });
    for (const { photo } of sessions) expect(photo).toBeTruthy();
    expect(sessions[2].total).toBe(5000);
  });

  it("leaves out a run the week's count does not count", () => {
    expect(
      reviewSessions([], [run("car", "2027-01-05", { isInvalid: true })])
    ).toEqual([]);
  });
});

/* The weekly print (§14bf): its peaks and the count under them are of the
   same sessions. */
describe("weekPrintSessions", () => {
  const MONDAY = "2027-01-04";
  const timed = (day: string, durationMinutes?: number) => ({
    ...lift(day, day),
    durationMinutes: durationMinutes as number,
  });

  it("gives each session its day and whole minutes, a lift before a run", () => {
    expect(
      weekPrintSessions(
        MONDAY,
        [timed("2027-01-08", 52.4), timed("2027-01-04", 49)],
        [run("r", "2027-01-08", { duration: 1995 })]
      )
    ).toEqual([
      { day: 0, sport: "lift", minutes: 49 },
      { day: 4, sport: "lift", minutes: 52 },
      { day: 4, sport: "run", minutes: 33 },
    ]);
  });

  it("holds a session saved without its time, and a run marked done", () => {
    expect(
      weekPrintSessions(MONDAY, [timed("2027-01-05")], [], ["2027-01-10"])
    ).toEqual([
      { day: 1, sport: "lift", minutes: null },
      { day: 6, sport: "run", minutes: null },
    ]);
  });

  it("leaves out a run the count leaves out, and another week's", () => {
    expect(
      weekPrintSessions(
        MONDAY,
        [timed("2027-01-03", 40), timed("2027-01-11", 40)],
        [run("car", "2027-01-05", { isInvalid: true })]
      )
    ).toEqual([]);
  });
});

const row = (muscle: string, main: number, helping = 0) =>
  ({ muscle, main, helping }) as unknown as SessionMuscleRow;

describe("the muscles in words", () => {
  it("names the one that did the most, or the few that tie", () => {
    expect(mostWorkedLine([row("Lats", 6), row("Chest", 4)])).toBe(
      "Lats did the most, with 6 sets."
    );
    expect(
      mostWorkedLine([row("Chest", 6), row("Lats", 6), row("Quads", 2)])
    ).toBe("Chest and lats did the most, with 6 sets each.");
    expect(mostWorkedLine([row("Chest", 1)])).toBe(
      "Chest did the most, with 1 set."
    );
  });

  it("says nothing for a crowd, or for muscles that only helped", () => {
    expect(
      mostWorkedLine(["Chest", "Lats", "Quads", "Glutes"].map((m) => row(m, 3)))
    ).toBeNull();
    expect(mostWorkedLine([row("Chest", 0, 4)])).toBeNull();
    expect(mostWorkedLine([])).toBeNull();
  });

  it("tells a screen reader what the figures show", () => {
    expect(
      workedWords([row("Lats", 6), row("Chest", 4), row("Biceps", 0, 6)])
    ).toBe("Main work: lats and chest. Helping: biceps.");
    expect(MUSCLE_GROUPS).toBe(14);
  });
});

describe("reviewPhoto", () => {
  const files = new Set(Object.values(HOME_PHOTOS).flat());
  const weekAt = (weeks: number) =>
    localDateString(addLocalDays(parseLocalDate("2027-01-04"), weeks * 7));

  it("is one of Home's photographs, and another the week after", () => {
    for (const mix of [
      { lifts: 3, runs: 1 },
      { lifts: 0, runs: 3 },
    ]) {
      let last = "";
      for (let i = -3; i < 40; i += 1) {
        const photo = reviewPhoto(weekAt(i), mix);
        expect(files.has(photo)).toBe(true);
        expect(photo).not.toBe(last);
        last = photo;
      }
    }
  });

  it("is a run's only in a week that was mostly runs", () => {
    const running = new Set([
      ...HOME_PHOTOS.easy,
      ...HOME_PHOTOS.tempo,
      ...HOME_PHOTOS.long,
    ]);
    expect(running.has(reviewPhoto("2027-01-04", { lifts: 1, runs: 2 }))).toBe(
      true
    );
    expect(running.has(reviewPhoto("2027-01-04", { lifts: 2, runs: 2 }))).toBe(
      false
    );
  });
});
