/**
 * One runner's season, week by week, as the app plans it: the season
 * simulator (`src/test/sim`) runs the app's own setup, rollover and
 * progression a day at a time, and this reads the plan each morning, so a
 * week here is the week that runner would have opened the app to.
 *
 * What is printed is the PLAN, not how a simulated person's run went on the
 * day: the minutes, distances and paces are the ones the app's cards and run
 * screen give (`plannedSessionMinutes`, `computePlanMetadata`'s segments,
 * the runner's pace table). The person is simulated only because the plan
 * answers to them: a weight goes up after the reps are hit, a long run
 * climbs after the one before it was run.
 *
 * It imports the simulator, which imports `vi`, so only a Vitest file can
 * use it (`printPlans.test.ts`, which also gives setup the race the person
 * typed: see its mock of `buildOnboardingPlan`).
 */
import type { UserProfile } from "@/lib/auth";
import { parseLocalDate } from "@/lib/dateHelpers";
import { getExerciseById } from "@/lib/exercises";
import { plannedIntervalPaceSPerKm } from "@/lib/intervalRest";
import { generatedDayPinnedName, liftWeekDayNames } from "@/lib/liftDayLabel";
import { templateOfRunDay } from "@/lib/plannedSessionName";
import { racePaceWorkFor, raceTargetFromProfile } from "@/lib/racePace";
import { runSessionName } from "@/lib/runLabels";
import {
  planningEasyPaceSPerKm,
  predictedRaceTimesFromFitness,
  prescriptivePaceTableFromFitness,
  resolveSessionPaces,
  vdotFromRace,
} from "@/lib/runPaces";
import { computePlanMetadata } from "@/lib/runPlanMetadata";
import type { SessionSegment } from "@/lib/runSegments";
import { plannedSessionMinutes } from "@/lib/sessionMinutes";
import type { RunTemplate } from "@/lib/workoutTemplates";
import { plannedRunMinutes } from "@/features/program/runTimeLimits";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import {
  simulateLiftSeason,
  type LiftPersona,
  type ObservedDay,
  type SessionDone,
} from "@/test/sim/liftSeason";
import type {
  Pace,
  SessionKind,
  SiteDay,
  SiteExercise,
  SiteSession,
  SiteStep,
  SiteWeek,
} from "@/website/data/types";
import { DAYS, dayAfter } from "./dates";
import { RUNNER, START, TEN_K_S } from "./runner";
import {
  band,
  clock,
  houseRunName,
  shortLiftName,
  shortRunName,
} from "./words";

export type RaceKey = "5k" | "10k" | "half" | "marathon";

const RACE_KM: Record<RaceKey, number> = {
  "5k": 5,
  "10k": 10,
  half: 21.0975,
  marathon: 42.195,
};

export interface SeasonAsked {
  /** The race, or null for the runner's lifting on its own. */
  race: RaceKey | null;
  weeks: number;
  /** The plan's length, where only its first `weeks` are wanted. */
  planWeeks?: number;
  runs: number;
  lifts: number;
  /** Weekdays that suit them, 0 = Sunday; the app's own layout without. */
  days?: readonly number[];
}

/** A season as the pages need it, with the plan behind it for the figures
 *  that ask another of the app's functions (`changes.ts`). */
export interface PrintedSeason {
  weeks: SiteWeek[];
  mornings: ReadonlyMap<string, ObservedDay>;
  sessions: readonly SessionDone[];
}

const one = (n: number) => Math.round(n * 10) / 10;
const two = (n: number) => Math.round(n * 100) / 100;

/** The example runner, asked of the simulator. */
function persona(asked: SeasonAsked): LiftPersona {
  return {
    name: `site-${asked.race ?? "lifting"}-${String(asked.lifts)}`,
    start: START,
    answers: {
      primaryGoal: "general",
      daysPerWeek: asked.lifts as 0 | 2 | 3 | 4,
      equipment: "full_gym",
      ...(asked.race
        ? {
            runFrequency: "regular" as const,
            runMode: "race_prep" as const,
            weeklyRunDays: asked.runs,
            raceDistance: asked.race,
            raceTargetDate: dayAfter(
              START,
              (asked.planWeeks ?? asked.weeks) * 7 - 1
            ),
          }
        : {}),
      gender: "female",
      heightCm: RUNNER.heightCm,
      weightKg: RUNNER.weightKg,
      experience: "intermediate",
      sessionMinutes: 60,
      ...(asked.days ? { trainingDays: [...asked.days] } : {}),
    },
    nutrition: "recomp",
    lifter: {
      trainingAge: "intermediate",
      start1RM: {
        squat: 78,
        "bench-press": 50,
        deadlift: 95,
        "overhead-press": 33,
      },
      seedRir: 2,
      concurrentRunning: asked.race !== null,
    },
    sessionShare: 1,
    calibrates: false,
    tracked: ["squat"],
    ...(asked.race
      ? {
          running: {
            runner: {
              vdot: vdotFromRace(10_000, TEN_K_S),
              weeklyMinutes: RUNNER.weeklyMinutes,
              longestRunKm: RUNNER.longestRunKm,
              runningWeeks: 60,
              lifts: asked.lifts > 0,
            },
            runShare: 1,
            benchmark: { distanceM: 10_000, timeS: TEN_K_S },
          },
        }
      : {}),
  };
}

