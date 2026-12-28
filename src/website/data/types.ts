/**
 * The shapes of troposfit.com's figures. Every file beside this one but this
 * one is written by `npm run website:plans`
 * (`scripts/website/plans/printPlans.test.ts`), which runs the app's own
 * planner for one example runner and prints what it answers. No page types a
 * figure: it reads one of these.
 *
 * Numbers stay numbers here (kilograms, kilometres, minutes, seconds a
 * kilometre), so a page can draw them to scale. The words beside them
 * (`name`, `short`, `line`) are already in the house's form and unit.
 */

/** A week's days, Monday first. */
export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** What a session is, for its colour and its picture. `hard` is a run with
 *  faster work in it; `rest` marks a day with nothing planned. */
export type SessionKind = "lift" | "easy" | "hard" | "long" | "race" | "rest";

/** A pace band in seconds a kilometre, the faster end first. */
export type Pace = readonly [fast: number, slow: number];

/** One lift of a session, as the plan sets it out before it is done. */
export interface SiteExercise {
  /** The app's exercise id: the name of its drawing, too. */
  id: string;
  name: string;
  sets: number;
  reps: number;
  /** The weight as the app shows it, one dumbbell's for a dumbbell lift; 0
   *  for a lift done at body weight. */
  kg: number;
  /** Held for `reps` seconds, a plank say. */
  seconds?: true;
  /** The reps of each set the last time this slot was done, and the weight. */
  last?: readonly number[];
  lastKg?: number;
}

/** One stretch of a run: how long it takes, how far it goes and how fast. */
export interface SiteStep {
  /** `work` is the part the session is for; the rest is easy running. */
  kind: "warmup" | "work" | "rest" | "cooldown" | "steady";
  minutes: number;
  km: number;
  /** Seconds a kilometre: the target of a `work` step, and the middle of the
   *  runner's easy band for an easy one. */
  paceS: number;
  /** What the app says out loud as the stretch starts. */
  cue?: string;
}

export interface SiteSession {
  kind: SessionKind;
  /** The session's whole name: "3 × 2K at 10K pace", "Full Body A". */
  name: string;
  /** Its name where there is little room: "3 × 2K". */
  short: string;
  /** One line under the name: "5:30 /km", "49 min". */
  line: string;
  /** Minutes as the plan estimates them; 0 for a rest day. */
  minutes: number;
  /** A run's distance: the session's own, or its minutes at the runner's
   *  pace. Never on a lift. */
  km?: number;
  /** A run's pace band, or the one pace it is run at twice over. */
  pace?: Pace;
  /** A run with faster work in it, stretch by stretch. */
  steps?: readonly SiteStep[];
  /** A lift's working sets in all. */
  sets?: number;
  exercises?: readonly SiteExercise[];
}

export interface SiteDay {
  key: DayKey;
  /** "2027-02-08". Printed through `src/utils/formatters.ts`, never as is. */
  date: string;
  /** Never empty: a day with nothing planned holds one `rest` session. */
  sessions: readonly SiteSession[];
}

export interface SiteWeek {
  /** From 1. */
  week: number;
  /** Its Monday, "2027-02-08". */
  start: string;
  /** The week's running, to one decimal place. */
  km: number;
  runMinutes: number;
  liftMinutes: number;
  runs: number;
  lifts: number;
  days: readonly SiteDay[];
}

export type PlanKey = "5k" | "10k" | "half" | "marathon";

/** One whole plan, first week to race day. */
export interface SitePlan {
  key: PlanKey;
  /** "10K", "Half marathon". */
  race: string;
  weeks: number;
  runsAWeek: number;
  liftsAWeek: number;
  /** The first week's and the longest long run, in km. */
  firstLongKm: number;
  longestKm: number;
  /** Race day, "2027-03-14". */
  raceDate: string;
  /** Free to race day, or its first week only. */
  free: "whole" | "first-week";
  plan: readonly SiteWeek[];
}

