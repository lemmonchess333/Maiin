import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { startDayKey } from "@/lib/startDay";
import {
  isLongRunTemplate,
  isRunWalkTemplateId,
  NEW_RUNNER_LONG_RUN_IDS,
  RETIRED_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  sameTimeOnFeetFamily,
  RUN_WALK_TEMPLATE_IDS,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { qualityRungsFor } from "@/lib/planDeloadWeek";
import { plannedRunMinutes } from "./runTimeLimits";
import {
  DONE_WEEK_RUNS,
  hasSavedRuns,
  isWeekDone,
  LONGEST_RECENT_RUN_DAYS,
  type DatedRun,
} from "./layoffDetection";
import {
  leftOffAfterWeek,
  nextStarterStage,
  STARTER_STAGES,
  starterNewRunnerUntil,
  weekKeyAfter,
} from "./starterPlan";
import type { RunPlan, RunWalkProgress, ScheduledRunDay } from "./programTypes";

/**
 * A new runner's first weeks (Run20 (5)): no tempo or intervals in them, so
 * they build the running itself, and each runs as run-walk (NHS Couch to 5K).
 * The evidence puts structured quality after a novice's first four to six
 * weeks, with strides allowed (running-evidence, Daniels); six is a Tropos
 * heuristic inside that range.
 */
export const NEW_RUNNER_WEEKS = 6;

/**
 * Run24 (8), deep dive D6: a block begun as a new runner holds no tempo or
 * intervals until the runner has run this long in one go, the lower end of
 * the lock's 40 to 45 minutes (a Tropos heuristic). A run-walk session never
 * reaches it: the ladder's longest is half an hour.
 */
export const BEGINNER_QUALITY_RUN_MINUTES = 40;

/**
 * The week a beginner's block may first hold quality (Run24 (8)): the week
 * after the earliest counted run of `BEGINNER_QUALITY_RUN_MINUTES` or more
 * among `runs`, as a week key. Null while there is none. The earliest one the
 * runs reach, so a long-past first one reads later than it was, which only
 * starts the ladders lower.
 */
export function beginnerQualityWeek(
  runs: readonly DatedRun[] | null | undefined
): string | null {
  let first: string | null = null;
  for (const run of runs ?? []) {
    if (!run.date || !isVolumeEligible(run)) continue;
    if (secondsInOneGo(run) < BEGINNER_QUALITY_RUN_MINUTES * 60) continue;
    if (first === null || run.date < first) first = run.date;
  }
  return first === null
    ? null
    : localWeekKey(addLocalDays(parseLocalDate(first), 7));
}

/**
 * A beginner's first quality week as a plan keeps it (Run24 (8)): the week
 * kept (`RaceBlockInputs.qualityFrom`, `RunPlan.qualityFrom`), unless the
 * runs read now show an earlier one; the runs' alone with none kept, and
 * null while neither has one. The runs read are the latest 20, so read
 * again each week the week moved on with them: a runner of five runs a
 * week, with a 40-minute run every week, was held at each ladder's first
 * rung for good, and a week whose runs couldn't be read held no quality
 * (engine audit, 1 December 2026, H11).
 */
export function keptBeginnerQualityWeek(
  kept: unknown,
  runs: readonly DatedRun[] | null | undefined
): string | null {
  const read = runs ? beginnerQualityWeek(runs) : null;
  const held = isDateKey(kept) ? kept : null;
  return held !== null && (read === null || held <= read) ? held : read;
}

/** The longest run of each run-walk session, by its template: seconds. */
const RUN_WALK_LONGEST_RUN_S: ReadonlyMap<string, number> = new Map(
  RUN_TEMPLATES.flatMap((template) => {
    const runSecs = template.config?.runWalk?.runSecs;
    return runSecs?.length ? [[template.id, Math.max(...runSecs)]] : [];
  })
);

/** The seconds a run was run in one go: a run-walk session's longest run,
 *  not its whole time with the walks. The starter's last session, "Run 30
 *  min", is 40 minutes with its walks, and read whole it passed as the
 *  40 minutes in one go (engine audit, 30 November 2026, running 6). */
function secondsInOneGo(run: DatedRun): number {
  const duration = run.duration ?? 0;
  const longest = run.templateId
    ? RUN_WALK_LONGEST_RUN_S.get(run.templateId)
    : undefined;
  return longest === undefined ? duration : Math.min(duration, longest);
}

/**
 * Run24 (8): whether the runner came through the starter goal, finished or
 * ended for a race. The starter's last stage is 30 minutes in one go, so
 * the plan they take next is a new runner's in this: no tempo or 1 km reps
 * until a run of 40 minutes in one go (`beginnerQualityWeek`), as a plan
 * begun inside setup's first weeks holds. Their first weeks themselves are
 * over (`starterNewRunnerUntil`), so the run-walk weeks and the spaced days
 * are not theirs again (engine audit, 30 November 2026, running 6).
 */
export function cameThroughStarter(
  profile: NewRunnerProfile | null | undefined
): boolean {
  const starter = profile?.starterGoal;
  return !!(starter?.finishedOn || starter?.endedOn);
}

/**
 * The profile's fields a new runner's first weeks are read from: setup's
 * answer, and the days setup finished and the account began. Written out
 * rather than picked from `UserProfile`, so the plan's generator can read
 * this module without importing auth, which reaches the generator through
 * the Run screen's modules.
 */
export interface NewRunnerProfile {
  runFrequency?: string;
  createdAt?: unknown;
  onboardingCompletedAt?: unknown;
  /** Run9's starter goal: once over, where a race plan's first weeks start. */
  starterGoal?: {
    finishedOn?: string;
    endedOn?: string;
    stage?: number;
  } | null;
}

/**
 * The day a new runner's first weeks end, counted from the day they began:
 * setup's "New to running" (`runFrequency: "new"`). Null for anyone else, or
 * while the day they began isn't known.
 */
export function newRunnerUntil(
  runFrequency: string | undefined,
  startKey: string | null | undefined
): string | null {
  if (runFrequency !== "new" || !startKey) return null;
  return localDateString(
    addLocalDays(parseLocalDate(startKey), NEW_RUNNER_WEEKS * 7)
  );
}

/**
 * `newRunnerUntil` for a stored profile. Setup counts from the day it
 * finishes, so a plan made later counts from that day too: the server stamps
 * it as `onboardingCompletedAt`. Someone can sign up and finish setup weeks
 * later, and they began running then. Until the stamp comes back from the
 * server, and on a profile set up before it was kept, the day the account
 * began (`createdAt`), which is setup's day for nearly everyone.
 */
export function profileNewRunnerUntil(
  profile: NewRunnerProfile | null | undefined
): string | null {
  // A starter goal that is over says how far the running got, which the
  // calendar does not: finished, the 30 minutes; ended for a race, the
  // stage it reached (`starterNewRunnerUntil`). This holds whatever setup's
  // answer was.
  const starter = profile?.starterGoal;
  const over = starter?.finishedOn
    ? { day: starter.finishedOn, stage: STARTER_STAGES }
    : starter?.endedOn
      ? { day: starter.endedOn, stage: starter.stage ?? 1 }
      : null;
  if (over)
    return starterNewRunnerUntil(
      over.stage,
      localWeekKey(parseLocalDate(over.day))
    );
  return newRunnerUntil(
    profile?.runFrequency,
    startDayKey(profile?.onboardingCompletedAt) ??
      startDayKey(profile?.createdAt)
  );
}

/** A date `weeks` weeks after `day`. */
const weeksLater = (day: string, weeks: number) =>
  localDateString(addLocalDays(parseLocalDate(day), weeks * 7));

const isDateKey = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Whether a stored value is a run-walk ladder's progress
 *  (`RunWalkProgress`). */
export function isRunWalkProgress(value: unknown): value is RunWalkProgress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as RunWalkProgress;
  return (
    isDateKey(v.until) &&
    isDateKey(v.stageStartedWeek) &&
    isDateKey(v.weighedTo) &&
    (v.repeatWeek === undefined || isDateKey(v.repeatWeek)) &&
    (v.leftOff === undefined || Number.isInteger(v.leftOff)) &&
    (v.buildFrom === undefined || isDateKey(v.buildFrom))
  );
}

