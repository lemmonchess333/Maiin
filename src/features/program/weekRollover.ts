/**
 * The weekly rollover: moving the programme into the week the calendar has
 * reached, as pure functions of the plan, the profile and this week's key.
 *
 * `useProgram` runs it from two effects, one for each side's calendar, and
 * keeps there only what an app has to wait for before writing: the server's
 * copy of the plan, the layoff read and a finish still being saved. What a
 * week moving on does is here, so a caller with no React (the simulator, a
 * script stepping through a season) runs the code the app runs rather than a
 * copy of it.
 *
 * Which calendar a plan follows is `weekRolloverAnchor`'s answer: a race
 * plan with run days, and a starter plan, follow the runs, which are pinned
 * to dates (ADR-0002); any other plan follows its lifts' week key. So of the two rollovers below, at most one moves a given plan. When
 * the run side ends the run plan (a race passed), the plan follows its lifts
 * from then on, and the lift side moves it the rest of the way.
 *
 * The same plan, profile and week key always give the same plan back: no
 * ids are drawn, and the only clock read is `advanceWeek`'s `updatedAt`.
 * `weekRollover.test.ts` pins both.
 */
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import { carryCompletionsAcrossRegen } from "@/lib/runCompletionCarry";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { withLiftsAroundCarried } from "./carriedLifts";
import { carriedWeek, notCarried, splitCarried } from "./carriedRun";
import { raceBehindPlan, recoveryRaceOf } from "./recoveryRace";
import { recoveryHoldsWeek, waitsOnRecovery } from "./rollingAfterRecovery";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import {
  comingBackOn,
  doneByHand,
  withCarriedLongRuns,
  readReturn,
  runsForReturn,
  runSessionDays,
  weeksOfReturn,
  type ComingBack,
  type PlannedRunsRecord,
  type DatedRun,
  type LayoffClass,
} from "./layoffDetection";
import {
  cameThroughStarter,
  planNewRunnerBuildFrom,
  planNewRunnerUntil,
  profileNewRunnerUntil,
} from "./newRunner";
import {
  isRunPlanFromNewerBuild,
  isStarterPlanRunning,
  goesOnWithoutRace,
  raceAwaitsItsEnding,
  rollingGoalOf,
  runWeekKeyOf,
  weekRolloverAnchor,
} from "./programMaintenance";
import { advanceWeek } from "./programEngine";
import { easeIsThisWeeks, withoutPassedReductions } from "./reductionWeek";
import { rebuiltForReturn, returnWeekOf } from "./returnWeek";
import {
  RUN_WEEKS_KEPT,
  type RaceDistance,
  type ManualCompletion,
  type ProgramState,
  type RaceBlockInputs,
  type RunPlan,
  type RunWeekSnapshot,
  type ScheduledRunDay,
} from "./programTypes";
import { peakPlannedLongRunKm } from "./raceLongRunCheck";
import {
  racePlanStartedOn,
  raceWeekFromToday,
  type KeptWeek,
  type RaceWeekStart,
} from "./racePlanContinuation";
import { clampPlanWeek, weekendHoldsBackToBacks } from "./runPlanTiming";
import {
  generateRacePlanV2,
  runTuningFromProfile,
  scheduleRecoveryWeekV2,
  scheduleStarterWeek,
  type RunTuning,
} from "./runScheduler";
import {
  clampStarterStage,
  leftOffAfterWeek,
  nextStarterStage,
} from "./starterPlan";
import { withMarkedRuns } from "./ranAllOfIt";
import {
  backFromPause,
  keepPause,
  ladderHeld,
  pauseAfterWeek,
  unpaused,
  withoutPause,
} from "./pausedRunWeek";
import { keepingOffRecord, runsAreOff } from "@/lib/runPause";
import { weekScheduleFor } from "@/lib/trainingResolver";
import {
  starterRunPlan,
  starterWeekFrom,
  type StarterCarry,
} from "./starterWeek";
import { longRunHeld } from "./crowdedRunWeeks";
import { raceBlockWeek, type RaceBlockWeek } from "./weekPrescription";
import {
  regenerateRollingPlan,
  rollingLayoutOf,
  rollingRunnerOf,
  rollingRunPlan,
} from "./rollingWeek";

/**
 * PR-0b-ii: assemble a v7 RunPlan record from a V2 race-plan
 * output. Preserves previous-plan continuity for the
 * "Week N of M" display: callers that advance / refresh pass
 * the prior `currentWeek` + `totalWeeks` through `carry` so the
 * stored counters keep their semantic meaning. Initial /
 * full-regenerate paths leave `carry` empty and accept V2's
 * fresh values + currentWeek=0.
 *
 * `compressed` always trusts V2's fresh output — config changes
 * (e.g. race date pushed earlier) can flip an uncompressed plan
 * to compressed and the UI banner needs to reflect that.
 */
function makeRunPlanRecord(
  v2: {
    totalWeeks: number;
    compressed: boolean;
    belowFloor: boolean;
    leadInWeek: string | null;
    blockInputs?: RaceBlockInputs;
    weeks: readonly (readonly ScheduledRunDay[])[];
    shortBase: boolean;
  },
  raceGoal: {
    distance: RaceDistance;
    targetDate: string;
    eventName?: string;
    climbM?: number;
  },
  /** The day the plan was made (`RunPlan.startedOn`). */
  startedOn: string | undefined,
  carry: { currentWeek?: number; totalWeeks?: number } = {}
): RunPlan {
  return {
    mode: "race_prep",
    raceGoal,
    totalWeeks: carry.totalWeeks ?? v2.totalWeeks,
    currentWeek: carry.currentWeek ?? 0,
    compressed: v2.compressed,
    // Run9 phase-3 (Slice B): surface below-floor so the Realign UI names the
    // finish-safely risk instead of presenting a tight plan as a normal one.
    belowFloor: v2.belowFloor,
    // Run24 (11): what the plan builds to, for the weekly race check.
    peakLongRunKm: peakPlannedLongRunKm(v2.weeks),
    // While a plan made partway through a week is in its lead-in.
    ...(v2.leadInWeek ? { leadInWeek: v2.leadInWeek } : {}),
    // Run24 (1), (2), (8): what the block is sized from, for its next
    // rebuild to read.
    ...(v2.blockInputs ? { blockInputs: v2.blockInputs } : {}),
    // Run24 (2): the block's shorter base, kept for every rebuild of it.
    ...(v2.shortBase ? { shortBase: true } : {}),
    ...(startedOn ? { startedOn } : {}),
  };
}

/**
 * Centralised race-plan regeneration recipe.
 *
 * Eight call sites previously repeated the same sequence — build
 * generator args → call `generateRacePlanV2` → slice `weeks[0]` for
 * runDays → wrap in `makeRunPlanRecord` → optionally re-attach
 * `completedRaces[]`. Drift across sites was the symptom: PR-L L4's
 * shift/compress writers landed without the `currentWeek` carry
 * that `refreshRunSchedule` already used, and without the
 * `completedRaces` re-attach that multi-race plans need.
 *
 * Callers pass what varies per site — which week, schedule and target
 * (load uses today, week-advance uses next-week start, editor-apply uses
 * an overridden schedule). What does not vary — the runner's tuning, easy
 * pace, time limits, running baseline and a new runner's first weeks — is
 * read off the profile here, so no site can leave one out. They were
 * required arguments, written out the same way at all seven sites.
 */
