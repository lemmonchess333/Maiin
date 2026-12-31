/**
 * A week laid again mid-week or at a weekend, by the weekly layout
 * (`layoutRunWeek`), a Run plan save (`buildPlan`) or "Rebuild my plan"
 * (`rebuiltFromToday`), on the plan the app's own rollover made and with the
 * runs saved as the app saves them: the planned run's row stays "planned"
 * and the saved run fills it.
 *
 * What went wrong before, each on a real week below: Saturday's long run,
 * once run, was asked for again on Sunday when the running days changed; a
 * race given a sooner day landed on a run already swapped, skipped or moved,
 * and left the plan with no race in it; a race marked as not started and
 * then given a new date had Home say the week's runs had not loaded until
 * Monday; a plan made at a weekend lost its first week when one run of it
 * was changed and the plan saved again; and a long run still to do left the
 * week when the new running days put it on a day gone or already run.
 */
import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import { claimMapFor, doneRunIds } from "@/lib/runClaims";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { isDemandingScheduledRun, isLongScheduledRun } from "@/lib/runSpacing";
import { isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { assertProperty } from "@/test/property";
import {
  addDays,
  halfRunner,
  marathonRunner,
  minutesOf,
  mondayOf,
  noDateRunner,
  openOn,
  rebuildOn,
  runsRead,
  seasonDay,
  startSeason,
  tenKRunner,
  templateOf,
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";
import { CommandSender } from "@/test/sim/commands";
import { layoffFromRuns, type DatedRun } from "../layoffDetection";
import { layoutRunWeek } from "../layoutRunWeek";
import { cameThroughStarter, profileNewRunnerUntil } from "../newRunner";
import { buildPlan } from "../planBuilder";
import { raceWeekNeedsBuilding, rollingGoalOf } from "../programMaintenance";
import { betterPlan, pausedPlan } from "../runPauseChange";
import { rebuildChangesWeek } from "../rebuildPreview";
import { regenerateRollingPlan, rollingRunnerOf } from "../rollingWeek";
import { regenerateRacePlan } from "../weekRollover";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "../programTypes";

/* ── the week as the app holds it ──────────────────────────────────── */

const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
/** A layout by its running days: "TuThSa". */
const running = (days: string): ScheduleDay[] =>
  DAYS.map((name, day) => ({
    day,
    type: days.includes(name) ? ("run" as const) : ("rest" as const),
  }));
const runningDays = (schedule: ScheduleDay[]) =>
  schedule.filter((d) => d.type === "run" || d.type === "both").length;

/** The weekly layout saved with other running days. */
function layoutTo(at: SeasonAt, days: string, today: string): SeasonAt {
  const weekSchedule = running(days);
  const runs = runsRead(at);
  const week = layoutRunWeek({
    base: at.state,
    profile: at.profile,
    weekSchedule,
    weeklyRunDays: runningDays(weekSchedule),
    today,
    weekStart: mondayOf(today),
    recentLayoff: layoffFromRuns(runs, today),
    recentRuns: runs,
  });
  return {
    ...at,
    state: { ...at.state, ...week },
    profile: {
      ...at.profile,
      weekSchedule,
      weeklyRunDaysTarget: runningDays(weekSchedule),
    } as UserProfile,
  };
}

/** The Run plan page saved: other running days, another race day, or a new
 *  goal. */
function saveTo(
  at: SeasonAt,
  today: string,
  change: {
    days?: string;
    raceDay?: string;
    distance?: RaceDistance;
    rollingGoal?: "build_10k";
  } = {}
): SeasonAt {
  const { profile } = at;
  const weekSchedule = change.days
    ? running(change.days)
    : profile.weekSchedule!;
  const runs = runsRead(at);
  const plan = buildPlan({
    primaryGoal: profile.primaryGoal ?? "general",
    nutritionPhase: getNutritionPhase(profile),
    experience: profile.experience ?? "beginner",
    previousExperience: profile.experience ?? "beginner",
    bodyweightKg: profile.weightKg,
    sex: profile.sex,
    liftDays: 0,
    preferredSplit: "full_body",
    runMode: profile.runMode as "race_prep" | "freeform",
    rollingGoal:
      change.rollingGoal ?? rollingGoalOf(at.state, profile) ?? undefined,
    weeklyRunDays: runningDays(weekSchedule),
    recentLayoff: layoffFromRuns(runs, today),
    recentRuns: runs,
    newRunnerUntil: profileNewRunnerUntil(profile),
    cameThroughStarter: cameThroughStarter(profile),
    weekSchedule,
    previousWeekSchedule: profile.weekSchedule,
    runFitness: profile.runFitness ?? undefined,
    runningBaseline: profile.runningBaseline ?? undefined,
    ...(profile.raceGoal && {
      raceGoal: {
        ...profile.raceGoal,
        distance: change.distance ?? profile.raceGoal.distance,
        targetDate: change.raceDay ?? profile.raceGoal.targetDate,
      },
    }),
    equipment: "full_gym",
    injuries: [],
    currentDate: today,
    existingState: at.state,
    preserveHistory: true,
  });
  return {
    ...at,
    state: plan.programState,
    profile: { ...profile, ...plan.profileUpdates } as UserProfile,
  };
}

let saved = 0;
/** The planned run of `planned` run on `day` and saved, as the app saves it. */
function save(
  at: SeasonAt,
  day: string,
  planned: ScheduledRunDay | undefined = at.state.runDays?.find(
    (run) => run.date === day && getScheduledRunStatus(run) === "planned"
  )
): SeasonAt {
  if (!planned) return at;
  const templateId = planned.userOverride ?? planned.templateId;
  const template = templateOf(templateId);
  const minutes = minutesOf(templateId, at.easyPace);
  const run: DatedRun = {
    id: `saved-${++saved}`,
    date: day,
    distance:
      (template.config.targetDistanceKm ?? (minutes * 60) / at.easyPace) * 1000,
    duration: minutes * 60,
    templateId,
    activityType: template.type,
    ...(planned.date !== day && { scheduledRunId: planned.id }),
  } as DatedRun;
  return { ...at, runs: [...at.runs, run] };
}

/** `who` on the running days `days`, followed to the morning of `today`. */
function followedTo(who: ReturnRunner, days: string, today: string): SeasonAt {
  let at = layoutTo(startSeason(who), days, seasonDay(1));
  for (let day = seasonDay(1); day < today; day = addDays(day, 1))
    at = save(openOn(at, day), day);
  return openOn(at, today);
}

/** The week in words: "Sat long_22k_mp", each run done marked. */
function week(at: SeasonAt, today: string): string[] {
  const done = doneRunIds(
    at.state.runDays ?? [],
    runsRead(at),
    at.state.manualCompletions,
    today
  );
  return (at.state.runDays ?? []).map(
    (run) =>
      `${DAYS[run.dayIndex]} ${run.userOverride ?? run.templateId}${
        done.has(run.id!) ? " done" : ""
      }`
  );
}
const toDo = (at: SeasonAt, today: string) =>
  week(at, today).filter((run) => !run.endsWith(" done"));

const sender = new CommandSender("weekLaidAgain");
function tap(
  at: SeasonAt,
  command: { kind: string } & Record<string, unknown>
): SeasonAt {
  const sent = sender.send(
    at.state,
    { ...at.profile, timezone: "UTC" } as UserProfile,
    command
  );
  if (!sent.applied) throw new Error(JSON.stringify(sent));
  return { ...at, state: sent.state };
}
const isFaster = (run: ScheduledRunDay) =>
  isDemandingScheduledRun(run) &&
  !isLongScheduledRun(run) &&
  !isScheduledRaceRunDay(run);
const runOn = (at: SeasonAt, day: string) =>
  at.state.runDays!.find((run) => run.date === day)!;

/** Whether every long run has a day between it and the week's other hard
 *  runs. */
const runsApart = (runs: readonly ScheduledRunDay[]) => {
  const hard = runs.filter((run) => isLongScheduledRun(run) || isFaster(run));
  return hard
    .filter(isLongScheduledRun)
    .every((long) =>
      hard.every(
        (run) =>
          run === long ||
          (run.date! !== addDays(long.date!, 1) &&
            run.date! !== addDays(long.date!, -1))
      )
    );
};

const LAYING = [
  { what: "the weekly layout", lay: layoutTo },
  {
    what: "a Run plan save",
    lay: (at: SeasonAt, days: string, today: string) =>
      saveTo(at, today, { days }),
  },
];

/* ── a session already done ────────────────────────────────────────── */

describe.each(LAYING)(
  "$what does not ask again for a session done this week",
  ({ lay }) => {
    const SAT = seasonDay(6, 5);
    const SUN = seasonDay(6, 6);

    it.each([
      { who: "a marathon plan", runner: marathonRunner(16, 3) },
      { who: "a plan with no race date", runner: noDateRunner("keep_fit", 3) },
    ])(
      "$who: Saturday's long run stays done, and Sunday asks for nothing",
      ({ runner }) => {
        const morning = followedTo(runner, "TuThSa", SAT);
        expect(isLongScheduledRun(runOn(morning, SAT))).toBe(true);
        const evening = save(morning, SAT);
        const before = week(evening, SAT);
        expect(before).toHaveLength(3);
        expect(toDo(evening, SAT)).toEqual([]);
        // The same evening, and the next day.
        expect(week(lay(evening, "TuThSu", SAT), SAT)).toEqual(before);
        const sunday = openOn(evening, SUN);
        expect(week(lay(sunday, "TuThSu", SUN), SUN)).toEqual(before);
        expect(week(lay(sunday, "WeFrSu", SUN), SUN)).toEqual(before);
        // Next Monday's week is a whole one on the new days.
        const next = seasonDay(7);
        const monday = openOn(lay(sunday, "TuThSu", SUN), next);
        expect(week(monday, next)).toEqual(
          week(openOn(layoutTo(evening, "TuThSu", SAT), next), next)
        );
        expect(toDo(monday, next)).toHaveLength(3);
      }
    );

    it("Monday's long run is not asked for on Sunday by someone who has run all three", () => {
      const evening = save(followedTo(halfRunner(12, 3), "MoWeFr", SAT), SAT);
      const before = week(evening, SAT);
      expect(before.every((run) => run.endsWith(" done"))).toBe(true);
      expect(week(lay(evening, "TuThSu", SAT), SAT)).toEqual(before);
    });

    it("a faster session done is not asked for again: its day is easy where the week still has a run to give", () => {
      // Tuesday's faster session done, Thursday and Saturday still to do.
      const wednesday = seasonDay(6, 2);
      const at = followedTo(marathonRunner(16, 3), "TuThSa", wednesday);
      const tuesday = runOn(at, seasonDay(6, 1));
      expect(isFaster(tuesday)).toBe(true);
      expect(toDo(at, wednesday)).toHaveLength(2);
      for (const days of ["TuFrSa", "WeFrSu", "TuThSu"]) {
        const laid = lay(at, days, wednesday);
        const open = laid.state.runDays!.filter(
          (run) => run.date! >= wednesday
        );
        expect(open.filter(isFaster), days).toEqual([]);
        expect(open.filter(isLongScheduledRun), days).toHaveLength(1);
        expect(open, days).toHaveLength(2);
      }
    });

    it("a run marked done by hand counts as done", () => {
      const at = followedTo(marathonRunner(16, 3), "TuThSa", SAT);
      const marked: SeasonAt = {
        ...at,
        state: {
          ...at.state,
          manualCompletions: {
            ...at.state.manualCompletions,
            [runOn(at, SAT).id!]: { completedAt: 1 },
          },
        } as unknown as ProgramState,
      };
      expect(week(lay(marked, "TuThSu", SAT), SAT)).toEqual(week(marked, SAT));
    });

    it("a long run done a day early, for its planned day, counts as done", () => {
      const friday = seasonDay(6, 4);
      const at = followedTo(marathonRunner(16, 3), "TuThSa", friday);
      const early = save(at, friday, runOn(at, SAT));
      const laid = lay(early, "TuThSu", friday);
      expect(toDo(laid, friday)).toEqual([]);
      expect(week(laid, friday)).toEqual(week(early, friday));
    });

    it("a session still to do is laid on the new days as before", () => {
      const at = followedTo(marathonRunner(16, 3), "TuThSa", SAT);
      expect(toDo(lay(at, "TuThSu", SAT), SAT)).toEqual([
        week(at, SAT)[2].replace("Sa ", "Su "),
      ]);
    });
  }
);

/* ── the two builders over the week they hold ──────────────────────── */

describe("a week built again over its own days counts a saved run as done", () => {
  // What the app does as it opens on a race week that no longer matches its
  // race: the builder is given the saved runs once, and the days to keep.
  const SAT = seasonDay(6, 5);
  const built = (at: SeasonAt, today: string) => ({
    record: at.state,
    recentLayoff: layoffFromRuns(runsRead(at), today),
    recentRuns: runsRead(at),
    weekSchedule: at.profile.weekSchedule!,
    weeklyRunDays: runningDays(at.profile.weekSchedule!),
    currentDate: today,
    weekStart: mondayOf(today),
    plannedFrom: today,
    prior: {
      runDays: at.state.runDays!,
      manualCompletions: at.state.manualCompletions,
    },
  });
  it.each([
    {
      who: "a race plan",
      runner: marathonRunner(16, 3),
      build: (at: SeasonAt, today: string) =>
        regenerateRacePlan({
          ...built(at, today),
          profile: at.profile,
          raceGoal: at.profile.raceGoal!,
          week: "stays",
        }),
    },
    {
      who: "a plan with no race date",
      runner: noDateRunner("keep_fit", 3),
      build: (at: SeasonAt, today: string) =>
        regenerateRollingPlan({
          ...built(at, today),
          runner: rollingRunnerOf(at.profile),
          goal: "keep_fit",
          planWeek: at.state.runPlan!.currentWeek!,
        }),
    },
  ])(
    "$who: Saturday's long run, run and saved, is not asked for on Sunday",
    ({ runner, build }) => {
      const evening = save(followedTo(runner, "TuThSa", SAT), SAT);
      const before = week(evening, SAT);
      expect(before[2]).toMatch(/^Sa long_.* done$/);
      // The running days changed on another device, Saturday for Sunday.
      const changed: SeasonAt = {
        ...evening,
        profile: { ...evening.profile, weekSchedule: running("TuThSu") },
      };
      const { runDays } = build(changed, SAT);
      expect(
        week({ ...changed, state: { ...changed.state, runDays } }, SAT)
      ).toEqual(before);
    }
  );
});

/* ── a session still to do ─────────────────────────────────────────── */

describe.each(LAYING)(
  "$what keeps a long run and a faster session still to do",
  ({ lay }) => {
    const TUE = seasonDay(6, 1);
    const WED = seasonDay(6, 2);
    const hardIn = (at: SeasonAt, today: string) =>
      at.state
        .runDays!.filter((run) => run.date! >= today)
        .filter((run) => isLongScheduledRun(run) || isFaster(run))
        .map((run) => DAYS[run.dayIndex]);

    it("today's run done, the new days put the long run on today: it goes to the day left", () => {
      // Mon and Tue run, Sat's 20 km to do, then Tue, Wed and Fri: it was
      // laid on Tuesday, and left Friday a rest day and the week with none.
      const at = save(followedTo(marathonRunner(16, 3), "MoTuSa", TUE), TUE);
      const before = week(at, TUE);
      expect(before[2]).toMatch(/^Sa long_/);
      const laid = lay(at, "TuWeFr", TUE);
      expect(week(laid, TUE)).toEqual([
        ...before.slice(0, 2),
        before[2].replace("Sa ", "Fr "),
      ]);
      // It is a run of its own day, so a tap on it opens it.
      const friday = runOn(laid, seasonDay(6, 4));
      expect(friday).toMatchObject({ dayIndex: 5, status: "planned" });
      expect(friday.id).not.toBe(runOn(at, seasonDay(6, 5)).id);
      expect(new Set(laid.state.runDays!.map((run) => run.id)).size).toBe(3);
    });

    it("the new days put it on a day already gone", () => {
      // Wednesday to Monday, Wednesday and Sunday's long run laid on Monday.
      const at = followedTo(marathonRunner(16, 3), "WeFrSu", WED);
      expect(toDo(at, WED)).toHaveLength(3);
      for (const days of ["MoWeSa", "MoTuFr", "MoWeFr", "MoTuSa"]) {
        const laid = lay(at, days, WED).state.runDays!;
        expect(laid.filter(isLongScheduledRun), days).toHaveLength(1);
        expect(runsApart(laid), days).toBe(true);
      }
    });

    it("with room for one of the two, the long run is the one kept", () => {
      const at = followedTo(marathonRunner(16, 3), "FrSaSu", WED);
      expect(hardIn(at, WED)).toHaveLength(2);
      const laid = lay(at, "MoWeTh", WED);
      const open = laid.state.runDays!.filter((run) => run.date! >= WED);
      expect(open.filter(isLongScheduledRun)).toHaveLength(1);
      expect(open.filter(isFaster)).toEqual([]);
      expect(open).toHaveLength(2);
    });

    it("never the day after a hard run done: the week goes without it", () => {
      const at = save(followedTo(marathonRunner(16, 3), "TuThSa", TUE), TUE);
      expect(isFaster(runOn(at, TUE))).toBe(true);
      // Wednesday is the one day left.
      const laid = lay(at, "MoTuWe", TUE);
      expect(toDo(laid, TUE)).toEqual([expect.stringMatching(/^We easy_/)]);
    });

    it("asks a runner who has done all three for nothing more", () => {
      const friday = seasonDay(6, 4);
      const at = save(
        followedTo(marathonRunner(16, 3), "MoWeFr", friday),
        friday
      );
      expect(toDo(at, friday)).toEqual([]);
      for (const days of ["MoSaSu", "SuTuSa", "MoWeSa"])
        expect(week(lay(at, days, friday), friday), days).toEqual(
          week(at, friday)
        );
    });
  }
);

/* ── back from a break ─────────────────────────────────────────────── */

describe("a long run still to do is not the first run back from a break", () => {
  const RUNNERS = [
    { who: "a half plan", runner: (days: number) => halfRunner(12, days) },
    {
      who: "a plan with no race date",
      runner: (days: number) => noDateRunner("keep_fit", days),
    },
  ];
  /** `lastRun` the day of their last run, the app opened every day since. */
  const backOn = (
    who: ReturnRunner,
    days: string,
    lastRun: string,
    today: string
  ) => {
    let at = save(followedTo(who, days, lastRun), lastRun);
    for (let day = addDays(lastRun, 1); day <= today; day = addDays(day, 1))
      at = openOn(at, day);
    return at;
  };
  const firstRunBack = (at: SeasonAt, today: string) =>
    at.state.runDays!.find((run) => run.date! >= today)!;

  it.each(RUNNERS)(
    "$who, opened the day after the long run was missed: it waits for the next run",
    ({ runner }) => {
      // Twelve days off, over a Monday long run. Tuesday was given it.
      const tuesday = seasonDay(5, 1);
      const at = backOn(runner(4), "MoTuWeTh", seasonDay(3, 3), tuesday);
      expect(firstRunBack(at, tuesday).date).toBe(tuesday);
      expect(isLongScheduledRun(firstRunBack(at, tuesday))).toBe(false);
      expect(
        at.state.runDays!.filter(isLongScheduledRun).map((run) => run.date)
      ).toEqual([seasonDay(5, 2)]);
    }
  );

  it.each(
    RUNNERS.flatMap((runner) =>
      LAYING.map((laying) => ({ ...runner, ...laying }))
    )
  )("$who, the days changed by $what", ({ runner, lay }) => {
    // The new days put the long run on the Monday gone, or on today.
    const tuesday = seasonDay(5, 1);
    const at = backOn(runner(3), "TuThSa", seasonDay(3, 3), tuesday);
    for (const days of ["MoTuWe", "MoTuFr", "TuWeTh"]) {
      const laid = lay(at, days, tuesday);
      expect(firstRunBack(laid, tuesday).date, days).toBe(tuesday);
      expect(isLongScheduledRun(firstRunBack(laid, tuesday)), days).toBe(false);
      expect(laid.state.runDays!.filter(isLongScheduledRun), days).toHaveLength(
        1
      );
    }
    // With today the one day left, the week goes without it.
    const thursday = seasonDay(5, 3);
    const late = backOn(runner(3), "TuThSa", seasonDay(3, 5), thursday);
    expect(late.state.runDays!.filter(isLongScheduledRun)).toHaveLength(1);
    expect(toDo(lay(late, "MoTuTh", thursday), thursday).slice(-1)).toEqual([
      expect.stringMatching(/^Th easy_/),
    ]);
  });

  it("the Run plan page shows the week the save plans", () => {
    const thursday = seasonDay(5, 3);
    const at = backOn(halfRunner(12, 3), "TuThSa", seasonDay(3, 5), thursday);
    const saved = saveTo(at, thursday, { days: "MoTuTh" });
    const shown = getRaceGoalPlannerState({
      distance: at.profile.raceGoal!.distance,
      targetDate: at.profile.raceGoal!.targetDate,
      currentDate: thursday,
      liftDays: 0,
      weeklyRunDays: 3,
      weekSchedule: running("MoTuTh"),
      existingState: at.state,
      recentRuns: runsRead(at),
      recentLayoff: layoffFromRuns(runsRead(at), thursday),
      runningBaseline: at.profile.runningBaseline,
    });
    expect(shown.firstWeekMinutes).toBe(
      saved.state.runDays!.reduce(
        (sum, run) => sum + templateOf(run.templateId).estimatedDuration,
        0
      )
    );
  });
});

describe("a pause, or Rebuild my plan, after the running days changed", () => {
  const WED = seasonDay(6, 2);
  const THU = seasonDay(6, 3);
  const reading = (at: SeasonAt, today: string) => ({
    today,
    recentLayoff: layoffFromRuns(runsRead(at), today),
    recentRuns: runsRead(at),
  });
  const RUNNERS = [
    { who: "a marathon plan", runner: marathonRunner(16, 3) },
    { who: "a plan with no race date", runner: noDateRunner("keep_fit", 3) },
  ];
  /** Monday's long run and Wednesday's easy one done, then the days changed
   *  to Tuesday, Thursday and Sunday. */
  const changed = (runner: ReturnRunner) => {
    const at = save(followedTo(runner, "MoWeFr", WED), WED);
    expect(isLongScheduledRun(runOn(at, seasonDay(6)))).toBe(true);
    return layoutTo(at, "TuThSu", WED);
  };
  const longRuns = (at: SeasonAt) =>
    at.state.runDays!.filter(isLongScheduledRun).map((run) => run.date);

  it.each(RUNNERS)(
    "$who: better again, the week asks for no second long run",
    ({ runner }) => {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${WED}T20:00`) });
      try {
        const at = changed(runner);
        for (const kind of ["cold", "sore", "ill"] as const) {
          vi.setSystemTime(new Date(`${WED}T20:00`));
          const paused = pausedPlan(
            at.state,
            at.profile,
            kind,
            reading(at, WED)
          )!;
          vi.setSystemTime(new Date(`${THU}T08:00`));
          const better = betterPlan(paused, at.profile, reading(at, THU))!;
          expect(longRuns({ ...at, state: better }), kind).toEqual([
            seasonDay(6),
          ]);
        }
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it.each(RUNNERS)(
    "$who: rebuilt, the week is as it was, and Rebuild has nothing to change",
    ({ runner }) => {
      const at = changed(runner);
      const rebuilt = rebuildOn(at, WED);
      expect(longRuns(rebuilt)).toEqual([seasonDay(6)]);
      expect(rebuilt.state.runDays).toEqual(at.state.runDays);
      expect(
        rebuildChangesWeek({
          ...reading(at, WED),
          profile: at.profile,
          programState: at.state,
        })
      ).toBe(false);
    }
  );
});

describe("a new plan does not ask again for a session done this week", () => {
  it.each([
    {
      what: "a goal with no race date, set on the Sunday",
      runner: noDateRunner("keep_fit", 3),
      from: "TuThSa",
      today: seasonDay(6, 6),
      to: "TuThSu",
      change: { rollingGoal: "build_10k" as const },
    },
    {
      what: "a race of another distance, set on the Wednesday",
      runner: halfRunner(16, 3),
      from: "MoWeFr",
      today: seasonDay(6, 2),
      to: "WeFrSu",
      change: { distance: "10k" as const },
    },
  ])("$what", ({ runner, from, today, to, change }) => {
    const before = followedTo(runner, from, today);
    const longRun = before.state.runDays!.find(isLongScheduledRun)!;
    expect(longRun.date! < today).toBe(true);
    const at = saveTo(before, today, { days: to, ...change });
    const thisWeek = at.state.runDays!.filter(
      (run) => run.date! < seasonDay(7)
    );
    expect(thisWeek.filter(isLongScheduledRun)).toEqual([]);
    // Next week holds a long run again.
    const next = openOn(at, seasonDay(7));
    expect(next.state.runDays!.filter(isLongScheduledRun)).toHaveLength(1);
  });
});

/* ── the race's own day ────────────────────────────────────────────── */

describe("a race moved onto a day already changed", () => {
  const RACE_SUNDAY = seasonDay(10, 6);
  const SATURDAY = seasonDay(10, 5);
  const TUESDAY = seasonDay(10, 1);
  const raceWeek = () => followedTo(halfRunner(10, 4), "TuThSaSu", TUESDAY);

  it.each([
    {
      how: "swapped",
      change: (at: SeasonAt) =>
        tap(at, {
          kind: "overrideRunDay",
          runDayId: runOn(at, SATURDAY).id,
          templateId: "easy_20",
        }),
    },
    {
      how: "skipped",
      change: (at: SeasonAt) =>
        tap(at, {
          kind: "transitionRunDay",
          runDayId: runOn(at, SATURDAY).id,
          to: "skipped",
        }),
    },
    {
      how: "moved to Friday",
      change: (at: SeasonAt) =>
        tap(at, {
          kind: "moveRunDay",
          runDayId: runOn(at, SATURDAY).id,
          targetDayIndex: 5,
        }),
    },
  ])("Saturday's run $how: the race is on Saturday", ({ change }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TUESDAY}T12:00`) });
    try {
      const at = change(raceWeek());
      expect(runOn(at, RACE_SUNDAY).type).toBe("race");
      const moved = saveTo(at, TUESDAY, { raceDay: SATURDAY });
      for (const now of [moved, rebuildOn(moved, TUESDAY)]) {
        const runs = now.state.runDays!;
        expect(runs.filter((run) => run.date === SATURDAY)).toHaveLength(1);
        expect(runOn(now, SATURDAY).type).toBe("race");
        expect(runs.filter((run) => run.date! > SATURDAY)).toEqual([]);
        // Home reads the week as this race's, so it settles.
        expect(raceWeekNeedsBuilding(now.state, now.profile, TUESDAY)).toBe(
          false
        );
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("marked as not started, then given a date two weeks on: the old race goes, and Home settles", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TUESDAY}T12:00`) });
    try {
      const at = raceWeek();
      const notStarted = tap(at, {
        kind: "transitionRunDay",
        runDayId: runOn(at, RACE_SUNDAY).id,
        to: "skipped",
      });
      let moved = saveTo(notStarted, TUESDAY, { raceDay: seasonDay(12, 6) });
      expect(moved.state.runDays!.some(isScheduledRaceRunDay)).toBe(false);
      expect(moved.state.runDays!.length).toBeGreaterThan(2);
      for (let day = TUESDAY; day <= seasonDay(10, 6); day = addDays(day, 1)) {
        moved = openOn(moved, day);
        expect(raceWeekNeedsBuilding(moved.state, moved.profile, day)).toBe(
          false
        );
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

/* ── a plan made at the weekend ────────────────────────────────────── */

describe("a plan made at the weekend, with no running days left in it", () => {
  /** Made on the Saturday of the season's first week: its first week is the
   *  one after. */
  const SATURDAY = seasonDay(1, 5);
  const SUNDAY = seasonDay(1, 6);
  const made = (runner: ReturnRunner) => {
    const start = startSeason(runner);
    const { runDays: _none, runPlan: _plan, ...state } = start.state;
    // A plan with no race date keeps its goal on the plan it is made from.
    const at = saveTo(
      start.profile.raceGoal
        ? { ...start, state: state as ProgramState }
        : { ...start, state: { ...start.state, runDays: [] } },
      SATURDAY,
      { days: "MoWeFr" }
    );
    expect(at.state.runDays!.map((run) => run.date)).toEqual([
      seasonDay(2),
      seasonDay(2, 2),
      seasonDay(2, 4),
    ]);
    return at;
  };
  const RUNNERS = [
    { who: "a race plan", runner: tenKRunner(12, 3) },
    { who: "a plan with no race date", runner: noDateRunner("build_10k", 3) },
  ];

  it.each(RUNNERS)(
    "$who: one run changed and the plan saved again, the rest of the week stands",
    ({ runner }) => {
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date(`${SATURDAY}T12:00`),
      });
      try {
        const at = made(runner);
        const first = runOn(at, seasonDay(2));
        const changes = [
          tap(at, {
            kind: "overrideRunDay",
            runDayId: first.id,
            templateId: "easy_20",
          }),
          tap(at, {
            kind: "transitionRunDay",
            runDayId: first.id,
            to: "skipped",
          }),
          tap(at, {
            kind: "moveRunDay",
            runDayId: first.id,
            targetDayIndex: 2,
          }),
        ];
        for (const changed of changes)
          for (const again of [
            saveTo(changed, SATURDAY),
            saveTo(openOn(changed, SUNDAY), SUNDAY),
            rebuildOn(changed, SUNDAY),
          ]) {
            expect(again.state.runDays).toEqual(changed.state.runDays);
            // The count is still at the plan's first week, and moves on with
            // the weeks: the taper must not come a week early.
            expect(again.state.runPlan?.currentWeek).toBe(
              at.state.runPlan?.currentWeek
            );
            const third = seasonDay(3);
            const monday = (from: SeasonAt) =>
              openOn(openOn(from, seasonDay(2)), third).state.runPlan
                ?.currentWeek;
            expect(monday(again)).toBe(monday(at));
          }
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it.each(RUNNERS)(
    "$who: the weekly layout changed the same weekend keeps the first week, on its new days",
    ({ runner }) => {
      const at = made(runner);
      for (const today of [SATURDAY, SUNDAY]) {
        const laid = layoutTo(openOn(at, today), "TuThFr", today);
        expect(laid.state.runDays!.map((run) => run.date)).toEqual([
          seasonDay(2, 1),
          seasonDay(2, 3),
          seasonDay(2, 4),
        ]);
        expect(laid.state.runPlan?.currentWeek).toBe(
          at.state.runPlan?.currentWeek
        );
        // And the Monday's rollover leaves it as it is.
        expect(openOn(laid, seasonDay(2)).state.runDays).toEqual(
          laid.state.runDays
        );
      }
    }
  );

  /* Made on a Thursday the week is a lead-in, and the plan's first week is
     the one after. The count is what the taper and race week are read from,
     so a week out is a week early or late for good. */
  it("a lead-in week emptied by the weekly layout: the race is still as many weeks off", () => {
    const start = startSeason(tenKRunner(9, 2));
    const { runDays: _none, runPlan: _plan, ...state } = start.state;
    const thursday = seasonDay(1, 3);
    const friday = seasonDay(1, 4);
    const at = saveTo({ ...start, state: state as ProgramState }, thursday, {
      days: "TuSa",
    });
    expect(at.state.runPlan?.leadInWeek).toBe(seasonDay(1));
    const laid = layoutTo(openOn(at, friday), "MoTh", friday);
    expect(laid.state.runDays!.map((run) => run.date)).toEqual([
      seasonDay(2),
      seasonDay(2, 3),
    ]);
    let now = laid;
    for (let of = 2; of <= 9; of++) {
      now = openOn(now, seasonDay(of));
      const { currentWeek, totalWeeks } = now.state.runPlan!;
      expect(totalWeeks! - 1 - currentWeek!, `week ${of}`).toBe(9 - of);
    }
  });
});

/* ── every week ────────────────────────────────────────────────────── */

describe("a week laid again, whoever and whenever", () => {
  const WHO = [
    tenKRunner(9, 3),
    halfRunner(9, 3),
    marathonRunner(12, 3),
    noDateRunner("keep_fit", 3),
  ];
  const SETS = ["TuThSa", "MoWeFr", "WeFrSu", "TuThSu", "MoWeTh", "FrSaSu"];
  const seasons = new Map<string, SeasonAt>();
  /** The season to the morning of `day`, each walked once: most of what a
   *  property here takes, so each has a longer limit. */
  const morning = (who: number, set: string, day: string): SeasonAt => {
    const key = `${who} ${set} ${day}`;
    const known = seasons.get(key);
    if (known) return known;
    const before = addDays(day, -1);
    const at =
      day === seasonDay(1)
        ? layoutTo(startSeason(WHO[who]), set, day)
        : openOn(save(morning(who, set, before), before), day);
    seasons.set(key, at);
    return at;
  };

  it("a race given another day is on it, whatever was changed by hand before", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      assertProperty(
        fc.property(
          fc.integer({ min: 0, max: 2 }),
          fc.constantFrom(...SETS.slice(0, 3)),
          fc.integer({ min: 0, max: 13 }),
          fc.array(
            fc.record({
              run: fc.nat(6),
              how: fc.constantFrom("skip", "swap", "move" as const),
              to: fc.integer({ min: 0, max: 6 }),
            }),
            { maxLength: 3 }
          ),
          fc.integer({ min: -9, max: 20 }),
          (who, set, before, changes, by) => {
            const race = WHO[who].answers.raceTargetDate!;
            const today = addDays(race, -before);
            const raceDay = addDays(race, by);
            fc.pre(raceDay >= today);
            vi.setSystemTime(new Date(`${today}T12:00:00`));
            let at = morning(who, set, today);
            for (const { run, how, to } of changes) {
              const ahead = at.state.runDays!.filter((r) => r.date! >= today);
              const id = ahead[run % Math.max(1, ahead.length)]?.id;
              if (!id) continue;
              const sent = sender.send(
                at.state,
                { ...at.profile, timezone: "UTC" } as UserProfile,
                how === "skip"
                  ? { kind: "transitionRunDay", runDayId: id, to: "skipped" }
                  : how === "swap"
                    ? {
                        kind: "overrideRunDay",
                        runDayId: id,
                        templateId: "easy_20",
                      }
                    : { kind: "moveRunDay", runDayId: id, targetDayIndex: to }
              );
              // The server's refusal, of a move onto another run say, leaves
              // the week as it was.
              if (sent.applied) at = { ...at, state: sent.state };
            }
            const moved = saveTo(at, today, { raceDay });
            for (const now of [moved, rebuildOn(moved, today)]) {
              const runs = now.state.runDays!;
              const [first] = runs;
              expect(raceWeekNeedsBuilding(now.state, now.profile, today)).toBe(
                false
              );
              const races = runs.filter(isScheduledRaceRunDay);
              if (first?.weekKey !== mondayOf(raceDay)) {
                expect(races).toEqual([]);
                continue;
              }
              expect(races.map((run) => run.date)).toEqual([raceDay]);
              expect(runs.filter((run) => run.date === raceDay)).toHaveLength(
                1
              );
              expect(
                runs.filter(
                  (run) =>
                    run.date! > raceDay &&
                    getScheduledRunStatus(run) === "planned"
                )
              ).toEqual([]);
            }
          }
        )
      );
    } finally {
      vi.useRealTimers();
    }
  }, 60_000);

  it("keeps what is done and the race, and asks for one long run and no session twice", () => {
    assertProperty(
      fc.property(
        fc.integer({ min: 0, max: WHO.length - 1 }),
        fc.constantFrom(...SETS),
        fc.constantFrom(...SETS),
        fc.integer({ min: 2, max: 9 }),
        fc.integer({ min: 0, max: 6 }),
        fc.boolean(),
        fc.constantFrom(...LAYING),
        (who, from, to, inWeek, dayOfWeek, ranToday, { lay }) => {
          const today = seasonDay(inWeek, dayOfWeek);
          const race = WHO[who].answers.raceTargetDate;
          fc.pre(!race || today < race);
          const opened = morning(who, from, today);
          const at = ranToday ? save(opened, today) : opened;
          const laid = lay(at, to, today);
          const now = laid.state.runDays!;
          const isDone = (() => {
            const map = claimMapFor(
              at.state.runDays!,
              runsRead(at).map((run) => ({ ...run, id: run.id! })),
              at.state.manualCompletions ?? {},
              today
            );
            return (run: ScheduledRunDay) =>
              !!run.id && isRunDayComplete(run.id, map);
          })();
          const done = at.state.runDays!.filter(isDone);
          // Every run done is still in its week, on its day.
          for (const run of done) expect(now).toContainEqual(run);
          // One run a day, in order.
          const dates = now.map((run) => run.date!);
          expect(dates).toEqual([...new Set(dates)].sort());
          const open = now.filter(
            (run) => run.date! >= today && !done.some((d) => d.id === run.id)
          );
          // Never a second long run, nor a faster session already done.
          const longs = (runs: readonly ScheduledRunDay[]) =>
            runs.filter(
              (run) => isLongScheduledRun(run) && !isScheduledRaceRunDay(run)
            ).length;
          if (now[0]?.weekKey === mondayOf(today)) {
            expect(longs(done) + longs(open)).toBeLessThanOrEqual(
              Math.max(1, longs(at.state.runDays!))
            );
            for (const run of done)
              if (isFaster(run))
                expect(open.map((o) => o.templateId)).not.toContain(
                  run.templateId
                );
          }
          // The race of this week is in it, once.
          if (race && mondayOf(race) === mondayOf(today))
            expect(
              now.filter(isScheduledRaceRunDay).map((run) => run.date)
            ).toEqual([race]);
          expect(
            !!race && raceWeekNeedsBuilding(laid.state, laid.profile, today)
          ).toBe(false);
        }
      )
    );
  }, 60_000);

  it("keeps a long run still to do while a clear day of the new ones is left, and asks for no more runs than there are days", () => {
    assertProperty(
      fc.property(
        fc.integer({ min: 0, max: WHO.length - 1 }),
        fc.constantFrom(...SETS),
        fc.uniqueArray(fc.constantFrom(...DAYS), {
          minLength: 3,
          maxLength: 3,
        }),
        fc.integer({ min: 2, max: 9 }),
        fc.integer({ min: 0, max: 6 }),
        fc.boolean(),
        fc.constantFrom(...LAYING),
        (who, from, to, inWeek, dayOfWeek, ranToday, { lay }) => {
          const today = seasonDay(inWeek, dayOfWeek);
          const race = WHO[who].answers.raceTargetDate;
          fc.pre(!race || today < race);
          const opened = morning(who, from, today);
          const at = ranToday ? save(opened, today) : opened;
          const ids = doneRunIds(
            at.state.runDays!,
            runsRead(at),
            at.state.manualCompletions,
            today
          );
          const isDone = (run: ScheduledRunDay) => ids.has(run.id!);
          const was = at.state.runDays!.filter(
            (run) => !isScheduledRaceRunDay(run)
          );
          const now = lay(at, to.join(""), today).state.runDays!;
          fc.pre(now[0]?.weekKey === mondayOf(today));
          const open = now.filter(
            (run) =>
              run.date! >= today && !isDone(run) && !isScheduledRaceRunDay(run)
          );
          // Sunday's long run done on Monday was last week's.
          const has = was.filter((run) => isDone(run) && !run.carried);
          if (open.length > 0)
            expect(has.length + open.length).toBeLessThanOrEqual(to.length);

          const longToDo = was.some(
            (run) =>
              isLongScheduledRun(run) && !isDone(run) && run.date! >= today
          );
          if (!longToDo || has.some(isLongScheduledRun)) return;
          const hardDone = was.filter(
            (run) => isDone(run) && (isLongScheduledRun(run) || isFaster(run))
          );
          const clear = to
            .map((name) =>
              addDays(mondayOf(today), (DAYS.indexOf(name) + 6) % 7)
            )
            .filter(
              (day) =>
                day >= today &&
                !was.some((run) => isDone(run) && run.date === day) &&
                !hardDone.some(
                  (run) =>
                    run.date! >= addDays(day, -1) &&
                    run.date! <= addDays(day, 1)
                ) &&
                // Two easy days before a race.
                (!race || day < addDays(race, -2))
            );
          if (clear.length > 0)
            expect(open.filter(isLongScheduledRun)).toHaveLength(1);
        }
      )
    );
  }, 60_000);
});
