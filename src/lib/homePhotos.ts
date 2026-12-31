import pushIncline from "@/assets/home/home-push-incline-press.webp";
import pushDumbbell from "@/assets/home/home-push-dumbbell-press.webp";
import pullRow from "@/assets/home/home-pull-dumbbell-row.webp";
import pullUp from "@/assets/home/home-pull-pull-up.webp";
import legsFront from "@/assets/home/home-legs-front-squat.webp";
import legsBack from "@/assets/home/home-legs-back-squat.webp";
import legsDeadlift from "@/assets/home/home-legs-deadlift.webp";
import fullKettlebell from "@/assets/home/home-full-body-kettlebell.webp";
import runCityNight from "@/assets/home/home-run-city-night.webp";
import runStoneSteps from "@/assets/home/home-run-stone-steps.webp";
import runStreetCrew from "@/assets/home/home-run-street-crew.webp";
import runNightCrew from "@/assets/home/home-run-night-crew.webp";
import runTempo from "@/assets/home/home-run-tempo.webp";
import runIntervals from "@/assets/home/home-run-intervals.webp";
import runLong from "@/assets/home/home-run-long-forest.webp";
import runRace from "@/assets/home/home-run-race-day.webp";
import restCoffee from "@/assets/home/home-rest-coffee.webp";
import restBench from "@/assets/home/home-rest-bench.webp";
import restLaugh from "@/assets/home/home-rest-laugh.webp";
import dayPushIncline from "@/assets/home/daylight/push-incline-press.webp";
import dayPushDumbbell from "@/assets/home/daylight/push-dumbbell-press.webp";
import dayPullRow from "@/assets/home/daylight/pull-dumbbell-row.webp";
import dayPullUp from "@/assets/home/daylight/pull-pull-up.webp";
import dayLegsFront from "@/assets/home/daylight/legs-front-squat.webp";
import dayLegsBack from "@/assets/home/daylight/legs-back-squat.webp";
import dayLegsDeadlift from "@/assets/home/daylight/legs-deadlift.webp";
import dayFullKettlebell from "@/assets/home/daylight/full-body-kettlebell.webp";
import dayRunCityNight from "@/assets/home/daylight/run-city-night.webp";
import dayRunStoneSteps from "@/assets/home/daylight/run-stone-steps.webp";
import dayRunStreetCrew from "@/assets/home/daylight/run-street-crew.webp";
import dayRunNightCrew from "@/assets/home/daylight/run-night-crew.webp";
import dayRunTempo from "@/assets/home/daylight/run-tempo.webp";
import dayRunIntervals from "@/assets/home/daylight/run-intervals.webp";
import dayRunLong from "@/assets/home/daylight/run-long-forest.webp";
import dayRunRace from "@/assets/home/daylight/run-race-day.webp";
import dayRestCoffee from "@/assets/home/daylight/rest-coffee.webp";
import dayRestBench from "@/assets/home/daylight/rest-bench.webp";
import dayRestLaugh from "@/assets/home/daylight/rest-laugh.webp";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { RunTemplate } from "@/lib/workoutTemplates";

/**
 * The photograph behind a day's session, on Home and on Train (owner, 22
 * December 2026). Both ask here, so one session has one pair of pictures.
 *
 * Which one is decided by the session, not at random: a lift by what the
 * day trains and its letter in the week ("Pull B" keeps its own picture
 * from week to week), a run by its kind, and an easy run or a rest day by
 * the date, so two days running never show the same one. What may go in
 * this set, and where each file comes from, is in
 * `src/assets/home/README.md`.
 */
export const HOME_PHOTOS = {
  push: [pushIncline, pushDumbbell],
  pull: [pullRow, pullUp],
  /* The programme's first leg day leads with squats and its second with
     deadlifts (`programEngine.ts`, "Legs — Deadlift Focus"). */
  legs: [legsFront, legsDeadlift],
  lower: [legsBack, legsDeadlift],
  /* Not the first push or pull picture, so a week of push, pull, legs,
     upper and lower shows five. */
  upper: [pullUp, pushDumbbell],
  full: [fullKettlebell, legsFront, pushDumbbell, pullRow],
  easy: [runCityNight, runStreetCrew, runStoneSteps, runNightCrew],
  tempo: [runTempo],
  intervals: [runIntervals],
  long: [runLong],
  race: [runRace],
  rest: [restCoffee, restBench, restLaugh],
} as const satisfies Record<string, readonly string[]>;

/**
 * How far down each photograph the words start on the short card, as a share
 * of the picture's height: just under the face. That card is a third of a
 * phone's height (`photo-hero--brief`: a lift on Train, a run's own page,
 * the newest best), so there is no room to guess:
 * the picture is slid until this line meets the top of the words, whatever
 * the card's width and however many lines the words take (the rule beside
 * `--card-cut`, styles/components.css). Everywhere else has one cut for
 * all, 30% (`.photo-hero__photo img`).
 */
export const CARD_CUT: Readonly<Record<string, number>> = {
  [fullKettlebell]: 0.385,
  [legsBack]: 0.289,
  [legsDeadlift]: 0.325,
  [legsFront]: 0.295,
  [pullRow]: 0.345,
  [pullUp]: 0.376,
  [pushDumbbell]: 0.54,
  [pushIncline]: 0.43,
  [runCityNight]: 0.374,
  [runIntervals]: 0.365,
  [runLong]: 0.33,
  [runNightCrew]: 0.409,
  [runRace]: 0.449,
  [runStoneSteps]: 0.3,
  [runStreetCrew]: 0.445,
  [runTempo]: 0.33,
};