/**
 * Eng1 call 14 (owner, 28 November 2026; Run20 (5) changed): the run-walk
 * ladder moved on by the weeks done, from `progress` to the week starting
 * `weekKey`, as the starter goal's does (`nextStarterStage`): each week
 * before it not yet weighed is weighed by `runs` (the saved runs, and the
 * runs marked done by hand). A week at a stage with two days run in full
 * (`countsForLadder`) moves the ladder on, so the day the first weeks end
 * stays where it was; a week short of them repeats its stage, a week later;
 * the week that makes three in a row with no run steps it back
 * (`stageAfterBreak`), as many weeks later as the stages and one more, and a
 * longer break again. A week
 * the runner asked to do again (`repeatWeek`, E2) is not weighed: the week
 * after it holds its stage, or its minutes once the build is on
 * (`weekRepeated`). Other weeks from the day the run-walk weeks end move
 * nothing here: the build after them is held to the runs done
 * (`newRunnerBuildFrom`). `runs` null: the runs couldn't be
 * read, and nothing is weighed, so a later read weighs those weeks.
 */
export function advanceRunWalk(
  progress: RunWalkProgress,
  weekKey: string,
  runs: readonly DatedRun[] | null
): RunWalkProgress {
  let at = progress;
  while (at.weighedTo < weekKey) {
    const week = at.weighedTo;
    if (at.repeatWeek === week) {
      at = weekRepeated(at);
      continue;
    }
    if (!runs) break;
    const next = localWeekKey(addLocalDays(parseLocalDate(week), 7));
    const stage = runWalkStage(week, at.until);
    if (stage === null) {
      at = { ...at, weighedTo: next };
      continue;
    }
    const step = nextStarterStage(stage, week, runs, at.stageStartedWeek);
    const leftOff = leftOffAfterWeek(
      stage,
      step.stage,
      at.leftOff,
      week,
      runs,
      at.stageStartedWeek
    );
    at = {
      // A stage done leaves the day where it was; one held is a week later,
      // and each stage back a week more.
      until:
        step.stage > stage
          ? at.until
          : weeksLater(at.until, 1 + stage - step.stage),
      stageStartedWeek: step.stage === stage ? at.stageStartedWeek : next,
      weighedTo: next,
      ...(leftOff === undefined ? {} : { leftOff }),
    };
  }
  return at;
}