/** A plan week without its exercises, for the hero and the planner. */
export type PlannerWeek = Omit<SiteWeek, "days"> & {
  days: readonly {
    key: DayKey;
    sessions: readonly Omit<SiteSession, "exercises" | "steps" | "pace">[];
  }[];
};

/** A plate on one side of the bar. */
export interface SitePlates {
  /** What the bar holds in all. */
  kg: number;
  barKg: number;
  /** Each side, the plate nearest the middle first: [15, 1.25]. */
  perSide: readonly number[];
}

export interface SiteWarmup {
  kg: number;
  reps: number;
  perSide: readonly number[];
}

/** A muscle's week against its own range, in working sets. */
export interface SiteMuscle {
  /** The app's id for it, which the muscle map draws from. */
  id: string;
  name: string;
  /** Main work and helping, added up. */
  sets: number;
  main: number;
  helping: number;
  /** The range the app sets it against. */
  from: number;
  to: number;
  /** Where the week sits: under the range, in it, or over it. */
  reads: "low" | "optimal" | "high";
}

export interface SiteMacros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** A line of the food log: what was typed, and what the phone made of it. */
export interface SiteMeal extends SiteMacros {
  typed: string;
  /** Its name in the log. */
  name: string;
  slot: "Breakfast" | "Lunch" | "Snacks" | "Dinner";
  time: string;
  items: readonly ({ name: string } & SiteMacros)[];
}

/** A lift changed for the day, shorter or lighter. */
export interface SiteChange {
  /** The session it is about: "Full Body B". */
  session: string;
  /** The app's estimate of it after the change, and before. */
  minutes: number;
  minutesBefore: number;
  /** What each lift comes to on the day, dropped ones left out. */
  exercises: readonly (Pick<SiteExercise, "id" | "name" | "reps" | "kg"> & {
    sets: number;
    setsBefore: number;
    kgBefore: number;
  })[];
  dropped: readonly string[];
}

export interface SiteChanges {
  missed: SiteMissed;
  short: SiteChange | null;
  easier: SiteChange;
}

/** The missed lift's new place, read on the day after it was missed. */
export interface SiteMissed {
  session: string;
  /** The day it was planned for, and the day the app lays it on now. */
  from: DayKey;
  /** The day it is done on instead; null when the week has none left. */
  to: DayKey | null;
  /** "Saturday", or "Monday" for the first lift day of the week after. */
  toDay: string;
  nextWeek: boolean;
}

/** A 10K time and what the app makes of it. Paces in seconds a kilometre,
 *  times in seconds. */
export interface SitePaces {
  tenKS: number;
  easy: Pace;
  marathon: Pace;
  tempo: Pace;
  interval: Pace;
  predicted: Readonly<Record<PlanKey, number>>;
}

export interface SiteRaceDay {
  distanceKm: number;
  /** The finish, in seconds. */
  targetS: number;
  pacing: "even" | "negative";
  firstHalfS: number;
  secondHalfS: number;
  splits: readonly { label: string; km: number; paceS: number; atS: number }[];
  /** Where each gel is taken, in km, and when, in seconds. */
  gels: readonly { km: number; atS: number }[];
}

/** A plan in a line, for the pages that link to one without loading it. */
export interface SitePlanFacts {
  key: PlanKey;
  race: string;
  weeks: number;
  runsAWeek: number;
  liftsAWeek: number;
  firstLongKm: number;
  longestKm: number;
  raceDate: string;
  free: "whole" | "first-week";
  /** Each week's running, in km, and its long run: the skyline. */
  km: readonly number[];
  longKm: readonly number[];
  /** Each week's minutes: lifting, easy running, faster and long running,
   *  and the race. */
  minutes: readonly (readonly [number, number, number, number])[];
}

/** One stage of the first 5K plan. */
export interface SiteStage {
  stage: number;
  /** The session in the app's own words. */
  about: string;
  minutes: number;
  /** Seconds of walking and running, in order. */
  steps: readonly { kind: "walk" | "run"; seconds: number }[];
}
