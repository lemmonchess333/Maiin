import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import {
  isLongRunTemplate,
  isRunWalkTemplateId,
  OFF_LADDER_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  sameTimeOnFeetFamily,
  TIME_ON_FEET_LONG_MINUTES,
  timeOnFeetLongId,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { shorteningRank } from "@/lib/planDeloadWeek";
import { isLongestRunKm, statedPaceSPerKm } from "@/lib/sizingPace";
import { BEGINNER_QUALITY_RUN_MINUTES } from "./newRunner";
import { firstFullWeekKey } from "./runPlanTiming";
import { plannedRunMinutes } from "./runTimeLimits";
import { fitsPace } from "./sessionDose";
import type { ScheduledRunDay } from "./programTypes";

/**
 * The running a person starts a race plan from: their recent weekly minutes
 * and their longest recent run, confirmed by them, from their recorded runs
 * (`recorded`) or as they said it (`self_reported`). The plan starts there
 * and climbs (`runningClimb`): it is a starting point, not a ceiling.
 * Someone new to running has none: setup's "New to running" (Run20 (5),
 * and the starter goal Run9 reopened for them) is their start.
 */
export interface RunningBaseline {
  version: 1;
  experience: "building" | "returning" | "regular";
  weeklyMinutes: number;
  longestRunMinutes: number;
  /** How far that longest run was, km to one decimal, where they said: the
   *  first long run is then no longer than it (C1), and their pace sizes the
   *  plan until a benchmark or saved runs give one (`statedPaceSPerKm`). */
  longestRunKm?: number;
  confirmedAt: string;
  source: "self_reported" | "recorded";
}

export function isRunningBaseline(
  value: unknown,
  allowIncomplete = false
): value is RunningBaseline {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as RunningBaseline;
  if (
    v.version !== 1 ||
    !["building", "returning", "regular"].includes(v.experience) ||
    !["self_reported", "recorded"].includes(v.source) ||
    typeof v.confirmedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v.confirmedAt) ||
    localDateString(parseLocalDate(v.confirmedAt)) !== v.confirmedAt ||
    !Number.isFinite(v.weeklyMinutes) ||
    !Number.isFinite(v.longestRunMinutes) ||
    (v.longestRunKm !== undefined && !Number.isFinite(v.longestRunKm))
  )
    return false;
  return (
    allowIncomplete ||
    (Number.isInteger(v.weeklyMinutes) &&
      v.weeklyMinutes >= 10 &&
      v.weeklyMinutes <= 1200 &&
      Number.isInteger(v.longestRunMinutes) &&
      v.longestRunMinutes >= 10 &&
      v.longestRunMinutes <= 300 &&
      v.longestRunMinutes <= v.weeklyMinutes &&
      (v.longestRunKm === undefined ||
        isLongestRunKm(v.longestRunKm, v.longestRunMinutes)))
  );
}

/** Whether a starting point holds back only for its longest run's distance:
 *  the minutes are a plan's to start from, and no one runs that far in them.
 *  The two forms that ask for it say so, in place of the minutes' line. */
export function longestRunKmIsOff(value: RunningBaseline | null): boolean {
  if (!value || value.longestRunKm === undefined) return false;
  const { longestRunKm: _off, ...minutes } = value;
  return isRunningBaseline(minutes) && !isRunningBaseline(value);
}

/** A watch reads a 14 km run as 13.8: a rung within 2% of the longest run is
 *  the same run. A Tropos heuristic. */
const SAME_DISTANCE = 1.02;

/**
 * Whether a run of a plan's ladder is no longer than the longest run a
 * starting point gives (C1): by its distance where both have one, else by
 * its minutes. Read by minutes alone, a long run was one the person had
 * never run wherever the plan's pace was quicker than theirs.
 *
 * `atRacePace`: the minutes are at the easy pace of a race they gave, which
 * says how long the run takes them as well as the distance does. It is then
 * held to both, so typing the distance only ever holds a plan back: a 5K
 * runner at 17:40 who added 15.8 km had her long runs climb to 20 km, and
 * to 16 with the box left empty.
 */
export function withinLongestRun(
  baseline: Pick<RunningBaseline, "longestRunMinutes" | "longestRunKm">,
  run: { minutes: number; km?: number },
  atRacePace = false
): boolean {
  const byMinutes = run.minutes <= baseline.longestRunMinutes;
  if (
    baseline.longestRunKm === undefined ||
    run.km === undefined ||
    !Number.isFinite(run.km)
  )
    return byMinutes;
  return (
    run.km <= baseline.longestRunKm * SAME_DISTANCE &&
    (byMinutes || !atRacePace)
  );
}

/** One rung of the climb: its minutes, whether it is a long run, and a
 *  long run's distance (an easy run's, and a long run's in time on feet,
 *  is never done by distance). */
interface ClimbRung {
  minutes: number;
  km: number;
  long: boolean;
}

