/**
 * How long has the runner actually been away?
 *
 * THE GAP THIS FILLS. `RacePlanV2Input` described the RACE (distance, date,
 * weeks remaining) and the user's static PREFERENCES (`RunTuning`), but
 * nothing about what they had actually run. So the plan derived entirely from
 * weeks-to-race and could not tell a runner who trained ten weeks from one who
 * trained zero.
 *
 * Measured on a marathon plan (2026-08-04), same runner, same race date:
 *
 *     fresh, 16 weeks out   easy_30 | easy_30 | long_12k
 *     back after 10 weeks   tempo_40 | easy_40 | long_25k
 *
 * A 25 km long run and a 40-minute tempo in week one back — double the longest
 * run they were ever prescribed. For running that is the "too much too soon"
 * that produces stress fractures and tendinopathy, not merely a hard week.
 *
 * WHY THE LIFT FIX DOES NOT TRANSFER. `Lift1` holds `weekNumber` for a week
 * nobody trained, because a mesocycle accumulates training. A race date is
 * fixed — it arrives whether or not you trained — so the plan cannot hold. The
 * answer is a re-entry policy, and a policy needs this input.
 *
 * THRESHOLDS — sourced, not picked.
 *
 *   - Under ~10 days there is little measurable aerobic decline in trained
 *     runners, so a missed week is a scheduling problem rather than a fitness
 *     one. That is `gap`: the existing fell-behind realign is the right answer.
 *   - By 2 weeks VO2max is down ~6%; 8-20% across 4-9 weeks; ~19% at 9.
 *   - **21 days is the line**, which is Runna's own: past 21 days away it stops
 *     offering to realign and recommends starting a new plan, "as your fitness
 *     level may change during that time". Deliberately the same number — it is
 *     what an app with far more running data converged on, and it sits inside
 *     the window the physiology describes.
 *
 * REFERENCE APPS (2026-08-04 audit). No dominant app resumes a returning
 * runner mid-block. Garmin Coach adapts continuously from observed data and
 * pulls back when sessions are missed; Runna grades a realignment prompt by
 * how much was missed; Nike Run Club ships separate comeback plans. Silent
 * resumption was the one behaviour none of them had, and it was ours.
 *
 * This module REPORTS. It does not prescribe — the policy lives in the
 * generator, which is the only place that knows what a week should contain.
 */
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { isVolumeEligible, type RunRecord } from "@/lib/runStatsEligibility";
import { runsAreOff, type RunPauseKind } from "@/lib/runPause";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { RanAll, RunningBefore } from "@/types/run";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import type { ComingBack, DoneRun, RunPlan } from "./programTypes";
import { easyUntil, planCarriesOn, type RaceBehind } from "./recoveryRace";

/* Declared beside the plan that stores it: this module reads the run
   templates, which programTypes must not reach. */
export type { ComingBack };

/**
 * Days away past which the plan's assumption about the runner's fitness is no
 * longer safe to act on. Matches Runna's 21-day line — see the module header
 * for why this number rather than a rounder one.
 */
export const LAYOFF_DETRAINED_DAYS = 21;

/** Days away that count as having missed training, short of detraining. */
export const LAYOFF_GAP_DAYS = 7;

/**
 * How long a runner keeps being treated as returning AFTER their first run
 * back.
 *
 * WITHOUT THIS THE POLICY LASTS EXACTLY ONE WEEK. Days-since-last-run is zero
 * the moment they run, so a ten-week layoff cleared itself on the first easy
 * session and the very next regeneration handed back the full-volume week.
 * Measured on a 6-weeks-out marathon: `long_12k` in the re-entry week, then
 * `long_25k` the following week — the same doubling this module exists to
 * prevent, delayed by seven days.
 *
 * 21 days is the same line as {@link LAYOFF_DETRAINED_DAYS}, deliberately: the
 * window you need to rebuild is not shorter than the window that cost you the
 * fitness. It also matches what the reference apps prescribe — Runna hands
 * back a NEW plan, Nike Run Club ships multi-week comeback plans. None of them
 * resume peak volume after one session, which is what a recency-only test does.
 */
export const LAYOFF_REENTRY_DAYS = 21;

/** How many recent runs the layoff and the return are read from
 *  (`fetchRecentRunning`). Home's return check reads the same window
 *  (`useTrainingReturn`). See "why the cap is safe" in
 *  `fetchRecentLayoff.ts`. */
export const RECENT_RUN_SCAN_LIMIT = 20;

/**
 * How the plan should treat the runner's absence.
 *
 *   - `none`      — training recently; the plan's assumptions hold.
 *   - `gap`       — away long enough to have missed sessions, not long enough
 *                   for fitness to have moved. A scheduling problem: realign.
 *   - `detrained` — away long enough that the plan is written for someone who
 *                   no longer exists. Resuming mid-block is the unsafe case.
 */
export type LayoffClass = "none" | "gap" | "detrained";

/** A run, as far as this module is concerned: a date plus enough to judge
 *  whether it counted. Deliberately structural — callers pass Firestore
 *  payloads, `SavedRunDoc`, or test fixtures without adapting. */
export interface DatedRun extends RunRecord {
  /** Local "YYYY-MM-DD". */
  date?: string;
  /** What was run, as the saved run names it (`SavedRun.templateId`). */
  templateId?: string;
  /** The planned run it was started from (`SavedRun.scheduledRunId`). */
  scheduledRunId?: string;
  /** The run's work was at a pace the plan pinned (`SavedRun
   *  .workPacePinned`): a goal-pace tempo, a long run's race-pace work. */
  workPacePinned?: boolean;
  /** "Did you run all of it?" (`SavedRun.ranAll`). Absent: not answered. */
  ranAll?: RanAll;
  /** Not a saved run but a planned one marked done by hand, set beside the
   *  saved runs for the run-walk ladder alone (`withMarkedRuns`). It has no
   *  distance, so `isVolumeEligible` refuses it. */
  markedDone?: boolean;
  /** Sunday's long run, done on this run's Monday (D4): that Sunday, whose
   *  week it was planned in (`withCarriedLongRuns`). */
  carriedFrom?: string;
}

/** The kinds of run whose pace is quicker than the runner's own on
 *  purpose. */
const SESSION_TYPES: ReadonlySet<string> = new Set([
  "race",
  "tempo",
  "intervals",
]);

/**
 * Run24 (2), (4): whether a run's pace is the pace the runner runs most of
 * their running at, the one a race block is sized at (`recentPace`). Not a
 * race, a time trial, a tempo or an interval session, by the run's own type
 * or its plan's session, whose average is quicker on purpose, nor a run
 * whose work was at a pace the plan pinned. A run that names neither, a
 * free run among them, counts. Read with all the runs, a month of an easy
 * run, a long run and a time trial or a session each week read the runner
 * 30 s/km quicker than their own running, and started the block's long
 * run a rung longer than their longest run.
 */
