/**
 * Analytics' figures for a range pill: its window, the range before it, the
 * days an account younger than the range has had, and which sessions and
 * runs each figure counts.
 *
 * Every window on the page comes from `historyRange`, so no figure picks
 * its own. "Last 30 days" is the same 30 dates for lift records and run
 * records, a run sits on the day it belongs to (`runEvidenceDate`), and
 * "New" is the same week for a lift and a run. History renders what these
 * functions return; they take sessions and a range, and read no clock but
 * the range's.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  rollingWindowStart,
} from "./dateHelpers";
import { distanceLabel, finishTimeLabel, paceMinSec } from "./runLabels";
import { isFoodDay } from "./foodDay";
import { paceUnitLabel, type DistanceUnit } from "./distanceUnits";
import { bestSetPerExercise, type LiftRecord } from "./liftRecords";
import {
  liftProgress,
  NEW_BEST_DAYS,
  type LiftProgressRow,
} from "./liftProgress";
import {
  performedSetsByMuscle,
  musclesWithNoTarget,
  performedWeeklyVolume,
  volumeWeekKeys,
  type MuscleWeekVolume,
} from "./performedVolume";
import {
  summaryBins,
  summaryFirstDayKey,
  summaryGranularity,
  usualBinAmount,
  type SummaryBin,
  type SummaryGranularity,
} from "./periodSummary";
import { liftsMoved, type LiftsMoved } from "./progressStory";
import { runEvidenceDate } from "./runExecutionEvidence";
import { type EffortRun, type FastestEffort } from "./runEfforts";
import { rankedEfforts, topEfforts } from "./runPlacings";
import { FASTEST_EFFORT_METERS } from "./postMoments";
import {
  isAllTimeRecord,
  selectRunRecords,
  type RunRecordCandidate,
  type RunRecords,
} from "./runRecordSelection";
import {
  isIndoorPaceEligible,
  isPaceEligible,
  isVolumeEligible,
  type RunRecord,
} from "./runStatsEligibility";
import { workoutTonnageKg, type Workout } from "./savedWorkouts";
import { daysSinceStart, startDayKey } from "./startDay";
import { formatDayMonth } from "@/utils/formatters";
import type {
  JudgementMuscle,
  VolumeLandmark,
} from "@/features/program/volumeModel";

/** The PRs tab's "Recent bests" window, in days. */
export const RECENT_BEST_DAYS = 30;

export interface HistoryRange {
  /** The days the range pill names. */
  rangeDays: number;
  /** When the range was read. */
  now: Date;
  /** The range's first day, at local midnight. */
  since: Date;
  sinceKey: string;
  /** The first day of the range before it, which is as long. */
  prevSince: Date;
  prevSinceKey: string;
  todayKey: string;
  /** The account's first day, when it is known. */
  startKey: string | null;
  /** The account began inside the range, on its first day or after:
   *  there is no range before it to compare with. */
  joinedInRange: boolean;
  /** The days the range covers for this account: the whole range, or the
   *  days since the account began when it is younger than the range. */
  accountDays: number;
  /** The first day of "Last 30 days". */
  recentSinceKey: string;
  /** The first day a best counts as new. */
  newSinceKey: string;
}

/**
 * The range a pill names, read at `now`. `createdAt` is the profile's, as
 * stored: until the server has stamped it, the account's age is unknown and
 * the range is the whole range.
 */
export function historyRange(
  rangeDays: number,
  { createdAt, now = new Date() }: { createdAt?: unknown; now?: Date } = {}
): HistoryRange {
  const since = rollingWindowStart(rangeDays, now);
  const prevSince = rollingWindowStart(rangeDays, addLocalDays(since, -1));
  const todayKey = localDateString(now);
  const startKey = startDayKey(createdAt);
  const age = daysSinceStart(startKey, todayKey);
  // An account exactly as old as the range began on its first day, so the
  // range before is all from before it: still nothing to compare with.
  const joinedInRange = age !== null && age <= rangeDays;
  return {
    rangeDays,
    now,
    since,
    sinceKey: localDateString(since),
    prevSince,
    prevSinceKey: localDateString(prevSince),
    todayKey,
    startKey,
    joinedInRange,
    // A creation stamp ahead of this device's clock is an account that
    // began today.
    accountDays: joinedInRange ? Math.max(1, age ?? 1) : rangeDays,
    recentSinceKey: localDateString(rollingWindowStart(RECENT_BEST_DAYS, now)),
    newSinceKey: localDateString(addLocalDays(now, -NEW_BEST_DAYS)),
  };
}

