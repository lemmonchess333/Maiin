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
  RETIRED_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  sameTimeOnFeetFamily,
  RUN_WALK_TEMPLATE_IDS,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { qualityRungsFor } from "@/lib/planDeloadWeek";
import { plannedRunMinutes } from "./runTimeLimits";
import type { DatedRun } from "./layoffDetection";
import {
  leftOffAfterWeek,
  nextStarterStage,
  STARTER_STAGES,
  starterNewRunnerUntil,
  weekKeyAfter,
} from "./starterPlan";
import type { RunPlan, RunWalkProgress } from "./programTypes";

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
    (v.leftOff === undefined || Number.isInteger(v.leftOff))
  );
}

/**
 * Eng1 call 14 (owner, 28 November 2026; Run20 (5) changed): the run-walk
 * ladder moved on by the weeks done, from `progress` to the week starting
 * `weekKey`, as the starter goal's does (`nextStarterStage`): each week
 * before it not yet weighed is weighed by `runs` (the saved runs, and the
 * runs marked done by hand). A week at a stage with two days run in full
 * (`countsForLadder`) moves the ladder on, so the day the first weeks end
 * stays where it was; a week short of them repeats its stage, a week later; the week that makes three
 * in a row with no run steps it back (`stageAfterBreak`), as many weeks later
 * as the stages and one more, and a longer break again. A week the runner asked to do again
 * (`repeatWeek`, E2) is not weighed: the week after it holds its stage, or
 * its minutes once the build is on (`weekRepeated`). Other weeks from the
 * day the run-walk weeks end move nothing: the build after them counts from
 * that day (`newRunnerBuildMinutes`). `runs` null: the runs couldn't be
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
 *  once the build is on. Both count from `until`, so both move with it. */
function weekRepeated(progress: RunWalkProgress): RunWalkProgress {
  const next = weekKeyAfter(progress.weighedTo, 1);
  return {
    until: weeksLater(progress.until, 1),
    stageStartedWeek: next,
    weighedTo: next,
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
  return moved.until < calendarUntil
    ? { ...moved, until: calendarUntil }
    : moved;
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
 * week after. Null in the run-walk weeks, and for anyone else.
 */
export function newRunnerBuildMinutes(
  weekKey: string,
  until: string | null | undefined
): number | null {
  if (!until || !weekKey || weekKey < until) return null;
  const weeksAfter = wholeWeeksBetween(until, weekKey) + 1;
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
  until: string | null | undefined
): number | null {
  const runWalkId = runWalkTemplateIdForWeek(weekKey, until);
  return runWalkId
    ? longestRunWalkMinutes(runWalkId)
    : newRunnerBuildMinutes(weekKey, until);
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
  until: string | null | undefined
): boolean {
  const most = newRunnerLongestRunMinutes(weekKey, until);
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
  rungMinutes: readonly number[]
): number | null {
  if (!newRunnerHoldsLongRun(weekKey, until)) return null;
  const most = newRunnerLongestRunMinutes(weekKey, until) ?? 0;
  let rung = -1;
  rungMinutes.forEach((minutes, i) => {
    if (minutes <= most) rung = i;
  });
  return rung;
}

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
  easyPaceSPerKm?: number | null
): RunTemplate | null {
  const original = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!original || original.type === "race") return null;
  const runWalkId = runWalkTemplateIdForWeek(weekKey, until);
  if (runWalkId) return RUN_TEMPLATES.find((t) => t.id === runWalkId) ?? null;
  if (isLongRunTemplate(original) && !newRunnerHoldsLongRun(weekKey, until))
    return null;
  const most = newRunnerBuildMinutes(weekKey, until);
  const minutes = (t: RunTemplate) => plannedRunMinutes(t, easyPaceSPerKm);
  if (most === null || minutes(original) <= most) return null;
  const fitting = RUN_TEMPLATES.filter(
    (t) =>
      t.type !== "race" &&
      !isRunWalkTemplateId(t.id) &&
      !RETIRED_RUN_TEMPLATE_IDS.has(t.id) &&
      !t.config.timeTrial &&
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
