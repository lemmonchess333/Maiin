import { describe, expect, it } from "vitest";
import {
  beginnerQualityWeek,
  cameThroughStarter,
  newRunnerUntil,
  profileNewRunnerUntil,
} from "../newRunner";
import {
  generateRacePlanV2,
  generateRollingPlan,
  type RacePlanV2Input,
} from "../runScheduler";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { rollingRunnerOf, rollingRunPlan } from "../rollingWeek";
import { nextRunWeek } from "../weekRollover";
import type { DatedRun } from "../layoffDetection";
import { RECENT_RUN_SCAN_LIMIT } from "../fetchRecentLayoff";
import { newRunnerBuildMinutes } from "../newRunner";
import { plannedRunMinutes } from "../runTimeLimits";
import type { UserProfile } from "@/lib/auth";
import { generateSchedule } from "@/lib/scheduleUtils";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

/* Run24 (8), deep dive D6: a new runner was given 4 x 1 km hard two weeks
   after run-walk, a run 68% longer than any they had done. A block begun as
   a new runner now holds no tempo or intervals until they have run 40
   minutes in one go. */
const start = "2026-09-07";
const until = newRunnerUntil("new", start);
const day = (weeks: number, days = 0) =>
  localDateString(addLocalDays(parseLocalDate(start), weeks * 7 + days));
const plan = (
  distance: RacePlanV2Input["raceGoal"]["distance"],
  weeks: number,
  more: Partial<RacePlanV2Input> = {}
) =>
  generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: generateSchedule(0, 4),
    weeklyRunDays: 4,
    raceGoal: { distance, targetDate: day(weeks, -1) },
    currentDate: start,
    weekStart: start,
    newRunnerUntil: until,
    ...more,
  });
const hard = (run: ScheduledRunDay) =>
  run.type === "tempo" || run.type === "intervals";

describe("a beginner's first tempo or intervals", () => {
  it("waits for a run of 40 minutes, however far into the block", () => {
    for (const [distance, weeks] of [
      ["5k", 12],
      ["10k", 16],
      ["half", 18],
      ["marathon", 24],
    ] as const) {
      const weeksOf = plan(distance, weeks).weeks;
      expect(
        weeksOf.flat().filter(hard),
        `${distance} in ${weeks} weeks`
      ).toEqual([]);
      // Strides stay: the evidence allows them from the start.
      expect(
        weeksOf
          .slice(6, -1)
          .flat()
          .some((run) => /strides/.test(run.templateId)),
        `${distance} in ${weeks} weeks`
      ).toBe(true);
    }
  });

  it("comes the week after that run, at the ladder's first rung", () => {
    // The 40-minute run on the Saturday of week 9 of a 16-week 10K: the
    // plan read on the Monday after it.
    const ran = day(8, 5);
    const read = day(9);
    const after = plan("10k", 16, {
      currentDate: read,
      weekStart: read,
      planTotalWeeks: 16,
      recentRuns: [{ date: ran, duration: 42 * 60, distance: 7000 }],
      recentRunsAsOf: read,
    });
    const first = after.weeks.flat().find(hard);
    expect(first).toBeDefined();
    expect(["tempo_20", "4x1k"]).toContain(first!.templateId);
  });

  it("counts a run of under 40 minutes, or one set aside, as none", () => {
    expect(
      beginnerQualityWeek([
        { date: "2026-10-03", duration: 39 * 60, distance: 6000 },
      ])
    ).toBeNull();
    expect(
      beginnerQualityWeek([
        {
          date: "2026-10-03",
          duration: 50 * 60,
          distance: 8000,
          isInvalid: true,
        },
      ])
    ).toBeNull();
    expect(
      beginnerQualityWeek([
        { date: "2026-10-10", duration: 45 * 60, distance: 7000 },
        { date: "2026-10-03", duration: 41 * 60, distance: 6500 },
      ])
    ).toBe("2026-10-05");
  });

  it("leaves a runner who did not begin as new alone", () => {
    const regular = plan("10k", 16, { newRunnerUntil: null });
    expect(regular.weeks.flat().some(hard)).toBe(true);
  });
});

/* Running 6 (engine audit, 30 November 2026): a runner who has just
   finished the starter goal has run 30 minutes in one go, and the plan
   they took next held a fartlek in its first week and tempo or 1 km
   repeats within five. The starter's last session, 30 minutes run between
   two 5-minute walks, also read as 40 minutes in one go. */