// ── Lifting ──────────────────────────────────────────────────────────────

type RangeWorkout = Pick<Workout, "date" | "exercises">;
type RangeExercise = Workout["exercises"][number];

export interface LiftFigures {
  liftCount: number;
  liftVolume: number;
  prevLiftCount: number;
  prevLiftVolume: number;
  /** Each exercise's best set over every session. */
  lifetimePRs: LiftRecord[];
  /** Each exercise's best set in the last 30 days. */
  recentLiftPRs: LiftRecord[];
}

/** Sets that trained the muscle: warm-ups and sets with no reps do not. */
function workingSetCount(ex: RangeExercise): number {
  return (ex.sets ?? []).filter((s) => s.type !== "warmup" && s.reps > 0)
    .length;
}

export function liftFigures(
  workouts: readonly RangeWorkout[],
  range: HistoryRange
): LiftFigures {
  const { sinceKey, prevSinceKey, todayKey } = range;
  const completedWorkouts = workouts.filter((w) => w.date <= todayKey);
  let liftCount = 0;
  let liftVolume = 0;
  let prevLiftCount = 0;
  let prevLiftVolume = 0;
  for (const w of completedWorkouts) {
    if (w.date >= sinceKey) {
      liftCount += 1;
      liftVolume += workoutTonnageKg(w);
    } else if (w.date >= prevSinceKey) {
      prevLiftCount += 1;
      prevLiftVolume += workoutTonnageKg(w);
    }
  }
  return {
    liftCount,
    liftVolume,
    prevLiftCount,
    prevLiftVolume,
    lifetimePRs: bestSetPerExercise(completedWorkouts, {
      newSinceKey: range.newSinceKey,
    }),
    // Given every session, not the window's: a window's best is new only
    // when it is also the all-time best.
    recentLiftPRs: bestSetPerExercise(completedWorkouts, {
      sinceKey: range.recentSinceKey,
      newSinceKey: range.newSinceKey,
    }),
  };
}

/** The weeks Progress's Lifting row draws its shape over. */
export const WEEKLY_SETS_WEEKS = 8;

/**
 * Working sets in each of the last full weeks, oldest first: the shape of
 * the row that says how many muscles are on target. The week under way is
 * left out, since a Tuesday's total always looks like a drop, and so are
 * weeks from before the first session.
 */
export function weeklySetCounts(
  workouts: readonly RangeWorkout[],
  todayKey: string
): number[] {
  const thisWeek = localWeekKey(parseLocalDate(todayKey));
  const byWeek = new Map<string, number>();
  let first: string | null = null;
  for (const w of workouts) {
    if (w.date > todayKey) continue;
    const week = localWeekKey(parseLocalDate(w.date));
    if (first === null || week < first) first = week;
    const sets = (w.exercises ?? []).reduce(
      (sum, ex) => sum + workingSetCount(ex),
      0
    );
    byWeek.set(week, (byWeek.get(week) ?? 0) + sets);
  }
  const out: number[] = [];
  for (let ago = WEEKLY_SETS_WEEKS; ago > 0; ago -= 1) {
    const week = localDateString(
      addLocalDays(parseLocalDate(thisWeek), -7 * ago)
    );
    if (first !== null && week >= first) out.push(byWeek.get(week) ?? 0);
  }
  return out;
}