/** A bright photograph, and where in it the frame sits
 *  (`object-position`). */
export interface DayPhoto {
  src: string;
  at: string;
}

// Each file is already framed for Home. Only the selected URL is fetched.
const daylight = (src: string): DayPhoto => ({ src, at: "50% 30%" });

/**
 * The daylight partner of a photograph, for Home's hero in the light theme
 * (owner, 26 December 2026, DESIGN_DECISIONS §14bd): a bright picture with
 * dark words on it. A photograph with no partner yet keeps its own look
 * there, white words on the dark. What may be one is in
 * `src/assets/home/README.md`.
 */
export const DAYLIGHT: Readonly<Record<string, DayPhoto>> = {
  [pushIncline]: daylight(dayPushIncline),
  [pushDumbbell]: daylight(dayPushDumbbell),
  [pullRow]: daylight(dayPullRow),
  [pullUp]: daylight(dayPullUp),
  [legsFront]: daylight(dayLegsFront),
  [legsBack]: daylight(dayLegsBack),
  [legsDeadlift]: daylight(dayLegsDeadlift),
  [fullKettlebell]: daylight(dayFullKettlebell),
  [runCityNight]: daylight(dayRunCityNight),
  [runStoneSteps]: daylight(dayRunStoneSteps),
  [runStreetCrew]: daylight(dayRunStreetCrew),
  [runNightCrew]: daylight(dayRunNightCrew),
  [runTempo]: daylight(dayRunTempo),
  [runIntervals]: daylight(dayRunIntervals),
  [runLong]: daylight(dayRunLong),
  [runRace]: daylight(dayRunRace),
  [restCoffee]: daylight(dayRestCoffee),
  [restBench]: daylight(dayRestBench),
  [restLaugh]: daylight(dayRestLaugh),
};

type LiftSet = "push" | "pull" | "legs" | "lower" | "upper" | "full";

const DAY_TYPE_SET: Record<string, LiftSet> = {
  push: "push",
  pull: "pull",
  legs: "legs",
  lower: "lower",
  upper: "upper",
  full: "full",
  full_body: "full",
};

/** What a day a person named themselves trains, by its first muscle. */
const MUSCLE_SET: [RegExp, LiftSet][] = [
  [/^(chest|shoulders|delts|triceps)/i, "push"],
  [/^(back|lats|upper back|traps|biceps|forearms)/i, "pull"],
  [/^(quads|hamstrings|glutes|calves|legs|adductors)/i, "legs"],
];

const at = (set: readonly string[], n: number): string =>
  set[((n % set.length) + set.length) % set.length];

/** Days since the epoch, for a rotation that moves on every day. */
function dayNumber(dateKey: string): number {
  const d = parseLocalDate(dateKey);
  return Math.round(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  );
}

export function liftPhoto(day: {
  dayType: string;
  /** The day as its card names it ("Pull B"); its letter picks between a
   *  set's photographs. */
  title: string;
  /** "Back · Biceps", for a day whose type names no split. */
  muscleGroups?: string;
}): string {
  const muscles = day.muscleGroups ?? "";
  const set =
    DAY_TYPE_SET[day.dayType] ??
    MUSCLE_SET.find(([re]) => re.test(muscles))?.[1] ??
    "full";
  const letter = /\b([A-G])$/.exec(day.title)?.[1];
  return at(HOME_PHOTOS[set], letter ? letter.charCodeAt(0) - 65 : 0);
}

export function runPhoto(
  /** Null for a free run. */
  type: RunTemplate["type"] | null | undefined,
  todayKey: string
): string {
  const set = HOME_PHOTOS[type ?? "easy"];
  return at(set, dayNumber(todayKey));
}

/** A saved run and its finish use the same session day and activity. A
 * free run or an older treadmill record takes an easy-run photograph. */
export function finishedRunPhoto(
  kind: string | undefined,
  day: string
): string {
  return runPhoto(
    kind === "race" ||
      kind === "tempo" ||
      kind === "intervals" ||
      kind === "long"
      ? kind
      : "easy",
    day
  );
}

export function restPhoto(todayKey: string): string {
  return at(HOME_PHOTOS.rest, dayNumber(todayKey));
}

/** Movements with a photograph of their own, by the exercise's name. */
const MOVEMENT: [RegExp, string][] = [
  [/deadlift/i, legsDeadlift],
  [/front squat/i, legsFront],
  [/squat/i, legsBack],
  [/(pull|chin)-?ups?\b/i, pullUp],
  [/dumbbell.*(press|fly)/i, pushDumbbell],
];

/** The photograph behind a lift's new best: the movement's own where there
 *  is one, otherwise one of what the exercise trains. */
export function liftBestPhoto(exercise: {
  name: string;
  /** Its group in the library, absent on a person's own exercise. */
  category?: string;
}): string {
  return (
    MOVEMENT.find(([re]) => re.test(exercise.name))?.[1] ??
    liftPhoto({ dayType: "", title: "", muscleGroups: exercise.category })
  );
}

/** The photograph behind a running best: the long run's for the longest
 *  yet, the hard run's for a fastest time or pace. */
export function runBestPhoto(kind: "distance" | "speed"): string {
  return kind === "distance" ? runLong : runTempo;
}