export function regenerateRacePlan({
  profile,
  raceGoal,
  recentLayoff,
  recentRuns: savedRuns,
  recentRunsAsOf,
  weekSchedule,
  weeklyRunDays,
  currentDate,
  weekStart,
  tuning,
  carry,
  prior,
  plannedFrom,
  record,
}: {
  /** The programme as it stands, for the planned runs a break missed
   *  (`comingBackOn`): required, and null only for a first plan, so no
   *  site drops a return's easier week by leaving it out. */
  record: PlannedRunsRecord | null;
  /** The runner. Pgm6's tuning (`runTuningFromProfile`), Run17's confirmed
   *  easy pace (`planningEasyPaceSPerKm`), the run time limits and the
   *  running baseline all come from here: a plan built without one would
   *  regress a tuned plan to standard, or a benchmarked runner's long-run
   *  ceiling to the nominal table, on the next weekly refresh. */
  profile: UserProfile;
  raceGoal: {
    distance: RaceDistance;
    targetDate: string;
    eventName?: string;
    climbM?: number;
  };
  weekSchedule: { day: number; type: "lift" | "run" | "both" | "rest" }[];
  weeklyRunDays: number;
  currentDate: string;
  weekStart: string;
  /** Pgm6 knobs newer than `profile`: the run-plan editor saves them and
   *  refreshes before this closure's profile has caught up
   *  (`RefreshRunScheduleOverrides.tuning`). */
  tuning?: RunTuning;
  /** Run15 — how long the runner has been away. Required for the same reason
   *  it is required on `RacePlanV2Input`: a regen site that forgets it would
   *  silently rebuild a returning runner's week at mid-block volume, and a
   *  compile error is a better guard than a convention. */
  recentLayoff: LayoffClass;
  /** The recent saved runs the layoff was read from (`fetchRecentRunning`),
   *  or null where none were read. Required for the same reason: a
   *  running starting point climbs from what they say was done, and a site
   *  that left them out would climb it by the calendar. */
  recentRuns: readonly DatedRun[] | null;
  /** The day `recentRuns` were read (`RacePlanV2Input.recentRunsAsOf`):
   *  absent, `currentDate`. */
  recentRunsAsOf?: string;
  carry?: {
    currentWeek?: number;
    totalWeeks?: number;
    /** The plan's lead-in week (`RunPlan.leadInWeek`): carried with
     *  `totalWeeks`, or a rebuild in that week reads the plan as a week
     *  shorter than the time left and starts it again from this week. */
    leadInWeek?: string;
    /** Run24 (1), (2), (8): the block's inputs (`RunPlan.blockInputs`),
     *  carried with `totalWeeks`. A key every carry names, set or not: a
     *  rebuild that left it out would size the block from whichever runs it
     *  was given. */
    blockInputs: RaceBlockInputs | undefined;
    /** Run24 (2): the plan's shorter base (`RunPlan.shortBase`), carried
     *  with `totalWeeks`. A key every carry names, set or not: a rebuild
     *  that left it out would read the block's phases with the longer base
     *  and move its build a few weeks later. */
    shortBase: boolean | undefined;
    /** The day the plan was made (`RunPlan.startedOn`). A key every carry
     *  names, set or not: a rebuild that left it out would lose whether the
     *  runner trained on the plan with Pro. */
    startedOn: string | undefined;
    completedRaces?: string[];
    /** RUN-H1: an active recovery phase + its end date. A regen must NEVER
     *  silently drop recovery (makeRunPlanRecord doesn't emit these fields), so
     *  callers that run while recovery is live pass them through to be
     *  preserved. Recovery EXIT stays a deliberate decision
     *  (resolveRecoveryExit) — callers that intend to exit simply don't pass
     *  them. */
    phase?: "recovery";
    recoveryEndDate?: string;
  };
  /** Run9 phase-3 Slice A — when a regen rewrites the CURRENT week with
   *  existing completions (compress / shift / schedule edit), pass the
   *  pre-regen runDays + manualCompletions so terminal status is re-stamped
   *  and manualCompletions are re-keyed onto the same-date new days. Omitted
   *  on fresh-creation sites (load with no prior runDays) where there is
   *  nothing to carry. */
  prior?: Omit<KeptWeek, "days">;
  /** Run19: the first day the week may plan a run, today for a week built
   *  partway through (the load-time rebuild of a stale race week, "Re-plan
   *  from today", a plan made on this device). Runs generated before it are
   *  cut, and this week's days in `prior` are laid over the rest as the
   *  save lays them (`planWeekFromToday`): a done, moved, swapped or missed
   *  run before it stays as it was. A week with none of its run days left
   *  starts on next week's runs instead (`raceWeekFromToday`). Without it,
   *  `prior` is carried onto the whole rebuilt week by date. */
  plannedFrom?: string;
}): {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan;
  /** Re-keyed map — present only when `prior` was supplied; callers that pass
   *  `prior` must persist this in place of the stale programState map. */
  manualCompletions?: Record<string, ManualCompletion>;
  /** The week the runs are planned in: `weekStart`, or the week after it
   *  when none of its run days is left (`raceWeekFromToday`). */
  runWeekStart: string;
} {
  const recentRuns = withCarriedLongRuns(savedRuns, record);
  /** The return from a break the runs show, which the week is built for. */
  const runsReadOn = recentRunsAsOf ?? currentDate;
  const coming = readReturn(recentRuns, recentLayoff, runsReadOn, record);
  const { comingBack } = coming;
  /** The marathon or ultra just run, whose first weeks after stay easy. */
  const raceBehind = raceBehindPlan(record, raceGoal, currentDate, recentRuns);
  const generate = (from: RaceWeekStart) =>
    generateRacePlanV2({
      raceBehind,
      raceGoal,
      weekSchedule,
      weeklyRunDays,
      currentDate: from.currentDate,
      weekStart: from.weekStart,
      tuning: tuning ?? runTuningFromProfile(profile),
      easyPaceSPerKm: planningEasyPaceSPerKm(profile.runFitness),
      runningBaseline: profile.runningBaseline ?? null,
      runTimeLimits: profile.runTimeLimits ?? null,
      newRunnerUntil: profileNewRunnerUntil(profile),
      cameThroughStarter: cameThroughStarter(profile),
      // The block's original length, so the generator emits the week for
      // where the runner actually IS rather than week 0 of a fresh block.
      // Without it `weeks[0]` — the only week any caller persists — is
      // always a base week, and the ramp lives in `weeks[1..n]` where
      // nothing reads it. See the `planTotalWeeks` doc comment in
      // runScheduler.ts for the measurement. Absent on fresh-creation
      // sites, which is the correct fallback: a new plan genuinely is at
      // position 0.
      planTotalWeeks: carry?.totalWeeks,
      leadInWeek: carry?.leadInWeek,
      blockInputs: carry?.blockInputs,
      shortBase: carry?.shortBase,
      recentRuns,
      recentRunsAsOf,
      ...coming,
    });
  let v2: ReturnType<typeof generate>;
  let runDays: ScheduledRunDay[];
  let carriedManualCompletions: Record<string, ManualCompletion> | undefined;
  /** The week the runs are planned in: next week's when none of this
   *  week's run days is left (`raceWeekFromToday`). */
  let runWeekStart = weekStart;
  if (plannedFrom) {
    // Run19: the week from today, over its own days, or next week's runs
    // when none of its run days is left (`raceWeekFromToday`).
    ({
      plan: v2,
      runDays,
      weekStart: runWeekStart,
    } = raceWeekFromToday(
      generate,
      { currentDate, weekStart },
      plannedFrom,
      prior && {
        ...prior,
        days: { weekSchedule, raceDate: raceGoal.targetDate, comingBack },
      }
    ));
    // The days kept keep their ids, so their completions stay keyed to them.
    if (prior) carriedManualCompletions = prior.manualCompletions ?? {};
    // Coming back, what a rebuilt week makes of the days kept.
    if (prior && comingBack)
      runDays = rebuiltForReturn(runDays, {
        generated: v2.weeks[0] ?? [],
        previous: prior.runDays,
        comingBack,
        today: plannedFrom,
        weekKey: runWeekStart,
      });
  } else {
    v2 = generate({ currentDate, weekStart });
    runDays = v2.weeks[0] ?? [];
    if (prior) {
      const carried = carryCompletionsAcrossRegen(
        prior.runDays,
        runDays,
        prior.manualCompletions
      );
      runDays = carried.runDays;
      carriedManualCompletions = carried.manualCompletions;
    }
  }
  // Runs planned in next week put the plan's count in next week too, as a
  // save made that day counts it (`buildPlan`). Kept at this week's, the
  // count fell a week behind the race date for good, and every lifting week
  // read from the block (lighter weeks, the leg trim, taper, race week, the
  // week after) came a week late (calendar audit, 30 November 2026, K1). A
  // plan with no count carried is a fresh one, whose first week this is. One
  // made at the weekend has its runs, and its count, in next week already, and
  // the week after a lead-in is the plan's first (`nextRunWeek`).
  const movedOn =
    runWeekStart !== weekStart &&
    record?.runDays?.[0]?.weekKey !== runWeekStart &&
    carry?.leadInWeek !== weekStart;
  const runPlan = makeRunPlanRecord(
    v2,
    raceGoal,
    carry ? carry.startedOn : currentDate,
    movedOn && typeof carry?.currentWeek === "number"
      ? { ...carry, currentWeek: carry.currentWeek + 1 }
      : carry
  );
  if (runDays.length === 0) runPlan.emptyRunWeekKey = runWeekStart;
  if (comingBack) runPlan.comingBack = comingBack;
  if (raceBehind) runPlan.recoveryRace = raceBehind;
  const marked = doneByHand(recentRuns, runsReadOn, record);
  if (marked.length > 0) runPlan.doneByHand = marked;
  if (carry?.completedRaces) {
    runPlan.completedRaces = carry.completedRaces;
  }
  // RUN-H1: preserve an active recovery phase across regen when the caller
  // passes it. makeRunPlanRecord emits a fresh race_prep record with no
  // phase/recoveryEndDate, so without this a regen during recovery (e.g.
  // week auto-rollover, realign) would silently exit recovery.
  if (carry?.phase) runPlan.phase = carry.phase;
  if (carry?.recoveryEndDate) runPlan.recoveryEndDate = carry.recoveryEndDate;
  // Compress / late-mid-week regen can produce a smaller totalWeeks
  // than the carried currentWeek (user on week 5 of 8, plan compresses
  // to 3 → "Week 5 of 3" surfaces in the race-strip and downstream
  // phase math). Clamp here once so every caller is covered.
  // currentWeek is 0-based (fresh plans start at 0; the cockpit renders
  // currentWeek + 1), so the last valid index is totalWeeks - 1.
  if (
    typeof runPlan.currentWeek === "number" &&
    typeof runPlan.totalWeeks === "number"
  ) {
    runPlan.currentWeek = clampPlanWeek(
      runPlan.currentWeek,
      runPlan.totalWeeks
    );
  }
  return {
    runDays,
    runPlan,
    manualCompletions: carriedManualCompletions,
    runWeekStart,
  };
}

