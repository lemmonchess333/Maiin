/**
 * The one thing Progress opens with: the strongest true sentence about
 * this person's training, and the evidence for it.
 *
 * The page opened on a verdict about the last seven days and then six
 * cards of charts, so "am I getting anywhere?" was the reader's to work
 * out. This works it out: it compares the last four weeks with the four
 * before them, lift by lift and run by run, and hands back the first
 * claim on the ladder below that the saved sessions support.
 *
 * The rule every step keeps: a claim is a comparison of two things the
 * person did, both of which the page then shows. Nothing is estimated,
 * nothing is compared with other people, and a month that went down says
 * so. A lift counts as up only when the bar is at least as heavy, so an
 * estimate from many light reps never makes one "stronger", and easy runs
 * count as faster only when the heart rate, where it was measured, did
 * not rise to pay for it.
 *
 * The ladder, first match wins:
 *   away        no session for two weeks: where they left off
 *   back        returned in the last three weeks after a gap that long
 *   started     the first two weeks: what is in, no claims yet
 *   both        most lifts up, and running faster or further
 *   stronger    most lifts up
 *   running     fastest 5K or 10K, easy pace down, longest run, fastest 1K
 *   keptOnCut   losing weight on purpose with the lifts held
 *   liftUp      one or two lifts up, no more down than up
 *   started     weeks three and four, with none of the above
 *   everyWeek   eight weeks or more without an empty one
 *   more        clearly more sessions than the four weeks before
 *   held        most lifts level
 *   quieter     clearly fewer sessions
 *   dipped      more lifts down than up
 *   steady      none of it moved: the count, plainly
 *
 * When only one of the two lists loaded (`missing`), the ladder is the
 * part of it that list can say alone: stronger, keptOnCut, liftUp and held
 * from the lifts, running from the runs. Nothing that counts sessions,
 * weeks or a break is said, because the other list may hold the answer.
 *
 * The words are `progressStoryWords.ts`; the picture is
 * `ProgressStory.tsx`.
 */
import {
  LEVEL_BAND,
  liftHistories,
  type ProgressWorkout,
  type TopSet,
} from "./liftProgress";
import { runKindOf, type InsightRun } from "./runInsights";
import { isPaceEligible, isVolumeEligible } from "./runStatsEligibility";
import { runEffortSeconds } from "./runEfforts";
import { runEvidenceDate } from "./runExecutionEvidence";
import { LONGEST_RUN_MIN_EARLIER } from "./postMoments";
import { T2_DELTA_MIN_POINTS } from "./dataConfidence";
import { performedVolumeDay } from "./performedVolume";
import {
  weeklySplitByJudgementMuscle,
  type JudgementMuscle,
} from "@/features/program/volumeModel";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";

/** "A month": four whole weeks, so each side holds the same weekdays. */
export const STORY_DAYS = 28;
/** No session for this long is time away, and a gap this long is a break. */
export const AWAY_DAYS = 14;
/** How long after a break coming back is the news. */
export const BACK_DAYS = 21;
/** Before this a first month has too little in it to compare. */
export const FIRST_DAYS = 14;
/** The weeks the picture of weeks draws, and the fewest it draws for an
 *  account younger than that: a week from before someone began is not a
 *  week they missed. */
export const STORY_WEEKS = 12;
export const STORY_WEEKS_MIN = 6;
/** An unbroken run of weeks worth opening with. */
export const EVERY_WEEK_MIN = 8;
/** Sessions this much above or below the four weeks before are clearly
 *  more or clearly fewer; between them the month is steady. */
export const MORE_SESSIONS = 1.25;
export const FEWER_SESSIONS = 0.75;
/** Easy pace must move this much: under 5 s/km is the wind. */
export const PACE_GAIN_S = 5;
/** Average heart rate on easy runs may rise this much and still count as
 *  the same effort. */
export const SAME_EFFORT_BPM = 3;

export type StoryKind =
  | "away"
  | "back"
  | "started"
  | "both"
  | "stronger"
  | "running"
  | "keptOnCut"
  | "liftUp"
  | "everyWeek"
  | "more"
  | "held"
  | "quieter"
  | "dipped"
  | "steady";