const kindOf = (type: RunTemplate["type"]): SessionKind =>
  type === "tempo" || type === "intervals"
    ? "hard"
    : type === "long" || type === "race"
      ? type
      : "easy";

/** One stretch of a run in minutes, kilometres and pace, from the run
 *  screen's own segment. Faster work with no pace on it (a fartlek, hills, a
 *  time trial) is counted at the runner's interval pace, as the plan counts
 *  its minutes (`timeTrialMinutes`); its card still says "By feel". */
function stepOf(
  segment: SessionSegment,
  index: number,
  count: number,
  easyS: number,
  hardS: number
): SiteStep {
  const work = segment.type === "moderate" || segment.type === "hard";
  const paceS = Math.round(work ? (segment.paceTarget ?? hardS) : easyS);
  const seconds =
    segment.target.kind === "duration"
      ? segment.target.seconds
      : (segment.target.meters / 1000) * paceS;
  return {
    kind: work
      ? "work"
      : index === 0
        ? "warmup"
        : index === count - 1
          ? "cooldown"
          : "rest",
    minutes: one(seconds / 60),
    km: two(seconds / paceS),
    paceS,
    ...(segment.cue ? { cue: segment.cue } : {}),
  };
}

/** A planned run as its card and the run screen give it. */
export function runSession(
  runDay: ScheduledRunDay,
  date: string,
  state: ProgramState,
  profile: UserProfile
): SiteSession {
  const template = templateOfRunDay(runDay);
  if (!template) throw new Error(`${date}: no session ${runDay.templateId}`);
  const table = prescriptivePaceTableFromFitness(profile.runFitness ?? null);
  const easyS = planningEasyPaceSPerKm(profile.runFitness);
  const hardS = plannedIntervalPaceSPerKm(profile.runFitness);
  if (!table || !easyS || !hardS)
    throw new Error("the example runner has no pace");
  const racePace = racePaceWorkFor(template, profile, state.runPlan);
  const appName = runSessionName(template, racePace, "km");
  const name = houseRunName(appName);
  const kind = kindOf(template.type);
  const base = { kind, name, short: shortRunName(name, kind) };

  if (template.type === "race") {
    const race = profile.raceGoal?.distance as RaceKey;
    const seconds = predictedRaceTimesFromFitness(profile.runFitness)?.[race];
    if (!seconds) throw new Error(`no finish for ${race}`);
    const paceS = Math.round(seconds / RACE_KM[race]);
    return {
      ...base,
      line: clock(seconds),
      minutes: Math.round(seconds / 60),
      km: one(template.config.targetDistanceKm ?? RACE_KM[race]),
      pace: [paceS, paceS],
    };
  }

  const { prefill } = computePlanMetadata({
    displayUnit: "km",
    profileRunMode: profile.runMode,
    todayDayIndex: parseLocalDate(date).getDay(),
    todayDate: date,
    runPlan: state.runPlan,
    runDays: state.runDays,
    urlTemplateId: template.id,
    urlType: null,
    urlScheduledRunId: runDay.id ?? null,
    paceTable: table,
    raceTarget: raceTargetFromProfile(profile),
  });
  const segments = prefill.segments ?? [];
  const steps = segments.map((s, i) =>
    stepOf(s, i, segments.length, easyS, hardS)
  );
  const work = steps.filter((s) => s.kind === "work");

  if (kind === "hard" && work.length > 0) {
    const shown = resolveSessionPaces(template.type, table, {});
    const paceS = work[0].paceS;
    const pinned = segments.some((s) => s.pacePinned);
    const pace: Pace =
      pinned || !shown.band ? [paceS, paceS] : [shown.band[0], shown.band[1]];
    return {
      ...base,
      line: segments.some((s) => s.paceTarget) ? band(pace) : "By feel",
      minutes: plannedSessionMinutes(template, hardS),
      km: one(steps.reduce((sum, s) => sum + s.km, 0)),
      ...(segments.some((s) => s.paceTarget) ? { pace } : {}),
      steps,
    };
  }

  // An easy or a long run: by its distance, else by its minutes, at the
  // middle of the runner's easy band, the pace the plan sizes runs at.
  const km = template.type === "long" ? template.config.targetDistanceKm : null;
  const minutes = Math.round(plannedRunMinutes(template, easyS));
  const pace: Pace = [table.easy[0], table.easy[1]];
  return {
    ...base,
    line: km ? `${String(minutes)} min` : band(pace),
    minutes,
    km: one(km ?? (minutes * 60) / easyS),
    pace,
  };
}