export interface LiftingPageFigures {
  /** Each main lift's progress over the range. */
  progress: LiftProgressRow[];
  /** How the lifts moved in the last four weeks, whatever the range: the
   *  story's own count (`liftsMoved`). */
  moved: LiftsMoved;
  /** Working sets in the range. */
  sets: number;
  /** The whole weeks the sets per muscle are averaged over. */
  muscleWeeks: number;
  /** Sets a week per muscle against the bands for the person's focus. */
  muscles: MuscleWeekVolume[];
  /** The muscles those weeks judge nothing of (`musclesWithNoTarget`). */
  musclesNoTarget: JudgementMuscle[];
  /** The weeks judged hold only the person's first full week: the ranges
   *  are settling, and nothing is called below (Hist7 call 3). Read from
   *  every session, not the range's, so a short range is not a first
   *  week for someone who has lifted for months. */
  muscleFirstWeek: boolean;
  /** Before the first full week (`muscleWeeks` 0): each muscle's sets so
   *  far, every session counted. Empty once there is a week to judge. */
  musclesSoFar: Array<{ muscle: JudgementMuscle; sets: number }>;
  /** The usual week's kilograms, which the volume bars stand against. */
  averageKg: number | null;
}

/**
 * The Lifting page's reading of the range. `workouts` holds every session,
 * so a lift's best and the person's first session are both all-time.
 */
export function liftingPageFigures(
  workouts: readonly RangeWorkout[],
  range: HistoryRange,
  {
    primaryGoal,
    targets,
    bins,
  }: {
    primaryGoal?: string;
    /** What the person's plan judges each muscle against
     *  (`volumeTargetsFor`). */
    targets?: ReadonlyMap<JudgementMuscle, VolumeLandmark>;
    bins: readonly SummaryBin[];
  }
): LiftingPageFigures {
  const { now: today, since, sinceKey, todayKey } = range;
  const completedWorkouts = workouts.filter((w) => w.date <= todayKey);
  let firstSessionKey: string | null = null;
  let sets = 0;
  for (const w of completedWorkouts) {
    if (!firstSessionKey || w.date < firstSessionKey) firstSessionKey = w.date;
    if (w.date < sinceKey) continue;
    for (const ex of w.exercises ?? []) sets += workingSetCount(ex);
  }
  const weekKeys = volumeWeekKeys({ since, today, firstSessionKey });
  const fullWeeksEver = firstSessionKey
    ? volumeWeekKeys({
        since: parseLocalDate(firstSessionKey),
        today,
        firstSessionKey,
      }).length
    : 0;
  const muscles = performedWeeklyVolume(completedWorkouts, {
    weekKeys,
    primaryGoal,
    targets,
  });
  return {
    progress: liftProgress(completedWorkouts, { sinceKey, today }),
    moved: liftsMoved(completedWorkouts, todayKey),
    sets,
    muscleWeeks: weekKeys.length,
    muscles,
    musclesNoTarget: musclesWithNoTarget(muscles),
    muscleFirstWeek: weekKeys.length > 0 && fullWeeksEver < 2,
    musclesSoFar:
      weekKeys.length === 0 ? performedSetsByMuscle(completedWorkouts) : [],
    averageKg: usualBinAmount(bins, (b) => b.volumeKg, {
      sinceKey,
      firstSessionKey,
    }),
  };
}

// ── Food ─────────────────────────────────────────────────────────────────

interface RangeMeal {
  date: string;
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
}

export interface NutritionFigures {
  avgCalories: number;
  avgProtein: number;
  avgCarbs: number;
  avgFat: number;
  prevAvgCalories: number;
  prevAvgProtein: number;
  prevAvgCarbs: number;
  prevAvgFat: number;
  daysLogged: number;
  prevDaysLogged: number;
  /** The days `daysLogged` is out of: "Logged 8 of 10 days". */
  days: number;
  /** `daysLogged` as a percentage of `days`. */
  adherence: number;
  showSparklines: boolean;
  showDelta: boolean;
  caloriesSparkline: number[];
  proteinSparkline: number[];
  carbsSparkline: number[];
  fatSparkline: number[];
}

type DayTotals = { cal: number; prot: number; carbs: number; fat: number };

function totalsByDate(meals: readonly RangeMeal[]): Record<string, DayTotals> {
  const byDate: Record<string, DayTotals> = {};
  for (const m of meals) {
    const day = (byDate[m.date] ??= { cal: 0, prot: 0, carbs: 0, fat: 0 });
    day.cal += m.totalCalories || 0;
    day.prot += m.totalProtein || 0;
    day.carbs += m.totalCarbs || 0;
    day.fat += m.totalFat || 0;
  }
  return byDate;
}