/** A run-walk ladder past the week asked for again (`repeatWeek`), which it
 *  stands at: that week's stage once more, counted afresh, or its minutes
 *  once the build is on. Both count from `until`, or the build from the day
 *  the runs have moved it to (`buildFrom`, A3), so both move with it. */
function weekRepeated(progress: RunWalkProgress): RunWalkProgress {
  const next = weekKeyAfter(progress.weighedTo, 1);
  return {
    until: weeksLater(progress.until, 1),
    stageStartedWeek: next,
    weighedTo: next,
    ...(progress.buildFrom
      ? { buildFrom: weeksLater(progress.buildFrom, 1) }
      : {}),
  };
}

/**
 * Where a new runner's run-walk ladder stands in the week starting
 * `weekKey` (Eng1 call 14): the plan's stored progress (`stored`), or one
 * begun this week from the calendar's day (`calendarUntil`,
 * `profileNewRunnerUntil`), moved on by the weeks done before it whose runs
 * were read by `runsReadOn` (`advanceRunWalk`). Its day is never before the
 * calendar's: the ladder can't be done faster than a stage a week. Null for
 * anyone who isn't new to running (`calendarUntil` null).
 */
export function runWalkProgressFor(input: {
  stored: unknown;
  calendarUntil: string | null | undefined;
  weekKey: string;
  runsReadOn: string;
  /** The recent saved runs, null when they couldn't be read. */
  runs: readonly DatedRun[] | null;
  /** The plan's run days a week, which a done week is counted by. */
  runDays?: number;
}): RunWalkProgress | null {
  const { calendarUntil, weekKey } = input;
  if (!calendarUntil) return null;
  const start: RunWalkProgress = isRunWalkProgress(input.stored)
    ? input.stored
    : { until: calendarUntil, stageStartedWeek: weekKey, weighedTo: weekKey };
  // The weeks wholly behind the day the runs were read.
  const readWeek = localWeekKey(parseLocalDate(input.runsReadOn));
  const weighed = advanceRunWalk(
    start,
    readWeek < weekKey ? readWeek : weekKey,
    input.runs
  );
  // The weeks ahead of the day the runs were read know this one repeats.
  const moved =
    weighed.repeatWeek === weighed.weighedTo && weighed.weighedTo < weekKey
      ? weekRepeated(weighed)
      : weighed;
  const progress =
    moved.until < calendarUntil ? { ...moved, until: calendarUntil } : moved;
  // A week ahead of the runs read builds on by the calendar, as if followed.
  const buildFrom =
    input.runs && readWeek >= weekKey
      ? newRunnerBuildFrom(progress, weekKey, input.runs, input.runDays)
      : progress.buildFrom;
  return buildFrom === undefined ? progress : { ...progress, buildFrom };
}