/**
 * The rungs a person's longest run climbs, for a runner at
 * `easyPaceSPerKm`: the easy runs shorter than the first long run, then the
 * long runs (Run23's ladder), each with its minutes at that pace (Run17;
 * the template's own minutes without a pace) and a long run with its
 * distance. Run26 (2): a plan in time on feet climbs its own long runs, and
 * every other plan the distance ladder's; a back-to-back run is never a
 * rung.
 */
function longRunRungs(
  easyPaceSPerKm?: number | null,
  timeOnFeet = false
): ClimbRung[] {
  const rungs = RUN_TEMPLATES.filter(
    (t) =>
      (t.type === "long" &&
        !OFF_LADDER_RUN_TEMPLATE_IDS.has(t.id) &&
        !t.config?.racePaceBlocks &&
        Boolean(t.config?.timeOnFeet) === timeOnFeet) ||
      (t.type === "easy" &&
        !t.config?.strides &&
        !t.config?.pickUps &&
        !t.config?.backToBack &&
        !isRunWalkTemplateId(t.id))
  )
    .map((t): ClimbRung => ({
      minutes: plannedRunMinutes(t, easyPaceSPerKm),
      km: (t.type === "long" && t.config?.targetDistanceKm) || Infinity,
      long: t.type === "long",
    }))
    // By minutes, a long run before an easy run of the same.
    .sort(
      (a, b) =>
        a.minutes - b.minutes || Number(b.long) - Number(a.long) || a.km - b.km
    );
  const firstLong = rungs.find((r) => r.long)!.minutes;
  return rungs.filter(
    (r, i) =>
      (r.long || r.minutes < firstLong) && r.minutes !== rungs[i - 1]?.minutes
  );
}

/** How many minutes the week's running besides the long run climbs each
 *  week: a rung at the foot of the plan's easy ladder (10, 20, 30 … minutes),
 *  a Tropos heuristic beside the newer runner's five a run a week
 *  (`NEW_RUNNER_BUILD_MINUTES`). */
export const CLIMB_OTHER_RUNS_MINUTES = 10;

/** The most a week's runs may take in a week of the climb. */
export interface RunningClimbWeek {
  /** Any one run, in minutes: the long run's rung this week. */
  longestMinutes: number;
  /** The week's runs besides the long run, together, in minutes. */
  otherMinutes: number;
}

/**
 * How far a person's running has climbed from their starting point by the
 * week starting `weekKey`. The plan's first long run is the rung at or under
 * their longest run, and it climbs one rung a week (Run23's ladder; the
 * easy runs under its first rung are rungs too), so it is never more than a
 * rung past anything the climb held before it. The rest of the week starts
 * at what they reported beside that run and climbs a rung of the easy
 * ladder a week (`CLIMB_OTHER_RUNS_MINUTES`). In the plan's step-back weeks
 * (`isStepBack`) the climb comes a rung under the week before and doesn't
 * move on, as the race curve's own step-back weeks ease off.
 *
 * The climb starts in the first full week from the day the starting point
 * was confirmed (`firstFullWeekKey`): a week before it, a lead-in, is held
 * to the starting point. The race curve the plan is built to stays the
 * upper bound, so once the climb has passed it the starting point shapes
 * nothing.
 *
 * It climbs from what was done, where that is known (`done`): never more
 * than a rung above the longest run of the 30 days before the week's long
 * run (`LONGEST_RECENT_RUN_DAYS`; the starting point's own counting through
 * the climb's first four weeks), and
 * that rung only after a week that was done (`isWeekDone`); the
 * rest of the week never more than a step above the most a week of the
 * four ran besides its longest. A missed week holds the climb, and long
 * runs skipped no longer build it:
 * the single run far longer than the month's longest is the injury signal
 * the evidence supports best (Frandsen 2025). It never comes under the
 * starting point. The weeks ahead of this one, whose runs aren't done yet,
 * climb by the calendar, as if the plan is followed.
 *
 * The rungs are minutes at `easyPaceSPerKm`: the runner's confirmed easy
 * pace, else the pace of their recent runs, so a long run's rung is the
 * minutes it takes them.
 *
 * Tropos heuristics in the RUN-EV-06 register: the rungs are the plan's
 * own ladders; no percentage is taken from a source.
 */