/**
 * The food days among them (`foodDay.ts`), the days every screen counts: a
 * day short of one is not a day of eating, so it is neither counted as
 * logged nor averaged in.
 */
function foodDayTotals(meals: readonly RangeMeal[]): Record<string, DayTotals> {
  return Object.fromEntries(
    Object.entries(totalsByDate(meals)).filter(([, day]) => isFoodDay(day.cal))
  );
}

function average(days: readonly DayTotals[], key: keyof DayTotals): number {
  return days.length
    ? Math.round(days.reduce((s, d) => s + d[key], 0) / days.length)
    : 0;
}

/**
 * Daily food across the range: averages over the food days, the same for
 * the range before, and how many of the range's days were food days.
 *
 * An account younger than the range is counted out of the days it has had,
 * not the whole range, as the overview counts it. A day logged before the
 * account began (a meal entered for the day before sign-up) is a day the
 * person counts, so the days start at whichever came first.
 */
export function nutritionFigures(
  meals: readonly RangeMeal[],
  range: HistoryRange
): NutritionFigures {
  /* The meal's own date at local midnight against the window's first day:
     the boundary date is in the window (`analyticsWindowAgreement`). */
  const inWindow = meals.filter(
    (m) => m.date >= range.sinceKey && m.date <= range.todayKey
  );
  const inPrevious = meals.filter((m) => {
    const d = new Date(m.date + "T00:00:00");
    return d >= range.prevSince && d < range.since;
  });

  const byDate = foodDayTotals(inWindow);
  const prevByDate = foodDayTotals(inPrevious);
  const prevLoggedDays = Object.values(prevByDate);
  const sortedDates = Object.keys(byDate).sort((a, b) => a.localeCompare(b));

  /* Today is still being eaten. Before dinner it is half a day, and every
     average and line ended in it as a drop. It counts as a day logged; the
     figures leave it out until it is over, unless it is all there is. */
  const over = sortedDates.filter((d) => d < range.todayKey);
  const counted = over.length > 0 ? over : sortedDates;
  const loggedDays = counted.map((d) => byDate[d]);

  const daysLogged = sortedDates.length;
  const prevDaysLogged = prevLoggedDays.length;
  const firstLogged = sortedDates[0];
  const days = Math.max(
    range.accountDays,
    firstLogged ? (daysSinceStart(firstLogged, range.todayKey) ?? 0) : 0
  );
  const adherence = daysLogged > 0 ? Math.round((daysLogged / days) * 100) : 0;

  return {
    avgCalories: average(loggedDays, "cal"),
    avgProtein: average(loggedDays, "prot"),
    avgCarbs: average(loggedDays, "carbs"),
    avgFat: average(loggedDays, "fat"),
    prevAvgCalories: average(prevLoggedDays, "cal"),
    prevAvgProtein: average(prevLoggedDays, "prot"),
    prevAvgCarbs: average(prevLoggedDays, "carbs"),
    prevAvgFat: average(prevLoggedDays, "fat"),
    daysLogged,
    prevDaysLogged,
    days,
    adherence,
    /* Logged days only, in order. A day with nothing logged is unknown
       intake, not zero, so it is not drawn; the lines show only once a
       week of days is logged and at least half the range, the point at
       which the days not logged could no longer turn the trend over. */
    showSparklines: daysLogged >= 7 && adherence >= 50,
    /* A change on the range before needs both ranges well sampled: a
       person who logs 17 of 30 days logs the days they cared to, which
       skews the mean. Below 60% in either, the change is mostly that. */
    showDelta:
      daysLogged >= 7 &&
      prevDaysLogged >= 7 &&
      daysLogged / days >= 0.6 &&
      prevDaysLogged / range.rangeDays >= 0.6,
    caloriesSparkline: counted.map((d) => byDate[d].cal),
    proteinSparkline: counted.map((d) => byDate[d].prot),
    carbsSparkline: counted.map((d) => byDate[d].carbs),
    fatSparkline: counted.map((d) => byDate[d].fat),
  };
}