/** The programme as a return reads it on the way into a week
 *  (`comingBackOn`), with that week's run days before the day it is reached:
 *  they were planned and went by whether or not the app was opened to build
 *  them, so an app opened every day and one opened today count the same
 *  missed runs. */
function recordInto(
  current: ProgramState,
  next: { weekStart: string; plannedFrom?: string },
  weekSchedule: readonly { day: number; type: string }[]
): PlannedRunsRecord {
  const from = next.plannedFrom;
  if (!from || from === next.weekStart) return current;
  const gone = weekSchedule
    .filter(({ type }) => type === "run" || type === "both")
    .map(({ day }) => ({
      date: localDateString(
        addLocalDays(parseLocalDate(next.weekStart), weekPosition(day))
      ),
    }))
    .filter(({ date }) => date < from);
  return {
    ...current,
    runWeekHistory: [...(current.runWeekHistory ?? []), { runDays: gone }],
  };
}

/** The run side of the week moved into (`nextRunWeek`). */
export interface NextRunWeek extends Pick<ProgramState, "runDays" | "runPlan"> {
  /** Where a race plan stands in that week, for the lift side to place a
   *  race plan's lighter weeks and the race's own (`advanceWeek`): none once
   *  its race has passed, whatever the plan kept for the race's ending. */
  raceBlock: RaceBlockWeek | null;
  /** The day a starter goal's last week was done, when the week left was
   *  it: the plan is free running from here, and the profile's goal is
   *  finished on this day in the same write (`finishStarterGoalPatch`). */
  starterFinishedOn?: string;
  /** The plan went on without its race (`goesOnWithoutRace`): the profile's
   *  race goal goes in the same write. */
  isRaceLetGo?: true;
}

/** A race plan as one with no race date, its pause and the runs it climbs
 *  back to kept. "Keep fit" is the goal with the least in it: easy runs, a
 *  light session and a long run of 10 km at the most. */
const withoutItsRace = (
  current: ProgramState,
  plan: RunPlan,
  weekStart: string
): ProgramState => ({
  ...current,
  runPlan: {
    ...rollingRunPlan("keep_fit", 0, weekStart),
    // The week moved into is its first.
    currentWeek: -1,
    ...(plan.runWalk ? { runWalk: plan.runWalk } : {}),
    ...(plan.runsPaceSPerKm ? { runsPaceSPerKm: plan.runsPaceSPerKm } : {}),
    ...(plan.pause ? { pause: plan.pause } : {}),
  },
});

/** The profile's change with it: its race goes, and it runs freely with a
 *  plan. The rest of the rollover reads it before the write lands. */
export const RACE_LET_GO = {
  runMode: "freeform",
  raceGoal: null,
} as const satisfies Partial<UserProfile>;

/**
 * A starter plan's next week: the week left weighed by the runs done in
 * it (`nextStarterStage`), then the stage's session on the week's run days.
 * The week moved into, when it is today's, is built from today
 * (`starterWeekFrom`). The goal finishes as its last stage's done week is
 * left, and the plan is then free running.
 */
