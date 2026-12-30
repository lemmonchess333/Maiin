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
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u" } },
}));

import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { keepFitQuestion } from "../keepFitQuestion";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { returnSpokenOf, returnWeekNote } from "@/lib/returnRunWhy";
import type { UserProfile } from "@/lib/auth";
import {
  regenerateRollingPlan,
  rollingLayoutOf,
  rollingRunnerOf,
  rollingWeeksFrom,
} from "../rollingWeek";
import { plannedMinutes } from "../sessionDose";
import { plannedRunMinutes } from "../runTimeLimits";
import { buildUpKeepFit } from "../keepFitBuild";
import {
  heldToKeepFit,
  keepFitFromHeld,
  keepFitHeldMinutes,
  keepFitTopMinutes,
  rollingPlanLine,
} from "../keepFitHold";
import { ROLLING_GOALS } from "../rollingPlan";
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

describe("a goal's line", () => {
  it("gives its long run in the reader's unit, the figure held to it", () => {
    const line = (...of: Parameters<typeof rollingPlanLine>) =>
      rollingPlanLine(...of).replaceAll("\u00a0", "~");
    expect(line("build_5k", null, "km")).toContain("a long run of 8~km,");
    expect(line("build_5k", null, "mi")).toContain("a long run of 5.0~mi,");
    expect(line("build_10k", null, "km")).toContain("a long run of 12~km,");
    expect(line("build_10k", null, "mi")).toContain("a long run of 7.5~mi,");
    expect(line("keep_fit", null, "km")).toContain("a long run of 10~km,");
    expect(line("keep_fit", null, "mi")).toContain("a long run of 6.2~mi,");
    for (const goal of ROLLING_GOALS)
      for (const baseline of [null, start])
        expect(line(goal, baseline, "mi")).not.toMatch(/\bkm\b/);
  });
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
    expect(heldToKeepFit(climb, start, 126, 4, (longest) => longest)).toEqual({
      longestMinutes: 48,
      otherMinutes: 78,
    });
    // A lighter week's shorter long run, and a climb under the top.
    expect(heldToKeepFit(climb, start, 126, 4, () => 40).otherMinutes).toBe(86);
    expect(
      heldToKeepFit(
        { longestMinutes: 40, otherMinutes: 65 },
        start,
        126,
        4,
        () => 40
      )
    ).toEqual({ longestMinutes: 40, otherMinutes: 65 });
    // A week run a few seconds short of the plan's still climbs a step.
    expect(
      heldToKeepFit(
        { longestMinutes: 40, otherMinutes: 79.9 },
        start,
        126,
        4,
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

/** A Keep fit plan at its week `planWeek`, on `today`. */
const keepFitPlan = (
  runningBaseline: RunningBaseline,
  runDays: number,
  planWeek = 8
) => {
  const built = buildOnboardingPlan(
    {
      primaryGoal: "general",
      daysPerWeek: 0,
      equipment: "full_gym",
      runFrequency: "regular",
      runMode: "freeform",
      rollingGoal: "keep_fit",
      weeklyRunDays: runDays,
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
    runningBaseline,
  } as unknown as UserProfile;
  const programState = {
    ...(built.programState as ProgramState),
    runPlan: { ...built.programState.runPlan!, currentWeek: planWeek },
  } as ProgramState;
  return { profile, programState };
};

describe("the question", () => {
  const { profile, programState } = keepFitPlan(start, 4);
  const runs = month(126, 126, 95, 126);
  const asked = (state: ProgramState, today = TODAY) =>
    keepFitQuestion({
      goal: "keep_fit",
      profile,
      programState: state,
      runs,
      recentLayoff: "none",
      today,
    });
  const weekKey = localWeekKey(parseLocalDate(TODAY));
  const plan = programState.runPlan!;
  /** Each week it is not a day to ask on, and none Build up is saved in. */
  const cut: [string, ProgramState][] = [
    [
      "something hurts",
      {
        ...programState,
        runPlan: { ...plan, pause: { kind: "sore", since: TODAY } },
      } as ProgramState,
    ],
    [
      "they have a cold",
      {
        ...programState,
        runPlan: { ...plan, pause: { kind: "cold", since: TODAY } },
      } as ProgramState,
    ],
    [
      "the week is one back from a break",
      {
        ...programState,
        runPlan: {
          ...plan,
          comingBack: { back: weekKey, daysOff: 14, before: null },
        },
      } as unknown as ProgramState,
    ],
    [
      "it is an easier week",
      {
        ...programState,
        easeSnapshot: { weekKey, runDays: [], appliedAt: 0 },
      } as ProgramState,
    ],
    [
      "runs came out of a crowded week",
      {
        ...programState,
        runDays: [
          {
            dayIndex: 3,
            weekKey,
            date: TODAY,
            templateId: "easy_30",
            type: "easy",
            status: "skipped",
            skipReason: "crowded",
          },
        ],
      } as ProgramState,
    ],
  ];

  it("is asked in a week of the plan's own", () => {
    expect(asked(programState)).toMatchObject({
      heldMinutes: 126,
      from: { weeklyMinutes: 126 },
    });
  });

  it.each(cut)("is not asked while %s", (_said, state) => {
    expect(asked(state)).toBeNull();
  });

  it.each(cut)("and Build up saves nothing while %s", async (_said, state) => {
    configurePlan.mockClear();
    await expect(
      buildUpKeepFit({
        from: { ...start, weeklyMinutes: 126, confirmedAt: TODAY },
        runs,
        profile,
        programState: state,
        recentLayoff: "none",
        today: TODAY,
      })
    ).rejects.toThrow();
    expect(configurePlan).not.toHaveBeenCalled();
  });

  /* A regular runner on 200, 250 or 140 minutes a week was never asked: the
     goal's own ceiling held the plan under the fifth the question waited
     for, and someone on 40 minutes in runs of 20 could not reach it. */
  it.each([
    [40, 20, 2],
    [60, 30, 4],
    [100, 45, 4],
    [140, 60, 4],
    [150, 75, 3],
    [200, 75, 5],
    [250, 90, 5],
  ])(
    "is reached by a plan of %i minutes run as given, and Build up then holds more",
    (weekly, longest, days) => {
      const from = localWeekKey(parseLocalDate(back(7 * 15)));
      const baseline: RunningBaseline = {
        ...start,
        weeklyMinutes: weekly,
        longestRunMinutes: longest,
        confirmedAt: from,
      };
      const built = keepFitPlan(baseline, days);
      let done: DatedRun[] = [];
      let question: ReturnType<typeof keepFitQuestion> = null;
      for (let w = 0; w < 14 && !question; w++) {
        const weekStart = localDateString(
          addLocalDays(parseLocalDate(from), 7 * w)
        );
        const [week] = rollingWeeksFrom({
          profile: built.profile,
          goal: "keep_fit",
          planWeek: w,
          weekStart,
          count: 1,
          recentLayoff: "none",
          recentRuns: done,
          recentRunsAsOf: weekStart,
          comingBack: null,
          returnRuns: done,
        });
        done = [
          ...done,
          ...week.map((run) => {
            const template = RUN_TEMPLATES.find(
              (t) => t.id === run.templateId
            )!;
            const minutes = plannedRunMinutes(template, null);
            return {
              date: run.date!,
              duration: minutes * 60,
              distance: (minutes * 1000) / 6,
              templateId: run.templateId,
              activityType: run.type,
            };
          }),
        ];
        const sunday = localDateString(
          addLocalDays(parseLocalDate(weekStart), 6)
        );
        question = keepFitQuestion({
          goal: "keep_fit",
          profile: built.profile,
          programState: {
            ...built.programState,
            runPlan: { ...built.programState.runPlan!, currentWeek: w },
          },
          runs: done,
          recentLayoff: "none",
          today: sunday,
        });
      }
      expect(question).not.toBeNull();
      expect(question!.heldMinutes).toBeGreaterThan(weekly);
    }
  );
});

describe("a break from a held Keep fit", () => {
  /** Each week of the plan followed, but for `away` weeks from its ninth. */
  const followed = (weekly: number, longest: number, away: number) => {
    const from = localWeekKey(parseLocalDate(back(7 * 20)));
    const day = (n: number) =>
      localDateString(addLocalDays(parseLocalDate(from), n));
    const { profile } = keepFitPlan(
      {
        ...start,
        weeklyMinutes: weekly,
        longestRunMinutes: longest,
        confirmedAt: from,
      },
      4
    );
    let done: DatedRun[] = [];
    let state: ProgramState | null = null;
    return Array.from({ length: 19 }, (_, w) => {
      const built = regenerateRollingPlan({
        runner: rollingRunnerOf(profile),
        goal: "keep_fit",
        planWeek: w,
        ...rollingLayoutOf(profile),
        currentDate: day(w * 7),
        weekStart: day(w * 7),
        recentLayoff: "none",
        recentRuns: done,
        record: state,
      });
      state = built as unknown as ProgramState;
      if (w < 8 || w >= 8 + away)
        done = [
          ...done,
          ...built.runDays.map((run) => {
            const minutes = plannedRunMinutes(
              RUN_TEMPLATES.find((t) => t.id === run.templateId)!,
              null
            );
            return {
              date: run.date!,
              duration: minutes * 60,
              distance: (minutes * 1000) / 6,
              templateId: run.templateId,
              activityType: run.type,
            };
          }),
        ];
      return {
        minutes: plannedMinutes(built.runDays, null),
        long: plannedMinutes(
          built.runDays.filter((run) => run.type === "long"),
          null
        ),
        own: built.runPlan.comingBack?.planWeek === true,
        note: returnWeekNote(
          returnSpokenOf(built.runPlan),
          day(w * 7),
          built.runDays
        ),
      };
    });
  };

  /* Its full weeks were called shorter until the return's own five were up,
     and a long run the same as before the break "building back up". */
  it("is spoken of only while the week is shorter than the plan's own", () => {
    let own = 0;
    for (const [weekly, longest] of [
      [60, 30],
      [105, 40],
      [150, 60],
      [200, 75],
    ])
      for (const away of [2, 3, 4]) {
        const weeks = followed(weekly, longest, away);
        const full = Math.max(...weeks.slice(0, 8).map((w) => w.minutes));
        const long = Math.max(...weeks.slice(0, 8).map((w) => w.long));
        const since = weeks.slice(8 + away);
        const name = `${weekly} min, ${away} weeks off`;
        expect(since[0].note, name).not.toBeNull();
        own += since.filter((week) => week.own).length;
        expect(
          since.filter(
            (week) => week.note && week.minutes >= full && week.long >= long
          ),
          name
        ).toEqual([]);
        expect(
          since.filter((week) => week.own && week.minutes < full * 0.75),
          name
        ).toEqual([]);
      }
    expect(own).toBeGreaterThan(0);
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
      from: keepFitFromHeld(profile, 126, month(126, 126, 95, 126), TODAY)!,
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