describe("after the starter goal", () => {
  const finished = day(9, 6);
  const graduate = {
    runFrequency: "new",
    starterGoal: { finishedOn: finished },
  };
  const nextWeek = day(10);
  /** The starter's last three weeks: its 30-minute session, three a week. */
  const starterRuns = [7, 8, 9].flatMap((w) =>
    [1, 3, 5].map((d) => ({
      date: day(w, d),
      duration: 40 * 60,
      distance: 4500,
      templateId: "run_nonstop_30",
    }))
  );
  const quality = (run: ScheduledRunDay) =>
    hard(run) || /fartlek|hills|time_trial/.test(run.templateId);

  it("is a runner who came through it, finished or ended", () => {
    expect(cameThroughStarter(graduate)).toBe(true);
    expect(cameThroughStarter({ starterGoal: { endedOn: finished } })).toBe(
      true
    );
    expect(
      cameThroughStarter({ starterGoal: { startedOn: start } } as never)
    ).toBe(false);
    expect(cameThroughStarter({ runFrequency: "new" })).toBe(false);
  });

  it("reaches the plans built from the profile", () => {
    expect(
      rollingRunnerOf(graduate as unknown as UserProfile).cameThroughStarter
    ).toBe(true);
    expect(
      rollingRunnerOf({ runFrequency: "new" } as unknown as UserProfile)
        .cameThroughStarter
    ).toBe(false);
  });

  it("reads the starter's last session as its 30 minutes of running", () => {
    expect(beginnerQualityWeek(starterRuns)).toBeNull();
  });

  it("holds no tempo, intervals or trial in the next plan until a 40-minute run", () => {
    const common = {
      recentLayoff: "none" as const,
      weekSchedule: generateSchedule(0, 3),
      weeklyRunDays: 3,
      currentDate: nextWeek,
      weekStart: nextWeek,
      newRunnerUntil: profileNewRunnerUntil(graduate),
      recentRuns: starterRuns,
      recentRunsAsOf: nextWeek,
    };
    // The anchor: without the flag, both plans hold quality early.
    const rollingBefore = generateRollingPlan({
      ...common,
      goal: "build_10k",
      planWeek: 0,
      weeks: 6,
    });
    expect(rollingBefore.flat().some(quality)).toBe(true);
    const rolling = generateRollingPlan({
      ...common,
      goal: "build_10k",
      planWeek: 0,
      weeks: 6,
      cameThroughStarter: true,
    });
    expect(rolling.flat().filter(quality)).toEqual([]);
    const race = generateRacePlanV2({
      ...common,
      raceGoal: { distance: "5k", targetDate: day(18, 6) },
      cameThroughStarter: true,
    });
    expect(race.weeks.slice(0, 6).flat().filter(quality)).toEqual([]);
    // Strides or pick-ups meanwhile.
    expect(
      race.weeks
        .slice(0, 6)
        .flat()
        .some((run) => /strides|pickups/.test(run.templateId))
    ).toBe(true);
  });

  it("lets it in the week after a 40-minute run", () => {
    const ran = [
      ...starterRuns,
      { date: day(10, 6), duration: 48 * 60, distance: 6000 },
    ];
    const read = day(11);
    const rolling = generateRollingPlan({
      recentLayoff: "none",
      weekSchedule: generateSchedule(0, 3),
      weeklyRunDays: 3,
      currentDate: read,
      weekStart: read,
      goal: "build_10k",
      planWeek: 1,
      weeks: 6,
      newRunnerUntil: profileNewRunnerUntil(graduate),
      cameThroughStarter: true,
      recentRuns: ran,
      recentRunsAsOf: read,
    });
    expect(rolling.flat().some(quality)).toBe(true);
  });
});

/* Engine audit, 1 December 2026, H11: a graduate's plan with no race date
   read its first quality week from the latest 20 runs every week and kept
   none of it, so at five runs a week, with a 40-minute run every week, the
   week moved on with the window: every 1 km session stayed "4 x 1 km" and
   every tempo "Tempo 20" for good, and a week whose runs couldn't be read
   held no quality at all. And its first weeks' runs were held to the
   build's minutes at the template's pace, not the runner's: "Long run
   6 km" passed 35 minutes as 35, and took a runner of 8:00 /km 48. */