export function runsAtOwnPace(run: DatedRun): boolean {
  if (run.activityType && SESSION_TYPES.has(run.activityType)) return false;
  if (run.workPacePinned) return false;
  const type = run.templateId
    ? RUN_TEMPLATES.find((t) => t.id === run.templateId)?.type
    : undefined;
  return !type || !SESSION_TYPES.has(type);
}

/**
 * The days a run that counts was saved on, one per run, in no order: the
 * running half of the one return check (`trainingReturn.ts`, App1 Q35).
 *
 * Eligibility routes through the shared `isVolumeEligible` rather than a local
 * predicate, so an invalid / saved-anyway / sub-threshold run cannot read as
 * "still training" here while being excluded from every other volume surface.
 * That predicate has a server mirror (`isVolumeEligibleRun`); a second private
 * copy here is exactly the drift CLAUDE.md's tested-copy rule warns about.
 */
export function runSessionDays(runs: readonly DatedRun[]): string[] {
  const days: string[] = [];
  for (const run of runs ?? []) {
    if (run?.date && isVolumeEligible(run)) days.push(run.date);
  }
  return days;
}

/** The latest of some "YYYY-MM-DD" days, or null with none.
 *  Lexicographic max is safe and cheap for the format. */
function lastDayOf(days: readonly string[]): string | null {
  let latest: string | null = null;
  for (const day of days) if (latest === null || day > latest) latest = day;
  return latest;
}

/** Whole days from `fromKey` to `todayKey`, never below 0: a session dated
 *  ahead of today (clock skew, a back-filled entry) is not a layoff. */
function wholeDaysTo(fromKey: string, todayKey: string): number {
  const from = parseLocalDate(fromKey).getTime();
  const today = parseLocalDate(todayKey).getTime();
  return Math.max(0, Math.round((today - from) / 86_400_000));
}

/**
 * Map days-away onto the policy classes above.
 *
 * `null` (never trained) is `none`, not `detrained`: a brand-new user has
 * not lapsed, they have not started, and a fresh plan for a fresh runner is
 * already the right plan.
 * Treating it as a layoff would hand every first-time race-prep user a
 * re-entry plan on the day they created their goal.
 */
export function classifyLayoff(daysAway: number | null): LayoffClass {
  if (daysAway === null) return "none";
  if (daysAway >= LAYOFF_DETRAINED_DAYS) return "detrained";
  if (daysAway >= LAYOFF_GAP_DAYS) return "gap";
  return "none";
}

/**
 * Is the runner INSIDE a re-entry window — i.e. did a detraining-length gap
 * end recently enough that they are still rebuilding?
 *
 * Looks for two consecutive sessions of the sport (eligible runs, or lifts
 * with work in them) separated by
 * {@link LAYOFF_DETRAINED_DAYS} or more, where the LATER of the two (their
 * first run back) falls within {@link LAYOFF_REENTRY_DAYS} of today.
 *
 * A runner with only one eligible run ever has no pair and so is never
 * mid-re-entry — correct, and the same call the `null` case makes: someone
 * taking their first ever run has not come back from anything.
 *
 * A consistent light trainer (2×/week, or even 1×/week) never has a
 * 21-day gap, so this cannot misfire on them. CLAUDE.md's design-for-the-
 * user-base rule makes that segment a first-class case, not an exception —
 * a volume-density test would have caught them, which is why this keys on
 * gaps rather than on how much they run.
 */
function isInReentryWindow(days: readonly string[], todayKey: string): boolean {
  const dates = [...days].sort().reverse();
  const today = parseLocalDate(todayKey).getTime();

  for (let i = 0; i < dates.length - 1; i++) {
    const back = parseLocalDate(dates[i]).getTime();
    const before = parseLocalDate(dates[i + 1]).getTime();
    const daysSinceBack = Math.round((today - back) / 86_400_000);
    // Runs newer than the window can't be a first-run-back we still care
    // about; keep walking until one is inside it.
    if (daysSinceBack > LAYOFF_REENTRY_DAYS) return false;
    if (Math.round((back - before) / 86_400_000) >= LAYOFF_DETRAINED_DAYS) {
      return true;
    }
  }
  return false;
}

/** How long one sport has gone untrained, under the one rule both sports
 *  share (App1 Q35, `trainingReturn.ts`). */
export interface SportAbsence {
  /** The last day the sport was trained; null when it never has been. */
  lastDay: string | null;
  /** Whole days since then; null when never. Never is not a layoff. */
  daysAway: number | null;
  /** The gap under the shared policy, re-entry window included. */
  layoff: LayoffClass;
}

/**
 * The one return rule, for either sport, from the days it was trained.
 *
 * Two ways to be `detrained`: currently away past the threshold, or back but
 * still inside the re-entry window. The second is what makes this a policy
 * rather than a one-week pause — see {@link LAYOFF_REENTRY_DAYS}.
 */
export function absenceFromDays(
  days: readonly string[],
  todayKey: string
): SportAbsence {
  const lastDay = lastDayOf(days);
  const daysAway = lastDay === null ? null : wholeDaysTo(lastDay, todayKey);
  const byRecency = classifyLayoff(daysAway);
  const layoff =
    byRecency === "detrained" || isInReentryWindow(days, todayKey)
      ? "detrained"
      : byRecency;
  return { lastDay, daysAway, layoff };
}

/**
 * The runner's layoff class from their run history: the running half of
 * the one return check, by its one rule (`absenceFromDays`). The race
 * plan's re-entry reads it, and Home's run return reads the same rule.
 */
export function layoffFromRuns(
  runs: readonly DatedRun[],
  todayKey: string
): LayoffClass {
  return absenceFromDays(runSessionDays(runs), todayKey).layoff;
}

/** A break in someone's running, as their run days show it. */
export interface RunningBreak {
  /** The last day run before it. */
  lastDay: string;
  /** The first day run after it, or null while it is still on. */
  backDay: string | null;
}

/**
 * The latest break of `daysOff` days or more, or null: the one still on at
 * `asOfKey` first, then each the runs have ended, back `within` days at most
 * where given.
 */
export function lastBreak(
  days: readonly string[],
  asOfKey: string,
  daysOff: number,
  within = Infinity
): RunningBreak | null {
  const dates = [...new Set(days.filter((day) => day <= asOfKey))].sort();
  for (let i = dates.length - 1; i >= 0; i--) {
    const backDay = dates[i + 1] ?? null;
    if (backDay && wholeDaysTo(backDay, asOfKey) > within) return null;
    if (wholeDaysTo(dates[i], backDay ?? asOfKey) >= daysOff)
      return { lastDay: dates[i], backDay };
  }
  return null;
}

/** A break between runs, by the first day back. */
export interface BreakBetweenRuns {
  /** The day of the first run after it, or the day asked about while the
   *  runner is still away. */
  back: string;
  daysOff: number;
}

/** Every break of `LAYOFF_GAP_DAYS` or more between runs, oldest first, the
 *  one the runner is still away on by `asOfKey` among them. */