export function runningClimb(
  baseline: RunningBaseline,
  weekKey: string,
  options: {
    easyPaceSPerKm?: number | null;
    /** C1: that pace is a race's (`withinLongestRun`). */
    atRacePace?: boolean;
    /** Run26 (2): the plan sizes its long runs in time on feet. */
    timeOnFeet?: boolean;
    isStepBack?: (weekKey: string) => boolean;
    /** What was done before this week, from the saved runs: the longest
     *  run of the 30 days before the week's long run, in minutes and in km
     *  (null with none), and whether the week before it was done. Null or
     *  absent: not known. */
    done?: {
      longestMinutes: number | null;
      longestKm?: number | null;
      /** The most one of the four weeks before it ran besides its longest
       *  run, in minutes (null with none). */
      otherMinutes?: number | null;
      lastWeekDone: boolean;
    } | null;
  } = {}
): RunningClimbWeek {
  const rungs = longRunRungs(options.easyPaceSPerKm, options.timeOnFeet);
  let start = 0;
  rungs.forEach((rung, i) => {
    if (withinLongestRun(baseline, rung, options.atRacePace)) start = i;
  });
  const startWeek = firstFullWeekKey(baseline.confirmedAt);
  const week = localWeekKey(parseLocalDate(weekKey));
  const isStepBack = options.isStepBack ?? (() => false);
  let climbed = 0;
  const weeks = Math.max(0, wholeWeeksBetween(startWeek, week));
  for (let k = 0; k < weeks; k++) {
    const key = localDateString(addLocalDays(parseLocalDate(startWeek), k * 7));
    if (!isStepBack(key)) climbed += 1;
  }
  // A step-back week is a rung under the week before it.
  const steps =
    week >= startWeek && isStepBack(week) ? Math.max(0, climbed - 2) : climbed;
  // The long run's share of their week, at the pace they ran it where they
  // gave its distance.
  const statedPace = statedPaceSPerKm(baseline);
  const startOther = Math.max(
    0,
    baseline.weeklyMinutes -
      (statedPace && Number.isFinite(rungs[start].km)
        ? (rungs[start].km * statedPace) / 60
        : rungs[start].minutes)
  );
  let longSteps = steps;
  let otherMinutes = startOther + CLIMB_OTHER_RUNS_MINUTES * steps;
  const done = options.done;
  if (done) {
    const reported = weeks < RECENT_REPORT_WEEKS;
    // The rung the runs done have reached (`doneRungOf`), and the one
    // climb rule (`climbFromDone`) from it. A rung of the distance ladder
    // is done by its distance, as the plan without a starting point reads
    // it (`holdLongRunToDone`): a slow 24 km has not run 26. Read by
    // minutes, a slow long run did the next rung, and after a missed week
    // the long run went 24 km to 28 (engine audit, 30 November 2026). By
    // minutes still where the runs carry no distance, and for the rest of
    // the ladder, which has none; and the minutes the starting point
    // reported count for its first weeks, as they always did.
    const longestKm = done.longestKm ?? 0;
    const runsRung = doneRungOf(
      rungs.map((rung) =>
        Number.isFinite(rung.km) && longestKm > 0
          ? { minutes: Infinity, km: rung.km }
          : { minutes: rung.minutes, km: Infinity }
      ),
      done.longestMinutes ?? 0,
      longestKm
    );
    const statedKm = baseline.longestRunKm;
    const reportedRung = reported
      ? doneRungOf(
          rungs.map((rung) =>
            statedKm !== undefined && Number.isFinite(rung.km)
              ? { minutes: Infinity, km: rung.km }
              : { minutes: rung.minutes, km: Infinity }
          ),
          baseline.longestRunMinutes,
          statedKm ?? 0
        )
      : -1;
    const doneRung = Math.max(runsRung, reportedRung);
    longSteps =
      climbFromDone({
        planned: start + steps,
        floor: start,
        done: doneRung,
        step: 1,
        lastWeekDone: done.lastWeekDone,
      }) - start;
    // The rest of the week the same way: a step above the most a week of
    // the four ran besides its longest run, and held there after a missed
    // week.
    const otherDone = Math.max(
      done.otherMinutes ?? 0,
      reported ? baseline.weeklyMinutes - baseline.longestRunMinutes : 0
    );
    otherMinutes = climbFromDone({
      planned: otherMinutes,
      floor: startOther,
      done: otherDone,
      step: CLIMB_OTHER_RUNS_MINUTES,
      lastWeekDone: done.lastWeekDone,
    });
  }
  return {
    longestMinutes:
      rungs[Math.min(rungs.length - 1, start + longSteps)].minutes,
    otherMinutes,
  };
}

/**
 * Eng1 call 13 (owner, 28 November 2026): the one climb rule every plan's
 * long run keeps, race block or rolling, with a starting point or without
 * one, and a starting point's other runs with it. A week comes `step` past
 * the most that was done (`done`) after a week that was done, and holds
 * there after one that wasn't; never under `floor`, where the plan opens,
 * and never past `planned`, where the plan's own climb has reached by the
 * week. That climb is the plan's top rate: a rung a week in a race block
 * (`rampLongTierId`), a rung every `RollingSpec.weeksPerLongRung` build
 * weeks in a rolling plan, and it is this rule with every week done, so the
 * weeks ahead, not yet run, are shown by it. A `planned` under `floor` (a
 * step-back, taper or return week) stands: the rule only ever holds a week
 * back. Run23's rule, with its STATUS line's reading of what was done; a
 * Tropos heuristic in the RUN-EV-06 register. Eng1 call 13 STATUS
 * (owner, 29 November 2026): a person with no saved runs at all, none
 * saved or imported ever, climbs by the calendar (`hasSavedRuns`): only
 * saved runs that show a gap hold a week.
 */