// ── Running records ──────────────────────────────────────────────────────

type RecordRun = RunRecord &
  RunRecordCandidate &
  EffortRun & { id: string; date?: string };

/** A row on the PRs tab's running cards. */
export interface BestPrint {
  meters: number;
  seconds: number;
  previousSeconds?: number;
}

export interface RunRecordRow {
  print?: BestPrint;
  label: string;
  value: string;
  /** "13 Sept": the day the run belongs to. */
  date: string;
  /** The same day as a key ("2026-09-13"), to put rows in order by. */
  dayKey?: string;
  /** A record set in the last week that is also a personal best. */
  isNew: boolean;
  /** The run that holds the record, which the row opens. */
  runId?: string;
  /** A Fastest row's 2nd and 3rd fastest over every run (Run29), each
   *  opening its run. Only on the all-time card. */
  runnersUp?: RunnerUpRow[];
}

/** One of your 2nd and 3rd fastest at a distance, under its Fastest row. */
export interface RunnerUpRow {
  place: 2 | 3;
  /** "5K". */
  label: string;
  value: string;
  date: string;
  runId: string;
}

export interface RunRecordRows {
  /** Outdoor records over every run. */
  lifetime: RunRecordRow[];
  /** Outdoor records over the last 30 days. */
  recent30d: RunRecordRow[];
  /** Treadmill and manual records over every run: a typed distance is
   *  not a measured one, so they are kept apart. */
  indoor: RunRecordRow[];
  /** An outdoor run in the last 30 days. */
  hasAnyRecent: boolean;
  /** An indoor run holds a record: its best pace, or its longest run. */
  hasAnyIndoor: boolean;
}

