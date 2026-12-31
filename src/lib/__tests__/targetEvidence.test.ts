import { describe, expect, it } from "vitest";
import type { UserProfile } from "../auth";
import type { TrainingTimelineSession } from "../foodTimelineSessions";
import { targetLeavesLittle } from "../foodAfterTraining";
import { loggedTrainingWeek, supportsLowerTarget } from "../targetEvidence";

const today = "2026-11-11";
const profile = {
  uid: "u1",
  weightKg: 80,
  heightCm: 180,
  age: 35,
  sex: "male",
  activityLevel: "very_active",
  weeklyRateKg: 0,
} as UserProfile;
const six = { liftDays: 6, sessionMinutes: 45, runs: 0, runKm: 0 };
const canLower = (
  changes: Partial<Parameters<typeof supportsLowerTarget>[0]> = {}
) =>
  supportsLowerTarget({
    profile,
    level: "active",
    target: 3015,
    planned: six,
    logged: null,
    today,
    steps: null,
    weights: [],
    ...changes,
  });

describe("real activity behind a proposed calorie decrease", () => {
  it("reads completed minutes and distance only from the last full local week", () => {
    const week = loggedTrainingWeek(
      [
        { date: "2026-11-01", kind: "run", distanceM: 8000 },
        { date: "2026-11-02", kind: "lift", durationMinutes: 30 },
        { date: "2026-11-02", kind: "lift", durationMinutes: 40 },
        { date: "2026-11-04", kind: "lift", durationMinutes: 50 },
        { date: "2026-11-06", kind: "run", distanceM: NaN },
        { date: "2026-11-07", kind: "lift", durationMinutes: -1 },
        { date: "2026-11-08", kind: "run", distanceM: 5300 },
        { date: "2026-11-09", kind: "run", distanceM: 12000 },
      ] as TrainingTimelineSession[],
      today
    );
    expect(week).toEqual({
      liftDays: 2,
      sessionMinutes: 60,
      runKm: 5.3,
      runs: 1,
    });
    expect(loggedTrainingWeek([], today)).toBeNull();
  });

  it("doesn't double count the same week but respects longer lifts or unplanned running", () => {
    expect(canLower({ logged: six })).toBe(true);
    expect(canLower({ logged: { ...six, sessionMinutes: 110 } })).toBe(false);
    expect(
      canLower({
        logged: { liftDays: 0, sessionMinutes: null, runs: 3, runKm: 24 },
      })
    ).toBe(false);
    const light = {
      ...six,
      liftDays: 3,
      sessionMinutes: 60,
      runs: 1,
      runKm: 6,
    };
    expect(targetLeavesLittle(profile, 1950, light, light)).toBeNull();
    expect(
      targetLeavesLittle(profile, 1950, light, { ...six, sessionMinutes: 90 })
    ).toBe("logged");
  });

  it("never uses weak or old weight readings as evidence to change someone's target", () => {
    const weights = ["10-02", "10-09", "10-15", "10-22", "10-30", "11-05"].map(
      (day) => ({
        date: "2026-" + day,
        trend: 80,
      })
    );
    expect(canLower({ weights })).toBe(false);
    expect(
      canLower({ weights: [...weights, { date: today, trend: 79 }] })
    ).toBe(false);
    expect(
      canLower({ weights: [...weights, { date: today, trend: 81 }] })
    ).toBe(true);
    expect(canLower({ weights: weights.slice(0, 2) })).toBe(canLower());
    expect(
      canLower({
        weights: weights.map((w) => ({
          ...w,
          date: w.date.replace("2026", "2025"),
        })),
      })
    ).toBe(canLower());
  });

  it("stays quiet with incomplete body information, manual goals, a low target, or a vulnerable profile", () => {
    for (const changes of [
      { heightCm: undefined },
      { weightKg: 50 },
      { age: 17 },
      { weightKg: Infinity },
      { weeklyRateKg: -0.5 },
      { weeklyRateKg: 0.25 },
      { customCalorieTarget: 3500 },
      { activityLevelSource: "chosen" as const },
    ]) {
      expect(
        canLower({ profile: { ...profile, ...changes } as UserProfile })
      ).toBe(false);
    }
    expect(canLower({ target: 1200 })).toBe(false);
    expect(canLower({ target: 1580 })).toBe(false);
    expect(canLower({ target: NaN })).toBe(false);
  });
});