/** How long after the run-walk weeks a new runner's build is held to the runs
 *  done: half a year. Someone a year in who comes back from a break is any
 *  runner coming back. A Tropos heuristic. */
const NEW_RUNNER_BUILD_WEEKS = 26;

/** A run a few seconds short of its minutes has done them (19:40 of a 20
 *  minute run), as a rung of the long run's ladder is done at 95%
 *  (`DONE_RUNG_SHARE`). */
const DONE_MINUTES = 1 / 0.95;

/**
 * A3: the most minutes the runs done say a new runner's run may take in the
 * week starting `weekKey`: the longest run in one go of the 30 days before
 * it (`LONGEST_RECENT_RUN_DAYS`) and `NEW_RUNNER_BUILD_MINUTES` more. A
 * second done week that ran it as long adds five again, which is the
 * calendar's own climb for someone who follows the plan: 20 minutes twice,
 * then 30. No more than that: weeks whose long run was missed took the
 * minutes ten past anything they had run, and more each week. One
 * week missed adds nothing, so its minutes come again, as a missed week of
 * the ladder does; after two or more the five are all. Never under the
 * run-walk ladder's last 20 minutes and five.
 */
function minutesTheRunsAllow(
  runs: readonly DatedRun[],
  weekKey: string,
  runDays: number
): number {
  const weekBefore = (key: string) =>
    localDateString(addLocalDays(parseLocalDate(key), -7));
  const from = localDateString(
    addLocalDays(parseLocalDate(weekKey), -LONGEST_RECENT_RUN_DAYS)
  );
  const lastWeek = weekBefore(weekKey);
  const runningOn = [lastWeek, weekBefore(lastWeek)].some((key) =>
    isWeekDone(runs, key, runDays)
  );
  const goneFor = (run: DatedRun) => (secondsInOneGo(run) / 60) * DONE_MINUTES;
  /** The done weeks from `week` to the one before this whose longest run was
   *  as long as `minutes`. */
  const doneSince = (week: string, minutes: number) => {
    let count = 0;
    for (let key = lastWeek; key >= week; key = weekBefore(key)) {
      const end = weekKeyAfter(key, 1);
      if (
        isWeekDone(runs, key, runDays) &&
        runs.some(
          (run) =>
            run.date &&
            run.date >= key &&
            run.date < end &&
            isVolumeEligible(run) &&
            goneFor(run) >= minutes / DONE_MINUTES
        )
      )
        count += 1;
    }
    return count;
  };
  let most = FINAL_RUN_WALK_MINUTES + NEW_RUNNER_BUILD_MINUTES;
  for (const run of runs) {
    if (!run?.date || !isVolumeEligible(run)) continue;
    if (run.date < from || run.date >= weekKey) continue;
    const minutes = Math.max(FINAL_RUN_WALK_MINUTES, goneFor(run));
    const weeks = runningOn
      ? Math.min(
          2,
          Math.max(
            1,
            doneSince(localWeekKey(parseLocalDate(run.date)), goneFor(run))
          )
        )
      : 1;
    most = Math.max(most, minutes + NEW_RUNNER_BUILD_MINUTES * weeks);
  }
  return most;
}

/**
 * A3: the day a new runner's build counts from in the week starting
 * `weekKey`: the day the run-walk weeks end, moved on whole weeks until its
 * minutes are no more than the runs done allow (`minutesTheRunsAllow`), so
 * the build goes on from what was run, as the ladder before it does
 * (Eng1 call 14). It went by the calendar: six weeks away in the week after
 * the ladder, and the week back held 6 km, 51 minutes at 8:30 /km, for
 * someone whose longest run ever was 20. Only while the runs allow no more
 * than the build's window (`BEGINNER_QUALITY_RUN_MINUTES`): past it the long
 * run's own climb reads the runs done. With no saved runs at all the
 * calendar stands (Eng1 call 13 STATUS), and so it does half a year on
 * (`NEW_RUNNER_BUILD_WEEKS`). Undefined where nothing has moved it.
 */
function newRunnerBuildFrom(
  progress: RunWalkProgress,
  weekKey: string,
  runs: readonly DatedRun[],
  runDays: number = DONE_WEEK_RUNS
): string | undefined {
  const { until, buildFrom } = progress;
  const minutes = newRunnerBuildMinutes(weekKey, until, buildFrom);
  if (
    minutes === null ||
    !hasSavedRuns(runs) ||
    weekKey >= weeksLater(until, NEW_RUNNER_BUILD_WEEKS)
  )
    return buildFrom;
  const allowed = minutesTheRunsAllow(runs, weekKey, runDays);
  if (allowed >= minutes || allowed >= BEGINNER_QUALITY_RUN_MINUTES + 5)
    return buildFrom;
  return weeksLater(
    buildFrom ?? until,
    Math.ceil((minutes - allowed) / NEW_RUNNER_BUILD_MINUTES)
  );
}