function recordRows<R extends RecordRun>(
  records: RunRecords<R>,
  {
    includeLongest,
    efforts = [],
    allTime,
    allTimeEfforts = [],
    topThreeFrom,
    newSinceKey,
    unit,
  }: {
    includeLongest: boolean;
    /** The runs whose 2nd and 3rd fastest go under each Fastest row. */
    topThreeFrom?: readonly R[];
    /** The pool's fastest 1K, 5K and 10K (`topEfforts`). */
    efforts?: readonly FastestEffort<R>[];
    /** The records over every run, for a narrower pool. */
    allTime?: RunRecords<R>;
    allTimeEfforts?: readonly FastestEffort<R>[];
    newSinceKey: string;
    unit: DistanceUnit;
  }
): RunRecordRow[] {
  /* New is gold, and gold means a personal best: a narrower pool's record
     says New only when the same run holds it over every run. */
  const isNew = (run: R, kind: keyof RunRecords<R>) =>
    runEvidenceDate(run) >= newSinceKey &&
    (!allTime || isAllTimeRecord(allTime, kind, run));
  const day = (run: R) => formatDayMonth(parseLocalDate(runEvidenceDate(run)));
  const heldBy = (run: R) => ({ runId: run.id, dayKey: runEvidenceDate(run) });
  const { bestPace, bestSustainedPace, longest } = records;

  /* Neither pace row is a race result, and the labels do not claim one:
     both read `avgPace`, the average over a whole run, from a pool with a
     distance floor. The value carries its unit, because a bare "5:32" is
     ambiguous between per-kilometre and per-mile wherever it sits. A true
     fastest kilometre is a different figure, the effort rows below. */
  const rows: RunRecordRow[] = [
    {
      label: "Best pace",
      value: bestPace
        ? `${paceMinSec(bestPace.avgPace, unit)} ${paceUnitLabel(unit)}`
        : "--",
      date: bestPace ? day(bestPace) : "",
      isNew: bestPace ? isNew(bestPace, "bestPace") : false,
      ...(bestPace ? heldBy(bestPace) : {}),
    },
  ];
  /* Only when a different run holds it (`selectRunRecords`): a short blast
     at 5:32 and a 10 km at 5:58 are two facts, the same run twice is one. */
  if (bestSustainedPace) {
    rows.push({
      label: "Best pace · 5K+",
      value: `${paceMinSec(bestSustainedPace.avgPace, unit)} ${paceUnitLabel(unit)}`,
      date: day(bestSustainedPace),
      isNew: isNew(bestSustainedPace, "bestSustainedPace"),
      ...heldBy(bestSustainedPace),
    });
  }
  /* The fastest 1K, 5K and 10K (App1 Q15): the times a finish screen
     calls "your fastest yet", each a real stretch of one run
     (`runEffortSeconds`), so the label names the distance it timed and
     the value is that time. A distance no run has timed has no row. */
  for (const effort of efforts) {
    rows.push({
      label: `Fastest ${EFFORT_NAMES[effort.meters] ?? distanceLabel(effort.meters, unit)}`,
      value: finishTimeLabel(effort.seconds),
      date: day(effort.run),
      isNew:
        runEvidenceDate(effort.run) >= newSinceKey &&
        (!allTime ||
          allTimeEfforts.some(
            (held) => held.meters === effort.meters && held.run === effort.run
          )),
      ...heldBy(effort.run),
    });
    const ranked = topThreeFrom
      ? rankedEfforts(topThreeFrom, effort.meters)
      : [];
    if (topThreeFrom) {
      // A runner-up from a later day wasn't the previous record. Where
      // same-day ordering is unknown, leave the comparison off the print.
      const date = runEvidenceDate(effort.run);
      const prior = ranked.find((other) => runEvidenceDate(other.run) < date);
      const ambiguous = ranked.some(
        (other) =>
          other.run !== effort.run && runEvidenceDate(other.run) === date
      );
      rows[rows.length - 1].print = {
        meters: effort.meters,
        seconds: effort.seconds,
        ...(!ambiguous &&
        prior &&
        Math.round(prior.seconds) > Math.round(effort.seconds)
          ? { previousSeconds: prior.seconds }
          : {}),
      };
    }
    const runnersUp = ranked
      .filter((ranked) => ranked.run !== effort.run)
      .slice(0, 2)
      .map((ranked, index): RunnerUpRow => ({
        place: index === 0 ? 2 : 3,
        label: EFFORT_NAMES[effort.meters] ?? "",
        value: finishTimeLabel(ranked.seconds),
        date: day(ranked.run),
        runId: ranked.run.id,
      }));
    if (runnersUp.length > 0) rows[rows.length - 1].runnersUp = runnersUp;
  }
  if (includeLongest) {
    rows.push({
      label: "Longest run",
      value: longest ? distanceLabel(longest.distance, unit) : "--",
      date: longest ? day(longest) : "",
      isNew: longest ? isNew(longest, "longest") : false,
      ...(longest ? heldBy(longest) : {}),
    });
  }
  return rows;
}

/** The effort distances by the names the finish screen gives them. */
const EFFORT_NAMES: Readonly<Record<number, string>> = {
  1000: "1K",
  5000: "5K",
  10000: "10K",
};

/**
 * Bests' running records from every run (`allRuns` is the read of the
 * whole collection, not the range's): outdoor records all-time and for
 * the last 30 days, and indoor ones apart. Each pool takes its runs by
 * the eligibility rules in `runStatsEligibility`.
 *
 * App1 Q15: every running record a finish screen celebrates has its row
 * here, from the same figures. The fastest 1K, 5K and 10K are the runs'
 * own times over them (`runEffortSeconds`, which the post's moments read
 * too), the earlier run ahead at a tie (`topEfforts`). The longest run
 * is kept on both cards, since a treadmill run can be the longest yet:
 * its finish screen compares it with every run.
 */