export function climbFromDone(input: {
  planned: number;
  floor: number;
  done: number;
  step: number;
  lastWeekDone: boolean;
}): number {
  const { planned, floor, done, step, lastWeekDone } = input;
  return Math.min(planned, Math.max(floor, done + (lastWeekDone ? step : 0)));
}

/**
 * The highest rung of a ladder the runs done have reached (-1 for none): a
 * run within `DONE_RUNG_SHARE` of a rung's minutes has done it, as a rung's
 * minutes are an estimate at a pace (a 10 km run in 60.5 minutes has done
 * a rung planned at 60.8), and a long run's rung is done by its distance
 * too, however quickly it was run.
 */
export function doneRungOf(
  rungs: readonly { minutes: number; km: number }[],
  longestMinutes: number,
  longestKm: number
): number {
  let doneRung = -1;
  rungs.forEach((rung, i) => {
    if (
      rung.minutes * DONE_RUNG_SHARE <= longestMinutes ||
      rung.km * DONE_RUNG_SHARE <= longestKm
    )
      doneRung = i;
  });
  return doneRung;
}

/** How long the starting point's own running counts as done: the climb's
 *  first four weeks, the window it was given for. */
const RECENT_REPORT_WEEKS = 4;

/** How much of a rung's minutes a run has to take to have done it: 95%, a
 *  Tropos heuristic for a pace's day-to-day spread. */
export const DONE_RUNG_SHARE = 0.95;

/** The shortest run a fit cuts to: a taper's (deep dive D13), and any
 *  week's, which runs fewer days instead (B2). A Tropos heuristic. */
const SHORTEST_RUN_MINUTES = 20;

/** B2: the longest run from which every run of a week is 20 minutes or more:
 *  someone who runs 15 minutes runs 20 with a walk break, and four or five
 *  runs of 10 are no week of running. Under it a run is no longer than the
 *  longest they gave. A Tropos heuristic. */
const FULL_RUNS_FROM_MINUTES = 15;

/** B2: the weekly minutes from which three run days stay three: two runs of
 *  20 beside a long run of 40. */
const KEEPS_THREE_DAYS_MINUTES = 80;

/** B2: how many weeks of a plan someone building a routine runs before one
 *  faster session may join a week their climb still holds. A Tropos
 *  heuristic, the shorter end of the four to six weeks a new runner has. */
const EASY_WEEKS_FIRST = 4;

/**
 * B2: whether someone building a routine is ready for one faster session a
 * week in a week the climb still holds under the plan's: four weeks into the
 * plan, with a run of 40 minutes behind them
 * (`BEGINNER_QUALITY_RUN_MINUTES`). It went by the climb alone, which the
 * plan's days set: 90 minutes a week got a faster session in ten weeks of a
 * 12-week 10K plan on three days, two on four and none on five.
 */
export function readyForOneFaster(
  baseline: RunningBaseline,
  weekKey: string,
  /** Whole weeks of the plan before this one. */
  weeksIn: number,
  options: Parameters<typeof runningClimb>[2] = {}
): boolean {
  return (
    baseline.experience === "building" &&
    weeksIn >= EASY_WEEKS_FIRST &&
    longestRunBefore(baseline, weekKey, options) >=
      BEGINNER_QUALITY_RUN_MINUTES * DONE_RUNG_SHARE
  );
}

/** The longest run done before a week, in minutes: the saved runs' where they
 *  are known (`done`), else where the climb had come by then, as if
 *  followed. The two weeks before are asked, as one may be a step-back. */
function longestRunBefore(
  baseline: RunningBaseline,
  weekKey: string,
  options: Parameters<typeof runningClimb>[2] = {}
): number {
  if (options.done) return options.done.longestMinutes ?? 0;
  return Math.max(
    ...[1, 2].map(
      (back) =>
        runningClimb(
          baseline,
          localDateString(addLocalDays(parseLocalDate(weekKey), -7 * back)),
          options
        ).longestMinutes
    )
  );
}

/** Of a week's runs, the one to give up first so the rest keep the most room
 *  between them, the week taken round from Sunday to Monday; then the latest.
 *  Its index, null with none to give up. */
function mostCrowdedRun(
  week: readonly ScheduledRunDay[],
  mayGo: (row: ScheduledRunDay) => boolean
): number | null {
  const gapsWithout = (index: number): number[] => {
    const days = week
      .filter((_, i) => i !== index)
      .map((row) => row.dayIndex)
      .sort((a, b) => a - b);
    return days
      .map((day, i) => (days[i + 1] ?? days[0] + 7) - day)
      .sort((a, b) => a - b);
  };
  let best: { index: number; gaps: number[] } | null = null;
  week.forEach((row, index) => {
    if (!mayGo(row)) return;
    const gaps = gapsWithout(index);
    const differs = best
      ? gaps.findIndex((gap, i) => gap !== best!.gaps[i])
      : 0;
    if (!best || differs < 0 || gaps[differs] > best.gaps[differs])
      best = { index, gaps };
  });
  return best === null ? null : (best as { index: number }).index;
}

