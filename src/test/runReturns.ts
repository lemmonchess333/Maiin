/**
 * Breaks in a running season, for the tests of what a runner is given when
 * they come back (A1, A2): a person set up by the app's own builder, their
 * plan moved on by the app's own rollover each day it is opened, and every
 * run done exactly as planned outside the break.
 *
 * Nothing here is a model of a person: no fitness, no fatigue, no missed
 * runs but the break's. The season simulator (`src/test/sim`) has those.
 */
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { vdotFromRace } from "@/lib/runPaces";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  layoffFromRuns,
  RECENT_RUN_SCAN_LIMIT,
  type DatedRun,
} from "@/features/program/layoffDetection";
import { migrateProgramState } from "@/features/program/migrations";
import {
  normalizeProgramState,
  type ProgramState,
  type ScheduledRunDay,
} from "@/features/program/programTypes";
import {
  rebuiltFromToday,
  rebuiltOnReturn,
  rollRunWeeks,
} from "@/features/program/weekRollover";

/** Every season's first day, a Monday. Nothing below reads the clock. */
const START = "2027-01-04";

const addDays = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));
export const mondayOf = (key: string) => localWeekKey(parseLocalDate(key));
/** The first day of a season's week `week`, counting from 1, or a later day
 *  of it (0 is Monday). */
export const seasonDay = (week: number, day = 0) =>
  addDays(START, (week - 1) * 7 + day);

const BASE: OnboardingDraft = {
  step: 7,
  primaryGoal: "running",
  trainingActivity: "running",
  daysPerWeek: 0,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceDistance: "half",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  heightCm: 178,
  weightKg: 75,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** Someone with a running season ahead. */
export interface ReturnRunner {
  answers: Partial<OnboardingDraft>;
  /** The running they come with; null for someone new to it. */
  before: {
    /** A race already run, which sets their paces. */
    race: { distanceM: number; timeS: number };
    weeklyMinutes: number;
    longestMinutes: number;
  } | null;
  /** The pace every run is run at, seconds a km. */
  easyPace: number;
}

export const raceIn = (
  weeks: number,
  distance: OnboardingDraft["raceDistance"],
  weeklyRunDays: number
): Partial<OnboardingDraft> => ({
  weeklyRunDays,
  raceDistance: distance,
  raceTargetDate: seasonDay(weeks, 6),
});

export const halfRunner = (weeks = 16, days = 4): ReturnRunner => ({
  answers: raceIn(weeks, "half", days),
  before: {
    race: { distanceM: 10_000, timeS: 2910 },
    weeklyMinutes: 200,
    longestMinutes: 72,
  },
  easyPace: 365,
});
export const tenKRunner = (weeks = 12, days = 4): ReturnRunner => ({
  ...halfRunner(weeks, days),
  answers: raceIn(weeks, "10k", days),
});
export const marathonRunner = (weeks = 18, days = 5): ReturnRunner => ({
  answers: raceIn(weeks, "marathon", days),
  before: {
    race: { distanceM: 21_097.5, timeS: 6170 },
    weeklyMinutes: 260,
    longestMinutes: 105,
  },
  easyPace: 350,
});
export const noDateRunner = (
  rollingGoal: OnboardingDraft["rollingGoal"] = "keep_fit",
  days = 4
): ReturnRunner => ({
  ...halfRunner(),
  answers: { runMode: "freeform", rollingGoal, weeklyRunDays: days },
});

/** Someone new to running (A3), three runs a week unless `answers` says so. */
export const newRunner = (
  answers: Partial<OnboardingDraft>,
  easyPace = 510
): ReturnRunner => ({
  answers: {
    weeklyRunDays: 3,
    ...answers,
    experience: "beginner",
    runFrequency: "new",
  },
  before: null,
  easyPace,
});

export interface SeasonAt {
  profile: UserProfile;
  state: ProgramState;
  runs: readonly DatedRun[];
  easyPace: number;
}

export const templateOf = (id: string) =>
  RUN_TEMPLATES.find((t) => t.id === id)!;
export const typeOf = (id: string) => templateOf(id).type;
export const longKmOf = (ids: readonly string[]) =>
  Math.max(
    0,
    ...ids
      .filter((id) => typeOf(id) === "long")
      .map((id) => templateOf(id).config.targetDistanceKm ?? 0)
  );

/** The day a person sets up, their plan made. */
export function startSeason(who: ReturnRunner): SeasonAt {
  const draft = { ...BASE, ...who.answers };
  const plan = buildOnboardingPlan(draft, "recomp", START, {
    runningBaseline: who.before
      ? {
          version: 1,
          experience: "regular",
          weeklyMinutes: who.before.weeklyMinutes,
          longestRunMinutes: who.before.longestMinutes,
          confirmedAt: START,
          source: "self_reported",
        }
      : undefined,
  });
  const began = { toMillis: () => parseLocalDate(START).getTime() };
  const profile = {
    uid: "return",
    onboardingComplete: true,
    createdAt: began,
    onboardingCompletedAt: began,
    ...plan.profileUpdates,
    experience: draft.experience,
    runFrequency: draft.runFrequency,
    daysPerWeek: 0,
    ...(who.before && {
      runFitness: {
        benchmark: who.before.race,
        vdot: vdotFromRace(who.before.race.distanceM, who.before.race.timeS),
        source: "manual",
        updatedAt: START,
      },
    }),
  } as unknown as UserProfile;
  return {
    profile,
    state: migrateProgramState(normalizeProgramState(plan.programState), START),
    runs: [],
    easyPace: who.easyPace,
  };
}

/** The runs the app reads: the latest it asks for, newest first. */
export const runsRead = (at: SeasonAt): DatedRun[] =>
  [...at.runs]
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, RECENT_RUN_SCAN_LIMIT);