/**
 * A3: this week's runs, with the long run on `longDay` saying the run it
 * starts from (`trainingBasis`, "build") in the first week of running after
 * a break the build was held for: the longest of the 30 days before it, in
 * minutes. A week that doesn't start from one, because the 30 days hold none
 * or it repeats the week missed, says nothing.
 */
export function withBuildStart(
  week: ScheduledRunDay[],
  input: {
    weekKey: string;
    longDay: number | null;
    progress: Pick<RunWalkProgress, "until" | "buildFrom"> | null;
    runs: readonly DatedRun[] | null;
    runDays: number;
    /** The day the runs were read, "YYYY-MM-DD". */
    readOn: string;
  }
): ScheduledRunDay[] {
  const { weekKey, progress, runs } = input;
  if (!progress?.buildFrom || !runs) return week;
  const minutes = newRunnerBuildMinutes(
    weekKey,
    progress.until,
    progress.buildFrom
  );
  const lastWeek = localDateString(addLocalDays(parseLocalDate(weekKey), -7));
  if (minutes === null || isWeekDone(runs, lastWeek, input.runDays))
    return week;
  const from = localDateString(
    addLocalDays(parseLocalDate(weekKey), -LONGEST_RECENT_RUN_DAYS)
  );
  const longest = Math.round(
    Math.max(
      0,
      ...runs
        .filter(
          (run) =>
            !!run?.date &&
            isVolumeEligible(run) &&
            run.date >= from &&
            run.date < weekKey
        )
        .map(secondsInOneGo)
    ) / 60
  );
  if (
    longest < FINAL_RUN_WALK_MINUTES ||
    minutes > longest + NEW_RUNNER_BUILD_MINUTES
  )
    return week;
  return week.map((row) =>
    row.dayIndex !== input.longDay ||
    row.type === "race" ||
    row.trainingBasis ||
    row.completed ||
    row.userOverride ||
    (row.status && row.status !== "planned")
      ? row
      : {
          ...row,
          trainingBasis: {
            originalTemplateId: row.templateId,
            confirmedAt: input.readOn,
            reason: "build" as const,
            minutes: longest,
          },
        }
  );
}

/**
 * The day a new runner's first weeks end for a plan (Eng1 call 14): its
 * run-walk ladder's, moved on the weeks done (`RaceBlockInputs.runWalk`,
 * `RunPlan.runWalk`), else the calendar's (`profileNewRunnerUntil`). Every
 * reader of a plan's first weeks reads it here, so the week given, the
 * easier week and the plan's checks agree.
 */
export function planNewRunnerUntil(
  profile: NewRunnerProfile | null | undefined,
  runPlan: Pick<RunPlan, "blockInputs" | "runWalk"> | null | undefined
): string | null {
  const calendar = profileNewRunnerUntil(profile);
  if (!calendar) return null;
  const stored = runPlan?.blockInputs?.runWalk ?? runPlan?.runWalk;
  return isRunWalkProgress(stored) && stored.until > calendar
    ? stored.until
    : calendar;
}

/** A3: the day a new runner's build counts from for a plan
 *  (`newRunnerBuildFrom`), where the runs done have moved it past the end of
 *  the run-walk weeks; undefined where they haven't. */
export function planNewRunnerBuildFrom(
  runPlan: Pick<RunPlan, "blockInputs" | "runWalk"> | null | undefined
): string | undefined {
  const stored = runPlan?.blockInputs?.runWalk ?? runPlan?.runWalk;
  return isRunWalkProgress(stored) ? stored.buildFrom : undefined;
}

/** The run-walk ladder's stage, 1 to its last, in the week starting
 *  `weekKey` for first weeks that end on `until`; null from that day on. */
export function runWalkStage(
  weekKey: string,
  until: string | null | undefined
): number | null {
  const id = runWalkTemplateIdForWeek(weekKey, until);
  return id === null
    ? null
    : (RUN_WALK_TEMPLATE_IDS as readonly string[]).indexOf(id) + 1;
}