/**
 * Fit a week of generated runs to how far the person's running has climbed
 * (`runningClimb`). Each run takes at most the climb's longest run, and the
 * runs besides the long run at most the climb's minutes for them, so the
 * long run keeps its rung. The minutes come out of the easy runs first, the
 * longest first, so the week keeps one faster session (B2): it came out of
 * the longest run of the weekday, which was the session, so each day more
 * someone offered took faster running away. Saved work, run-walk sessions
 * and the race are left as they are.
 *
 * Someone building a routine runs easy while the climb still holds their
 * week under the plan's: strides stay, and one faster session once they
 * are `ready` (`readyForOneFaster`). Someone returning after a break has
 * neither. Once the climb doesn't hold the week,
 * the plan's own sessions stand.
 *
 * A week without the minutes for 20 on every day runs fewer days instead,
 * two at least (B2): 60 minutes on five days is three runs of 20, not one of
 * 20 and four of 10. The days come back as the climb goes on. Its session
 * goes before its last easy run does, so no week is a session and a long run
 * alone, and the run left beside the long run closes with strides or holds
 * pick-ups in the session's place. Three days a week stay three for someone
 * on 80 minutes or more. A floor still binds honestly: the total may stand
 * over the climb's.
 */
export function fitWeekToRunningBaseline(
  week: ScheduledRunDay[],
  baseline: RunningBaseline | null | undefined,
  climb: RunningClimbWeek | null,
  easyPaceSPerKm?: number | null,
  {
    cutting = false,
    ready = false,
    sparesSessions = false,
  }: {
    /** A taper or race week (deep dive D13): its weekday runs keep only
     *  their own minutes, not the long run's as well, so the week cuts its
     *  running rather than moving the long run's minutes onto the weekdays. */
    cutting?: boolean;
    /** `readyForOneFaster`: a held week keeps one faster session. */
    ready?: boolean;
    /** A week for a runner back from a break (`OnReturn.sparesSessions`):
     *  its easy runs come down to `SHORTEST_RUN_MINUTES` before any session
     *  goes, and its taper's sharpener stays. A 10K runner on three runs
     *  lost the sharpener before her race to a week off a month earlier,
     *  over ten minutes of easy running. */
    sparesSessions?: boolean;
  } = {}
): ScheduledRunDay[] {
  if (!isRunningBaseline(baseline) || !climb) return week;
  const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);
  const templateFor = (row: ScheduledRunDay) =>
    templateOf(row.userOverride ?? row.templateId);
  const minutes = (t: RunTemplate) => plannedRunMinutes(t, easyPaceSPerKm);
  /** The longest run of the week, never under the shortest a week holds. */
  const longestMinutes =
    baseline.longestRunMinutes >= FULL_RUNS_FROM_MINUTES
      ? Math.max(climb.longestMinutes, SHORTEST_RUN_MINUTES)
      : climb.longestMinutes;
  const protectedRow = (row: ScheduledRunDay) =>
    row.type === "race" ||
    row.completed ||
    row.userOverride ||
    isRunWalkTemplateId(row.templateId) ||
    (row.status && row.status !== "planned");
  const fitted = (row: ScheduledRunDay) => !protectedRow(row);
  const runMinutes = (rows: ScheduledRunDay[]) =>
    rows.reduce((sum, row) => {
      const t = templateFor(row);
      return sum + (t && t.type !== "race" ? minutes(t) : 0);
    }, 0);
  /** The long run's day, by what the plan put there. Run26 (2): an
   *  ultra's back-to-back run is a second long run (`isLongRunTemplate`),
   *  held to the long run's climb rather than the rest of the week's, whose
   *  ten minutes a week would never let one in; the week's own hold (Run24
   *  (6)) still bounds the week it is in. */
  const isLongRow = (row: ScheduledRunDay) =>
    isLongRunTemplate(
      templateOf(row.trainingBasis?.originalTemplateId ?? row.templateId)
    );
  // A week with no long run gives its runs the long run's minutes too: a
  // lead-in. A taper or race week does not (`cutting`): there the five
  // 30-minute runs after a build of five 20s were the long run's minutes
  // moved onto the weekdays.
  const noLongRun = !week.some((row) => fitted(row) && isLongRow(row));
  /** A taper or race week with no long run: its weekday runs keep their
   *  own minutes, cut to no shorter than `SHORTEST_RUN_MINUTES`. */
  const cutsWeekdays = cutting && noLongRun;
  const otherMinutes =
    climb.otherMinutes + (noLongRun && !cutting ? longestMinutes : 0);
  // Still building towards the plan: the climb holds a run or the rest of
  // the week under what the plan asks for.
  const building =
    week.some((row) => {
      const t = templateFor(row);
      return fitted(row) && t && minutes(t) > longestMinutes;
    }) ||
    runMinutes(week.filter((row) => fitted(row) && !isLongRow(row))) >
      otherMinutes;
  const easyOnly = building && baseline.experience !== "regular";
  const isSession = (t: RunTemplate | undefined) =>
    t?.type === "tempo" || t?.type === "intervals";
  // B2: the faster session a held week keeps, a time trial before any other,
  // else the longest.
  let kept: number | null = null;
  if (!easyOnly || ready)
    week.forEach((row, index) => {
      const t = templateFor(row);
      if (!t || !isSession(t) || !fitted(row)) return;
      const best = kept === null ? undefined : templateFor(week[kept]);
      const trial = (x: RunTemplate) => Number(Boolean(x.config.timeTrial));
      if (
        !best ||
        trial(t) > trial(best) ||
        (trial(t) === trial(best) && minutes(t) > minutes(best))
      )
        kept = index;
    });
  const replace = (
    row: ScheduledRunDay,
    t: RunTemplate,
    reason: NonNullable<ScheduledRunDay["trainingBasis"]>["reason"]
  ): ScheduledRunDay =>
    t.id === row.templateId
      ? row
      : {
          ...row,
          templateId: t.id,
          type: t.type,
          trainingBasis: {
            originalTemplateId:
              row.trainingBasis?.originalTemplateId ?? row.templateId,
            confirmedAt: baseline.confirmedAt,
            // B7: a trial on offer stays one, whatever its easy run is.
            reason:
              row.trainingBasis?.reason === "trialOffer"
                ? "trialOffer"
                : reason,
          },
        };
  const choices = (
    original: RunTemplate,
    ceiling: number,
    onlyEasy = false
  ) => {
    const fitting = RUN_TEMPLATES.filter(
      (t) =>
        t.type !== "race" &&
        !isRunWalkTemplateId(t.id) &&
        (t.id === original.id || !OFF_LADDER_RUN_TEMPLATE_IDS.has(t.id)) &&
        fitsPace(t, easyPaceSPerKm) &&
        // A time trial is fitted to a shorter trial, never to an interval
        // session, nor an interval session to a trial (Run24 (4)).
        Boolean(t.config?.timeTrial) === Boolean(original.config?.timeTrial) &&
        // Run26 (2): time on feet stays time on feet, a back-to-back a
        // back-to-back, and no other run becomes either.
        (onlyEasy
          ? !t.config?.timeOnFeet
          : sameTimeOnFeetFamily(original, t)) &&
        minutes(t) <= ceiling &&
        (onlyEasy
          ? t.type === "easy" && !t.config?.strides && !t.config?.pickUps
          : shorteningRank(original, t) !== null &&
            Boolean(t.config?.strides) === Boolean(original.config?.strides) &&
            // Run24 (8): pick-ups stay pick-ups, as strides stay strides.
            Boolean(t.config?.pickUps) === Boolean(original.config?.pickUps))
    ).sort(
      (a, b) =>
        // Run24 (5): the same kind of work, its own ladder first.
        (onlyEasy
          ? 0
          : shorteningRank(original, b)! - shorteningRank(original, a)!) ||
        minutes(b) - minutes(a) ||
        a.id.localeCompare(b.id)
    );
    return (
      fitting[0] ??
      RUN_TEMPLATES.filter(
        (t) =>
          t.type === "easy" &&
          !t.config?.strides &&
          !t.config?.pickUps &&
          !t.config?.timeOnFeet &&
          !isRunWalkTemplateId(t.id) &&
          minutes(t) <= ceiling
      ).sort((a, b) => minutes(b) - minutes(a))[0]
    );
  };
  const shortTrial = RUN_TEMPLATES.find((t) => t.id === "time_trial_3k")!;
  const rows = week.map((row, index) => {
    const original = templateFor(row);
    if (!fitted(row) || !original) return row;
    // A long run is run easy, and climbs as a long run.
    const faster =
      isSession(original) ||
      Boolean(original.config?.strides) ||
      Boolean(original.config?.pickUps);
    const strides =
      Boolean(original.config?.strides) && baseline.experience === "building";
    const easy = easyOnly && faster && !strides && index !== kept;
    const ceiling = Math.min(
      minutes(original),
      longestMinutes,
      // B2: an all-out trial in a held week is 3 km.
      easyOnly && index === kept && original.config.timeTrial
        ? minutes(shortTrial)
        : Infinity
    );
    const replacement = choices(original, ceiling, easy);
    return replacement
      ? replace(
          row,
          replacement,
          !easy
            ? "longest"
            : original.config.timeTrial && baseline.experience === "building"
              ? "trial"
              : "experience"
        )
      : row;
  });
  /**
   * What the week gives up next to come under its minutes: the smallest
   * step down of the first of these there is, from the longest run it can.
   * An easy run, down to 30 minutes; a second faster session; an easy run
   * to 20, one with strides last; then, where nothing else is `left` to
   * give, the kept session to a shorter one of its kind, then to an easy
   * run. In the weeks a return from a break
   * can still be read in (`sparesSessions`) every session goes with the kept
   * one. The order is a Tropos heuristic.
   */
  const shortest = Math.min(SHORTEST_RUN_MINUTES, longestMinutes);
  const nextCut = (from: readonly ScheduledRunDay[], left: boolean) =>
    from
      .flatMap((row, index) => {
        const original = templateFor(row);
        if (!fitted(row) || !original || isLongRow(row)) return [];
        const next = choices(original, minutes(original) - 0.01);
        // The sharpener of a runner back from a break stays: shorter than
        // the easy runs it would leave are, and the week's only quick one.
        if (cutsWeekdays && sparesSessions && original.type !== "easy")
          return [];
        // No further than 20 minutes: a week keeps runs, not 10-minute jogs.
        if (!next || minutes(next) < shortest) return [];
        const atLeast = (most: number) => minutes(next) >= most;
        const order = isSession(original)
          ? weekRowOf(row) !== kept && !sparesSessions
            ? 1
            : isSession(next)
              ? 4
              : 5
          : atLeast(30)
            ? 0
            : original.config.strides
              ? 3
              : 2;
        return order < 4 || left
          ? [{ index, next, order, duration: minutes(original) }]
          : [];
      })
      .sort(
        (a, b) =>
          a.order - b.order || b.duration - a.duration || b.index - a.index
      )[0];
  /** A row's place in the week given, which dropping a run doesn't move. */
  const weekRowOf = (row: ScheduledRunDay) =>
    week.findIndex((planned) => planned.dayIndex === row.dayIndex);
  const others = (all: readonly ScheduledRunDay[]) =>
    runMinutes(all.filter((row) => !isLongRow(row) || !fitted(row)));
  const trimmed = (
    from: readonly ScheduledRunDay[],
    left: boolean
  ): ScheduledRunDay[] => {
    let held = [...from];
    while (others(held) > otherMinutes) {
      const cut = nextCut(held, left);
      if (!cut) break;
      held = held.map((row, i) =>
        i === cut.index
          ? replace(
              row,
              cut.next,
              // A trial made an easy run is still on offer, shorter or not.
              row.trainingBasis?.reason === "trial" ? "trial" : "weekly"
            )
          : row
      );
    }
    return held;
  };
  if (cutsWeekdays) return trimmed(rows, true);
  const session = (row: ScheduledRunDay) =>
    fitted(row) && isSession(templateFor(row));
  /** The kept session made an easy run, no longer than it was; a trial's is
   *  still on offer. */
  const withoutSession = (from: readonly ScheduledRunDay[]) =>
    from.map((row) => {
      const original = templateFor(row);
      const easy =
        session(row) && original
          ? choices(original, Math.min(minutes(original), longestMinutes), true)
          : null;
      return easy
        ? replace(row, easy, original?.config.timeTrial ? "trial" : "weekly")
        : row;
    });
  /** B2: the run left where the week's session was closes with strides, or
   *  holds pick-ups in the turn of a week of repeats, so a week too small for
   *  a session still holds some faster running. Not where the easy run is a
   *  trial's, which says so, nor for anyone the climb keeps easy. */
  const someFaster = (held: ScheduledRunDay[]): ScheduledRunDay[] => {
    const lost = kept === null ? undefined : week[kept];
    const variantOf = (t: RunTemplate | undefined) =>
      Boolean(t?.config.strides || t?.config.pickUps);
    if (
      !lost ||
      sparesSessions ||
      templateFor(lost)?.config.timeTrial ||
      lost.trainingBasis?.reason === "trialOffer" ||
      held.some((row) => session(row) || variantOf(templateFor(row)))
    )
      return held;
    const plain = held.filter(
      (row) =>
        fitted(row) && !isLongRow(row) && templateFor(row)?.type === "easy"
    );
    const on =
      plain.find((row) => row.dayIndex === lost.dayIndex) ?? plain.at(-1);
    if (!on) return held;
    const like = (suffix: string) =>
      templateOf(`${on.templateId}_${suffix}`) ?? undefined;
    const quick =
      (lost.type === "intervals" ? like("pickups") : undefined) ??
      like("strides");
    return quick
      ? held.map((row) =>
          row === on
            ? replace(row, quick, row.trainingBasis?.reason ?? "weekly")
            : row
        )
      : held;
  };
  // B2: a run is given up where the minutes don't reach 20 for each, and the
  // rest keep theirs.
  for (let on: readonly ScheduledRunDay[] = rows; ;) {
    const held = trimmed(on, false);
    if (others(held) <= otherMinutes) return someFaster(held);
    const easyRuns = on.filter(
      (row) => fitted(row) && !isLongRow(row) && !session(row)
    );
    if (on.length > 2 && !sparesSessions && on.some(session)) {
      // The session goes before the last easy run does.
      if (easyRuns.length <= 1) {
        on = withoutSession(on);
        continue;
      }
    }
    const stays =
      on.length <= 2 ||
      (on.length === 3 &&
        week.length === 3 &&
        !sparesSessions &&
        baseline.weeklyMinutes >= KEEPS_THREE_DAYS_MINUTES);
    const goes = stays
      ? null
      : mostCrowdedRun(on, (row) => easyRuns.includes(row));
    if (goes === null) return someFaster(trimmed(on, true));
    on = on.filter((_, i) => i !== goes);
  }
}

