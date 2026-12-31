import type { ReviewCover } from "@/lib/reviewCovers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { DISTANCE_NAMES } from "@/lib/finishMoment";
import {
  savedLiftFigures,
  stillHeld,
  type LastReward,
  type RewardBest,
} from "@/lib/lastReward";
import { distanceLabel } from "@/lib/runLabels";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { WeekName } from "@/lib/weekName";
import {
  formatClock,
  formatDuration,
  joinFacts,
  keepTogether,
} from "@/utils/formatters";

/**
 * The one thing Home says about the person at the head of its week card, on
 * the days there is something to say (owner, 26 December 2026): a streak
 * today can still keep, last week's review on a Monday, or yesterday's first
 * or best. On every other day the card is the week and nothing else.
 *
 * One at a time, the first that holds:
 * 1. a streak, since only today can keep it;
 * 2. last week, on Monday, until it has been opened;
 * 3. yesterday's first session of its sport;
 * 4. yesterday's best.
 *
 * Nothing once today has a session: the day is said by then, and the row
 * would be about the past.
 */
export type HomeMoment =
  | { kind: "streak"; was: number; will: number }
  | {
      kind: "review";
      week: WeekName;
      covers?: readonly ReviewCover[];
      /** The week's Monday. */
      weekKey: string;
      lifts: number;
      runs: number;
      tonnageKg: number;
      meters: number;
    }
  | { kind: "reward"; reward: LastReward };

/** Last week, where its review is waiting to be opened. */
export type ReviewWaiting = Omit<
  Extract<HomeMoment, { kind: "review" }>,
  "kind"
>;

export interface HomeMomentInput {
  /** Local "yyyy-MM-dd". */
  todayKey: string;
  /** Today already has a lift or a run. */
  trainedToday: boolean;
  /** The streak a log today would keep (`useStreaks().pickUp`). */
  pickUp: { was: number; will: number } | null;
  /** Last week, or null when it has been opened, or held no session. */
  review: ReviewWaiting | null;
  /** The finish screen's note on this phone (`readReward`). */
  reward: LastReward | null;
  /** The saved workouts, or null while they are read. */
  workouts: readonly Workout[] | null;
  /** Counted runs, including yesterday, or null while they are read. */
  runs:
    readonly Pick<SavedRun, "id" | "day" | "distance" | "duration">[] | null;
}

export function homeMoment({
  todayKey,
  trainedToday,
  pickUp,
  review,
  reward,
  workouts,
  runs,
}: HomeMomentInput): HomeMoment | null {
  if (trainedToday) return null;
  if (pickUp) return { kind: "streak", was: pickUp.was, will: pickUp.will };
  const today = parseLocalDate(todayKey);
  if (review && today.getDay() === 1) return { kind: "review", ...review };
  if (!reward || reward.day !== localDateString(addLocalDays(today, -1)))
    return null;
  /* A session deleted or corrected since is not celebrated. */
  if (reward.sport === "run") {
    if (!runs) return { kind: "reward", reward };
    // Cropping preserves the run id but can undo a distance or time best.
    const run = runs.find((r) => r.id === reward.id);
    if (
      !run ||
      run.day !== reward.day ||
      (reward.meters !== undefined && reward.meters !== run.distance) ||
      (reward.seconds !== undefined && reward.seconds !== run.duration)
    )
      return null;
    return { kind: "reward", reward };
  }
  if (!workouts) return { kind: "reward", reward };
  const saved = workouts.find((w) => w.id === reward.id);
  if (!saved || saved.date !== reward.day || !stillHeld(reward, saved))
    return null;
  return {
    kind: "reward",
    reward: { ...reward, ...savedLiftFigures(saved) },
  };
}

/* ---- Words ------------------------------------------------------------ */

export interface MomentUnits {
  distanceUnit: DistanceUnit;
  /** A lift's load as the lifter reads it (`kitLoadIn`), with its unit. */
  load: (kg: number, exerciseId?: string) => string;
  /** A session's total, with its unit ("1,620 kg"). */
  volume: (kg: number) => string;
}

export interface MomentWords {
  kicker: string | null;
  title: string;
  line: string;
}

/** A word that keeps its capital inside a sentence: a person's name, a
 *  place's, or a letter that is one. */
const KEEPS_CAPITAL =
  /^(Arnold|Bayesian|Bulgarian|Cuban|EZ|JM|L-Sit|Lu|Meadows|Nordic|Pallof|Pendlay|Romanian|Russian|Smith|T-Bar|Turkish|Zercher|Zottman)$/;

/** "Barbell Bench Press" as a sentence says it: "bench press". A barbell is
 *  what a lift with no other word is done with. A name the person typed
 *  stays as they typed it. */
