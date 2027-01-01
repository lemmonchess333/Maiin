/**
 * What a month's or a year's recap tells ("Your December"), from the
 * account's own saved sessions. Everyone has one: the year recap before a
 * yearly Pro plan renews (`yearRecapDue`) is a different thing, about what
 * Pro did.
 *
 * Pure. The reads are `useTrainingRecap`'s.
 */
import { weekNewBests, weekNewRunBests } from "@/hooks/useWeeklyReview";
import type { WeekBest } from "@/lib/weeklyReviewViewModel";
import { HOME_PHOTOS } from "@/lib/homePhotos";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { epley1RMExact } from "@/lib/analytics";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { SavedRun } from "@/lib/savedRuns";
import { workoutTonnageKg, type Workout } from "@/lib/savedWorkouts";
import { formatMonth } from "@/utils/formatters";

export interface RecapPeriod {
  kind: "month" | "year";
  /** "2026-12" or "2026": what an account has opened is kept by it. */
  key: string;
  /** Its first and last day, as local date keys. */
  start: string;
  end: string;
  /** "December" or "2026". */
  name: string;
  /** The month before, which the sessions are set beside. */
  before: { start: string; end: string; name: string } | null;
}

/** A recap is offered for its first week; after that it is old news. */
const OFFER_DAYS = 7;

/** Under this many sessions there is no month to look back on, and the
 *  recap points at the next session instead. */
export const RECAP_MIN_SESSIONS = 4;

function month(year: number, index: number): RecapPeriod {
  const start = new Date(year, index, 1);
  const beforeStart = new Date(year, index - 1, 1);
  const day = (y: number, m: number, d: number) =>
    localDateString(new Date(y, m, d));
  return {
    kind: "month",
    key: localDateString(start).slice(0, 7),
    start: localDateString(start),
    end: day(year, index + 1, 0),
    name: formatMonth(start),
    before: {
      start: localDateString(beforeStart),
      end: day(year, index, 0),
      name: formatMonth(beforeStart),
    },
  };
}

/** The month that holds a day. */
export function monthPeriod(dayKey: string): RecapPeriod {
  const d = parseLocalDate(dayKey);
  return month(d.getFullYear(), d.getMonth());
}

/** A calendar year. */
export function yearPeriod(year: number): RecapPeriod {
  return {
    kind: "year",
    key: String(year),
    start: `${year}-01-01`,
    end: `${year}-12-31`,
    name: String(year),
    before: null,
  };
}

/**
 * The recaps to offer today: last month's for the first week of a month,
 * and in January the year's before it. None that ended before the account
 * began: someone who joined on the 2nd has no December.
 */
export function recapsOffered(
  now: Date,
  startDay: string | null
): RecapPeriod[] {
  if (now.getDate() > OFFER_DAYS) return [];
  const last = month(now.getFullYear(), now.getMonth() - 1);
  const offered =
    now.getMonth() === 0 ? [yearPeriod(now.getFullYear() - 1), last] : [last];
  // Unknown until the profile's first round trip, so nothing is offered.
  return startDay ? offered.filter((p) => startDay <= p.end) : [];
}

export interface RecapBest {
  key: string;
  best: WeekBest;
  /** The old best's share of the new one, 0 to 1, for a bar to scale. A
   *  time is the other way up: the faster the new one, the shorter the
   *  old one's bar. Null for a best with nothing to measure it against. */
  was: number | null;
}

export interface TrainingRecap {
  sessions: number;
  lifts: number;
  /** Runs that count (`isVolumeEligible`), as every week count reads them. */
  runs: number;
  /** The month before's sessions, or null for a year. */
  sessionsBefore: number | null;
  metres: number;
  tonnageKg: number;
  /** What each day held, by local date key. Days with nothing are absent. */
  days: Record<string, { lift: boolean; run: boolean }>;
  /** Lifts and runs in each month, January first. For a year. */
  months: { lifts: number; runs: number }[];
  bestCount: number;
  /** New bests, the biggest step up first, one per lift. */
  bests: RecapBest[];
}

function liftGain(best: Extract<WeekBest, { exerciseName: string }>): number {
  if (!best.previous) return 0;
  return (
    epley1RMExact(best.weight, best.reps) /
      epley1RMExact(best.previous.weight, best.previous.reps) -
    1
  );
}