/**
 * The run-walk session for a new runner's week starting `weekKey` (Run20
 * (5)): every run in a week that starts before `until` is that week's
 * session on the run-walk ladder (`RUN_WALK_TEMPLATE_IDS`). It counts back
 * from `until`, so the ladder's last session falls in the first weeks' last
 * week, and a part week at the very start repeats the first session. Null
 * from `until` on, and for anyone who isn't new to running.
 */
export function runWalkTemplateIdForWeek(
  weekKey: string,
  until: string | null | undefined
): string | null {
  if (!until || !weekKey || weekKey >= until) return null;
  // This week and each after it, to the one holding the last of the days.
  const lastDay = localDateString(addLocalDays(parseLocalDate(until), -1));
  const weeksLeft = wholeWeeksBetween(weekKey, lastDay) + 1;
  const stage = Math.max(1, RUN_WALK_TEMPLATE_IDS.length + 1 - weeksLeft);
  return RUN_WALK_TEMPLATE_IDS[stage - 1];
}

/**
 * How many minutes a new runner's runs grow by each week once the run-walk
 * weeks are over. The evidence's novice convention is about 5–10 minutes a
 * run every 1–3 weeks (running-evidence §5, easy running); five a week is a
 * Tropos heuristic inside it.
 */
export const NEW_RUNNER_BUILD_MINUTES = 5;

/** A run-walk session's longest run without a walk, in minutes. */
function longestRunWalkMinutes(templateId: string | undefined): number {
  return (
    Math.max(
      0,
      ...(RUN_TEMPLATES.find((t) => t.id === templateId)?.config.runWalk
        ?.runSecs ?? [])
    ) / 60
  );
}

/** The run-walk ladder's last run, non-stop: 20 minutes. */
const FINAL_RUN_WALK_MINUTES = longestRunWalkMinutes(
  RUN_WALK_TEMPLATE_IDS.at(-1)
);

/**
 * The most minutes each of a new runner's runs takes in the week starting
 * `weekKey`, once the run-walk weeks are over: the ladder's last 20 minutes,
 * and `NEW_RUNNER_BUILD_MINUTES` more each week after it. Run-walk ends in
 * 20 minutes non-stop, and the race plan's own weeks go on building under
 * it, so without this a 10K ten weeks out asked for a 55-minute long run the
 * week after. The weeks count from `buildFrom` where the runs done have
 * moved it past the ladder's end (`newRunnerBuildFrom`), and a week before
 * that day holds the ladder's last 20. Null in the run-walk weeks, and for
 * anyone else.
 */
export function newRunnerBuildMinutes(
  weekKey: string,
  until: string | null | undefined,
  buildFrom?: string | null
): number | null {
  if (!until || !weekKey || weekKey < until) return null;
  const from = buildFrom && buildFrom > until ? buildFrom : until;
  const weeksAfter = weekKey < from ? 0 : wholeWeeksBetween(from, weekKey) + 1;
  return FINAL_RUN_WALK_MINUTES + NEW_RUNNER_BUILD_MINUTES * weeksAfter;
}

/**
 * The longest a new runner's run goes without a walk in the week starting
 * `weekKey`: that week's run-walk session's longest run in the first weeks
 * (a minute in the first, 20 in the last), then the minutes the running has
 * built to (`newRunnerBuildMinutes`), the most any run that week takes. It
 * only rises from one week to the next. Null for anyone who isn't new to
 * running.
 */
export function newRunnerLongestRunMinutes(
  weekKey: string,
  until: string | null | undefined,
  buildFrom?: string | null
): number | null {
  const runWalkId = runWalkTemplateIdForWeek(weekKey, until);
  return runWalkId
    ? longestRunWalkMinutes(runWalkId)
    : newRunnerBuildMinutes(weekKey, until, buildFrom);
}

/**
 * Whether a new runner's long run is still held to the minutes their
 * running has built to in the week starting `weekKey`: the window Run20 (5)
 * and Run24 (8) give a new runner, their run-walk weeks and then the build
 * until it reaches `BEGINNER_QUALITY_RUN_MINUTES` in one go. Past it the
 * long run climbs the plan's own long-run ladder a rung at a time from
 * where the window left it, in minutes at the runner's pace, so a marathon's
 * grows to what the race needs: held to the build's five minutes a week for
 * the whole block, a new runner's marathon long run peaked at 8 km. The
 * other runs go on building (`newRunnerBuildMinutes`). False for anyone who
 * isn't new to running.
 */