export function runRecordRows<R extends RecordRun>(
  allRuns: readonly R[],
  range: Pick<HistoryRange, "recentSinceKey" | "newSinceKey" | "todayKey">,
  unit: DistanceUnit
): RunRecordRows {
  const completed = allRuns.filter((r) => runEvidenceDate(r) <= range.todayKey);
  const outdoor = completed.filter((r) => isPaceEligible(r));
  const recent = outdoor.filter(
    (r) => runEvidenceDate(r) >= range.recentSinceKey
  );
  const allTime = selectRunRecords(outdoor, { includeLongest: true });
  /* At a tie the earlier run holds the row (`topEfforts`), whatever order
     the runs come in, so the run a Fastest row names is the one whose
     page says "Your best". */
  const allTimeEfforts = topEfforts(outdoor, FASTEST_EFFORT_METERS);
  const indoor = selectRunRecords(
    completed.filter((r) => isIndoorPaceEligible(r)),
    { includeLongest: true }
  );
  const shared = { newSinceKey: range.newSinceKey, unit };
  return {
    lifetime: recordRows(allTime, {
      ...shared,
      includeLongest: true,
      efforts: allTimeEfforts,
      /* Your top three (Run29): the 2nd and 3rd under each Fastest row,
         ranked as the run finish places a run. */
      topThreeFrom: outdoor,
    }),
    recent30d: recordRows(selectRunRecords(recent, { includeLongest: true }), {
      ...shared,
      includeLongest: true,
      efforts: topEfforts(recent, FASTEST_EFFORT_METERS),
      allTime,
      allTimeEfforts,
    }),
    indoor: recordRows(indoor, { ...shared, includeLongest: true }),
    hasAnyRecent: recent.length > 0,
    hasAnyIndoor: indoor.bestPace !== null || indoor.longest !== null,
  };
}

// ── The overview's period summary ────────────────────────────────────────

type SummaryRunInput = RunRecord & { completedAt: Date; date?: string };

export interface PeriodSummaryFigures {
  granularity: SummaryGranularity;
  bins: SummaryBin[];
  /** Runs in the range before, or null while the read of every run is
   *  pending or failed: an unknown is not a range with no runs. */
  prevRunCount: number | null;
  prevRunM: number | null;
}

/**
 * The overview's bars, and the runs of the range before for its changes.
 *
 * Each bar is the whole week or month it names, so the first one takes its
 * days from before the window too (`summaryFirstDayKey`); given only the
 * window's sessions it would hold part of a week under the week's name.
 * `workouts` holds every session. Inside the window the bars count the
 * window's run read, as the figures above them do, and the first bar's
 * earlier days take theirs from the read of every run. A run is placed on
 * the day it belongs to, in the bars and in the range before alike.
 */
export function periodSummaryFigures({
  range,
  workouts,
  windowRuns,
  allRuns,
  allRunsKnown,
}: {
  range: HistoryRange;
  workouts: readonly RangeWorkout[];
  /** The window's runs (`useRunningStats`). */
  windowRuns: readonly SummaryRunInput[];
  /** Every run (`useLifetimeRunStats`). */
  allRuns: readonly SummaryRunInput[];
  /** The read of every run has settled without failing. */
  allRunsKnown: boolean;
}): PeriodSummaryFigures {
  const { since, sinceKey, prevSinceKey } = range;
  const granularity = summaryGranularity(range.rangeDays);
  const firstDayKey = summaryFirstDayKey(since, granularity);
  const binRuns = [
    ...allRuns.filter((r) => runEvidenceDate(r) < sinceKey),
    ...windowRuns.filter((r) => runEvidenceDate(r) >= sinceKey),
  ];
  const bins = summaryBins({
    since,
    today: range.now,
    lifts: workouts
      .filter((w) => w.date >= firstDayKey && w.date <= range.todayKey)
      .map((w) => ({ date: w.date, volumeKg: workoutTonnageKg(w) })),
    runs: binRuns
      .filter((r) => isVolumeEligible(r))
      .map((r) => ({ date: runEvidenceDate(r), distanceM: r.distance ?? 0 }))
      .filter((r) => r.date >= firstDayKey && r.date <= range.todayKey),
    granularity,
  });
  const previousRuns = allRunsKnown
    ? allRuns.filter((r) => {
        const day = runEvidenceDate(r);
        return isVolumeEligible(r) && day >= prevSinceKey && day < sinceKey;
      })
    : null;
  return {
    granularity,
    bins,
    prevRunCount: previousRuns ? previousRuns.length : null,
    prevRunM: previousRuns
      ? previousRuns.reduce((sum, r) => sum + (r.distance ?? 0), 0)
      : null,
  };
}