export function breaksBetween(
  days: readonly string[],
  asOfKey: string
): BreakBetweenRuns[] {
  const dates = [...new Set(days.filter((d) => d <= asOfKey))].sort();
  return dates.flatMap((lastRun, i) => {
    const back = dates[i + 1] ?? asOfKey;
    const daysOff = wholeDaysTo(lastRun, back);
    return daysOff >= LAYOFF_GAP_DAYS ? [{ back, daysOff }] : [];
  });
}

/** Full weeks back before an effort says what a runner can do. A Tropos
 *  heuristic. */
const SOON_AFTER_WEEKS = 3;

/**
 * Eng3 call 5: whether week `weekKey` (a Monday) is too soon after a break
 * to judge the runner by: the first three full weeks back, and all of a
 * longer return. The plan holds no time trial then (`trialWaits`), and an
 * effort run then may raise their paces and never lowers them
 * (`benchmarkEfforts`).
 */
export function soonAfterBreak(
  { back, daysOff }: BreakBetweenRuns,
  weekKey: string
): boolean {
  const monday = localWeekKey(parseLocalDate(back));
  if (weekKey < monday) return false;
  const firstFull = back === monday ? monday : shiftDays(monday, 7);
  return (
    wholeWeeksBetween(firstFull, weekKey) < SOON_AFTER_WEEKS ||
    wholeWeeksBetween(returnStarts(back), weekKey) < returnWeeks(daysOff)
  );
}

/** Whether week `weekKey` waits for its time trial: too soon after the
 *  return the plan is built for (longer where that is from something that
 *  hurt, `hillsFrom`), or after a break in the runs read that missed no
 *  planned run and so is no return. */
export const trialWaits = (
  comingBack: ComingBack | null | undefined,
  breaks: readonly BreakBetweenRuns[],
  weekKey: string
): boolean =>
  (!!comingBack &&
    weekKey >= localWeekKey(parseLocalDate(comingBack.back)) &&
    weekKey < hillsFrom(comingBack)) ||
  [...(comingBack ? [comingBack] : []), ...breaks].some((one) =>
    soonAfterBreak(one, weekKey)
  );

/** The breaks between a runner's saved runs (`breaksBetween`). */
export const breaksInRuns = (
  runs: readonly DatedRun[],
  asOfKey: string
): BreakBetweenRuns[] => breaksBetween(runSessionDays(runs), asOfKey);

/*
 * A2 (23 December 2026): which breaks the plan climbs back from.
 * `returnWeek.ts` says what the weeks after one hold.
 */

/** Days off, short of `LAYOFF_DETRAINED_DAYS`, from which one planned run
 *  missed makes a break. A Tropos heuristic. */
export const LONG_GAP_DAYS = 14;

/** Planned runs missed that make a week or more off a break. One missed
 *  Wednesday is a seven-day gap for someone who runs twice a week, and is
 *  not one. A Tropos heuristic. */
const BREAK_MISSED_RUNS = 2;

/** Days off that are a break with no plan to have missed runs of: someone
 *  who starts a plan ten days after their last run opened on its hill reps
 *  and its full long run. Seven are the gap between two weekly runs. A
 *  Tropos heuristic. */
const UNPLANNED_GAP_DAYS = 10;

/** Whether `daysOff` days between runs, with `missed` planned runs in them,
 *  are a break the plan climbs back from. Null: no plan had any then. */
export function isReturnFrom(daysOff: number, missed: number | null): boolean {
  if (daysOff >= LAYOFF_DETRAINED_DAYS) return true;
  if (missed === null) return daysOff >= UNPLANNED_GAP_DAYS;
  if (daysOff >= LONG_GAP_DAYS && missed >= 1) return true;
  return daysOff >= LAYOFF_GAP_DAYS && missed >= BREAK_MISSED_RUNS;
}

/** A plan's planned runs, as the programme keeps them: this week's and the
 *  weeks just ended (`runWeekHistory`). A `ProgramState` is one. */
export interface PlannedRunsRecord {
  runDays?: readonly PlannedRunDay[];
  manualCompletions?: Readonly<Record<string, unknown>>;
  runWeekHistory?: readonly {
    runDays: readonly PlannedRunDay[];
    manualCompletions?: Readonly<Record<string, unknown>>;
  }[];
  runPlan?:
    | ({
        comingBack?: ComingBack;
        doneByHand?: readonly DoneRun[];
        runsPaceSPerKm?: number;
      } & Partial<
        Pick<
          RunPlan,
          "mode" | "phase" | "raceGoal" | "recoveryRace" | "completedRaces"
        >
      >)
    | null;
  recoveringFrom?: { distance: string; targetDate: string };
}
interface PlannedRunDay {
  id?: string;
  date?: string;
  weekKey?: string;
  templateId?: string;
  userOverride?: string | null;
  completed?: boolean;
  status?: string;
  skipReason?: string;
  carried?: { from: string };
}

/** Every planned run the programme still holds, and whether it was done:
 *  completed by a saved run, or marked done by hand. */
const plannedRunsOf = (
  record: PlannedRunsRecord
): { run: PlannedRunDay; done: boolean }[] =>
  [
    ...(record.runWeekHistory ?? []),
    {
      runDays: record.runDays ?? [],
      manualCompletions: record.manualCompletions,
    },
  ].flatMap((week) =>
    week.runDays.map((run) => ({
      run,
      done:
        !!run.completed ||
        !!run.status?.startsWith("completed") ||
        !!(run.id && week.manualCompletions?.[run.id]),
    }))
  );

/**
 * The planned runs that went by between `lastRun` and `back`, neither day
 * counted: the days of the plan's own runs with none done. A run marked done
 * by hand was run. One skipped was not, whatever the reason, and one taken out
 * of a crowded week (D1) wasn't either: this weighs the running missed, and
 * says nothing about whose fault it was. Left out, a month of crowded weeks
 * with the long run alone was followed by two hard sessions and three times
 * the running; the same runs missed in silence gave one. A recovery or
 * another week that planned no run misses none. Null with no planned runs
 * at all: a first plan, or running new to one.
 */
export function missedPlannedRuns(
  record: PlannedRunsRecord | null | undefined,
  lastRun: string,
  back: string
): number | null {
  const planned = record ? plannedRunsOf(record) : [];
  if (planned.length === 0) return null;
  return new Set(missedBetween(planned, lastRun, back).map((run) => run.date))
    .size;
}

const missedBetween = (
  planned: ReturnType<typeof plannedRunsOf>,
  lastRun: string,
  back: string
) =>
  planned
    .filter(
      ({ run, done }) =>
        !!run.date && run.date > lastRun && run.date < back && !done
    )
    .map(({ run }) => run);

/** Whether every run missed between two days was taken out of a crowded week
 *  (D1). */
function isCrowdedOut(
  record: PlannedRunsRecord | null | undefined,
  lastRun: string,
  back: string
): boolean {
  const missed = record
    ? missedBetween(plannedRunsOf(record), lastRun, back)
    : [];
  return missed.length > 0 && missed.every(isNotThisWeek);
}