describe("a graduate's plan with no race date", () => {
  const finished = day(-1);
  const graduate = {
    uid: "u",
    runMode: "freeform",
    runFrequency: "new",
    weeklyRunDaysTarget: 5,
    weekSchedule: generateSchedule(0, 5),
    starterGoal: { finishedOn: finished },
  } as unknown as UserProfile;
  /** The starter's last three weeks: its 30-minute session, three a week. */
  const starterRuns: DatedRun[] = [-3, -2, -1].flatMap((w) =>
    [1, 3, 5].map((d) => ({
      date: day(w, d),
      duration: 40 * 60,
      distance: 4500,
      templateId: "run_nonstop_30",
    }))
  );
  /** Week `w`'s five runs at 7:00 /km, Sunday's 45 minutes. */
  const weekRuns = (w: number): DatedRun[] =>
    [0, 1, 3, 4, 6].map((d) => {
      const minutes = d === 6 ? 45 : 30;
      return {
        date: day(w, d),
        duration: minutes * 60,
        distance: Math.round(((minutes * 60) / 420) * 1000),
      };
    });
  const isSession = (run: ScheduledRunDay) =>
    run.type === "tempo" || run.type === "intervals";
  /** Twenty weeks of the plan as the rollover builds them, from the runs
   *  `read` gives it each Monday. */
  const season = (read: (runs: DatedRun[], w: number) => DatedRun[] | null) => {
    let state = {
      runPlan: rollingRunPlan("build_10k", 0, start),
      runDays: [],
    } as unknown as ProgramState;
    const runs = [...starterRuns];
    const weeks: { runDays: ScheduledRunDay[]; state: ProgramState }[] = [];
    for (let w = 1; w <= 20; w++) {
      runs.push(...weekRuns(w - 1));
      const newestFirst = [...runs].sort((a, b) =>
        a.date! < b.date! ? 1 : -1
      );
      const next = nextRunWeek(
        state,
        { weekStart: day(w), date: day(w) },
        graduate,
        "none",
        read(newestFirst, w)
      );
      state = { ...state, runDays: next.runDays!, runPlan: next.runPlan! };
      weeks.push({ runDays: next.runDays!, state });
    }
    return weeks;
  };
  const sessionsOf = (weeks: { runDays: ScheduledRunDay[] }[]) =>
    weeks.map(({ runDays }) =>
      runDays
        .filter(isSession)
        .map((run) => run.templateId)
        .join(",")
    );

  it("climbs its sessions over 20 weeks, reading the latest 20 runs", () => {
    const latest = sessionsOf(
      season((runs) => runs.slice(0, RECENT_RUN_SCAN_LIMIT))
    );
    // Every run the runner has done: what the latest 20 should read the same.
    const every = sessionsOf(season((runs) => runs));
    expect(latest).toEqual(every);
    const intervals = latest
      .flatMap((ids) => ids.split(","))
      .filter(
        (id) => RUN_TEMPLATES.find((t) => t.id === id)?.type === "intervals"
      );
    expect(intervals.length).toBeGreaterThan(2);
    expect(new Set(intervals).size).toBeGreaterThan(1);
  });

  it("keeps its first quality week when the runs can't be read", () => {
    const weeks = season((runs, w) =>
      w === 12 ? null : runs.slice(0, RECENT_RUN_SCAN_LIMIT)
    );
    expect(weeks[10].state.runPlan?.qualityFrom).toBe(day(1));
    // Week 12 holds a session, as it does with the runs read.
    expect(weeks[11].runDays.some(isSession)).toBe(true);
    expect(weeks[11].state.runPlan?.qualityFrom).toBe(day(1));
  });

  it("holds its first weeks' runs to the build's minutes at the runner's pace", () => {
    // Three 30-minute runs at 8:00 /km in the week after the starter, and
    // no confirmed pace: the plan's runs are sized at 8:00 /km.
    const pace = 8 * 60;
    const ran: DatedRun[] = [
      ...starterRuns,
      ...[0, 2, 4].map((d) => ({
        date: day(0, d),
        duration: 30 * 60,
        distance: ((30 * 60) / pace) * 1000,
      })),
    ];
    const read = day(1);
    const until = profileNewRunnerUntil(graduate);
    const most = newRunnerBuildMinutes(read, until)!;
    const common = {
      recentLayoff: "none" as const,
      weekSchedule: generateSchedule(0, 3),
      weeklyRunDays: 3,
      currentDate: read,
      weekStart: read,
      newRunnerUntil: until,
      cameThroughStarter: true,
      recentRuns: ran,
      recentRunsAsOf: read,
    };
    const minutesAtPace = (run: ScheduledRunDay) =>
      plannedRunMinutes(
        RUN_TEMPLATES.find((t) => t.id === run.templateId)!,
        pace
      );
    const [rolling] = generateRollingPlan({
      ...common,
      goal: "build_10k",
      planWeek: 0,
    });
    const race = generateRacePlanV2({
      ...common,
      raceGoal: { distance: "10k", targetDate: day(16, -1) },
    });
    for (const week of [rolling, race.weeks[0]]) {
      expect(week.length).toBe(3);
      // The long run's day too: "Long run 6 km" is 48 minutes at 8:00 /km,
      // and no long run is shorter, so it is the longest easy run that fits.
      for (const run of week)
        expect(minutesAtPace(run), run.templateId).toBeLessThanOrEqual(most);
    }
  });
});
