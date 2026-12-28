/**
 * B5: a week holds the running a person already does.
 *
 * Run24 (2) starts a plan from the runner's own week, but its easy runs stop
 * at an hour on five or more run days, and 50 minutes on fewer, and what a
 * run gave up went nowhere: someone on 95 km a week over five days opened a
 * marathon plan on 72% of it and peaked at 78%. Here the minutes a week is
 * still short, once its long run and sessions are placed, go to one midweek
 * run first and then to the other easy runs.
 *
 * It only ever tops a week up to the runner's own minutes. Past them the
 * plan's own ramp decides, so nobody is taken towards the 25% over their
 * week (`OWN_PEAK_SHARE`) by it: above about 80 km a week there is no
 * reason to chase that. The step from week to week (Run24 (6)), the climb
 * from the starting point (`runningClimb`) and the time limits all still
 * hold what it gives.
 */
import {
  addLocalDays,
  generateScheduledRunId,
  localDateString,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  eligibleRuns,
  RECENT_RUN_DAYS,
  type DatedRun,
} from "./layoffDetection";
import type { ScheduledRunDay } from "./programTypes";
import {
  DONE_RUNG_SHARE,
  isRunningBaseline,
  type RunningBaseline,
} from "./runningBaseline";
import { weekMinutesOf } from "./sessionDose";

/** How long a runner's runs besides the long one must average before one of
 *  them grows past the hour. A Tropos heuristic. */
const LONGER_MIDWEEK_FROM_MINUTES = 60;
/** The midweek long run's most, the plan's longest easy template. The deep
 *  dive's running evidence (5.4) gives 60 to 90 minutes. */
const MIDWEEK_LONG_MINUTES = 90;
/** Any other easy run's most. A Tropos heuristic. */
const EASY_MINUTES = 75;
/** An easy run of this long is a demanding day (deep dive D16). */
const DEMANDING_MINUTES = 60;
/** How long their runs besides the long one average before an hour is their
 *  ordinary run, and may sit beside another demanding day: nearer the plan's
 *  60-minute run than its 50. A Tropos heuristic. */
const HOUR_RUNS_FROM_MINUTES = 55;
/** What a step-back week holds of the runner's own, the share its long run
 *  steps back to. A Tropos heuristic. */
const STEP_BACK_SHARE = 0.75;
/** A build week tops up until it is at the runner's own minutes, and the
 *  last step may pass them by this much. A Tropos heuristic. */
const BUILD_OVERSHOOT = 1.05;

/** The weeks of saved runs that say how many days a person runs on, and how
 *  long their midweek runs are: those a usual week is read from
 *  (`RECENT_RUN_DAYS`). */
const RECENT_WEEKS = RECENT_RUN_DAYS / 7;

/** The easy runs' lengths, as the plan's ladder has them. */
const EASY_LENGTHS = [30, 40, 50, 60, 75, 90] as const;

export interface OwnWeekMinutes {
  /** What they run in a week. */
  week: number;
  /** Whether their runs besides the long one average an hour or more, so a
   *  week of theirs holds a midweek run past it. */
  longerRuns: boolean;
  /** Whether an hour is about their ordinary run. */
  hourRuns: boolean;
  /** The longest of their recent runs besides each week's longest, in
   *  minutes; null with none saved. */
  longestMidweek: number | null;
}

/** What the four weeks before `asOf` say of the runs besides each week's
 *  longest: how long the longest of them was, and how many days a week the
 *  person ran on, over the weeks they ran more than once. */
function recentMidweek(
  recent: { runs: readonly DatedRun[]; asOf: string } | null
): { longest: number; runDays: number } | null {
  if (!recent) return null;
  const { runs, asOf } = recent;
  const weeks = Array.from({ length: RECENT_WEEKS }, (_, i) => {
    const day = (back: number) =>
      localDateString(addLocalDays(parseLocalDate(asOf), -back));
    const from = day(7 * (i + 1) - 1);
    const to = day(7 * i);
    return eligibleRuns(runs).filter(
      (run) => run.date! >= from && run.date! <= to
    );
  });
  const others = weeks.flatMap((week) =>
    week
      .map((run) => (run.duration ?? 0) / 60)
      .sort((a, b) => b - a)
      .slice(1)
  );
  if (others.length === 0) return null;
  const days = weeks
    .map((week) => new Set(week.map((run) => run.date)).size)
    .filter((count) => count > 1);
  return {
    longest: Math.max(...others),
    runDays: days.length
      ? Math.round(days.reduce((sum, count) => sum + count, 0) / days.length)
      : 0,
  };
}