/**
 * C1: a plan's long run by time, where no pace of the person's is known.
 * Minutes turn into kilometres at the template's pace there, about
 * 5:30 /km, so a longest run of 90 minutes was handed 16 km: 133 minutes for
 * a runner at 8:20 /km. A run far longer than the month's longest goes with
 * more injuries (Frandsen 2025, 10.1136/bjsports-2024-109380). So it is a
 * run in time at or under the minutes they gave, on the time ladder an
 * ultra's long runs climb (`TIME_ON_FEET_LONG_MINUTES`), or a short easy run
 * under its first rung. It stays by time, climbing that ladder with the
 * plan's own climb, until a run is saved and its pace sizes the weeks
 * (`recentPace`): someone ill in week 1, or who marks each run done by hand,
 * was handed the 16 km in week 2. The weeks ahead are by time too, so a plan
 * never shows next week in kilometres and then gives it in minutes.
 *
 * `climb` is the week's climb: a long run it holds at the starting point has
 * the minutes the person gave as its most, and one the plan holds under the
 * climb (a taper, a time limit) keeps its own minutes.
 */
export function timedLongRun(
  week: ScheduledRunDay[],
  baseline: RunningBaseline | null,
  options: {
    climb: RunningClimbWeek | null;
    timeOnFeet?: boolean;
    longRunLimitMinutes?: number | null;
  }
): ScheduledRunDay[] {
  if (!baseline || !options.climb) return week;
  const { longestMinutes } = options.climb;
  const startMinutes = Math.max(
    0,
    ...longRunRungs(null, options.timeOnFeet)
      .map((rung) => rung.minutes)
      .filter((minutes) => minutes <= baseline.longestRunMinutes)
  );
  const climbed =
    longestMinutes === startMinutes
      ? baseline.longestRunMinutes
      : longestMinutes;
  return week.map((row) => {
    const planned = RUN_TEMPLATES.find((t) => t.id === row.templateId);
    if (
      row.completed ||
      row.userOverride ||
      (row.status && row.status !== "planned") ||
      planned?.type !== "long" ||
      !planned.config?.targetDistanceKm
    )
      return row;
    const minutes = plannedRunMinutes(planned);
    const most = Math.min(
      minutes >= longestMinutes ? climbed : minutes,
      options.longRunLimitMinutes ?? Infinity
    );
    const long = TIME_ON_FEET_LONG_MINUTES.filter((m) => m <= most).at(-1);
    const id = long ? timeOnFeetLongId(long) : easyRunWithin(most);
    const template = RUN_TEMPLATES.find((t) => t.id === id);
    return template
      ? {
          ...row,
          templateId: template.id,
          type: template.type,
          trainingBasis: {
            originalTemplateId:
              row.trainingBasis?.originalTemplateId ?? row.templateId,
            confirmedAt: baseline.confirmedAt,
            reason: "timed" as const,
          },
        }
      : row;
  });
}

