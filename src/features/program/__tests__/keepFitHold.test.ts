/**
 * B7: a regular runner's Keep fit stops a fifth over the running they
 * started from, and asks whether to build once they have held that a month.
 * The plan's weeks are in `rollingNoDate.test.ts`.
 */
import { describe, expect, it, vi } from "vitest";

const configurePlan = vi.hoisted(() => vi.fn(async (_: unknown) => ({})));
vi.mock("firebase/functions", () => ({ httpsCallable: () => configurePlan }));
vi.mock("@/lib/firebaseFunctions", () => ({
  getFirebaseFunctions: () => ({}),
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { UserProfile } from "@/lib/auth";
import { buildUpKeepFit } from "../keepFitBuild";
import {
  heldToKeepFit,
  keepFitFromHeld,
  keepFitHeldMinutes,
  keepFitTopMinutes,
} from "../keepFitHold";
import type { DatedRun } from "../layoffDetection";
import type { ProgramState } from "../programTypes";
import type { RunningBaseline } from "../runningBaseline";

const TODAY = localDateString(new Date());
const back = (days: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), -days));
const start: RunningBaseline = {
  version: 1,
  experience: "regular",
  weeklyMinutes: 105,
  longestRunMinutes: 40,
  confirmedAt: back(70),
  source: "self_reported",
};
/** Three runs a week for the last four, by the week's minutes, this week
 *  first; the first run of each week is the longest. */
const month = (...weeks: number[]): DatedRun[] =>
  weeks.flatMap((minutes, w) =>
    [0.4, 0.3, 0.3].map((share, i) => ({
      date: back(w * 7 + 1 + i * 2),
      distance: (minutes * share * 1000) / 6,
      duration: minutes * share * 60,
    }))
  );
const held = (
  runs: DatedRun[] | null,
  more: Partial<Parameters<typeof keepFitHeldMinutes>[0]> = {}
) =>
  keepFitHeldMinutes({
    goal: "keep_fit",
    runningBaseline: start,
    runs,
    runDays: 4,
    today: TODAY,
    ...more,
  });

describe("the top of Keep fit", () => {
  it("is a fifth over a regular runner's start, and nobody else's", () => {
    expect(keepFitTopMinutes("keep_fit", start)).toBeCloseTo(126);
    expect(
      keepFitTopMinutes("keep_fit", { ...start, experience: "building" })
    ).toBeNull();
    expect(keepFitTopMinutes("build_10k", start)).toBeNull();
    expect(keepFitTopMinutes("keep_fit", null)).toBeNull();
  });

  it("leaves the other runs what the long run doesn't take", () => {
    const climb = { longestMinutes: 60, otherMinutes: 130 };
    expect(heldToKeepFit(climb, start, 126, (longest) => longest)).toEqual({
      longestMinutes: 48,
      otherMinutes: 78,
    });
    // A lighter week's shorter long run, and a climb under the top.
    expect(heldToKeepFit(climb, start, 126, () => 40).otherMinutes).toBe(86);
    expect(
      heldToKeepFit(
        { longestMinutes: 40, otherMinutes: 65 },
        start,
        126,
        () => 40
      )
    ).toEqual({ longestMinutes: 40, otherMinutes: 65 });
    // A week run a few seconds short of the plan's still climbs a step.
    expect(
      heldToKeepFit(
        { longestMinutes: 40, otherMinutes: 79.9 },
        start,
        126,
        () => 40
      ).otherMinutes
    ).toBe(80);
  });
});

describe("when it asks", () => {
  it("after a month at the top week, a lighter week among them", () => {
    expect(held(month(126, 126, 95, 126))).toBe(126);
    // What they ran, not what the plan held.
    expect(held(month(150, 150, 120, 150))).toBe(150);
  });

  it("not before, nor with a week off, nor for a plan that is not held", () => {
    expect(held(month(105, 105, 90, 105))).toBeNull();
    expect(held(month(126, 126, 126))).toBeNull();
    expect(held(null)).toBeNull();
    expect(
      held(month(126, 126, 95, 126), {
        runningBaseline: { ...start, confirmedAt: back(20) },
      })
    ).toBeNull();
    expect(
      held(month(126, 126, 95, 126), {
        runningBaseline: { ...start, experience: "building" },
      })
    ).toBeNull();
    expect(held(month(126, 126, 95, 126), { goal: "build_5k" })).toBeNull();
  });
});

describe("Build up", () => {
  it("starts from the week held and the month's longest run", () => {
    const next = keepFitFromHeld(
      { runningBaseline: start },
      126,
      month(126, 126, 95, 126),
      TODAY
    );
    expect(next).toMatchObject({
      experience: "regular",
      weeklyMinutes: 126,
      longestRunMinutes: 50,
      confirmedAt: TODAY,
      source: "recorded",
    });
    expect(keepFitTopMinutes("keep_fit", next)).toBeCloseTo(151.2);
  });

  it("never lowers the longest run they gave", () => {
    const next = keepFitFromHeld(
      { runningBaseline: { ...start, longestRunMinutes: 70 } },
      126,
      month(126, 126, 95, 126),
      TODAY
    );
    expect(next?.longestRunMinutes).toBe(70);
    expect(next?.weeklyMinutes).toBe(126);
  });

  it("saves the plan built from there, its goal and week kept", async () => {
    const built = buildOnboardingPlan(
      {
        primaryGoal: "general",
        daysPerWeek: 0,
        equipment: "full_gym",
        runFrequency: "regular",
        runMode: "freeform",
        rollingGoal: "keep_fit",
        weeklyRunDays: 4,
        raceDistance: "10k",
        raceTargetDate: "",
        injuries: ["none"],
        gender: "female",
        weightKg: 62,
        experience: "intermediate",
      },
      "recomp",
      TODAY
    );
    const profile = {
      uid: "u",
      ...built.profileUpdates,
      runningBaseline: start,
    } as unknown as UserProfile;
    await buildUpKeepFit({
      heldMinutes: 126,
      runs: month(126, 126, 95, 126),
      profile,
      programState: built.programState as ProgramState,
      recentLayoff: "none",
      today: TODAY,
    });
    expect(configurePlan).toHaveBeenCalledTimes(1);
    const sent = configurePlan.mock.calls[0][0] as unknown as {
      profileUpdates: Partial<UserProfile>;
      programState: ProgramState;
      baseProfile: Partial<UserProfile>;
    };
    expect(sent.profileUpdates.runningBaseline).toMatchObject({
      weeklyMinutes: 126,
      confirmedAt: TODAY,
    });
    expect(sent.baseProfile.runningBaseline).toEqual(start);
    expect(sent.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "keep_fit",
      currentWeek: built.programState.runPlan!.currentWeek,
    });
  });
});