/** The app opened on `day`: the rollover, then the week a return rebuilds,
 *  as `useProgram`'s effect runs them. */
export function openOn(at: SeasonAt, day: string): SeasonAt {
  const runs = runsRead(at);
  const layoff = layoffFromRuns(runs, day);
  const rolled = rollRunWeeks(at.state, at.profile, day, layoff, runs);
  let state = rolled.state;
  // More than once would be a rebuild that never settles.
  for (let i = 0; ; i++) {
    const rebuilt = rebuiltOnReturn(state, at.profile, day, layoff, runs);
    if (!rebuilt) break;
    if (i > 0) throw new Error(`the return on ${day} is rebuilt twice`);
    state = rebuilt;
  }
  return { ...at, state };
}

/** "Rebuild my plan" tapped on `day`. */
export function rebuildOn(at: SeasonAt, day: string): SeasonAt {
  const runs = runsRead(at);
  const state = rebuiltFromToday(
    at.state,
    at.profile,
    day,
    layoffFromRuns(runs, day),
    runs
  );
  return state ? { ...at, state } : at;
}

/** The runs planned in the week of `day`, from `day` on, in date order. */
export const plannedFrom = (at: SeasonAt, day: string): ScheduledRunDay[] =>
  (at.state.runDays ?? [])
    .filter(
      (run) =>
        run.date && run.date >= day && mondayOf(run.date) === mondayOf(day)
    )
    .sort((a, b) => a.date!.localeCompare(b.date!));
export const idsOf = (runs: readonly ScheduledRunDay[]) =>
  runs.map((run) => run.userOverride ?? run.templateId);

/** A run's minutes at the pace it is run at. */
export function minutesOf(templateId: string, easyPace: number): number {
  const template = templateOf(templateId);
  const km = template.config.targetDistanceKm;
  return template.type === "long" && km
    ? (km * easyPace) / 60
    : template.estimatedDuration;
}

/** The day's planned run, run as planned. */
function runOn(at: SeasonAt, day: string): SeasonAt {
  const planned = (at.state.runDays ?? []).find(
    (run) => run.date === day && !run.completed
  );
  if (!planned) return at;
  const templateId = planned.userOverride ?? planned.templateId;
  const template = templateOf(templateId);
  const km = template.config.targetDistanceKm;
  const minutes = minutesOf(templateId, at.easyPace);
  return {
    ...at,
    runs: [
      ...at.runs,
      {
        date: day,
        distance: (km ?? (minutes * 60) / at.easyPace) * 1000,
        duration: minutes * 60,
        templateId,
        activityType: template.type,
      } as DatedRun,
    ],
    state: {
      ...at.state,
      runDays: (at.state.runDays ?? []).map((run) =>
        run === planned
          ? { ...run, completed: true, status: "completed_exact" as const }
          : run
      ),
    },
  };
}

/** Days `from` up to but not `to`, the app opened and the plan followed. */
export function follow(at: SeasonAt, from: string, to: string): SeasonAt {
  for (let day = from; day < to; day = addDays(day, 1))
    at = runOn(openOn(at, day), day);
  return at;
}

/** How the app was used through a break: opened every day, on its Mondays,
 *  not at all, or every day and then "Rebuild my plan" on the day back. */
export type BreakUse = "opened" | "mondays" | "closed" | "rebuilt";

/** Days `from` up to but not `to` with nothing run. */
export function away(
  at: SeasonAt,
  from: string,
  to: string,
  how: BreakUse
): SeasonAt {
  if (how === "closed") return at;
  for (let day = from; day < to; day = addDays(day, 1))
    if (how !== "mondays" || day === mondayOf(day)) at = openOn(at, day);
  return at;
}

/** A season as it stood each morning, `weeks` of it, the plan followed:
 *  where a break may start. */
export function seasonMornings(
  who: ReturnRunner,
  weeks: number
): Map<string, SeasonAt> {
  const mornings = new Map<string, SeasonAt>();
  let at = startSeason(who);
  for (let day = START; day < seasonDay(weeks + 1); day = addDays(day, 1)) {
    mornings.set(day, at);
    at = follow(at, day, addDays(day, 1));
  }
  return mornings;
}

/** A break of `days` days starting on `from`, and the week of the return as
 *  the app has it that morning. */
export function comeBack(
  mornings: ReadonlyMap<string, SeasonAt>,
  from: string,
  days: number,
  how: BreakUse = "opened"
): { at: SeasonAt; back: string } {
  const back = addDays(from, days);
  const at = openOn(away(mornings.get(from)!, from, back, how), back);
  return { at: how === "rebuilt" ? rebuildOn(at, back) : at, back };
}
export { addDays };