function nextStarterWeek(
  current: ProgramState,
  next: { weekStart: string; date: string; plannedFrom?: string },
  weekSchedule: NonNullable<UserProfile["weekSchedule"]>,
  recentRuns: readonly DatedRun[] | null
): NextRunWeek {
  const stage = current.runPlan?.stage ?? 1;
  const weekLeft = runWeekKeyOf(current);
  const startedWeek = current.runPlan?.stageStartedWeek ?? weekLeft;
  // E2: the week the runner asked to do again. Its stage is held, and
  // counts from the week moved into.
  const repeats = !!weekLeft && current.runPlan?.repeatWeek === weekLeft;
  const step =
    weekLeft && !repeats
      ? nextStarterStage(stage, weekLeft, recentRuns, startedWeek ?? weekLeft)
      : { finished: false as const, stage: clampStarterStage(stage) };
  if (step.finished) {
    return {
      runDays: [],
      runPlan: undefined,
      raceBlock: null,
      starterFinishedOn: step.on,
    };
  }
  const stageStartedWeek =
    step.stage === stage && !repeats ? (startedWeek ?? undefined) : undefined;
  const carry: StarterCarry = repeats
    ? { repeatWeek: weekLeft }
    : {
        leftOff: weekLeft
          ? leftOffAfterWeek(
              clampStarterStage(stage),
              step.stage,
              current.runPlan?.leftOff,
              weekLeft,
              recentRuns,
              startedWeek ?? undefined
            )
          : undefined,
      };
  const week = next.plannedFrom
    ? starterWeekFrom({
        weekSchedule,
        stage: step.stage,
        stageStartedWeek,
        today: next.plannedFrom,
        carry,
      })
    : {
        runDays: scheduleStarterWeek({
          weekSchedule,
          weekStart: next.weekStart,
          stage: step.stage,
        }),
        runPlan: starterRunPlan(
          step.stage,
          next.weekStart,
          stageStartedWeek,
          carry
        ),
      };
  return { ...week, raceBlock: null };
}

/**
 * A recovery week's run plan: a week off after a race plans no run, and the
 * rollover moves a race plan on from its runs' week (`runWeekKeyOf`), so an
 * empty week keeps its key on the plan as an empty race week does
 * (`emptyRunWeekKey`); a week with runs needs none.
 */
export function withRecoveryWeekKey(
  runPlan: RunPlan,
  runDays: readonly ScheduledRunDay[],
  weekKey: string
): RunPlan {
  const { emptyRunWeekKey: _stale, ...plan } = runPlan;
  return runDays.length === 0 ? { ...plan, emptyRunWeekKey: weekKey } : plan;
}

/**
 * The run side of moving the programme into the next week: what the Monday
 * rollover writes, and what "Start next week" reads for the lifts alone
 * (H21: it writes none of it, so the runs move on Monday). `current` is the
 * programme in the week being left, of which only the run plan and its days
 * are read; `next` is the week moved into. Worked out before the lift side
 * moves on, which reads the result to place a race plan's lighter weeks.
 *
 * `next.plannedFrom` is today when the week moved into is the one the
 * person is standing in, part gone: its race runs are planned from today,
 * as a plan made mid-week is (Run19).
 *
 * A starter week, and a new runner's run-walk week, is weighed by
 * `recentRuns` with the plan's runs marked done by hand beside them
 * (`withMarkedRuns`, `countsForLadder`); null or left out, the stage holds.
 */
export function nextRunWeek(
  current: ProgramState,
  next: { weekStart: string; date: string; plannedFrom?: string },
  profile: UserProfile,
  recentLayoff: LayoffClass,
  /** The recent saved runs (`regenerateRacePlan`'s `recentRuns`), null
   *  when they couldn't be read. */
  savedRuns: readonly DatedRun[] | null = null,
  /** The day they were read, when it is before `next`'s week: its weeks
   *  climb as if followed (`regenerateRacePlan`'s `recentRunsAsOf`). */
  recentRunsAsOf?: string
): NextRunWeek {
  const plan = current.runPlan;
  if (plan && goesOnWithoutRace(plan, profile, next.date)) {
    return {
      ...nextRunWeek(
        withoutItsRace(current, plan, next.weekStart),
        next,
        { ...profile, ...RACE_LET_GO },
        recentLayoff,
        savedRuns,
        recentRunsAsOf
      ),
      isRaceLetGo: true,
    };
  }
  // D2: something hurts, or they're ill. The plan's own week is built, and
  // the pause laid on it; the plan's place in its block moves on with the
  // calendar, as the race does.
  if (plan?.pause) {
    const weekLeft =
      runWeekKeyOf(current) ??
      localWeekKey(addLocalDays(parseLocalDate(next.weekStart), -7));
    const paused = pauseAfterWeek(
      plan.pause,
      weekLeft,
      savedRuns && withMarkedRuns(savedRuns, current)
    );
    const week = plannedRunWeek(
      {
        ...current,
        runPlan: paused
          ? // A new runner's run-walk weeks stand still while their runs are
            // eased: they went on from 5 minutes at a time to 20 for someone
            // who said each Monday that it still hurt.
            runsAreOff(plan.pause)
            ? withoutPause(plan)
            : ladderHeld(withoutPause(plan), weekLeft)
          : {
              // A run and walk ladder just finished: back to the plan, by
              // the same weeks as any other return.
              ...withoutPause(plan),
              comingBack: backFromPause(
                plan.pause,
                next.plannedFrom ?? next.date,
                savedRuns,
                current,
                { ladderDone: true }
              ),
            },
      },
      next,
      profile,
      recentLayoff,
      // A starter goal's stage holds while its runs are eased: they are not
      // the stage's own.
      plan.mode === "starter" && !runsAreOff(plan.pause) ? null : savedRuns,
      recentRunsAsOf
    );
    return paused
      ? keepPause(week, paused, {
          from: next.plannedFrom ?? next.weekStart,
          weekSchedule: profile.weekSchedule ?? [],
        })
      : week;
  }
  const week = plannedRunWeek(
    current,
    next,
    profile,
    recentLayoff,
    savedRuns,
    recentRunsAsOf
  );
  const weekLeft = runWeekKeyOf(current);
  // D1: after crowded weeks in a row. A way back from a break has its own
  // hold on the long run.
  return weekLeft &&
    week.runDays &&
    !week.runPlan?.comingBack &&
    !isInRecoveryOn(week.runPlan, next.date)
    ? {
        ...week,
        runDays: longRunHeld(
          week.runDays,
          [
            ...(current.runWeekHistory ?? []),
            { weekKey: weekLeft, runDays: current.runDays ?? [] },
          ],
          next.weekStart
        ),
      }
    : week;
}