export function newRunnerHoldsLongRun(
  weekKey: string,
  until: string | null | undefined,
  buildFrom?: string | null
): boolean {
  const most = newRunnerLongestRunMinutes(weekKey, until, buildFrom);
  return most !== null && most <= BEGINNER_QUALITY_RUN_MINUTES;
}

/**
 * The highest rung of a long-run ladder a new runner's long run may be on
 * in the week starting `weekKey` while the window holds it
 * (`newRunnerHoldsLongRun`): the last rung whose minutes, in
 * `rungMinutes` at the runner's pace, fit the most a run takes that week
 * (`newRunnerLongestRunMinutes`), or -1 where none does, as in the run-walk
 * weeks. A plan's long-run climb holds there through the window, so the
 * week after it climbs one rung from what the runner has run, not from
 * where the plan's ramp got to while they were walking. Null once the
 * window is over, and for anyone else.
 */
export function newRunnerLongRungCap(
  weekKey: string,
  until: string | null | undefined,
  rungMinutes: readonly number[],
  buildFrom?: string | null
): number | null {
  if (!newRunnerHoldsLongRun(weekKey, until, buildFrom)) return null;
  const most = newRunnerLongestRunMinutes(weekKey, until, buildFrom) ?? 0;
  let rung = -1;
  rungMinutes.forEach((minutes, i) => {
    // A rung's minutes come back through its km, a hair off.
    if (minutes <= most + 0.01) rung = i;
  });
  return rung;
}

/** A3: how much longer a new runner's long run gets a week, in minutes at
 *  their own pace: about 10, the size of the step their other runs take
 *  from one easy run to the next. A Tropos heuristic: no trial sets it. */
const NEW_RUNNER_LONG_STEP_MINUTES = 10;

/** One long run of a new runner's ladder: its km, and its minutes. */
export interface NewRunnerLongRun {
  id: string;
  km: number;
  minutes: number;
}

/**
 * A3: the long runs a new runner's first plan climbs, a rung a week, at the
 * easy pace the plan is sized at (`paceSPerKm`; the templates' own minutes
 * without one). Each rung is about `NEW_RUNNER_LONG_STEP_MINUTES` past the
 * one before it: easy runs by time until 6 km fits, then 1 km at a time for
 * someone whose 2 km takes well over ten minutes, on 7 and 9 km
 * (`NEW_RUNNER_LONG_RUN_IDS`), and never more than the plans' own 2 km. On
 * the plans' ladder a runner at 10:00 /km went 40, 60, 80, 100, 120 minutes.
 * A half's and a marathon's plan keeps the plans' ladder (`newRunnerBlock`
 * in the scheduler says why).
 *
 * For a 5K or a 10K the ladder ends at the race's distance, or at
 * `BEGINNER_QUALITY_RUN_MINUTES` where that is longer, the run that opens
 * faster running. Higdon's Novice 10K tops out at 5.5 miles, 8.9 km
 * (halhigdon.com, read 23 December 2026); at 10:00 /km the plan's 12 km took
 * two hours, where the race takes 100 minutes.
 */
export function newRunnerLongRuns(
  tiers: readonly { id: string; km: number; minutes: number }[],
  paceSPerKm: number | null | undefined,
  /** The race's distance, or the one a goal with no race date builds to;
   *  null for a goal with none. */
  distance: string | null
): NewRunnerLongRun[] {
  const mostKm = distance === "5k" ? 5 : distance === "10k" ? 10 : null;
  const pace = paceSPerKm && paceSPerKm > 0 ? paceSPerKm : null;
  const known = new Set(tiers.map((tier) => tier.id));
  const long = RUN_TEMPLATES.filter(
    (t) => known.has(t.id) || NEW_RUNNER_LONG_RUN_IDS.has(t.id)
  )
    .map((t) => {
      const km = t.config.targetDistanceKm!;
      return {
        id: t.id,
        km,
        minutes: pace ? (km * pace) / 60 : t.estimatedDuration,
      };
    })
    .sort((a, b) => a.km - b.km);
  const fits = (run: NewRunnerLongRun) =>
    mostKm === null ||
    run.km <= mostKm ||
    run.minutes <= BEGINNER_QUALITY_RUN_MINUTES;
  const kmOf = (minutes: number) =>
    pace ? (minutes * 60) / pace : (minutes * long[0].km) / long[0].minutes;
  const ladder = NEW_RUNNER_EASY_RUNGS.map((minutes): NewRunnerLongRun => ({
    id: `easy_${String(minutes)}`,
    km: kmOf(minutes),
    minutes,
    // An easy run within three minutes of 6 km is the 6 km run.
  })).filter((run) => fits(run) && run.minutes <= long[0].minutes - 3);
  const offStep = (run: NewRunnerLongRun, from: NewRunnerLongRun) =>
    Math.abs(run.minutes - from.minutes - NEW_RUNNER_LONG_STEP_MINUTES);
  for (let at = 0; at < long.length && fits(long[at]);) {
    ladder.push(long[at]);
    const next = long.findIndex(
      (run, i) =>
        i > at &&
        fits(run) &&
        // The nearest to a step: the next, unless the one after is nearer.
        !(
          long[i + 1] &&
          fits(long[i + 1]) &&
          long[i + 1].km - long[at].km <= 2 &&
          offStep(long[i + 1], long[at]) <= offStep(run, long[at])
        )
    );
    if (next < 0) break;
    at = next;
  }
  return ladder;
}

