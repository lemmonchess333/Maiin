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
import { isVolumeEligible, type RunRecord } from "@/lib/runStatsEligibility";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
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
import type { ComingBack, DoneRun } from "./programTypes";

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
  /** The run's work was at a pace the plan pinned (`SavedRun
   *  .workPacePinned`): a goal-pace tempo, a long run's race-pace work. */
  workPacePinned?: boolean;
  /** "Did you run all of it?" (`SavedRun.ranAll`). Absent: not answered. */
  ranAll?: RanAll;
  /** Not a saved run but a planned one marked done by hand, set beside the
   *  saved runs for the run-walk ladder alone (`withMarkedRuns`). It has no
   *  distance, so `isVolumeEligible` refuses it. */
  markedDone?: boolean;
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

/**
 * Eng3 call 5 (running 13): the Mondays of the weeks a runner came back in
 * after a break, oldest first. A break is `LAYOFF_GAP_DAYS` or more between
 * runs, the line the app's `gap` already draws, and under
 * `LAYOFF_DETRAINED_DAYS`: a longer one is a return the plan climbs back
 * from (`comingBackOn`), with no time trial in its first three full weeks.
 * The week of the first run after each break, and the week of
 * `asOfKey` while the runner is away on one (they come back in it).
 */
export function breakReturnWeekKeys(
  days: readonly string[],
  asOfKey: string
): string[] {
  const dates = [...new Set(days.filter((d) => d <= asOfKey))].sort();
  const isBreak = (from: string, to: string) => {
    const away = wholeDaysTo(from, to);
    return away >= LAYOFF_GAP_DAYS && away < LAYOFF_DETRAINED_DAYS;
  };
  const weeks: string[] = [];
  for (let i = 1; i < dates.length; i++)
    if (isBreak(dates[i - 1], dates[i]))
      weeks.push(localWeekKey(parseLocalDate(dates[i])));
  const last = dates[dates.length - 1];
  if (last !== undefined && isBreak(last, asOfKey))
    weeks.push(localWeekKey(parseLocalDate(asOfKey)));
  return [...new Set(weeks)];
}

/** The break returns (`breakReturnWeekKeys`) of a runner's saved runs. */
export function breakReturnWeeksFromRuns(
  runs: readonly DatedRun[],
  asOfKey: string
): string[] {
  return breakReturnWeekKeys(runSessionDays(runs), asOfKey);
}

/** Eng3 call 5: whether week `weekKey` (a Monday) is one of the first two
 *  weeks of running after a break: the week the runner came back in, or
 *  the week after it. */
export function inFirstWeeksBack(
  returnWeeks: readonly string[],
  weekKey: string
): boolean {
  return returnWeeks.some(
    (back) =>
      weekKey === back ||
      weekKey === localDateString(addLocalDays(parseLocalDate(back), 7))
  );
}

/*
 * A2 (23 December 2026): which breaks the plan climbs back from.
 * `returnWeek.ts` says what the weeks after one hold.
 */

/** Days off, short of `LAYOFF_DETRAINED_DAYS`, from which one planned run
 *  missed makes a break. A Tropos heuristic. */
const LONG_GAP_DAYS = 14;

/** Planned runs missed that make a week or more off a break. One missed
 *  Wednesday is a seven-day gap for someone who runs twice a week, and is
 *  not one. A Tropos heuristic. */
const BREAK_MISSED_RUNS = 2;

/** Whether `daysOff` days between runs, with `missed` planned runs in them,
 *  are a break the plan climbs back from. */