/** A lift session as Train opened it that morning. */
function liftSession(
  done: SessionDone,
  before: readonly SessionDone[],
  state: ProgramState
): SiteSession {
  const names = liftWeekDayNames(state.workouts.map((d) => d.dayName));
  const planned = state.workouts[done.dayIndex]?.exercises ?? [];
  const name =
    names[done.dayIndex] ??
    generatedDayPinnedName(done.dayName) ??
    done.dayName;
  const exercises = done.lifts.map((lift): SiteExercise => {
    const last = [...before]
      .reverse()
      .flatMap((s) => s.lifts)
      .find((l) => l.slot === lift.slot);
    const exercise = getExerciseById(lift.exerciseId);
    const slot = planned.find((ex) => ex.instanceId === lift.slot);
    if (!exercise) throw new Error(`no exercise ${lift.exerciseId}`);
    return {
      id: lift.exerciseId,
      name: exercise.name,
      sets: lift.reps.length,
      reps: lift.targetReps,
      kg: lift.planned,
      ...(slot?.repUnit === "seconds" ? { seconds: true as const } : {}),
      ...(last ? { last: last.reps, lastKg: last.weight } : {}),
    };
  });
  return {
    kind: "lift",
    name,
    short: shortLiftName(name),
    line: `${String(done.minutes)} min`,
    minutes: done.minutes,
    sets: exercises.reduce((sum, ex) => sum + ex.sets, 0),
    exercises,
  };
}

const REST: SiteSession = {
  kind: "rest",
  name: "Rest day",
  short: "Rest",
  line: "Keeps your streak",
  minutes: 0,
};

/** The season the app plans for the example runner. */
export function printSeason(asked: SeasonAsked): PrintedSeason {
  const mornings = new Map<string, ObservedDay>();
  const season = simulateLiftSeason(persona(asked), {
    weeks: asked.weeks,
    seed: 3,
    observeDay: (day) => {
      if (day.moment === "morning") mornings.set(day.date, day);
    },
  });
  // The race-weeks rule reads the lift plan, and a season without lifts has
  // none to read.
  const failures = season.failures.filter(
    (f) => asked.lifts > 0 || f.rule !== "race-weeks"
  );
  if (failures.length > 0)
    throw new Error(
      `the season broke a rule of the app: ${failures
        .slice(0, 3)
        .map((f) => `${f.rule} ${f.at} ${f.detail}`)
        .join("; ")}`
    );
  const weeks = Array.from({ length: asked.weeks }, (_, w): SiteWeek => {
    const start = dayAfter(START, w * 7);
    const days = DAYS.map((key, i): SiteDay => {
      const date = dayAfter(start, i);
      const morning = mornings.get(date);
      if (!morning) throw new Error(`no morning for ${date}`);
      const { state, profile } = morning;
      const lifts = season.sessions
        .filter((s) => s.date === date)
        .map((s) =>
          liftSession(
            s,
            season.sessions.filter((b) => b.date < date),
            state
          )
        );
      const runs = (state.runDays ?? [])
        .filter((r) => r.date === date)
        .map((r) => runSession(r, date, state, profile));
      const sessions = [...lifts, ...runs];
      return { key, date, sessions: sessions.length > 0 ? sessions : [REST] };
    });
    const all = days.flatMap((d) => d.sessions);
    const lifts = all.filter((s) => s.kind === "lift");
    const runs = all.filter((s) => s.kind !== "lift" && s.kind !== "rest");
    return {
      week: w + 1,
      start,
      km: one(runs.reduce((sum, s) => sum + (s.km ?? 0), 0)),
      runMinutes: runs.reduce((sum, s) => sum + s.minutes, 0),
      liftMinutes: lifts.reduce((sum, s) => sum + s.minutes, 0),
      runs: runs.length,
      lifts: lifts.length,
      days,
    };
  });
  return { weeks, mornings, sessions: season.sessions };
}