/** The easy runs by time under the first long run of a new runner's ladder,
 *  in minutes: every 10 from the run-walk ladder's last 20. */
const NEW_RUNNER_EASY_RUNGS = [20, 30, 40, 50, 60] as const;

/** The shortest easy run a new runner's plan ends with strides, in minutes:
 *  the first weeks past the run-walk ladder hold runs of 20 and 25. A Tropos
 *  heuristic. */
const STRIDES_FROM_MINUTES = 30;

/**
 * The template a new runner's run takes in the week starting `weekKey`
 * (Run20 (5)), or null when it keeps its own: that week's run-walk session
 * in the first weeks, then, while the running builds, the longest template
 * of the run's own kind that fits the week's minutes
 * (`newRunnerBuildMinutes`) at the runner's pace (`easyPaceSPerKm`, the
 * template's minutes without one), or else the longest easy run that does.
 * A tempo or intervals session's own kind is a smaller dose of itself, the
 * deload's rungs (`DELOAD_LADDERS`): 6 × 1K cut to 8 × 400 is another
 * session. The race is always the race, and a long run past the window
 * (`newRunnerHoldsLongRun`) is the plan's own. The build stops on its own
 * once the plan's runs fit.
 */
export function newRunnerTemplate(
  templateId: string,
  weekKey: string,
  until: string | null | undefined,
  easyPaceSPerKm?: number | null,
  buildFrom?: string | null
): RunTemplate | null {
  const original = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!original || original.type === "race") return null;
  const runWalkId = runWalkTemplateIdForWeek(weekKey, until);
  if (runWalkId) return RUN_TEMPLATES.find((t) => t.id === runWalkId) ?? null;
  if (
    isLongRunTemplate(original) &&
    !newRunnerHoldsLongRun(weekKey, until, buildFrom)
  )
    return null;
  const most = newRunnerBuildMinutes(weekKey, until, buildFrom);
  const minutes = (t: RunTemplate) => plannedRunMinutes(t, easyPaceSPerKm);
  if (most === null || minutes(original) <= most) return null;
  const fitting = RUN_TEMPLATES.filter(
    (t) =>
      t.type !== "race" &&
      !isRunWalkTemplateId(t.id) &&
      !RETIRED_RUN_TEMPLATE_IDS.has(t.id) &&
      !t.config.timeTrial &&
      // B2 gave a small week of someone who runs already strides in a run of
      // 20 minutes. A new runner's first unbroken weeks stay plain.
      !(t.config.strides && t.estimatedDuration < STRIDES_FROM_MINUTES) &&
      // Run26 (2): time on feet stays time on feet, a back-to-back a
      // back-to-back, and no other run becomes either.
      (sameTimeOnFeetFamily(original, t) ||
        (!t.config.timeOnFeet && t.type === "easy")) &&
      minutes(t) <= most
  ).sort((a, b) => minutes(b) - minutes(a) || a.id.localeCompare(b.id));
  const rungs = qualityRungsFor(original);
  return (
    fitting.find((t) =>
      rungs !== null
        ? rungs.includes(t.id)
        : t.type === original.type &&
          Boolean(t.config.strides) === Boolean(original.config.strides) &&
          // Run24 (8): pick-ups stay pick-ups, as strides stay strides.
          Boolean(t.config.pickUps) === Boolean(original.config.pickUps) &&
          // Run24 (5): nor does a plain long run gain race-pace blocks.
          !t.config.racePaceBlocks
    ) ??
    fitting.find(
      (t) => t.type === "easy" && !t.config.strides && !t.config.pickUps
    ) ??
    null
  );
}