/** A saved run as the story reads it: with its heart rate, when a strap
 *  or a watch measured one. */
export interface StoryRun extends InsightRun {
  heartRate?: { averageBpm?: number };
}

export interface LiftChange {
  exerciseId: string;
  name: string;
  /** The best set before, and the best set now. */
  before: TopSet;
  now: TopSet;
  direction: "up" | "down" | "level";
}

/** How the lifts moved (`liftsMoved`). */
export interface LiftsMoved {
  changes: readonly LiftChange[];
  /** Each against its own first session, for someone in their first two
   *  months of lifting. */
  sinceFirst: boolean;
}

export type RunChange =
  | {
      kind: "fastest";
      km: number;
      runId: string;
      date: string;
      seconds: number;
      beforeSeconds: number;
      beforeDate: string;
    }
  | {
      kind: "easyPace";
      paceSecPerKm: number;
      beforePaceSecPerKm: number;
      runs: number;
      beforeRuns: number;
      /** The average heart rate on both sides, when it was measured. */
      bpm: number | null;
    }
  | {
      kind: "longest";
      runId: string;
      date: string;
      distanceM: number;
      beforeDistanceM: number;
      beforeDate: string;
    };

export interface StoryWeek {
  weekKey: string;
  lifts: number;
  runs: number;
  current: boolean;
}

export interface StoryMuscle {
  muscle: JudgementMuscle;
  main: number;
  helping: number;
}

/** The one picture, made of the person's own sessions. */
export type StoryPicture =
  /** The body, lit where the lifts being talked about do their work. */
  | { kind: "body"; muscles: StoryMuscle[] }
  /** Runs one after another by distance, the longest marked. */
  | { kind: "distances"; runs: { date: string; metres: number }[] }
  /** Runs one after another by time or pace, faster drawn higher. */
  | {
      kind: "times";
      measure: "pace" | "time";
      points: { date: string; seconds: number; now: boolean }[];
      /** The level before and now, when each is an average. */
      before: number | null;
      now: number | null;
    }
  /** Every session of the last weeks as a block, week by week. */
  | { kind: "weeks"; weeks: StoryWeek[] }
  /** The first week filling in: day one's own picture, one week on. */
  | { kind: "thisWeek" };

export interface ProgressStory {
  kind: StoryKind;
  /** The lifts the story is about, the ones sessions open with first. */
  lifts: LiftChange[];
  liftsUp: number;
  liftsCompared: number;
  /** The lifts are compared with the person's first sessions, not with
   *  the four weeks before, when they were not lifting yet. */
  sinceFirst: boolean;
  run: RunChange | null;
  /** Sessions in the last four weeks and the four before; the second is
   *  null for an account that did not have all of them. */
  sessions: number;
  sessionsBefore: number | null;
  /** Lifts and runs saved in all. */
  totalLifts: number;
  totalRuns: number;
  /** Weeks in a row with a session, this one included once it has one. */
  weeksInARow: number;
  lastDate: string;
  /** What was last lifted, for where someone left off. */
  lastSets: { exerciseId: string; name: string; set: TopSet }[];
  lastRun: { runId: string; date: string; metres: number } | null;
  /** The break behind a return: its first day back and the days off. */
  back: { date: string; daysOff: number; sessions: number } | null;
  /** Body weight over the last weeks, when losing it is the goal. */
  weightDown: { kg: number; sinceKey: string } | null;
  picture: StoryPicture;
  /** The list this story was told without, because it didn't load. */
  missing: MissingSessions | null;
}

/** Which of the two lists of sessions did not load. */
export type MissingSessions = "workouts" | "runs";

export interface StoryInput {
  /** Every saved workout. */
  workouts: readonly ProgressWorkout[];
  /** Every saved run, or at least the last twelve weeks of them. */
  runs: readonly StoryRun[];
  /** The read of every run answered: "yet" and "longest" wait for it. */
  allRunsKnown: boolean;
  todayKey: string;
  /** Trend weight lost over the four weeks, given only when losing weight
   *  is this person's goal and they have not hidden the number. */
  weightDown?: { kg: number; sinceKey: string } | null;
  /** A list that did not load, handed over empty. The story then speaks of
   *  the other one alone, and is null when that has nothing to say. */
  missing?: MissingSessions | null;
}