/**
 * The saved runs, with Sunday's long run done on a Monday (D4) named as the
 * week's it was planned in, for `recentRunning`: the longest run of that
 * Monday. Its week also holds its own long run, and the shorter of the two
 * read as easy running, so the weeks after rose past those of someone who
 * had missed nothing.
 */
export function withCarriedLongRuns(
  runs: readonly DatedRun[] | null,
  record: PlannedRunsRecord | null | undefined
): readonly DatedRun[] | null {
  if (!runs || !record) return runs;
  const sundayOf = new Map<DatedRun, string>();
  for (const { run } of plannedRunsOf(record)) {
    if (!run.carried) continue;
    const thatDay = eligibleRuns(runs).filter((r) => r.date === run.date);
    if (thatDay.length === 0) continue;
    const longest = thatDay.reduce((a, b) =>
      (b.duration ?? 0) > (a.duration ?? 0) ? b : a
    );
    sundayOf.set(longest, run.carried.from);
  }
  if (sundayOf.size === 0) return runs;
  return runs.map((run) => {
    const carriedFrom = sundayOf.get(run);
    return carriedFrom ? { ...run, carriedFrom } : run;
  });
}

/** How long the plan keeps the runs marked done by hand
 *  (`RunPlan.doneByHand`): the month a break is measured against
 *  (`runningBefore`) and four weeks of the break. A longer break is on the
 *  plan by then (`RunPlan.comingBack`). */
const DONE_BY_HAND_DAYS = 56;

/** The plan's runs done by `asOfKey` on days with no saved run: the ones
 *  marked done by hand (a treadmill, a run recorded elsewhere). The
 *  programme keeps two past weeks of its runs, so the plan carries the
 *  older ones itself. With no runs read, every planned run done. */