/**
 * The week to top up to, for someone who says they run regularly; null for
 * anyone else. A person building a routine or coming back is given less than
 * they say on purpose, and their week drops its faster running while their
 * climb holds it (`fitWeekToRunningBaseline`).
 *
 * Someone who drops to fewer run days than they have lately run on keeps
 * runs of the length they do, not the old week's minutes on fewer days: a
 * runner of 50-minute easy runs over five days who went to two was given a
 * 90-minute one beside their long run.
 */
export function ownWeekMinutes(
  baseline: RunningBaseline | null | undefined,
  runDays: number,
  recent: { runs: readonly DatedRun[]; asOf: string } | null = null
): OwnWeekMinutes | null {
  if (!isRunningBaseline(baseline) || baseline.experience !== "regular")
    return null;
  const lately = recentMidweek(recent);
  const days = Math.max(1, runDays - 1);
  const others =
    (baseline.weeklyMinutes - baseline.longestRunMinutes) /
    Math.max(days, (lately?.runDays ?? 0) - 1);
  return {
    week: baseline.longestRunMinutes + others * days,
    longestMidweek: lately?.longest ?? null,
    longerRuns: others >= LONGER_MIDWEEK_FROM_MINUTES,
    hourRuns: others >= HOUR_RUNS_FROM_MINUTES,
  };
}

const next = (day: number) => (day + 1) % 7;

/**
 * The day the midweek long run takes: the day after the week's second hard
 * session, else one clear of them all, else after the first, else any other.
 * Never between two hard days, the long run among them, and never the day
 * before the long run; null where the week has no such day, and then it is
 * an ordinary easy run.
 */
export function midweekLongDay(
  easyDays: readonly number[],
  hardDays: readonly number[],
  longDay: number
): number | null {
  const hard = new Set([...hardDays, longDay]);
  const last = [...hardDays].sort(
    (a, b) => weekPosition(b) - weekPosition(a)
  )[0];
  const rank = (day: number) => {
    const after = hard.has((day + 6) % 7);
    if (hardDays.length > 1 && day === next(last)) return 0;
    if (!after && !hard.has(next(day))) return 1;
    return after ? 2 : 3;
  };
  return (
    easyDays
      .filter(
        (day) =>
          next(day) !== longDay &&
          !(hard.has((day + 6) % 7) && hard.has(next(day)))
      )
      .sort(
        (a, b) => rank(a) - rank(b) || weekPosition(a) - weekPosition(b)
      )[0] ?? null
  );
}

/** A week's easy days in fill order, the first of which takes its midweek
 *  long run, with the day this one goes on (`midweekLongDay`) first. */
export function midweekLongFirst(
  days: number[],
  hardDays: readonly number[],
  longDay: number
): number[] {
  const day = midweekLongDay(days, hardDays, longDay);
  return day === null ? days : [day, ...days.filter((d) => d !== day)];
}

/** A plain or strides run's minutes and the run a step over it, its strides
 *  kept where that length has them; null for any other run. */
function easyRun(
  templateId: string
): { minutes: number; longer: string | null; dropsVariant: boolean } | null {
  const [, minutes, variant = ""] =
    /^easy_(\d+)(_strides|_pickups)?$/.exec(templateId) ?? [];
  const at = EASY_LENGTHS.findIndex((m) => m === Number(minutes));
  if (at < 0) return null;
  const length = EASY_LENGTHS[at + 1];
  const same = `easy_${length}${variant}`;
  const keeps = RUN_TEMPLATES.some((t) => t.id === same);
  return {
    minutes: EASY_LENGTHS[at],
    longer: !length ? null : keeps ? same : `easy_${length}`,
    dropsVariant: variant !== "" && !keeps,
  };
}

/**
 * A week topped up to the runner's own minutes (`ownWeekMinutes`). The
 * midweek long run grows first, to 90 minutes where their runs average an
 * hour or more, then the other easy runs, the shortest first, to 75. A
 * runner whose runs are shorter than that keeps a run of an hour clear of the
 * week's long run, its sessions and its other hour runs. A
 * step-back week's midweek run is an ordinary easy run. The strides run goes
 * last, so it keeps them where the rest can hold the minutes.
 */