/**
 * The recap of a period, from its own sessions and the ones before it.
 * `earlierWorkouts` and `earlierRuns` are the bests' baseline, and hold
 * the month before. A lift or a distance with nothing in them is measured
 * from where it began inside the period, or a first year's best moment is
 * whichever lift was logged first.
 */
export function buildTrainingRecap(
  period: RecapPeriod,
  input: {
    workouts: readonly Workout[];
    earlierWorkouts: readonly Workout[];
    runs: readonly SavedRun[];
    earlierRuns: readonly SavedRun[];
  }
): TrainingRecap {
  const workouts = [...input.workouts];
  const earlier = [...input.earlierWorkouts];
  const counted = input.runs.filter((run) => isVolumeEligible(run));

  const days: TrainingRecap["days"] = {};
  const months = Array.from({ length: 12 }, () => ({ lifts: 0, runs: 0 }));
  const mark = (day: string, sport: "lift" | "run") => {
    days[day] = {
      ...(days[day] ?? { lift: false, run: false }),
      [sport]: true,
    };
    const slot = months[Number(day.slice(5, 7)) - 1];
    if (slot) slot[sport === "lift" ? "lifts" : "runs"] += 1;
  };
  for (const w of workouts) mark(w.date, "lift");
  for (const run of counted) mark(run.day, "run");

  const before = period.before;
  const within = (day: string) =>
    before !== null && day >= before.start && day <= before.end;

  /* One best per lift. The counter returns the period's biggest alone, so
     it is asked once per exercise, with that exercise's history. */
  const names = new Set(
    workouts.flatMap((w) => w.exercises.map((ex) => ex.exerciseName))
  );
  const only = (list: readonly Workout[], name: string) =>
    list
      .map((w) => ({
        ...w,
        exercises: w.exercises.filter((ex) => ex.exerciseName === name),
      }))
      .filter((w) => w.exercises.length > 0);
  const found: (RecapBest & { gain: number })[] = [];
  for (const name of names) {
    const { best } = weekNewBests(only(earlier, name), only(workouts, name), {
      fromFirst: true,
    });
    if (!best) continue;
    const gain = liftGain(best);
    found.push({
      key: name,
      best,
      gain,
      was: best.previous ? Math.min(1, 1 / (1 + gain)) : null,
    });
  }
  const runBests = weekNewRunBests(input.earlierRuns, input.runs, {
    fromFirst: true,
  });
  if (runBests.best) {
    found.push({
      key: "run",
      best: runBests.best,
      gain: runBests.gain,
      was:
        runBests.best.metric === "fastestEffort"
          ? 1 - runBests.gain
          : 1 / (1 + runBests.gain),
    });
  }
  found.sort((a, b) => b.gain - a.gain);

  return {
    sessions: workouts.length + counted.length,
    lifts: workouts.length,
    runs: counted.length,
    sessionsBefore: before
      ? earlier.filter((w) => within(w.date)).length +
        input.earlierRuns.filter((r) => within(r.day) && isVolumeEligible(r))
          .length
      : null,
    metres: counted.reduce((sum, run) => sum + run.distance, 0),
    tonnageKg: Math.round(
      workouts.reduce((sum, w) => sum + workoutTonnageKg(w), 0)
    ),
    days,
    months,
    bestCount: weekNewBests(earlier, workouts).count + runBests.count,
    bests: found.map(({ key, best, was }) => ({ key, best, was })),
  };
}

/** "4 more than November", or null where a comparison would say nothing:
 *  the same number, a year, or a month before with none in it. */
export function sessionsBesideLine(
  recap: Pick<TrainingRecap, "sessions" | "sessionsBefore">,
  period: RecapPeriod
): string | null {
  if (!period.before || !recap.sessionsBefore) return null;
  const more = recap.sessions - recap.sessionsBefore;
  // A quieter month is left unsaid: the recap says what was done.
  return more > 0 ? `${more} more than ${period.before.name}` : null;
}

/** The photograph a period opens on: what most of its sessions were, and
 *  a different one from month to month. */
export function recapPhoto(
  recap: Pick<TrainingRecap, "lifts" | "runs">,
  period: RecapPeriod
): string {
  const set =
    recap.runs > recap.lifts
      ? [...HOME_PHOTOS.long, ...HOME_PHOTOS.tempo, ...HOME_PHOTOS.easy]
      : [...HOME_PHOTOS.push, ...HOME_PHOTOS.legs, ...HOME_PHOTOS.pull];
  const turn =
    period.kind === "year" ? Number(period.key) : Number(period.key.slice(5));
  return set[turn % set.length];
}
