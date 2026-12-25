import { describe, expect, it } from "vitest";
import {
  legTrimLine,
  predictionLine,
  raceWord,
  revealHero,
  startingLifts,
} from "../planReveal";
import type { WorkoutDay } from "@/features/program/programTypes";

const day = (exercises: { name: string; weight: number }[]): WorkoutDay =>
  ({
    dayName: "Day",
    dayType: "lift",
    completed: false,
    exercises,
  }) as unknown as WorkoutDay;

describe("the reveal's hero (DS12 call 3)", () => {
  it("counts a race plan down to its race, the name and date under it", () => {
    expect(
      revealHero({
        race: {
          weeksOut: 17,
          distance: "half",
          name: "Brighton Half",
          date: "2027-03-22",
        },
        lifts: 4,
        runs: 3,
        freeRunning: false,
      })
    ).toEqual({
      kind: "race",
      title: "17 weeks to your half",
      detail: "Brighton Half · 22 Mar 2027 · 4 lifts and 3 runs a week",
    });
  });

  it("names an unnamed race by its distance, and one week as a week", () => {
    const hero = revealHero({
      race: { weeksOut: 1, distance: "10k", date: "2027-03-22" },
      lifts: 0,
      runs: 3,
      freeRunning: false,
    });
    expect(hero.title).toBe("1 week to your 10K");
    expect(hero.detail).toBe("10K · 22 Mar 2027 · 3 runs a week");
  });

  // B2: a 60-minute week on five days runs two of them at first, and the
  // line said five over a week of two.
  it("says the runs the first weeks hold, and what they build to", () => {
    const detail = (lifts: number, runs: number, runsLater: number) =>
      revealHero({
        race: { weeksOut: 12, distance: "10k", date: "2027-03-22" },
        lifts,
        runs,
        runsLater,
        freeRunning: false,
      }).detail;
    expect(detail(0, 2, 4)).toBe(
      "10K · 22 Mar 2027 · 2 runs a week, building to 4"
    );
    expect(detail(3, 2, 4)).toBe(
      "10K · 22 Mar 2027 · 3 lifts and 2 runs a week, building to 4 runs"
    );
    expect(detail(3, 3, 3)).toBe(
      "10K · 22 Mar 2027 · 3 lifts and 3 runs a week"
    );
  });

  it("calls an ultra the race", () => {
    expect(raceWord("50k")).toBe("race");
    expect(raceWord("marathon")).toBe("marathon");
  });

  it("opens every other plan on its first week, its counts under it", () => {
    const lifting = revealHero({
      race: null,
      lifts: 3,
      runs: 0,
      freeRunning: false,
    });
    expect(lifting).toEqual({
      kind: "week",
      title: "Your first week",
      detail: "3 lifts, built from your answers.",
    });
    expect(
      revealHero({ race: null, lifts: 4, runs: 2, freeRunning: false }).detail
    ).toBe("4 lifts and 2 runs, built from your answers.");
    expect(
      revealHero({ race: null, lifts: 1, runs: 1, freeRunning: false }).detail
    ).toBe("1 lift and 1 run, built from your answers.");
  });

  it("says free running as runs whenever you like, never as a count", () => {
    expect(
      revealHero({ race: null, lifts: 3, runs: 0, freeRunning: true }).detail
    ).toBe("3 lifts, and your runs whenever you like.");
    expect(
      revealHero({ race: null, lifts: 0, runs: 0, freeRunning: true }).detail
    ).toBe("No planned runs. Run when you like, at your own pace.");
  });

  it("opens on the week when the race is already this week or past", () => {
    expect(
      revealHero({
        race: { weeksOut: 0, distance: "half", date: "2026-11-30" },
        lifts: 3,
        runs: 3,
        freeRunning: false,
      }).kind
    ).toBe("week");
  });
});

describe("the lifts the plan starts on", () => {
  it("takes each day's first loaded lift once, up to three", () => {
    const workouts = [
      day([
        { name: "Pull-Ups", weight: 0 },
        { name: "Bench Press", weight: 35 },
      ]),
      day([{ name: "Barbell Squat", weight: 52.5 }]),
      day([{ name: "Bench Press", weight: 35 }]),
      day([{ name: "Deadlift", weight: 62.5 }]),
      day([{ name: "Overhead Press", weight: 25 }]),
    ];
    expect(startingLifts(workouts)).toEqual([
      { name: "Bench Press", kg: 35 },
      { name: "Barbell Squat", kg: 52.5 },
      { name: "Deadlift", kg: 62.5 },
    ]);
  });

  it("has none for a plan of bodyweight lifts", () => {
    expect(startingLifts([day([{ name: "Push-Ups", weight: 0 }])])).toEqual([]);
  });
});

describe("the reveal's lines", () => {
  it("says the leg trim with its count, and nothing when it cuts nothing", () => {
    expect(legTrimLine(9)).toBe(
      "9 fewer leg sets a week while your runs build."
    );
    expect(legTrimLine(1)).toBe(
      "1 fewer leg set a week while your runs build."
    );
    expect(legTrimLine(0)).toBeNull();
  });

  it("words a prediction as today's fitness, and only a road race's", () => {
    const label = (s: number) => `${Math.floor(s / 60)} min`;
    expect(
      predictionLine({
        recentDistance: "10k",
        raceDistance: "half",
        predictedS: 6600,
        label,
      })
    ).toBe("Your recent 10K puts your half at about 110 min today.");
    expect(
      predictionLine({
        recentDistance: "10k",
        raceDistance: "half",
        predictedS: 6600,
        label,
        old: true,
      })
    ).toBe(
      "Your 10K time points to a half of about 110 min, if you’re as fit as you were then."
    );
    expect(
      predictionLine({
        recentDistance: "10k",
        raceDistance: "50k",
        predictedS: 18000,
        label,
      })
    ).toBeNull();
    expect(
      predictionLine({
        recentDistance: "5k",
        raceDistance: "half",
        predictedS: null,
        label,
      })
    ).toBeNull();
  });
});