/** The week moved into as the plan alone has it (`nextRunWeek`). */
function plannedRunWeek(
  current: ProgramState,
  next: { weekStart: string; date: string; plannedFrom?: string },
  profile: UserProfile,
  recentLayoff: LayoffClass,
  savedRuns: readonly DatedRun[] | null,
  recentRunsAsOf: string | undefined
): NextRunWeek {
  const weekSchedule = profile.weekSchedule ?? [];
  const runPlan = current.runPlan;
  const recentRuns = savedRuns && withMarkedRuns(savedRuns, current);
  if (isStarterPlanRunning(current, profile)) {
    return nextStarterWeek(current, next, weekSchedule, recentRuns);
  }
  // Eng3 call 3 (L1): a goal with no race date chosen during a race's
  // recovery waits for it. Its weeks until the Monday after the recovery
  // ends are the recovery's, graded from the race, as a race plan's are
  // below; the plan keeps its goal and moves its week on with them.
  if (runPlan && recoveryHoldsWeek(runPlan, next.weekStart)) {
    const recoveryDays = scheduleRecoveryWeekV2({
      weekSchedule,
      weekStart: next.weekStart,
      newRunnerUntil: planNewRunnerUntil(profile, runPlan),
      newRunnerBuildFrom: planNewRunnerBuildFrom(runPlan),
      race: recoveryRaceOf(runPlan),
    }).filter(
      (run) => !next.plannedFrom || !run.date || run.date >= next.plannedFrom
    );
    return {
      runDays: recoveryDays,
      runPlan: {
        ...withRecoveryWeekKey(runPlan, recoveryDays, next.weekStart),
        rollingWeekKey: next.weekStart,
      },
      raceBlock: raceBlockWeek(runPlan),
    };
  }
  // Run24 (3): a plan with no race date moves on a week, every week, and
  // keeps going: it has no last week. One that waited on a recovery starts
  // at its opening.
  const rollingGoal = rollingGoalOf(current, profile);
  if (rollingGoal) {
    const week = regenerateRollingPlan({
      runner: rollingRunnerOf(profile),
      goal: rollingGoal,
      runWalk: runPlan?.runWalk,
      qualityFrom: runPlan?.qualityFrom,
      planWeek: waitsOnRecovery(runPlan) ? 0 : (runPlan?.currentWeek ?? 0) + 1,
      // As the weeks ahead read it (`rollingWeeksFrom`).
      ...rollingLayoutOf(profile),
      currentDate: next.date,
      weekStart: next.weekStart,
      recentLayoff,
      recentRuns,
      recentRunsAsOf,
      record: recordInto(current, next, weekSchedule),
      ...(next.plannedFrom ? { plannedFrom: next.plannedFrom } : {}),
    });
    return { runDays: week.runDays, runPlan: week.runPlan, raceBlock: null };
  }
  // Asked about NEXT week's date, not today: the question is whether the
  // week being rolled into is still inside the recovery window.
  if (runPlan && isInRecoveryOn(runPlan, next.date)) {
    // RUN-H1: a week rolling over mid-recovery must STAY a recovery week
    // and keep phase/recoveryEndDate — never regenerate a race plan (which
    // emits race-training runDays AND drops the recovery flags via
    // makeRunPlanRecord). Mirrors refreshRunSchedule's recovery branch;
    // recovery exit is a deliberate decision (resolveRecoveryExit), not a
    // rollover side effect.
    // Reached partway through, the week plans no run before today, as a
    // race or rolling week does (Run19): runs on the days gone read as
    // missed (engine audit, 30 November 2026, K3).
    const recoveryDays = scheduleRecoveryWeekV2({
      weekSchedule,
      weekStart: next.weekStart,
      newRunnerUntil: planNewRunnerUntil(profile, runPlan),
      newRunnerBuildFrom: planNewRunnerBuildFrom(runPlan),
      race: runPlan.raceGoal,
    }).filter(
      (run) => !next.plannedFrom || !run.date || run.date >= next.plannedFrom
    );
    return {
      runDays: recoveryDays,
      runPlan: withRecoveryWeekKey(runPlan, recoveryDays, next.weekStart),
      raceBlock: raceBlockWeek(runPlan),
    };
  }
  if (
    profile.runMode === "race_prep" &&
    profile.raceGoal &&
    // R3: same elapsed guard as refreshRunSchedule — a week rolling over
    // after an elapsed race (recovery ended, raceGoal not yet server-
    // cleared) must not regenerate a plan dated in the past. It waits for
    // the race's own ending, below.
    next.date <= profile.raceGoal.targetDate
  ) {
    const regenerated = regenerateRacePlan({
      profile,
      record: recordInto(current, next, weekSchedule),
      recentLayoff,
      recentRuns,
      recentRunsAsOf,
      raceGoal: profile.raceGoal,
      weekSchedule,
      weeklyRunDays: getWeeklyRunTarget(profile) || 3,
      currentDate: next.date,
      weekStart: next.weekStart,
      // Not past race day. Planned from after it, race day stayed on its
      // date filed under next week's key, which the rollover reads as the
      // plan's week; a race already run keeps its week for the race's own
      // ending (R3).
      ...(next.plannedFrom &&
        next.plannedFrom <= profile.raceGoal.targetDate && {
          plannedFrom: next.plannedFrom,
        }),
      carry: {
        // The week after a lead-in is the plan's first.
        currentWeek:
          runPlan?.leadInWeek &&
          runPlan.leadInWeek ===
            localWeekKey(addLocalDays(parseLocalDate(next.weekStart), -7))
            ? 0
            : (runPlan?.currentWeek ?? 0) + 1,
        totalWeeks: runPlan?.totalWeeks,
        blockInputs: runPlan?.blockInputs,
        shortBase: runPlan?.shortBase,
        startedOn: racePlanStartedOn(runPlan, next.date),
        completedRaces: runPlan?.completedRaces,
      },
    });
    return {
      runDays: regenerated.runDays,
      runPlan: regenerated.runPlan,
      // The lift side rolls into this week, which is a week before the
      // count when the runs were planned in next week.
      raceBlock: raceBlockWeek(
        regenerated.runWeekStart !== next.weekStart &&
          typeof regenerated.runPlan.currentWeek === "number"
          ? {
              ...regenerated.runPlan,
              currentWeek: regenerated.runPlan.currentWeek - 1,
            }
          : regenerated.runPlan
      ),
    };
  }
  if (raceAwaitsItsEnding(runPlan, profile, next.date)) {
    // R3: nothing is planned after the race. Race prep is the race
    // lifecycle's to end, from this plan and its race day, so the plan and
    // its last run days stay where they are, on their own dates, until it
    // does. The lifts take the calendar over (`weekRolloverAnchor`), into
    // the week after the race: the plan kept still sits at its race week,
    // which the lift side mustn't read as the week moved into.
    return {
      runDays: current.runDays ?? [],
      runPlan: { ...runPlan! },
      raceBlock: null,
    };
  }
  // A plan a newer build wrote is kept as it is, not read as free running.
  if (isRunPlanFromNewerBuild(runPlan)) {
    return {
      runDays: current.runDays ?? [],
      runPlan: { ...runPlan! },
      raceBlock: null,
    };
  }
  // RUN-M: structured mode is retired (Run9a — the Run surface is two
  // states, freeform + race_prep), so a week that is neither recovering nor
  // racing is free running: no planned runs, no runPlan. Never resurrect a
  // structured week here.
  return { runDays: [], runPlan: undefined, raceBlock: null };
}

/**
 * The most weeks one rollover moves a plan, so one write stays bounded. It
 * caps a pass, not the catch-up: the effect runs again on the plan it
 * saved, so a plan twenty weeks behind is caught up in two writes (twelve
 * weeks, then eight).
 */
export const MAX_ROLLOVER_WEEKS = 12;