export function isReturnFrom(daysOff: number, missed: number): boolean {
  if (daysOff >= LAYOFF_DETRAINED_DAYS) return true;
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
  runPlan?: {
    comingBack?: ComingBack;
    doneByHand?: readonly DoneRun[];
    runsPaceSPerKm?: number;
  } | null;
}
interface PlannedRunDay {
  id?: string;
  date?: string;
  templateId?: string;
  userOverride?: string | null;
  completed?: boolean;
  status?: string;
  skipReason?: string;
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
 * by hand was run. One skipped was not, whatever the reason: this weighs the
 * running missed, and says nothing about whose fault it was. A recovery or
 * another week that planned no run misses none.
 */
export function missedPlannedRuns(
  record: PlannedRunsRecord | null | undefined,
  lastRun: string,
  back: string
): number {
  if (!record) return 0;
  const days = new Set<string>();
  for (const { run, done } of plannedRunsOf(record))
    if (
      run.date &&
      run.date > lastRun &&
      run.date < back &&
      !done &&
      // D1: taken out of a crowded week, which planned it no longer.
      !isNotThisWeek(run)
    )
      days.add(run.date);
  return days.size;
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

/** A run this short, and under half the shortest run the person's plan
 *  gives them, tries a leg out and ends no break: five minutes on day 24
 *  gave a marathoner back their whole week. Someone whose planned runs are
 *  10 minutes is back with a run of five. Tropos heuristics. */
const TEST_JOG_MINUTES = 15;
const TEST_JOG_SHARE = 0.5;

/** The runs that end a break, or start one: all that count, but a test jog
 *  (`TEST_JOG_MINUTES`). */
function runsThatCount(
  runs: readonly DatedRun[],
  record: PlannedRunsRecord | null | undefined
): DatedRun[] {
  const planned = record
    ? plannedRunsOf(record).flatMap(({ run }) => {
        const id = run.userOverride ?? run.templateId;
        const template = RUN_TEMPLATES.find((t) => t.id === id);
        return template && template.type !== "race"
          ? [template.estimatedDuration]
          : [];
      })
    : [];
  const shortest = planned.length > 0 ? Math.min(...planned) : 0;
  const least = Math.min(TEST_JOG_MINUTES, shortest * TEST_JOG_SHARE);
  return eligibleRuns(runs).filter(
    (run) => run.duration === undefined || run.duration >= least * 60
  );
}

/** What the person was running up to `lastRun`, the break's first day off
 *  the day after it. */
function runningBefore(
  runs: readonly DatedRun[],
  lastRun: string
): RunningBefore {
  const until = runs.filter((run) => !!run.date && run.date <= lastRun);
  const { longestKm, longestMinutes, otherMinutes } = recentRunning(
    until,
    shiftDays(lastRun, 1)
  );
  const templates = until.map((run) =>
    RUN_TEMPLATES.find((t) => t.id === run.templateId)
  );
  return {
    longestKm: longestKm ?? 0,
    longestMinutes: longestMinutes ?? 0,
    otherMinutes: otherMinutes ?? 0,
    ranHard: until.some(
      (run, i) =>
        SESSION_TYPES.has(run.activityType ?? "") ||
        SESSION_TYPES.has(templates[i]?.type ?? "")
    ),
    backToBack: templates.some((t) => !!t?.config.backToBack),
  };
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
 * of it: a day back running has paid for a day off, and the rest is added
 * to the new days off. So a return is never eased less for being broken.
 *
 * A return the person asked for (`comingBackFromPause`) is kept the same
 * way, however short its gap.
 */
export function comingBackOn(
  runs: readonly DatedRun[],
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined
): ComingBack | null {
  const read = runsThatCount(
    runsForReturn(runs, asOfKey, record),
    record
  ).filter((run) => run.date! <= asOfKey);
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
  // A read as long as it goes, all of it since the day back, has lost the
  // first run back, and the day kept stands.
  const backIsLost =
    !!kept && runs.length >= RECENT_RUN_SCAN_LIMIT && dates[0] > kept.back;
  let coming: ComingBack | null =
    kept && !dates.includes(kept.lastRun)
      ? // The break is older than the runs read. The day back is the first
        // run's, where the plan was built while they were still away.
        {
          ...kept,
          back: backIsLost
            ? kept.back
            : (dates.find((day) => day >= kept.back) ?? asOfKey),
        }
      : null;
  dates.forEach((lastRun, i) => {
    if (kept && lastRun < kept.lastRun) return;
    const back = dates[i + 1] ?? asOfKey;
    const days = wholeDaysTo(lastRun, back);
    const isKept = kept?.lastRun === lastRun;
    if (
      !isKept &&
      (days < LAYOFF_GAP_DAYS ||
        !isReturnFrom(days, missedPlannedRuns(record, lastRun, back)))
    )
      return;
    const left = isKept
      ? leftOnTheDayBack(kept)
      : coming
        ? leftOf(coming, lastRun)
        : 0;
    const before = runningBefore(read, lastRun);
    const earlier = isKept
      ? kept.before
      : left > 0 && coming
        ? coming.before
        : before;
    coming = {
      ...(isKept ? kept : {}),
      lastRun,
      back,
      daysOff: Math.max(LAYOFF_GAP_DAYS, days + left),
      before: mostOf(before, earlier),
    };
  });
  return coming && shapesWeekOf(coming, asOfKey) ? coming : null;
}

/** What was left of a return on `day`, in days off: a day back running has
 *  paid for one. */
const leftOf = (coming: ComingBack, day: string): number =>
  Math.max(0, coming.daysOff - wholeDaysTo(coming.back, day));

/** What an earlier return had left on the day this one was back, the days
 *  off besides its own. Nothing for the shortest return, which a pause of a
 *  day or two is given as well (`comingBackFromPause`). */
const leftOnTheDayBack = (coming: ComingBack): number =>
  coming.daysOff <= LAYOFF_GAP_DAYS
    ? 0
    : Math.max(0, coming.daysOff - wholeDaysTo(coming.lastRun, coming.back));

/** The pause a return is from (`RunPause`, `runPause.ts`). */
export interface EndedPause {
  /** The day the person first said so. */
  from: string;
  /** The day the runs came off, where they did. */
  offFrom: string | null;
  /** It ended on the run and walk ladder; what they ran before the runs
   *  came off, where it was read. */
  ladder?: { before?: RunningBefore };
}

/**
 * D2: the return a person is given on `asOfKey`, the day they say something
 * no longer hurts or they are well: the one the same days off give anyone
 * (`comingBackOn`), with nothing to miss, since the plan had taken the runs
 * off. Two things a break doesn't have:
 *
 *   - they are always given one, the shortest where they were off for under
 *     a week, which is no break by itself: their first run is easy and a
 *     hard session waits two days;
 *   - easy running through it is no gap, and its days are read for the hard
 *     sessions alone (`easyDaysOf`).
 *
 * The run and walk ladder is no return to the plan's own running: the days
 * off are counted from when the runs came off, and the long run climbs from
 * the ladder's longest.
 */
export function comingBackFromPause(
  runs: readonly DatedRun[] | null,
  asOfKey: string,
  record: PlannedRunsRecord | null | undefined,
  { from, offFrom, ladder }: EndedPause
): ComingBack {
  const read = runsThatCount(runsForReturn(runs, asOfKey, record), record);
  const lastRun =
    lastDayOf(read.map((run) => run.date!).filter((day) => day < asOfKey)) ??
    shiftDays(from, -1);
  const lately = runningBefore(read, lastRun);
  const said = { pausedFrom: from, ...(offFrom ? { offFrom } : {}) };
  if (ladder)
    return {
      lastRun,
      back: asOfKey,
      daysOff: wholeDaysTo(offFrom ?? from, asOfKey),
      before: mostOf(ladder.before ?? lately, lately),
      climbsFrom: { km: lately.longestKm, minutes: lately.longestMinutes },
      ...said,
    };
  const earlier = comingBackOn(runs ?? [], lastRun, record);
  const left = earlier ? leftOf(earlier, lastRun) : 0;
  return {
    lastRun,
    back: asOfKey,
    daysOff: Math.max(LAYOFF_GAP_DAYS, wholeDaysTo(lastRun, asOfKey) + left),
    before: earlier && left > 0 ? mostOf(lately, earlier.before) : lately,
    ...said,
  };
}

/** The days up to a return with easy running at the most: from the day a
 *  pause was called, where one was. */
export const easyDaysOf = ({ pausedFrom, back }: ComingBack): number =>
  pausedFrom ? wholeDaysTo(pausedFrom, back) : 0;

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

/** Whether a return says anything of the week of `dayKey`: through its own
 *  weeks, and for as long after them as they sit in the month the plan's
 *  climb is read from, whose short weeks would hold it back
 *  (`RECENT_RUN_DAYS`). After easy running alone, as long as the same days
 *  off: the long run was held through them, and climbs from there. */
export const shapesWeekOf = (comingBack: ComingBack, dayKey: string) =>
  wholeWeeksBetween(
    returnStarts(comingBack.back),
    localWeekKey(parseLocalDate(dayKey))
  ) <
  returnWeeks(Math.max(comingBack.daysOff, easyDaysOf(comingBack))) +
    RECENT_RUN_DAYS / 7;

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

const eligibleRuns = (runs: readonly DatedRun[]) =>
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
 * longest run, and the pace of the runs of those four weeks run at the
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
      .filter((run) => run.date! >= start && run.date! < end)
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