/**
 * The kilometres a day's long run counts for where the plan's own reach is
 * weighed (a race out of reach, the week a new goal starts at), 0 for a day
 * without one. A run by time (`timedLongRun`) counts the longest rung its
 * minutes hold at the template's pace, the pace the plan sized it at. It is
 * never a distance to tell the person: their pace isn't known.
 */
export function longRunKmHeld(
  day: Pick<
    ScheduledRunDay,
    "type" | "templateId" | "userOverride" | "trainingBasis"
  >
): number {
  const held = RUN_TEMPLATES.find(
    (t) => t.id === (day.userOverride || day.templateId)
  );
  if (day.trainingBasis?.reason === "timed" && !day.userOverride && held)
    return Math.max(
      0,
      ...longRunRungs(null)
        .filter((rung) => rung.long && rung.minutes <= held.estimatedDuration)
        .map((rung) => rung.km)
    );
  return day.type === "long" ? (held?.config?.targetDistanceKm ?? 0) : 0;
}

/** The longest plain easy run of `minutes` or less, or null under the
 *  shortest. */
export function easyRunWithin(minutes: number): string | null {
  return (
    RUN_TEMPLATES.filter(
      (t) =>
        t.type === "easy" &&
        !t.config?.strides &&
        !t.config?.pickUps &&
        !t.config?.backToBack &&
        !isRunWalkTemplateId(t.id) &&
        t.estimatedDuration <= minutes
    ).sort((a, b) => b.estimatedDuration - a.estimatedDuration)[0]?.id ?? null
  );
}