/** A plan after a rollover, and how many weeks it moved. */
export interface RolledOver {
  /** The plan in the week reached, or the one given when nothing moved. */
  state: ProgramState;
  /** Weeks moved: 0 when this side's calendar is not the plan's, or not
   *  behind, and never more than `MAX_ROLLOVER_WEEKS`. */
  weeks: number;
  /** The day a starter goal was finished in a week moved past
   *  (`NextRunWeek.starterFinishedOn`): its profile patch goes in the
   *  same write as the plan. */
  starterFinishedOn?: string;
  /** `NextRunWeek.isRaceLetGo`, for the same reason. */
  isRaceLetGo?: true;
}

/**
 * One week of the rollover for a plan that follows its runs
 * (`rollRunWeeks`), from the plan in its runs' week into `next`, the week
 * after: the run plan moves first (`nextRunWeek`), so the lift side knows
 * whether the week it moves into is the run plan's step-back week, where a
 * race plan puts the lighter week, then the lifts (`advanceLiftWeek`). A
 * lift anchor already at or past that week (the long first week of a plan
 * made late in its week, or a manual "next week") holds the lift side
 * still; the runs, which are date-pinned (ADR-0002), roll on. The plan's
 * shape walks the same step through its weeks (`planShape`).
 */
export function rollRunWeek(
  rolling: ProgramState,
  profile: UserProfile,
  next: { weekStart: string; date: string; plannedFrom?: string },
  recentLayoff: LayoffClass,
  /** The recent saved runs (`regenerateRacePlan`'s `recentRuns`). */
  recentRuns: readonly DatedRun[] | null = null,
  /** The day they were read, when before `next`'s week
   *  (`nextRunWeek`'s `recentRunsAsOf`). */
  recentRunsAsOf?: string
): Omit<RolledOver, "weeks"> {
  // Advance lift side (workouts, weekNumber, weekHistory).
  // Backlog #8: the deload recipe follows training age (Helms H4).
  // Backlog #9: plus the joint plateau x recovery adjustment rule.
  // 4th arg (D1): keep the lift anchor moving in lockstep on this path
  // too, so a user who later switches to freeform doesn't inherit a stale
  // `liftWeekKey` and trigger a spurious catch-up.
  const liftsAhead =
    !!rolling.liftWeekKey && rolling.liftWeekKey >= next.weekStart;

  // Advance run side: one week step from the current runDay week key.
  // First, so the lift side knows whether the week rolled into is the
  // run plan's step-back week, where a race plan puts the lighter week.
  const runs = nextRunWeek(
    rolling,
    next,
    profile,
    recentLayoff,
    recentRuns,
    recentRunsAsOf
  );
  // D4: Sunday's long run, put off to tomorrow, goes on the new week's
  // Monday, and the week it was planned in is kept without it.
  const { runDays: weekLeft, carried } = splitCarried(rolling.runDays ?? []);
  const withCarried = carried && carriedWeek(runs, carried, next.weekStart);
  // Its lifts open with a session that leaves the legs alone that day, while
  // that day is still ahead.
  const besideCarried =
    withCarried && (next.plannedFrom ?? next.weekStart) <= next.weekStart
      ? withCarried
      : undefined;
  const advanced = !liftsAhead
    ? advanceLiftWeek(
        rolling,
        profile,
        next.weekStart,
        runs,
        recentRuns,
        besideCarried
      )
    : {
        ...rolling,
        ...(besideCarried && {
          workouts: withLiftsAroundCarried(
            { ...rolling, runDays: besideCarried },
            next.weekStart,
            profile?.weekSchedule ?? []
          ).workouts,
        }),
      };
  const kept = runWeeksKept({
    ...rolling,
    runDays:
      carried && !withCarried
        ? [...weekLeft, notCarried(carried, profile?.weekSchedule ?? [])]
        : weekLeft,
  });
  if (kept) advanced.runWeekHistory = kept;
  const rested = restedRunDaysAfter(rolling, profile);
  if (rested.length > 0) advanced.restedRunDays = rested;
  advanced.runDays = withCarried ?? runs.runDays;
  advanced.runPlan = runs.runPlan;
  return {
    // The week left behind takes its easier week with it, and its lighter
    // week unless the lifts are already in the week reached
    // (`reductionWeek.ts`).
    // A pause that ends here with its plan, a starter goal finished, leaves
    // the days it held (`keepingOffRecord`).
    state: keepingOffRecord(
      rolling,
      withoutPassedReductions(advanced, next.weekStart),
      next.plannedFrom ?? next.weekStart
    ),
    ...(runs.starterFinishedOn && {
      starterFinishedOn: runs.starterFinishedOn,
    }),
    ...(runs.isRaceLetGo && { isRaceLetGo: true }),
  };
}

/** As far back as the streak reads (`STREAK_WINDOW_DAYS`). */
const RESTED_DAYS_KEPT = 90;

/**
 * The run weekdays the plan gave no run on, with those of the week the
 * rollover is about to leave: `ProgramState.restedRunDays`. The layout says
 * a run was due on each, and the streak reads a week gone by from the
 * layout: three runs a week off the run and walk ladder, or two in the first
 * week back, wiped the streak of someone with five run days every Monday.
 */
function restedRunDaysAfter(
  state: ProgramState,
  profile: UserProfile
): string[] {
  const kept = state.restedRunDays ?? [];
  const weekKey = runWeekKeyOf(state);
  if (!weekKey) return [...kept];
  const monday = parseLocalDate(weekKey);
  // A run put on the Monday after (D4) has left its Sunday. A run taken
  // out of a crowded week (D1) also leaves no session on its day.
  const hasRun = (day: string) =>
    (state.runDays ?? []).some(
      (run) => run.date === day && !isNotThisWeek(run)
    );
  const rested = weekScheduleFor(profile)
    .filter(({ type }) => type === "run" || type === "both")
    .map(({ day }) => localDateString(addLocalDays(monday, weekPosition(day))))
    .filter((day) => !hasRun(day));
  const from = localDateString(addLocalDays(monday, -RESTED_DAYS_KEPT));
  return [...new Set([...kept, ...rested])].filter((day) => day >= from).sort();
}

/**
 * The plan's run weeks as they ended, with the week the rollover is about
 * to leave (engine audit, 30 November 2026, C6): its run days, and the
 * ones marked done by hand, before the next week's take their place. The
 * weekly review counts last week from here on Monday, so it says what Home
 * said on Sunday. A week with no run days keeps nothing; the last
 * `RUN_WEEKS_KEPT` are kept. Undefined when there is nothing to keep and
 * nothing kept.
 */
export function runWeeksKept(
  state: Pick<
    ProgramState,
    "runDays" | "runPlan" | "manualCompletions" | "runWeekHistory"
  >
): RunWeekSnapshot[] | undefined {
  const weekKey = runWeekKeyOf(state);
  const runDays = state.runDays ?? [];
  if (!weekKey || runDays.length === 0) return state.runWeekHistory;
  const ids = new Set(runDays.flatMap((run) => (run.id ? [run.id] : [])));
  const marks = Object.entries(state.manualCompletions ?? {}).filter(([id]) =>
    ids.has(id)
  );
  return [
    ...(state.runWeekHistory ?? []).filter((week) => week.weekKey !== weekKey),
    {
      weekKey,
      runDays,
      ...(marks.length > 0
        ? { manualCompletions: Object.fromEntries(marks) }
        : {}),
    },
  ].slice(-RUN_WEEKS_KEPT);
}