export function fillToOwnWeek(
  week: ScheduledRunDay[],
  own: OwnWeekMinutes,
  at: {
    stage: "base" | "build" | "stepBack";
    /** Days whose easy run is not the week's to size: an ultra's
     *  back-to-back run, a hard day beside its long run. */
    keep: readonly (number | null)[];
    easyPaceSPerKm: number | null | undefined;
    /** How many weeks after this one the week is: 0 for this week. */
    weeksAhead: number;
  }
): ScheduledRunDay[] {
  const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);
  const minutesOf = (id: string) => {
    const template = templateOf(id);
    return template && template.type !== "race"
      ? weekMinutesOf(template, at.easyPaceSPerKm)
      : 0;
  };
  const keep = new Set(at.keep);
  const target = own.week * (at.stage === "stepBack" ? STEP_BACK_SHARE : 1);
  const most = target * (at.stage === "build" ? BUILD_OVERSHOOT : 1);
  // No easy run is longer than the week's long run.
  const longest = Math.max(
    0,
    ...week
      .filter((run) => run.type === "long")
      .map((run) => minutesOf(run.templateId))
  );
  const longDay = week.find((run) => run.type === "long")?.dayIndex;
  const sized = week.filter(
    (run) =>
      run.type === "easy" && easyRun(run.templateId) && !keep.has(run.dayIndex)
  );
  const sizedDays = new Set(sized.map((run) => run.dayIndex));
  const midweekLong =
    longDay === undefined
      ? null
      : midweekLongDay(
          sized.map((run) => run.dayIndex),
          week
            .filter((run) => run.dayIndex !== longDay && !sized.includes(run))
            .map((run) => run.dayIndex),
          longDay
        );
  /** The week's midweek long run grows first. */
  const midweekFirst = own.longerRuns && at.stage !== "stepBack";
  /** A run no more than a step past the longest midweek run they have done,
   *  and a step more each week ahead, as if each was run. */
  const done = (own.longestMidweek ?? 0) / DONE_RUNG_SHARE;
  const step = EASY_LENGTHS.filter((length) => length <= done).length - 1;
  const reach =
    own.longestMidweek === null
      ? Infinity
      : (EASY_LENGTHS[step + 1 + Math.max(0, at.weeksAhead)] ?? Infinity);
  const capOf = (day: number) =>
    Math.min(
      longest,
      reach,
      midweekFirst && day === midweekLong ? MIDWEEK_LONG_MINUTES : EASY_MINUTES
    );
  const filled = [...week];
  /** Whether the day beside `day`, either side, holds a demanding run. */
  const besideDemanding = (day: number) =>
    filled.some(
      (run) =>
        (next(run.dayIndex) === day || next(day) === run.dayIndex) &&
        (!sizedDays.has(run.dayIndex) ||
          minutesOf(run.templateId) >= DEMANDING_MINUTES)
    );
  let total = filled.reduce((sum, run) => sum + minutesOf(run.templateId), 0);
  while (total < target) {
    const step = filled
      .flatMap((run, index) => {
        const easy = run.type === "easy" ? easyRun(run.templateId) : null;
        if (!easy?.longer || keep.has(run.dayIndex)) return [];
        // Strides are worth more than ten minutes to someone whose runs are
        // under the hour.
        if (easy.dropsVariant && !own.longerRuns) return [];
        const longer = minutesOf(easy.longer);
        if (longer > capOf(run.dayIndex)) return [];
        if (total + longer - easy.minutes > most) return [];
        if (
          !own.hourRuns &&
          longer >= DEMANDING_MINUTES &&
          besideDemanding(run.dayIndex)
        )
          return [];
        const midweek = run.dayIndex === midweekLong;
        return [
          {
            index,
            templateId: easy.longer,
            more: longer - easy.minutes,
            order: [
              Number(easy.dropsVariant),
              midweek && midweekFirst ? 0 : 1,
              easy.minutes,
              Number(!midweek),
            ],
          },
        ];
      })
      .sort(
        (a, b) =>
          a.order.map((o, i) => o - b.order[i]).find((d) => d !== 0) ??
          a.index - b.index
      )[0];
    if (!step) break;
    const run = filled[step.index];
    filled[step.index] = {
      ...run,
      templateId: step.templateId,
      id: generateScheduledRunId(
        { dayIndex: run.dayIndex, templateId: step.templateId },
        run.weekKey!
      ),
    };
    total += step.more;
  }
  return filled;
}