export function doneByHand(
  runs: readonly DatedRun[] | null,
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): DoneRun[] {
  if (!record) return [];
  const saved = new Set(runs ? runSessionDays(runs) : []);
  // A read as long as it goes says nothing of the runs before it.
  const readFrom =
    runs && runs.length >= RECENT_RUN_SCAN_LIMIT ? [...saved].sort()[0] : "";
  const kept = shiftDays(asOfKey, -DONE_BY_HAND_DAYS);
  const from = readFrom && readFrom > kept ? readFrom : kept;
  const byDay = new Map<string, DoneRun>();
  const add = (date: string, templateId: string) => {
    if (date >= from && date <= asOfKey && !saved.has(date))
      byDay.set(date, { date, templateId });
  };
  for (const run of record.runPlan?.doneByHand ?? [])
    add(run.date, run.templateId);
  for (const { run, done } of plannedRunsOf(record)) {
    const templateId = run.userOverride ?? run.templateId;
    if (done && run.date && templateId) add(run.date, templateId);
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** An easy pace for a run with none to go by: the templates' own, about
 *  5:30 /km. It only turns a planned run's minutes into km. */
const TEMPLATE_PACE_S_PER_KM = 330;

/** A planned run done, as a run of its planned size. */
function asPlannedRun({ date, templateId }: DoneRun): DatedRun | null {
  const template = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  const minutes =
    template.config.targetDurationMinutes ?? template.estimatedDuration;
  const km =
    template.config.targetDistanceKm ?? (minutes * 60) / TEMPLATE_PACE_S_PER_KM;
  return {
    date,
    templateId,
    activityType: template.type,
    distance: km * 1000,
    duration: minutes * 60,
  };
}

/** What a return is read from: the saved runs, and beside them the planned
 *  ones marked done by hand, at their planned size. Someone who marks every
 *  run done was told "Welcome back" each Monday and held at 12 km through a
 *  marathon's build. Only a return reads the marks: a pace, a personal best
 *  and the climb of a starting point keep to runs saved. */
export function runsForReturn(
  runs: readonly DatedRun[] | null,
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): readonly DatedRun[] {
  const marked = doneByHand(runs, asOfKey, record).flatMap((run) => {
    const done = asPlannedRun(run);
    return done ? [done] : [];
  });
  return marked.length === 0 ? (runs ?? []) : [...(runs ?? []), ...marked];
}

/** A run this short, and under half the person's usual run, tries a leg out
 *  and ends no break: five minutes on day 24 gave a marathoner back their
 *  whole week. Someone whose runs are 10 minutes is back with a run of five.
 *  Their usual run is the middle one of the runs before it, not the plan's:
 *  a return shortens the plan's own to 20 minutes, and 12 then read as back.
 *  Tropos heuristics. */
const TEST_JOG_MINUTES = 15;
const TEST_JOG_SHARE = 0.5;

/** The runs that end a break, or start one: all that count, but a test jog
 *  (`TEST_JOG_MINUTES`). Oldest first. */
function runsThatCount(runs: readonly DatedRun[]): DatedRun[] {
  const counted: DatedRun[] = [];
  const lengths: number[] = [];
  for (const run of [...eligibleRuns(runs)].sort((a, b) =>
    a.date!.localeCompare(b.date!)
  )) {
    const usual = [...lengths].sort((a, b) => a - b)[
      Math.floor(lengths.length / 2)
    ];
    const least = Math.min(
      TEST_JOG_MINUTES * 60,
      (usual ?? 0) * TEST_JOG_SHARE
    );
    if (run.duration !== undefined && run.duration < least) continue;
    counted.push(run);
    if (run.duration !== undefined) lengths.push(run.duration);
  }
  return counted;
}

/** The marathon or longer the plan eases back from, or null. */
function longRaceOf(
  record: PlannedRunsRecord | null | undefined
): RaceBehind | null {
  const plan = record?.runPlan;
  const race =
    plan?.recoveryRace ?? (plan?.phase === "recovery" ? plan.raceGoal : null);
  return race && easyUntil(race) !== null ? race : null;
}

/** Its day, or null. */
const longRaceOn = (record: PlannedRunsRecord | null | undefined) =>
  longRaceOf(record)?.targetDate ?? null;

/** Whether the days from `from` to `back` held any of the weeks after that
 *  race the plan holds short itself: the easy ones, and those that step back
 *  up (`recoveryRace.ts`). */
function heldShortByRace(
  record: PlannedRunsRecord | null | undefined,
  from: string,
  back: string
): boolean {
  const race = longRaceOf(record);
  const plan = record?.runPlan;
  const own = planCarriesOn(race, plan?.recoveryRace ? plan.raceGoal : null);
  return !!race && !!own && back > race.targetDate && from < own.from;
}

/** The runs a return's longest is read from: all but that race, once they
 *  have run since. It is no size to climb back towards then: the runs since
 *  are far shorter, and eight days off a month after a 50K took the long run
 *  from 12 km to 20. With none since, the days off are the race's own rest,
 *  and the next plan starts on a share of their running for it already
 *  (`startShareOf`): a second share took a 12 km long run three weeks after a
 *  marathon to 6. The one rule for a break's return and a pause's. */
function withoutLongRace(
  runs: readonly DatedRun[],
  record: PlannedRunsRecord | null | undefined
): readonly DatedRun[] {
  const raceDay = longRaceOn(record);
  return raceDay && runs.some((run) => run.date! > raceDay)
    ? runs.filter((run) => run.date !== raceDay)
    : runs;
}

/** What the person was running up to `lastRun`, the break's first day off
 *  the day after it; the longest run without the race `withoutLongRace`
 *  leaves out. */
function runningBefore(
  runs: readonly DatedRun[],
  lastRun: string,
  record: PlannedRunsRecord | null | undefined
): RunningBefore {
  const until = runs.filter((run) => !!run.date && run.date <= lastRun);
  const { longestKm, longestMinutes, otherMinutes } = recentRunning(
    until,
    shiftDays(lastRun, 1)
  );
  const training = recentRunning(
    withoutLongRace(until, record),
    shiftDays(lastRun, 1)
  );
  const templates = until.map((run) =>
    RUN_TEMPLATES.find((t) => t.id === run.templateId)
  );
  return {
    longestKm: training.longestKm ?? longestKm ?? 0,
    longestMinutes: training.longestMinutes ?? longestMinutes ?? 0,
    otherMinutes: otherMinutes ?? 0,
    ranHard: until.some(
      (run, i) =>
        SESSION_TYPES.has(run.activityType ?? "") ||
        SESSION_TYPES.has(templates[i]?.type ?? "")
    ),
    backToBack: templates.some((t) => !!t?.config.backToBack),
  };
}

/**
 * What someone was running when they said something hurts, in minutes: the
 * week just gone, or a usual one of the last four where that held more, and
 * the longest run of the month, a marathon just run aside
 * (`withoutLongRace`). Null with no run in it. The plan's own weeks
 * while it hurts hold no more (`RunPause.most`).
 */
export function runningHeldAt(
  runs: readonly DatedRun[],
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): { week: number; run: number } | null {
  const read = withoutLongRace(
    eligibleRuns(runsForReturn(runs, asOfKey, record)),
    record
  );
  const minutesOf = (run: DatedRun) => (run.duration ?? 0) / 60;
  const between = (from: string, to: string) =>
    read.filter((run) => run.date! >= from && run.date! < to).map(minutesOf);
  const monday = localWeekKey(parseLocalDate(asOfKey));
  const first =
    lastDayOf(read.map((run) => run.date!)) &&
    read.map((run) => run.date!).reduce((a, b) => (a < b ? a : b));
  const weeks = Array.from({ length: RECENT_RUN_DAYS / 7 }, (_, i) =>
    shiftDays(monday, -7 * (i + 1))
  )
    // The runs read say nothing of the weeks before the first of them.
    .filter((key, i) => i === 0 || (!!first && key >= first))
    .map((key) =>
      between(key, shiftDays(key, 7)).reduce((sum, m) => sum + m, 0)
    );
  const usual = weeks.reduce((sum, m) => sum + m, 0) / weeks.length;
  const run = Math.max(
    0,
    ...between(
      shiftDays(asOfKey, -LONGEST_RECENT_RUN_DAYS),
      shiftDays(asOfKey, 1)
    )
  );
  const week = Math.round(Math.max(weeks[0], usual));
  return week > 0 && run > 0 ? { week, run: Math.round(run) } : null;
}

/** The most of what two reads of the same running show: the runs read are
 *  the latest 20, so a later one shows less of the weeks before a break. */
const mostOf = (a: RunningBefore, b: RunningBefore): RunningBefore => ({
  longestKm: Math.max(a.longestKm, b.longestKm),
  longestMinutes: Math.max(a.longestMinutes, b.longestMinutes),
  otherMinutes: Math.max(a.otherMinutes, b.otherMinutes),
  ranHard: a.ranHard || b.ranHard,
  backToBack: a.backToBack || b.backToBack,
});

/**
 * The return the runs show on `asOfKey`: the latest break the planned runs
 * missed in it make one (`isReturnFrom`), while it still shapes a week
 * (`shapesWeekOf`). It is kept on the plan (`record.runPlan.comingBack`),
 * so it stands once the break is older than the runs read or the plan's
 * own record of what was missed.
 *
 * A second break before the first return is over starts from what was left
 * of it: a day back running has paid for a day off. Ten days or more off are
 * added to that. A week off is not, and a week off on its own leaves nothing
 * behind it: someone who keeps their Sunday long run through three busy
 * weeks has a week off three times, not three weeks off.
 *
 * A return the person asked for (`comingBackFromPause`) is kept the same
 * way, however short its gap.
 */
export function comingBackOn(
  runs: readonly DatedRun[],
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): ComingBack | null {
  const read = runsThatCount(runsForReturn(runs, asOfKey, record)).filter(
    (run) => run.date! <= asOfKey
  );
  const dates = [...new Set(read.map((run) => run.date!))].sort();
  const stored = record?.runPlan?.comingBack;
  if (stored?.expected) return stored;
  const kept =
    stored &&
    stored.back <= asOfKey &&
    // Runs saved since (a watch's, days later) that fill the break in.
    !dates.some((day) => day > stored.lastRun && day < stored.back)
      ? stored
      : null;
  const raceDay = longRaceOn(record);
  let coming: ComingBack | null =
    kept && !dates.includes(kept.lastRun)
      ? keptReturn(kept, dates, asOfKey)
      : null;
  dates.forEach((lastRun, i) => {
    if (kept && lastRun < kept.lastRun) return;
    const next = dates[i + 1];
    const back = next ?? asOfKey;
    const days = wholeDaysTo(lastRun, back);
    const isKept = kept?.lastRun === lastRun;
    if (
      !isKept &&
      (days < LAYOFF_GAP_DAYS ||
        !isReturnFrom(days, missedPlannedRuns(record, lastRun, back)))
    )
      return;
    const left = isKept
      ? (kept.left ?? 0)
      : coming
        ? leftOf(coming, lastRun)
        : 0;
    const before = runningBefore(read, lastRun, record);
    // Days off that began at that race were read with it: a second break has
    // runs since.
    const earlier = isKept
      ? kept.before
      : left > 0 && coming && coming.lastRun !== raceDay
        ? coming.before
        : before;
    coming = {
      ...(isKept ? fromPause(kept) : {}),
      lastRun,
      back,
      daysOff: offAltogether(days, left),
      before: mostOf(before, earlier),
      ...(left > 0 && { left }),
      ...((isKept
        ? kept.crowdedOut
        : left === 0 && isCrowdedOut(record, lastRun, back)) && {
        crowdedOut: true as const,
      }),
      ...(next === undefined && { isAway: true }),
    };
  });
  return coming && shapesWeekOf(coming, asOfKey) ? coming : null;
}

/** What was left of a return on `day`, in days off: a day back running has
 *  paid for one. A week off on its own leaves nothing. */
const leftOf = (coming: ComingBack, day: string): number =>
  coming.daysOff < SHORT_BREAK_DAYS
    ? 0
    : Math.max(0, coming.daysOff - wholeDaysTo(coming.back, day));

/** The days off a return climbs back from: the break's own `days`, and what
 *  was `left` of an earlier one, which a week off is not added to. No return
 *  is shorter than the shortest: a pause of a day or two is given that. */
const offAltogether = (days: number, left: number): number =>
  Math.max(
    LAYOFF_GAP_DAYS,
    days < SHORT_BREAK_DAYS ? Math.max(days, left) : days + left
  );

/** What a return from a pause carries besides a break's (`ComingBack`). */
const fromPause = ({
  pausedFrom,
  climbsFrom,
  longestOn,
  asAfterDaysOff,
  startsLow,
  fromPain,
  alternateWeeks,
}: ComingBack) => ({
  ...(pausedFrom && { pausedFrom }),
  ...(climbsFrom && { climbsFrom }),
  ...(longestOn && { longestOn }),
  ...(asAfterDaysOff && { asAfterDaysOff }),
  ...(startsLow && { startsLow }),
  ...(fromPain && { fromPain }),
  ...(alternateWeeks && { alternateWeeks }),
});

/** Easy running for this long is what the long run climbs from after it, and
 *  a cold of this long is a return like one with the runs off. A Tropos
 *  heuristic: a week holds one long run. */
const PAUSE_HOLDS_DAYS = 7;

/** The weeks after the run and walk ladder with a day between easy runs: two
 *  once it is finished, four for one left before its end. Three days a week
 *  became five, three of them in a row. Tropos heuristics. */
const ALTERNATE_WEEKS = 2;
const ALTERNATE_WEEKS_LEFT_EARLY = 4;

/** Weeks back from something that hurt before a hill session, or a time
 *  trial: four, and eight after the run and walk ladder. A second harder
 *  session a week waits as long after the ladder. Tropos heuristics. */
const HILLS_AFTER_PAIN_WEEKS = 4;
const HILLS_AFTER_LADDER_WEEKS = 8;

/** The Monday from which a return holds hills and a time trial again: its
 *  first week's, unless it is from something that hurt. */
export const hillsFrom = ({
  back,
  fromPain,
  alternateWeeks,
}: ComingBack): string =>
  shiftDays(
    returnStarts(back),
    fromPain
      ? 7 * (alternateWeeks ? HILLS_AFTER_LADDER_WEEKS : HILLS_AFTER_PAIN_WEEKS)
      : 0
  );

/** The pause a return is from (`RunPause`, `runPause.ts`). */
export interface EndedPause {
  /** What it was when it ended. */
  kind: RunPauseKind;
  /** The day the person first said so. */
  from: string;
  /** The day it became what it was when it ended. */
  since?: string;
  /** The day the runs came off, where they did. */
  offFrom: string | null;
  /** It ended on the run and walk ladder; what they ran before the runs
   *  came off, where it was read, and whether they left it early. */
  ladder?: { before?: RunningBefore; early?: boolean };
}

/**
 * D2: the return a person is given on `asOfKey`, the day they say something
 * no longer hurts or they are well: the one the same days off give anyone
 * (`comingBackOn`), with nothing to miss, since the plan had taken the runs
 * off. Three things a break doesn't have:
 *
 *   - they are always given one, the shortest where they were off for under
 *     a week, which is no break by itself;
 *   - with the runs off until today, however briefly, or a cold of a week or
 *     more, it starts low (`startsLow`): seven easy days, and a shorter long
 *     run that is not the day after. Someone better after five days of fever
 *     had 32 km that same day, and a tempo two days on;
 *   - easy running through it is no gap, and its days are read for the hard
 *     sessions alone (`easyDaysOf`). After a week or more of it the long run
 *     climbs from the longest it held.
 *
 * In the easy weeks after a marathon or longer the plan holds the runs short
 * itself (`heldShortByRace`). A climb of a rung a week from them ended a
 * marathon's build at 18 or 20 km, every run done, where a week ill in bed
 * reached 24. So after a week or more of easy running there the long run
 * climbs as it does after the same days ill (`asAfterDaysOff`).
 *
 * The run and walk ladder is no return to the plan's own running: the days
 * off are counted from when the runs came off, and the long run climbs from
 * the ladder's longest.
 */
export function comingBackFromPause(
  runs: readonly DatedRun[] | null,
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined,
  { kind, from, since = from, offFrom, ladder }: EndedPause
): ComingBack {
  const read = runsThatCount(runsForReturn(runs, asOfKey, record));
  const lastRun =
    lastDayOf(read.map((run) => run.date!).filter((day) => day < asOfKey)) ??
    shiftDays(from, -1);
  const lately = runningBefore(read, lastRun, record);
  const said = {
    pausedFrom: from,
    ...((runsAreOff({ kind }) ||
      // Off, then eased for a few days: they were off a few days ago.
      (offFrom && wholeDaysTo(since, asOfKey) < PAUSE_HOLDS_DAYS) ||
      (kind === "cold" && wholeDaysTo(from, asOfKey) >= PAUSE_HOLDS_DAYS)) && {
      startsLow: true as const,
    }),
    ...(kind !== "ill" && kind !== "cold" && { fromPain: true as const }),
  };
  if (ladder) {
    const daysOff = wholeDaysTo(offFrom ?? from, asOfKey);
    return {
      lastRun,
      back: asOfKey,
      isAway: true,
      daysOff,
      // The ladder's own runs are no break, and pay for none of it.
      left: daysOff,
      before: mostOf(ladder.before ?? lately, lately),
      climbsFrom: { km: lately.longestKm, minutes: lately.longestMinutes },
      ...said,
      alternateWeeks: ladder.early
        ? ALTERNATE_WEEKS_LEFT_EARLY
        : ALTERNATE_WEEKS,
    };
  }
  const earlier = comingBackOn(runs ?? [], lastRun, record);
  const left = earlier ? leftOf(earlier, lastRun) : 0;
  const days = wholeDaysTo(lastRun, asOfKey);
  const held =
    kind === "sore" &&
    days < LAYOFF_GAP_DAYS &&
    wholeDaysTo(from, asOfKey) >= PAUSE_HOLDS_DAYS
      ? longestSince(withoutLongRace(read, record), from, asOfKey)
      : null;
  const asAfterDaysOff = !!held && heldShortByRace(record, from, asOfKey);
  const own = asAfterDaysOff
    ? mostOf(
        lately,
        runningBefore(
          withoutLongRace(read, record),
          shiftDays(from, -1),
          record
        )
      )
    : lately;
  const before =
    earlier && left > 0 && earlier.lastRun !== longRaceOn(record)
      ? mostOf(own, earlier.before)
      : own;
  // Easy running held it through the pause, and the longest run before the
  // earlier break is more than a month old: 12 km came a week after 8.
  const heldLonger =
    days < LAYOFF_GAP_DAYS &&
    (before.longestKm > lately.longestKm ||
      before.longestMinutes > lately.longestMinutes);
  return {
    lastRun,
    back: asOfKey,
    isAway: true,
    daysOff: offAltogether(days, left),
    ...(left > 0 && { left }),
    before,
    ...((held || heldLonger) && {
      climbsFrom: held?.size ?? {
        km: lately.longestKm,
        minutes: lately.longestMinutes,
      },
    }),
    ...(held?.before && { longestOn: held.before }),
    ...(asAfterDaysOff && { asAfterDaysOff }),
    ...said,
  };
}

/** The longest run from `from` to the day before `to`, and the day of the
 *  longest in the month before it, where that was longer. Null with no run
 *  since. */
function longestSince(
  runs: readonly DatedRun[],
  from: string,
  to: string
): { size: { km: number; minutes: number }; before?: string } | null {
  const minutesOf = (run: DatedRun) => (run.duration ?? 0) / 60;
  const longestOf = (some: readonly DatedRun[]) =>
    some.reduce<DatedRun | undefined>(
      (most, run) => (most && minutesOf(most) >= minutesOf(run) ? most : run),
      undefined
    );
  const since = longestOf(runs.filter((r) => r.date! >= from && r.date! < to));
  if (!since) return null;
  const month = shiftDays(from, -LONGEST_RECENT_RUN_DAYS);
  const earlier = longestOf(
    runs.filter((r) => r.date! >= month && r.date! < from)
  );
  return {
    size: { km: (since.distance ?? 0) / 1000, minutes: minutesOf(since) },
    ...(earlier &&
      minutesOf(earlier) > minutesOf(since) && { before: earlier.date }),
  };
}

/** The days up to a return with easy running at the most: from the day a
 *  pause was called, where one was. */
export const easyDaysOf = ({ pausedFrom, back }: ComingBack): number =>
  pausedFrom ? wholeDaysTo(pausedFrom, back) : 0;

/** A return whose break is older than the runs read. Its day back stands
 *  once they have run on it: read from the runs, it became the oldest of
 *  the latest 20 and moved on a week every week, and a return of four weeks
 *  never ended. Stored while they were still away, it moves on to the first
 *  run since, and the days off with it. */
function keptReturn(
  kept: ComingBack,
  dates: readonly string[],
  asOfKey: string
): ComingBack {
  const { isAway, ...rest } = kept;
  if (!isAway) return kept;
  const next = dates.find((day) => day >= kept.back);
  const back = next ?? asOfKey;
  return {
    ...rest,
    back,
    daysOff: kept.daysOff + wholeDaysTo(kept.back, back),
    ...(next === undefined && { isAway: true }),
  };
}

/*
 * How long a return lasts. `returnWeek.ts` says what each of its weeks
 * holds.
 */

/** From this day of the week on (Saturday, Monday being 0), a return leaves
 *  one or two days of its own week: they are easy, and the return's first
 *  week is the next one. A Tropos heuristic. */
const LATE_RETURN_POSITION = 5;

/** The Monday of a return's first week. */
export function returnStarts(back: string): string {
  const day = parseLocalDate(back);
  const monday = localWeekKey(day);
  return weekPosition(day.getDay()) >= LATE_RETURN_POSITION
    ? shiftDays(monday, 7)
    : monday;
}

/** Under this many days off, a return is one week long. */
export const SHORT_BREAK_DAYS = 10;
/** The most weeks a return takes. */
const MOST_RETURN_WEEKS = 6;

/** How many weeks it takes to be back at the plan's own week: as many as
 *  were missed and one more, and one after 7 to 9 days off. A Tropos
 *  heuristic. */
export const returnWeeks = (daysOff: number): number =>
  daysOff < SHORT_BREAK_DAYS
    ? 1
    : Math.min(MOST_RETURN_WEEKS, Math.floor(daysOff / 7) + 1);

/** How many weeks a return takes: by its days off, and two after easy
 *  running alone for `SHORT_BREAK_DAYS` or more, an easy one and one with a
 *  hard session (`easyDaysOf`). */
export const weeksOfReturn = (comingBack: ComingBack): number =>
  Math.max(
    returnWeeks(comingBack.daysOff),
    easyDaysOf(comingBack) < SHORT_BREAK_DAYS ? 1 : 2
  );

/** Weeks since a return's own. After easy running alone, since those of the
 *  same days off: the long run was held through them, and climbs from there. */
const weeksSince = (comingBack: ComingBack, dayKey: string) =>
  wholeWeeksBetween(
    returnStarts(comingBack.back),
    localWeekKey(parseLocalDate(dayKey))
  ) - returnWeeks(Math.max(comingBack.daysOff, easyDaysOf(comingBack)));

/** Whether the return's short weeks sit in the month the plan's climb is
 *  read from in the week of `dayKey` (`RECENT_RUN_DAYS`), or it is one of
 *  them: they would hold the climb back. */
export const holdsClimbOf = (comingBack: ComingBack, dayKey: string) =>
  weeksSince(comingBack, dayKey) < RECENT_RUN_DAYS / 7;

/** Whether a return says anything of the week of `dayKey`: through its own
 *  weeks and two months after them. The climb steps on from the short weeks
 *  for as long as that, a few minutes under the plan's, and a 5K runner on
 *  six runs lost a session to it six weeks after one week off. */
export const shapesWeekOf = (comingBack: ComingBack, dayKey: string) =>
  weeksSince(comingBack, dayKey) < (2 * RECENT_RUN_DAYS) / 7;

/** A return as the generators take it (`readReturn`). */
export interface ReturnRead {
  comingBack: ComingBack | null;
  /** The runs a return is read from (`runsForReturn`), or null when the
   *  saved ones couldn't be read and the plan knows of no return. */
  returnRuns: readonly DatedRun[] | null;
  recentLayoff: LayoffClass;
}

/**
 * The return the plan's next week is built for, from one read of the runs.
 * A read that failed (`runs` null) keeps the return the plan was last built
 * for, and the runs the plan saw done stand in for the ones not read: with
 * neither, the second Monday back gave 30 km, the week after a 12 km return.
 */
export function readReturn(
  runs: readonly DatedRun[] | null,
  recentLayoff: LayoffClass,
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): ReturnRead {
  if (!runs) {
    const kept = record?.runPlan?.comingBack;
    if (
      !kept ||
      (!kept.expected && (kept.back > asOfKey || !shapesWeekOf(kept, asOfKey)))
    )
      return { comingBack: null, returnRuns: null, recentLayoff };
    return {
      comingBack: kept,
      returnRuns: runsForReturn(null, asOfKey, record),
      recentLayoff,
    };
  }
  const returnRuns = runsForReturn(runs, asOfKey, record);
  return {
    comingBack: comingBackOn(runs, asOfKey, record),
    returnRuns,
    recentLayoff:
      returnRuns === runs ? recentLayoff : layoffFromRuns(returnRuns, asOfKey),
  };
}

/*
 * What the recent runs say was done, for a running starting point that
 * climbs from what was done rather than from the calendar
 * (`runningClimb`). The runs are the ones the layoff is read from
 * (`fetchRecentRunning`, the latest `RECENT_RUN_SCAN_LIMIT`); someone
 * running every day for four weeks has more than that read holds, and the
 * oldest then go unseen, which can only make the longest run read shorter.
 */

const shiftDays = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

export const eligibleRuns = (runs: readonly DatedRun[]) =>
  runs.filter((run) => !!run?.date && isVolumeEligible(run));

/**
 * Whether the runs read show the person runs with Tropos at all: one or
 * more saved (or imported) runs that count. The read is the latest
 * `RECENT_RUN_SCAN_LIMIT` with no date window, so none means none, ever.
 * Eng1 call 13 STATUS (owner, 29 November 2026): with none, a long run
 * climbs by the plan's calendar, as it always has; only saved runs that
 * show a gap hold it (`climbFromDone`). Null (not read) is none known.
 */
export function hasSavedRuns(
  runs: readonly DatedRun[] | null | undefined
): runs is readonly DatedRun[] {
  return !!runs && eligibleRuns(runs).length > 0;
}

/**
 * A week is done with two or more saved runs dated in it, as Run9a's
 * starter counts a week ("with two a week, both"). One definition, read by
 * the running starting point's climb and there for the starter's stages.
 */
export const DONE_WEEK_RUNS = 2;

/** How far back a run counts as recent: four weeks, the window the running
 *  starting point's weekly minutes are filled from (`recentRunningContext`). */
export const RECENT_RUN_DAYS = 28;

/**
 * How far back the runner's longest recent run is read: 30 days, everywhere
 * the plan asks it (Eng1 call 15): the long run of a runner coming back
 * (`returnWeek.ts`), the climb from what was done and the
 * plan's start from the runner's own week (`recentRunning`), the weekly
 * long-run check (`raceLongRunCheck`) and the starting point filled from
 * recorded runs (`recentRunningContext`). The window is the evidence's: a
 * single run more than 10% longer than the longest of the 30 days before it
 * raised overuse injury, where the week-to-week change did not (Frandsen
 * 2025, 5,205 runners; running-evidence). The 10% is not taken from it: the
 * plan's step is its own rung (Run24 (6)).
 *
 * The 30 days are the ones before the run the plan is sizing, as the
 * evidence counts them: for a week's long run, the 30 days before its own
 * day, so a Sunday long run reads the 24 days before its Monday (the days
 * of its own week are not run yet). Counted from the Monday instead, a long
 * run last done 29 days before it is 35 days before the Sunday, outside
 * the evidence's month, and the plan would build on it as if it were in.
 * A reading for today (the long-run check, the starting point) is the 30
 * days to today.
 */
export const LONGEST_RECENT_RUN_DAYS = 30;

/** Whether the week starting `weekKey` was done: `DONE_WEEK_RUNS` or more
 *  saved runs dated in it, or every run of a plan with fewer run days
 *  (`runDays`): a plan on one run day a week is done with its one run, or
 *  its running could never climb. */
export function isWeekDone(
  runs: readonly DatedRun[],
  weekKey: string,
  runDays: number = DONE_WEEK_RUNS
): boolean {
  const last = shiftDays(weekKey, 6);
  return (
    eligibleRuns(runs).filter(
      (run) => run.date! >= weekKey && run.date! <= last
    ).length >= Math.max(1, Math.min(DONE_WEEK_RUNS, runDays))
  );
}

/**
 * What the recent runs before `beforeKey` say: the longest one's minutes
 * and the farthest one's km, from the `LONGEST_RECENT_RUN_DAYS` before
 * `longestFor` (the day of the run being sized; `beforeKey` by default),
 * up to `beforeKey`;
 * the most minutes one of the four weeks before it ran besides that week's
 * longest run, Sunday's long run done on the Monday counted in its own week
 * (`DatedRun.carriedFrom`), and the pace of the runs of those four weeks run at the
 * runner's own pace together (`runsAtOwnPace`, seconds a km), each null
 * with none; and whether the last of those weeks was done (`isWeekDone`,
 * for a plan of `runDays` run days a week). The weeks are the seven days
 * ending at `beforeKey`, the seven before them, and so on. A pace outside
 * 2:30 to 20:00 a km is a recording, not a run, and is left out.
 */
export function recentRunning(
  runs: readonly DatedRun[],
  beforeKey: string,
  runDays: number = DONE_WEEK_RUNS,
  longestFor: string = beforeKey
): {
  longestMinutes: number | null;
  longestKm: number | null;
  otherMinutes: number | null;
  paceSPerKm: number | null;
  lastWeekDone: boolean;
} {
  const from = shiftDays(beforeKey, -RECENT_RUN_DAYS);
  const lastWeekDone = isWeekDone(runs, shiftDays(beforeKey, -7), runDays);
  const longFrom = shiftDays(longestFor, -LONGEST_RECENT_RUN_DAYS);
  const eligible = eligibleRuns(runs).filter((run) => run.date! < beforeKey);
  const longWindow = eligible.filter((run) => run.date! >= longFrom);
  const recent = eligible.filter((run) => run.date! >= from);
  if (longWindow.length === 0 && recent.length === 0)
    return {
      longestMinutes: null,
      longestKm: null,
      otherMinutes: null,
      paceSPerKm: null,
      lastWeekDone,
    };
  const minutes = (run: DatedRun) => (run.duration ?? 0) / 60;
  // Run24 (2), (4): the pace of the runner's own running, not a session's.
  const ownPace = recent.filter(runsAtOwnPace);
  const seconds = ownPace.reduce((sum, run) => sum + (run.duration ?? 0), 0);
  const km = ownPace.reduce((sum, run) => sum + (run.distance ?? 0), 0) / 1000;
  const pace = km > 0 ? seconds / km : NaN;
  const weeks = Array.from({ length: RECENT_RUN_DAYS / 7 }, (_, i) => {
    const start = shiftDays(beforeKey, -7 * (i + 1));
    const end = shiftDays(beforeKey, -7 * i);
    return recent
      .filter((run) => {
        const day = run.carriedFrom ?? run.date!;
        return day >= start && day < end;
      })
      .map(minutes);
  });
  return {
    longestMinutes:
      longWindow.length === 0 ? null : Math.max(...longWindow.map(minutes)),
    longestKm:
      longWindow.length === 0
        ? null
        : Math.max(...longWindow.map((run) => (run.distance ?? 0) / 1000)),
    otherMinutes:
      recent.length === 0
        ? null
        : Math.max(
            ...weeks.map((week) =>
              week.length === 0
                ? 0
                : week.reduce((sum, m) => sum + m, 0) - Math.max(...week)
            )
          ),
    paceSPerKm: pace >= 150 && pace <= 1200 ? pace : null,
    lastWeekDone,
  };
}

/** The pace of the runs of the `RECENT_RUN_DAYS` to `todayKey`, today's
 *  included (`recentRunning`). */
export function recentPace(
  runs: readonly DatedRun[],
  todayKey: string
): number | null {
  return recentRunning(runs, shiftDays(todayKey, 1)).paceSPerKm;
}