/**
 * The lift side of a week's rollover (`advanceWeek`), with what the
 * profile and the week's runs tell it: where a race plan's block lands
 * (`runs.raceBlock`) and the quality runs the week holds (Pgm9 STATUS).
 * `runs` is null for a plan that follows its lifts (`rollLiftWeeks`).
 * `recentRuns` say whether the race of the week left was run (`raceNotRun`).
 * `carriedRunDays` are the week's runs where Sunday's long one is on its
 * Monday.
 */
export function advanceLiftWeek(
  state: ProgramState,
  profile: UserProfile,
  nextLiftWeekKey: string,
  runs: NextRunWeek | null,
  recentRuns: readonly DatedRun[] | null = null,
  carriedRunDays?: readonly ScheduledRunDay[]
): ProgramState {
  return advanceWeek(
    state,
    profile.experience,
    nextLiftWeekKey,
    runs ? runs.raceBlock : undefined,
    {
      ...(runs && { raceLegTrim: profile.raceLegTrim === true }),
      primaryGoal: profile.primaryGoal,
      weekSchedule: profile.weekSchedule,
      backToBacks: weekendHoldsBackToBacks(profile.runMode, profile.raceGoal),
      recentRuns,
      ...(carriedRunDays && { carriedRunDays }),
      ...(runs && { nextRunDays: runs.runDays ?? [] }),
    }
  );
}

/**
 * The rollover for a plan that follows its runs: each week the run side is
 * behind the week of `today`, the run plan moves first (`nextRunWeek`), so
 * the lift side knows whether the week it moves into is the run plan's
 * step-back week, where a race plan puts the lighter week. The lift side's
 * week key moves with the runs, so a plan that later goes freeform doesn't
 * inherit a stale one (D1).
 *
 * The week left behind gives its run days to the next week's and is kept
 * as it ended in `runWeekHistory` (`runWeeksKept`), and `advanceWeek`
 * archives its lifts into `weekHistory` only if something in it was done.
 * The week reached, when it is today's, plans no run before today: a plan
 * caught up on a Thursday had Tuesday's and Wednesday's runs, shown
 * pending and graded missed on Monday. A week key passed as `today` reads
 * as its first day.
 */
export function rollRunWeeks(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  recentLayoff: LayoffClass,
  /** The recent saved runs (`regenerateRacePlan`'s `recentRuns`). */
  recentRuns: readonly DatedRun[] | null = null
): RolledOver {
  if (weekRolloverAnchor(state, profile)?.side !== "run") {
    return { state, weeks: 0 };
  }
  const todayWeekKey = localWeekKey(parseLocalDate(today));
  let rolling = state;
  let weeks = 0;
  let starterFinishedOn: string | undefined;
  let isRaceLetGo = false;
  while (weeks < MAX_ROLLOVER_WEEKS) {
    const currentRunWeekKey = runWeekKeyOf(rolling);
    if (!currentRunWeekKey || currentRunWeekKey >= todayWeekKey) break;
    const nextRunDate = addLocalDays(parseLocalDate(currentRunWeekKey), 7);
    // A race plan with nothing left to plan after its race stays where it
    // is for the race's own ending (`raceAwaitsItsEnding`); from here the
    // lifts carry the calendar (`rollLiftWeeks`).
    const held = isRaceLetGo ? { ...profile, ...RACE_LET_GO } : profile;
    const nextDate = localDateString(nextRunDate);
    if (
      raceAwaitsItsEnding(rolling.runPlan, held, nextDate) &&
      !goesOnWithoutRace(rolling.runPlan, held, nextDate)
    )
      break;

    const weekStart = localWeekKey(nextRunDate);
    const moved = rollRunWeek(
      rolling,
      held,
      {
        weekStart,
        date: nextDate,
        ...(weekStart === todayWeekKey && { plannedFrom: today }),
      },
      recentLayoff,
      recentRuns,
      // A1: the week reached is read as of today, not of its Monday, so a
      // break that passes three weeks inside it is one however late in the
      // week the app is opened. The weeks caught up on the way are read on
      // their own Mondays.
      weekStart === todayWeekKey ? today : undefined
    );
    starterFinishedOn ??= moved.starterFinishedOn;
    isRaceLetGo ||= moved.isRaceLetGo === true;
    rolling = moved.state;
    weeks++;
  }
  // A week caught up after its last run day plans next week's runs
  // (`raceWeekFromToday`), and Run19's STATUS moves the lifts "with the
  // runs, from the Monday after". On that Monday the runs are already in
  // the week, so the loop above has nothing to roll, and the lifts stayed
  // a week behind all week (calendar audit, 30 November 2026, K1). They
  // move into the runs' week here, with what the week holds.
  const runWeek = runWeekKeyOf(rolling);
  if (
    rolling.liftWeekKey &&
    rolling.liftWeekKey < todayWeekKey &&
    runWeek &&
    runWeek >= todayWeekKey
  ) {
    rolling = advanceLiftWeek(
      rolling,
      profile,
      todayWeekKey,
      {
        runDays: rolling.runDays ?? [],
        runPlan: rolling.runPlan,
        raceBlock: raceBlockWeek(rolling.runPlan),
      },
      recentRuns
    );
    weeks++;
  }
  return {
    state: rolling,
    weeks,
    ...(starterFinishedOn && { starterFinishedOn }),
    ...(isRaceLetGo && { isRaceLetGo }),
  };
}

/**
 * The plan with its easier week taken back, for a week a return makes
 * easier itself: the easier week's swaps are the plan's own sessions a rung
 * down and no choice of the person's, and its Undo would put back the week
 * from before the break, a 24 km long run in it.
 */
function withoutEasierWeek(state: ProgramState, today: string): ProgramState {
  const { easeSnapshot, ...rest } = state;
  if (!easeSnapshot || !easeIsThisWeeks(state)) return rest;
  const before = new Map(easeSnapshot.runDays.map((run) => [run.id, run]));
  return {
    ...rest,
    runDays: state.runDays?.map((run) => {
      const own = before.get(run.id);
      const isOwnRun =
        own &&
        own.date === run.date &&
        own.userOverride !== run.userOverride &&
        !run.completed &&
        (run.date ?? "") >= today;
      return isOwnRun ? own : run;
    }),
  };
}

/**
 * The run week rebuilt from `today`, its done, moved, swapped and skipped
 * days and the days already gone as they were (Run19): what "Rebuild my
 * plan" saves, and what a return from a break rebuilds by itself
 * (`rebuiltOnReturn`), so the two never give a different week. A race plan
 * or one with no race date; null for any other, and out of its week.
 */
export function rebuiltFromToday(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  recentLayoff: LayoffClass,
  recentRuns: readonly DatedRun[] | null
): ProgramState | null {
  const pause = state.runPlan?.pause;
  if (!pause)
    return plannedFromToday(state, profile, today, recentLayoff, recentRuns);
  // D2: rebuilt under a pause, the week keeps it.
  const rebuilt = plannedFromToday(
    unpaused(state),
    profile,
    today,
    recentLayoff,
    recentRuns
  );
  return (
    rebuilt &&
    keepPause(rebuilt, pause, {
      from: today,
      weekSchedule: profile.weekSchedule ?? [],
      previous: state.runDays,
    })
  );
}