export function liftInSentence(name: string, own = false): string {
  if (own) return name;
  return name
    .replace(/^Barbell (?=\S)/, "")
    .split(" ")
    .map((word) => (KEEPS_CAPITAL.test(word) ? word : word.toLowerCase()))
    .join(" ");
}

/** The longest title that keeps to one line beside its picture on a 390 px
 *  phone, in letters. */
const ONE_LINE = 24;

function bestWords(
  best: RewardBest,
  reward: LastReward,
  units: MomentUnits,
  ownExercise: boolean
): MomentWords {
  const { distanceUnit, load } = units;
  const time = reward.seconds ? formatDuration(reward.seconds) : null;
  switch (best.kind) {
    case "pr": {
      const lift = liftInSentence(best.exercise, ownExercise);
      const title = `Your best ${lift}`;
      const at = (kg: number) => load(kg, reward.exerciseId);
      const was = reward.setBefore;
      const now = at(best.weightKg);
      const before = !was
        ? null
        : at(was.weightKg) !== now
          ? /* More weight for the same reps or more: the weight says it. */
            best.reps >= was.reps
            ? at(was.weightKg)
            : `${at(was.weightKg)} × ${was.reps}`
          : `${was.reps} ${was.reps === 1 ? "rep" : "reps"}`;
      const set = keepTogether(`${now} × ${best.reps}`);
      const line = before ? `${set}, up from ${keepTogether(before)}` : set;
      /* A long name is the title by itself, and stays on one line. */
      return title.length <= ONE_LINE
        ? { kicker: "Yesterday", title, line }
        : {
            kicker: "Yesterday’s best",
            title: lift.charAt(0).toUpperCase() + lift.slice(1),
            line,
          };
    }
    case "fastestEffort": {
      const was = reward.secondsBefore;
      const now = formatClock(best.seconds);
      return {
        kicker: "Yesterday",
        title: `Your fastest ${DISTANCE_NAMES[best.meters]}`,
        line: was ? `${now}, down from ${formatClock(was)}` : now,
      };
    }
    case "firstDistance":
      return {
        kicker: "Yesterday",
        title: `Your first ${DISTANCE_NAMES[best.meters]}`,
        line: runLine(reward.meters ?? best.meters, time, distanceUnit),
      };
    case "longestRun":
      return {
        kicker: "Yesterday",
        title: "Your longest run",
        line: runLine(best.meters, time, distanceUnit),
      };
  }
}

function runLine(
  meters: number,
  time: string | null,
  unit: DistanceUnit
): string {
  const far = keepTogether(distanceLabel(meters, unit));
  return time ? `${far} in ${keepTogether(time)}` : far;
}

function firstWords(reward: LastReward, units: MomentUnits): MomentWords {
  if (reward.sport === "run") {
    const time = reward.seconds ? formatDuration(reward.seconds) : null;
    return {
      kicker: "Yesterday",
      title: "Your first run",
      line: reward.meters
        ? runLine(reward.meters, time, units.distanceUnit)
        : (time ?? "Saved to your history"),
    };
  }
  const { kg = 0, sets = 0 } = reward;
  return {
    kicker: "Yesterday",
    title: "Your first lift",
    line:
      kg > 0
        ? `${keepTogether(units.volume(kg))} lifted`
        : `${sets} ${sets === 1 ? "set" : "sets"} done`,
  };
}

/** What the row says. */
export function momentWords(
  moment: HomeMoment,
  units: MomentUnits,
  /** Whether a lift's best is on an exercise the person made themselves. */
  ownExercise = false
): MomentWords {
  switch (moment.kind) {
    case "streak":
      return {
        kicker: null,
        title: `Keep your ${moment.was}-day streak`,
        line: `Log a lift, run or meal today to reach ${keepTogether(
          `${moment.will} ${moment.will === 1 ? "day" : "days"}`
        )}.`,
      };
    case "review": {
      const sessions = moment.lifts + moment.runs;
      return {
        kicker: moment.week.kicker,
        title: moment.week.title,
        line: joinFacts([
          keepTogether(
            `${sessions} ${sessions === 1 ? "session" : "sessions"}`
          ),
          moment.tonnageKg > 0 && keepTogether(units.volume(moment.tonnageKg)),
          moment.meters > 0 &&
            keepTogether(distanceLabel(moment.meters, units.distanceUnit)),
        ]),
      };
    }
    case "reward":
      return moment.reward.first || !moment.reward.best
        ? firstWords(moment.reward, units)
        : bestWords(moment.reward.best, moment.reward, units, ownExercise);
  }
}
