import { describe, expect, it } from "vitest";
import { HOME_PHOTOS } from "@/lib/homePhotos";
import { reviewCovers } from "@/lib/reviewCovers";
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

describe("Weekly Review photos", () => {
  const monday = "2027-01-04";
  const wednesday = "2027-01-06";
  const friday = "2027-01-08";

  it.each([3, 4, 5, 8, 9])(
    "rotates %i unnamed lifts by week and keeps session photos stable on reopen",
    (count) => {
      const inventory = new Set([
        ...HOME_PHOTOS.full,
        ...HOME_PHOTOS.push,
        ...HOME_PHOTOS.pull,
        ...HOME_PHOTOS.legs,
        ...HOME_PHOTOS.lower,
      ]);
      expect(inventory.size).toBe(8);
      let previous: string[] = [];
      // Cross a year boundary. The day and session key decide ties, not
      // query order, the current date, or the time the review was opened.
      for (let week = -3; week <= 6; week++) {
        const start = addLocalDays(parseLocalDate(monday), 7 * week);
        const lifts = Array.from({ length: count }, (_, n) =>
          lift("id-" + n, localDateString(addLocalDays(start, Math.min(n, 6))))
        );
        const sessions = reviewSessions(lifts, []);
        const photos = sessions.map((s) => s.photo);
        expect(photos).toHaveLength(count);
        expect(new Set(photos.slice(0, 8)).size).toBe(
          Math.min(inventory.size, count)
        );
        for (const photo of photos) expect(inventory.has(photo)).toBe(true);
        expect(photos.slice(0, 3).filter((p) => previous.includes(p))).toEqual(
          []
        );
        previous = photos.slice(0, 3);
        expect(reviewSessions([...lifts].reverse(), [])).toEqual(sessions);
        expect(
          reviewCovers([...lifts].reverse(), []).map((c) => [c.key, c.photo])
        ).toEqual(sessions.slice(0, 3).map((c) => [c.key, c.photo]));
      }
    }
  );

  it("protects later named and lettered sessions beyond the visible three", () => {
    const lifts = [
      lift("a", monday),
      lift("b", monday),
      lift("c", wednesday),
      lift("d", friday, "Full Body A"),
      lift("e", friday, "Legs A"),
      lift("f", friday, "Push B"),
      lift("g", friday, "Pull A"),
    ];
    const sessions = reviewSessions(lifts, []);
    expect(sessions.slice(3).map((s) => s.photo)).toEqual([
      HOME_PHOTOS.full[0],
      HOME_PHOTOS.legs[0],
      HOME_PHOTOS.push[1],
      HOME_PHOTOS.pull[0],
    ]);
    expect(new Set(sessions.map((s) => s.photo)).size).toBe(lifts.length);
    expect(reviewCovers(lifts, []).map((c) => c.photo)).toEqual(
      sessions.slice(0, 3).map((s) => s.photo)
    );
  });

  it("holds a later race photo for that race, and uses only lifting art for lift gaps", () => {
    const lifts = [
      lift("a", monday),
      lift("b", monday),
      lift("c", wednesday),
      lift("d", friday),
    ];
    const runs = [run("race", friday, { activityType: "race" })];
    const sessions = reviewSessions(lifts, runs);
    expect(sessions[4].photo).toBe(HOME_PHOTOS.race[0]);
    expect(new Set(sessions.map((s) => s.photo)).size).toBe(5);
    expect(sessions.slice(0, 4).every((s) => s.sport === "lift")).toBe(true);
  });

  it("distinguishes three unnamed lifts and keeps the same session links", () => {
    const lifts = [lift("c", friday), lift("a", monday), lift("b", wednesday)];
    const sessions = reviewSessions(lifts, []);
    expect(sessions.map((s) => s.to)).toEqual([
      "/workout/a",
      "/workout/b",
      "/workout/c",
    ]);
    expect(new Set(sessions.map((s) => s.photo)).size).toBe(3);
    for (const { photo } of sessions) expect(HOME_PHOTOS.full).toContain(photo);
    expect(reviewCovers([...lifts].reverse(), [])).toEqual(
      sessions.map(({ key, day, sport, photo }) => ({ key, day, sport, photo }))
    );
  });

  it("keeps same-day session identity across reads and uses the other push photo first", () => {
    const lifts = [lift("z", monday, "Push"), lift("a", monday, "Push")];
    const covers = reviewCovers(lifts, []);
    expect(covers.map((c) => c.photo)).toEqual(HOME_PHOTOS.push);
    expect(reviewCovers([...lifts].reverse(), [])).toEqual(covers);
  });

  it("reserves the later split's photo when a generic lift repeats", () => {
    const lifts = [
      lift("a", monday),
      lift("b", wednesday),
      lift("legs", friday, "Legs A"),
    ];
    const covers = reviewCovers(lifts, []);
    expect(covers[0].photo).toBe(HOME_PHOTOS.full[0]);
    expect(covers[2].photo).toBe(HOME_PHOTOS.legs[0]);
    expect(new Set(covers.map((s) => s.photo)).size).toBe(3);
  });

  it("keeps a mixed week in order and never promotes an excluded run", () => {
    const lifts = [lift("a", monday), lift("b", wednesday), lift("c", friday)];
    const runs = [
      run("invalid", monday, { isInvalid: true }),
      run("race", monday, { activityType: "race" }),
    ];
    const covers = reviewCovers(lifts, runs);
    expect(covers.map((c) => c.key)).toEqual(["lift:a", "run:race", "lift:b"]);
    expect(covers[1].photo).toBe(HOME_PHOTOS.race[0]);
    expect(covers[2].photo).not.toBe(covers[0].photo);
    const sessions = reviewSessions(lifts, runs);
    expect(sessions).toHaveLength(4);
    expect(sessions.slice(0, 3).map((s) => s.photo)).toEqual(
      covers.map((s) => s.photo)
    );
  });

  it("uses running photos for three tempos and leaves a short week short", () => {
    const runs = [monday, wednesday, friday].map((day) =>
      run(day, day, { activityType: "tempo" })
    );
    const photos = reviewCovers([], runs).map((c) => c.photo);
    expect(photos[0]).toBe(HOME_PHOTOS.tempo[0]);
    expect(new Set(photos).size).toBe(3);
    for (const photo of photos.slice(1))
      expect(HOME_PHOTOS.easy).toContain(photo);
    expect(reviewCovers([], runs.slice(0, 1))).toHaveLength(1);
    expect(reviewCovers([], [])).toEqual([]);
  });
});