const dayBefore = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), -days));

function daysBetween(from: string, to: string): number {
  return Math.round(
    (parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86_400_000
  );
}

interface Span {
  from: string;
  to: string;
}

const inSpan = (date: string, { from, to }: Span) => date >= from && date <= to;

function best(sets: readonly TopSet[]): TopSet {
  return sets.reduce((a, b) => (b.e1rm > a.e1rm ? b : a));
}

/** The later set against the earlier one. Up only when the bar is at
 *  least as heavy: twelve reps at 60 kg against five at 70 is a guess at
 *  strength, not a heavier lift. */
function directionOf(before: TopSet, now: TopSet): LiftChange["direction"] {
  const change = (now.e1rm - before.e1rm) / before.e1rm;
  if (change > LEVEL_BAND && now.weight >= before.weight) return "up";
  if (change < -LEVEL_BAND) return "down";
  return "level";
}

/** Each lift's best set in one span against its best in the other. Two
 *  sessions on each side, so one light or one lucky day is neither, and
 *  none the plan itself had lighter (`heldLighter`): getting back to an old
 *  weight after a marathon is not "stronger". */
export function liftChanges(
  workouts: readonly ProgressWorkout[],
  before: Span,
  now: Span
): LiftChange[] {
  const out: { change: LiftChange; place: number }[] = [];
  for (const lift of liftHistories(workouts, (d) => inSpan(d, now))) {
    const own = lift.sessions.filter((s) => !s.heldLighter);
    const a = own.filter((s) => inSpan(s.date, before));
    const b = own.filter((s) => inSpan(s.date, now));
    if (a.length < 2 || b.length < 2) continue;
    const pair = { before: best(a), now: best(b) };
    out.push({
      change: {
        exerciseId: lift.id,
        name: lift.name,
        ...pair,
        direction: directionOf(pair.before, pair.now),
      },
      place: mean(lift.positions),
    });
  }
  return byPlace(out);
}

/** For someone in their first two months of lifting: each lift's first session
 *  against its best since, once two weeks and three sessions separate
 *  them. */
function changesSinceFirst(
  workouts: readonly ProgressWorkout[],
  todayKey: string
): LiftChange[] {
  const out: { change: LiftChange; place: number }[] = [];
  for (const lift of liftHistories(workouts, () => true)) {
    const sets = lift.sessions.filter(
      (s) => s.date <= todayKey && !s.heldLighter
    );
    if (sets.length < 3) continue;
    const before = sets[0];
    const now = best(sets.slice(1));
    if (daysBetween(before.date, sets[sets.length - 1].date) < FIRST_DAYS)
      continue;
    out.push({
      change: {
        exerciseId: lift.id,
        name: lift.name,
        before,
        now,
        direction: directionOf(before, now),
      },
      place: mean(lift.positions),
    });
  }
  return byPlace(out);
}

/** The four weeks the story tells of, and the four before them. */
const storySpans = (todayKey: string): { now: Span; before: Span } => ({
  now: { from: dayBefore(todayKey, STORY_DAYS - 1), to: todayKey },
  before: {
    from: dayBefore(todayKey, 2 * STORY_DAYS - 1),
    to: dayBefore(todayKey, STORY_DAYS),
  },
});

/** Every lift the last four weeks can judge, and which way each went: the
 *  one count Progress gives, in its headline, on its Lifting tile and over
 *  the Lifting page's lifts. Best against best, so an easy day since takes
 *  no lift off it. `workouts` holds none after `todayKey`. */
export function liftsMoved(
  workouts: readonly ProgressWorkout[],
  todayKey: string
): LiftsMoved {
  const { before, now } = storySpans(todayKey);
  let changes = liftChanges(workouts, before, now);
  // Two months of lifting, not of the account: a runner who took it up
  // three weeks ago has no earlier month of it to set beside this one.
  const firstLift = workouts.map((w) => w.date).sort()[0] ?? todayKey;
  const sinceFirst =
    changes.length === 0 && daysBetween(firstLift, todayKey) < 2 * STORY_DAYS;
  if (sinceFirst) changes = changesSinceFirst(workouts, todayKey);
  return { changes, sinceFirst };
}

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : Infinity;

/** The lifts a session opens with first: they are the ones the person
 *  counts (`liftProgress` orders the Lifting page the same way). */
function byPlace(rows: { change: LiftChange; place: number }[]): LiftChange[] {
  return rows
    .sort(
      (a, b) => a.place - b.place || a.change.name.localeCompare(b.change.name)
    )
    .map((r) => r.change);
}

/** The fastest time over a distance, when it fell in the last four weeks
 *  and beat at least two earlier ones. */
function fastestEffort(
  runs: readonly StoryRun[],
  km: number,
  now: Span
): { change: RunChange; picture: StoryPicture } | null {
  const efforts = runs
    .filter((r) => isPaceEligible(r))
    .map((r) => ({
      runId: r.id,
      date: runEvidenceDate(r),
      seconds: runEffortSeconds(r, km * 1000),
    }))
    .filter(
      (e): e is typeof e & { seconds: number } =>
        e.seconds !== null && e.date <= now.to
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const quickest = (list: typeof efforts) =>
    list.reduce((a, b) => (b.seconds < a.seconds ? b : a));
  const earlier = efforts.filter((e) => e.date < now.from);
  const recent = efforts.filter((e) => e.date >= now.from);
  if (earlier.length < 2 || recent.length === 0) return null;
  const before = quickest(earlier);
  const latest = quickest(recent);
  if (Math.round(latest.seconds) >= Math.round(before.seconds)) return null;
  return {
    change: {
      kind: "fastest",
      km,
      runId: latest.runId,
      date: latest.date,
      seconds: latest.seconds,
      beforeSeconds: before.seconds,
      beforeDate: before.date,
    },
    picture: {
      kind: "times",
      measure: "time",
      points: drawn(efforts, [before, latest]).map((e) => ({
        date: e.date,
        seconds: e.seconds,
        now: e.date >= now.from,
      })),
      before: null,
      now: null,
    },
  };
}

/** The most points a picture holds on a phone. */
const DRAWN_MAX = 24;

/** The latest of a long history, the ones the story names kept in it. */
function drawn<T>(list: readonly T[], keep: readonly T[]): T[] {
  if (list.length <= DRAWN_MAX) return [...list];
  const tail = new Set(list.slice(-DRAWN_MAX));
  for (const item of keep) tail.add(item);
  return list.filter((item) => tail.has(item));
}

/** Distance-weighted, as the Running page averages a kind of run. */
function averagePace(runs: readonly StoryRun[]): number {
  const metres = runs.reduce((sum, r) => sum + r.distance, 0);
  return runs.reduce((sum, r) => sum + r.avgPace * r.distance, 0) / metres;
}

/** The average heart rate, when at least half the runs measured one. */
function averageBpm(runs: readonly StoryRun[]): number | null {
  const measured = runs
    .map((r) => r.heartRate?.averageBpm)
    .filter((bpm): bpm is number => typeof bpm === "number" && bpm > 0);
  return measured.length * 2 >= runs.length && measured.length > 0
    ? mean(measured)
    : null;
}

/** Easy runs against easy runs: the same kind of run is the same effort,
 *  unless the heart rate says it was not. */
function easyPace(
  runs: readonly StoryRun[],
  before: Span,
  now: Span
): { change: RunChange; picture: StoryPicture } | null {
  const easy = runs
    .filter((r) => isPaceEligible(r) && runKindOf(r.activityType) === "easy")
    .sort((a, b) => runEvidenceDate(a).localeCompare(runEvidenceDate(b)));
  const then = easy.filter((r) => inSpan(runEvidenceDate(r), before));
  const latest = easy.filter((r) => inSpan(runEvidenceDate(r), now));
  if (then.length < T2_DELTA_MIN_POINTS || latest.length < T2_DELTA_MIN_POINTS)
    return null;
  const was = averagePace(then);
  const is = averagePace(latest);
  if (was - is < PACE_GAIN_S) return null;
  const bpmWas = averageBpm(then);
  const bpmIs = averageBpm(latest);
  if (bpmWas !== null && bpmIs !== null && bpmIs - bpmWas > SAME_EFFORT_BPM)
    return null;
  return {
    change: {
      kind: "easyPace",
      paceSecPerKm: is,
      beforePaceSecPerKm: was,
      runs: latest.length,
      beforeRuns: then.length,
      bpm: bpmWas !== null && bpmIs !== null ? Math.round(bpmIs) : null,
    },
    picture: {
      kind: "times",
      measure: "pace",
      points: [...then, ...latest].map((r) => ({
        date: runEvidenceDate(r),
        seconds: r.avgPace,
        now: runEvidenceDate(r) >= now.from,
      })),
      before: was,
      now: is,
    },
  };
}

/** The longest run ever, when it was in the last four weeks. */
function longestRun(
  runs: readonly StoryRun[],
  now: Span
): { change: RunChange; picture: StoryPicture } | null {
  const counted = runs
    .filter((r) => isVolumeEligible(r) && runEvidenceDate(r) <= now.to)
    .sort((a, b) => runEvidenceDate(a).localeCompare(runEvidenceDate(b)));
  const earlier = counted.filter((r) => runEvidenceDate(r) < now.from);
  const recent = counted.filter((r) => runEvidenceDate(r) >= now.from);
  if (earlier.length < LONGEST_RUN_MIN_EARLIER || recent.length === 0)
    return null;
  const farthest = (list: readonly StoryRun[]) =>
    list.reduce((a, b) => (b.distance > a.distance ? b : a));
  const before = farthest(earlier);
  const latest = farthest(recent);
  // A tenth of a kilometre further is the same route with a detour.
  if (latest.distance < before.distance * 1.03) return null;
  return {
    change: {
      kind: "longest",
      runId: latest.id,
      date: runEvidenceDate(latest),
      distanceM: latest.distance,
      beforeDistanceM: before.distance,
      beforeDate: runEvidenceDate(before),
    },
    picture: distances(drawn(counted, [before, latest])),
  };
}

const distances = (runs: readonly StoryRun[]): StoryPicture => ({
  kind: "distances",
  runs: runs.map((r) => ({ date: runEvidenceDate(r), metres: r.distance })),
});

/** The best true thing to say about running. */
function runningChange(
  runs: readonly StoryRun[],
  allRunsKnown: boolean,
  before: Span,
  now: Span
): { change: RunChange; picture: StoryPicture } | null {
  return (
    (allRunsKnown && fastestEffort(runs, 10, now)) ||
    (allRunsKnown && fastestEffort(runs, 5, now)) ||
    easyPace(runs, before, now) ||
    (allRunsKnown && longestRun(runs, now)) ||
    (allRunsKnown && fastestEffort(runs, 1, now)) ||
    null
  );
}

/** The muscles a set of lifts works, main work apart from helping. */
function musclesOf(
  lifts: readonly { exerciseId: string; name: string }[]
): StoryPicture {
  return {
    kind: "body",
    muscles: weeklySplitByJudgementMuscle([
      performedVolumeDay({
        exercises: lifts.map((l) => ({
          exerciseId: l.exerciseId,
          exerciseName: l.name,
          sets: [{ reps: 1, weightKg: 1 }],
        })),
      }),
    ]).map(({ muscle, main, helping }) => ({ muscle, main, helping })),
  };
}

export function progressStory({
  workouts: allWorkouts,
  runs: allRuns,
  allRunsKnown,
  todayKey,
  weightDown = null,
  missing = null,
}: StoryInput): ProgressStory | null {
  const workouts = allWorkouts.filter((w) => w.date <= todayKey);
  const runs = allRuns.filter(
    (r) => isVolumeEligible(r) && runEvidenceDate(r) <= todayKey
  );
  const days = [
    ...workouts.map((w) => w.date),
    ...runs.map((r) => runEvidenceDate(r)),
  ].sort();
  if (days.length === 0) return null;

  const { now, before } = storySpans(todayKey);
  const firstDate = days[0];
  const lastDate = days[days.length - 1];
  const age = daysBetween(firstDate, todayKey);
  const sessions = days.filter((d) => inSpan(d, now)).length;
  const sessionsBefore =
    firstDate <= before.from
      ? days.filter((d) => inSpan(d, before)).length
      : null;

  // ── The weeks ──────────────────────────────────────────────────────────
  const thisWeek = localWeekKey(parseLocalDate(todayKey));
  const countIn = (dates: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const d of dates) {
      const key = localWeekKey(parseLocalDate(d));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const liftWeeks = countIn(workouts.map((w) => w.date));
  const runWeeks = countIn(runs.map((r) => runEvidenceDate(r)));
  const held = (key: string) =>
    (liftWeeks.get(key) ?? 0) + (runWeeks.get(key) ?? 0) > 0;
  let weeksInARow = 0;
  let cursor = held(thisWeek) ? thisWeek : dayBefore(thisWeek, 7);
  while (held(cursor)) {
    weeksInARow += 1;
    cursor = dayBefore(cursor, 7);
  }
  const firstWeek = localWeekKey(parseLocalDate(firstDate));
  const drawnWeeks = Math.min(
    STORY_WEEKS,
    Math.max(STORY_WEEKS_MIN, daysBetween(firstWeek, thisWeek) / 7 + 1)
  );
  const weeks: StoryWeek[] = Array.from({ length: drawnWeeks }, (_, i) => {
    const weekKey = dayBefore(thisWeek, 7 * (drawnWeeks - 1 - i));
    return {
      weekKey,
      lifts: liftWeeks.get(weekKey) ?? 0,
      runs: runWeeks.get(weekKey) ?? 0,
      current: weekKey === thisWeek,
    };
  });
  const weeksPicture: StoryPicture = { kind: "weeks", weeks };

  // ── The last session ───────────────────────────────────────────────────
  const lastWorkout = [...workouts]
    .sort((a, b) => a.date.localeCompare(b.date))
    .at(-1);
  const lastSets = lastWorkout
    ? liftHistories([lastWorkout], () => true).map((l) => ({
        exerciseId: l.id,
        name: l.name,
        set: l.sessions[0],
      }))
    : [];
  const latestRun = [...runs]
    .sort((a, b) => runEvidenceDate(a).localeCompare(runEvidenceDate(b)))
    .at(-1);

  const story: ProgressStory = {
    kind: "steady",
    lifts: [],
    liftsUp: 0,
    liftsCompared: 0,
    sinceFirst: false,
    run: null,
    sessions,
    sessionsBefore,
    totalLifts: workouts.length,
    totalRuns: runs.length,
    weeksInARow,
    lastDate,
    lastSets,
    lastRun: latestRun
      ? {
          runId: latestRun.id,
          date: runEvidenceDate(latestRun),
          metres: latestRun.distance,
        }
      : null,
    back: null,
    weightDown: null,
    picture: weeksPicture,
    missing,
  };

  // ── What moved, lift by lift and run by run ────────────────────────────
  const { changes: compared, sinceFirst } = liftsMoved(workouts, todayKey);
  const up = compared.filter((l) => l.direction === "up");
  const down = compared.filter((l) => l.direction === "down");
  const steadyLifts = compared.filter((l) => l.direction !== "down");
  const lifting = {
    liftsUp: up.length,
    liftsCompared: compared.length,
    sinceFirst,
  };
  const mostUp =
    up.length >= 2 &&
    up.length * 2 >= compared.length &&
    up.length > down.length;
  const someUp = up.length > 0 && up.length >= down.length;
  const keptMost =
    compared.length >= 2 && steadyLifts.length * 3 >= compared.length * 2;
  const keptOnCut = weightDown !== null && weightDown.kg > 0 && keptMost;
  const running = runningChange(runs, allRunsKnown, before, now);

  // ── One list only ──────────────────────────────────────────────────────
  if (missing) {
    // The counts are of one list, so none of them is a count of sessions.
    const alone: ProgressStory = {
      ...story,
      ...lifting,
      sessions: 0,
      sessionsBefore: null,
      weeksInARow: 0,
    };
    if (missing === "workouts")
      return running
        ? {
            ...alone,
            kind: "running",
            run: running.change,
            picture: running.picture,
          }
        : null;
    if (mostUp)
      return { ...alone, kind: "stronger", lifts: up, picture: musclesOf(up) };
    if (keptOnCut)
      return {
        ...alone,
        kind: "keptOnCut",
        lifts: steadyLifts,
        weightDown,
        picture: musclesOf(steadyLifts),
      };
    if (someUp)
      return { ...alone, kind: "liftUp", lifts: up, picture: musclesOf(up) };
    if (keptMost)
      return {
        ...alone,
        kind: "held",
        lifts: steadyLifts,
        picture: musclesOf(steadyLifts),
      };
    return null;
  }

  // ── Away, and back ─────────────────────────────────────────────────────
  if (daysBetween(lastDate, todayKey) >= AWAY_DAYS) {
    return {
      ...story,
      kind: "away",
      picture:
        lastSets.length > 0 && lastWorkout?.date === lastDate
          ? musclesOf(lastSets)
          : weeksPicture,
    };
  }
  let backOn: string | null = null;
  let daysOff = 0;
  for (let i = days.length - 1; i > 0; i -= 1) {
    const gap = daysBetween(days[i - 1], days[i]);
    if (gap >= AWAY_DAYS) {
      backOn = days[i];
      daysOff = gap - 1;
      break;
    }
  }
  if (backOn && daysBetween(backOn, todayKey) < BACK_DAYS) {
    const returned: Span = { from: backOn, to: todayKey };
    const compared = liftChanges(
      workouts,
      {
        from: dayBefore(backOn, daysOff + 2 * STORY_DAYS),
        to: dayBefore(backOn, 1),
      },
      returned
    );
    return {
      ...story,
      kind: "back",
      back: {
        date: backOn,
        daysOff,
        sessions: days.filter((d) => inSpan(d, returned)).length,
      },
      liftsCompared: compared.length,
      // Where a lift already is what it was, that is worth saying.
      lifts: compared.filter((l) => l.direction !== "down"),
    };
  }

  // ── The first weeks ────────────────────────────────────────────────────
  const started: ProgressStory = {
    ...story,
    kind: "started",
    picture: workouts.length
      ? musclesOf(
          workouts.flatMap((w) =>
            (w.exercises ?? []).map((ex) => ({
              exerciseId: ex.exerciseId ?? "",
              name: ex.exerciseName,
            }))
          )
        )
      : { kind: "thisWeek" },
  };
  if (age < FIRST_DAYS) return started;

  // ── What to say of it ──────────────────────────────────────────────────
  Object.assign(story, lifting);

  if (mostUp)
    return {
      ...story,
      kind: running ? "both" : "stronger",
      lifts: up,
      run: running?.change ?? null,
      picture: musclesOf(up),
    };
  if (running)
    return {
      ...story,
      kind: "running",
      lifts: up,
      run: running.change,
      picture: running.picture,
    };
  if (keptOnCut)
    return {
      ...story,
      kind: "keptOnCut",
      lifts: steadyLifts,
      weightDown,
      picture: musclesOf(steadyLifts),
    };
  if (someUp)
    return { ...story, kind: "liftUp", lifts: up, picture: musclesOf(up) };
  if (age < STORY_DAYS)
    return { ...started, sinceFirst, liftsCompared: compared.length };

  // ── The month as a whole ───────────────────────────────────────────────
  const fewer =
    sessionsBefore !== null &&
    sessionsBefore >= 4 &&
    sessions <= sessionsBefore * FEWER_SESSIONS;
  const more =
    sessionsBefore !== null &&
    sessions >= sessionsBefore + 3 &&
    sessions >= sessionsBefore * MORE_SESSIONS;
  // Turning up is true even in a month the lifts went down, so it leads;
  // the lifts it then shows are the ones that did (never a silent dip).
  const mostDown = compared.length >= 2 && down.length * 2 > compared.length;
  const shown = mostDown ? down : steadyLifts;
  if (!fewer && weeksInARow >= EVERY_WEEK_MIN)
    return { ...story, kind: "everyWeek", lifts: shown };
  if (more) return { ...story, kind: "more", lifts: shown };
  if (keptMost)
    return {
      ...story,
      kind: "held",
      lifts: steadyLifts,
      picture: musclesOf(steadyLifts),
    };
  if (fewer) return { ...story, kind: "quieter", lifts: shown };
  if (down.length > up.length) return { ...story, kind: "dipped", lifts: down };
  return story;
}