/** The week rebuilt from today as the plan alone has it. */
function plannedFromToday(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  recentLayoff: LayoffClass,
  recentRuns: readonly DatedRun[] | null
): ProgramState | null {
  const plan = state.runPlan;
  const weekStart = localWeekKey(parseLocalDate(today));
  const { comingBack } = readReturn(recentRuns, recentLayoff, today, state);
  if (state.easeSnapshot && returnWeekOf(comingBack, weekStart)?.hard === 0)
    return rebuiltFromToday(
      withoutEasierWeek(state, today),
      profile,
      today,
      recentLayoff,
      recentRuns
    );
  const prior = {
    runDays: state.runDays ?? [],
    manualCompletions: state.manualCompletions,
    recentRuns,
  };
  if (profile.runMode === "race_prep" && profile.raceGoal) {
    const { runDays, runPlan, manualCompletions } = regenerateRacePlan({
      record: state,
      recentLayoff,
      recentRuns,
      profile,
      raceGoal: profile.raceGoal,
      weekSchedule: profile.weekSchedule ?? [],
      weeklyRunDays: getWeeklyRunTarget(profile) || 3,
      currentDate: today,
      weekStart,
      // Run19: re-planned from today, so no run before it; the week's own
      // days before today stay as they were.
      plannedFrom: today,
      carry: {
        currentWeek: plan?.currentWeek,
        // Carried WITH currentWeek, as every other regen site does: the
        // phase of a week is currentWeek against totalWeeks, so carrying
        // the position without the block length re-derived the phase from
        // the weeks REMAINING: a realign at week 10 of 18 with 6 weeks left
        // generated a base week while the cockpit showed the carried build
        // phase.
        totalWeeks: plan?.totalWeeks,
        leadInWeek: plan?.leadInWeek,
        blockInputs: plan?.blockInputs,
        shortBase: plan?.shortBase,
        startedOn: racePlanStartedOn(plan, today),
        completedRaces: plan?.completedRaces,
      },
      prior,
    });
    return { ...state, runDays, runPlan, manualCompletions };
  }
  const goal = rollingGoalOf(state, profile);
  if (!goal || !plan) return null;
  const { runDays, runPlan, manualCompletions } = regenerateRollingPlan({
    runner: rollingRunnerOf(profile),
    goal,
    runWalk: plan.runWalk,
    qualityFrom: plan.qualityFrom,
    planWeek: plan.currentWeek ?? 0,
    // One made at the weekend starts next week, and its count with it.
    fresh: (plan.rollingWeekKey ?? weekStart) > weekStart,
    ...rollingLayoutOf(profile),
    currentDate: today,
    weekStart,
    recentLayoff,
    recentRuns,
    record: state,
    plannedFrom: today,
    prior,
  });
  return {
    ...state,
    runDays,
    runPlan,
    ...(manualCompletions && { manualCompletions }),
  };
}

/**
 * This week's runs built again for a return the week was not built for, or
 * null when nothing changed (A1, A2). The rollover builds a week on the day
 * the app is first opened in it, so a marathon runner back on day 24, whose
 * app was opened on day 20, was handed that week's 26 km as their second run
 * back; with the app closed they were handed 14. The week is rebuilt from
 * today when the break shows in it and while each day more off changes what
 * the rest of it holds, and once more on the day they are back, whose days
 * off are the return's own. Then it stands. So the week is the same
 * whichever days the app was opened on.
 */
export function rebuiltOnReturn(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  recentLayoff: LayoffClass,
  recentRuns: readonly DatedRun[] | null
): ProgramState | null {
  const plan = state.runPlan;
  const weekStart = localWeekKey(parseLocalDate(today));
  if (
    !recentRuns ||
    // D2: paused, the runs wait for "Better", which rebuilds the week.
    plan?.pause ||
    (plan?.mode !== "race_prep" && plan?.mode !== "rolling") ||
    runWeekKeyOf(state) !== weekStart ||
    isInRecoveryOn(plan, today) ||
    recoveryHoldsWeek(plan, weekStart) ||
    // Race day and after it are the race's own (R3).
    (profile.raceGoal && today >= profile.raceGoal.targetDate)
  )
    return null;
  const shown = comingBackOn(recentRuns, today, state);
  const built = plan.comingBack;
  const inThisWeek = (back: ComingBack) =>
    localWeekKey(parseLocalDate(back.back)) === weekStart;
  // The week was eased for a break the runs have since filled in (a watch's,
  // added days later): the plan's own week, from today.
  if (!shown && built && inThisWeek(built))
    return rebuiltFromToday(state, profile, today, recentLayoff, recentRuns);
  if (!shown || !inThisWeek(shown)) return null;
  const sameBreak = built?.lastRun === shown.lastRun;
  const known = sameBreak && built.daysOff === shown.daysOff;
  const isBack =
    shown.back < today ||
    runSessionDays(runsForReturn(recentRuns, today, state)).includes(today);
  // Built for this return, and the person is back: their week stands.
  if (known && isBack) return null;
  const rebuilt = rebuiltFromToday(
    state,
    profile,
    today,
    recentLayoff,
    recentRuns
  );
  // Still away: a day more off that changes no run is not worth a save, but
  // where the return grows a week longer, which its words say.
  const sameLength = sameBreak && weeksOfReturn(built) === weeksOfReturn(shown);
  return rebuilt &&
    (known || (sameLength && !isBack)) &&
    sameRuns(rebuilt.runDays, state.runDays)
    ? null
    : rebuilt;
}

/** Whether two weeks hold the same runs on the same days. */
export const sameRuns = (
  a: readonly ScheduledRunDay[] = [],
  b: readonly ScheduledRunDay[] = []
) =>
  a.length === b.length &&
  a.every(
    (run, i) => run.templateId === b[i].templateId && run.date === b[i].date
  );

/**
 * The rollover for a plan that follows its lifts (D1): a pure lifter, or a
 * runner with no run plan this week. Each week the lift side's key is behind
 * `todayWeekKey` moves one week, whether or not anything was done in it:
 * `advanceWeek` keeps a week in `weekHistory` only if something in it was
 * done, and holds the week number for a week with no training.
 */
export function rollLiftWeeks(
  state: ProgramState,
  profile: UserProfile,
  todayWeekKey: string,
  /** The recent saved runs, null when they weren't read (`raceNotRun`). */
  recentRuns: readonly DatedRun[] | null = null
): RolledOver {
  if (weekRolloverAnchor(state, profile)?.side !== "lift") {
    return { state, weeks: 0 };
  }
  let rolling = state;
  let weeks = 0;
  while (weeks < MAX_ROLLOVER_WEEKS) {
    const current = rolling.liftWeekKey;
    if (!current || current >= todayWeekKey) break;
    const nextKey = localWeekKey(addLocalDays(parseLocalDate(current), 7));
    // An easier week on runs this plan no longer moves (a race plan
    // waiting for its ending) goes with the week too (`reductionWeek.ts`).
    rolling = withoutPassedReductions(
      advanceLiftWeek(rolling, profile, nextKey, null, recentRuns),
      nextKey
    );
    weeks++;
  }
  return { state: rolling, weeks };
}
