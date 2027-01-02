/**
 * Home's hero (DS4): the words around today's session that its card does
 * not draw itself. Which session leads, the kicker beside the date, the
 * one line under the picture that carries a number and what it is
 * compared with, the muscles as a phrase, and the week's count with the
 * next session. `todaySession` decides which day it is; this decides how
 * the hero says it, so the rules are tested without rendering Home.
 *
 * The register is CODING_STANDARDS' measured words rules: the kicker gives
 * time and position with a number ("Week 9 of 12"), the line below the
 * picture gives one figure and its comparison ("2.5 kg more than last
 * time"), and the reasons stay behind "Why this session" on Train.
 */
import { FIRST_HARD_BACK_LINE } from "@/lib/returnRunWhy";
import type {
  ProgramExercise,
  ProgramState,
} from "@/features/program/programTypes";
import type { TodaySession, NextSession } from "@/lib/todaySession";
import type { WeekSummaryCounts } from "@/lib/weekSummary";
import { weekDone, type WeekRun } from "@/lib/trainingWeek";
import type { RunTemplate } from "@/lib/workoutTemplates";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import {
  formatTargetLoad,
  kitLoadIn,
  targetLoadIn,
} from "@/features/program/loadSteps";
import { blockWeekOf } from "@/features/program/trainingBlock";
import { easingWeekPosition } from "@/lib/easyWeeksAfterRace";
import { racePlanWeek, racePlanWeekLabel } from "@/lib/racePlanWeek";
import { sessionLeadIndex } from "@/lib/formArtCutouts";
import type { LighterThan } from "@/features/program/fullLoad";
import { lastTimeOf, type LastSet } from "@/features/program/lastSets";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { distanceValue, paceLabel } from "@/lib/runLabels";
import type { HeroEasyPace } from "@/lib/runPaces";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { formatWeekday } from "@/utils/formatters";

/** The hero's one line under its picture: a figure, and what it is
 *  compared with. */
export interface HeroLine {
  /** What it is, with its number: "Barbell row 35 kg × 8". */
  title: string;
  /** Its comparison or the step to take: "2.5 kg more than last time". */
  detail: string;
  /** The mark beside it: which way the number moved since last time, or
   *  the session's sport where nothing is compared. */
  mark: "up" | "down" | "same" | "lift" | "run";
}

/** Which session the hero draws, on a day with one or two. */
export type HeroLead = "lift" | "run" | "rest" | "first-meal" | null;

/**
 * The session the hero draws. On a day with both, the run leads when
 * running is the person's aim (`runFirst`), as the cards were ordered,
 * until one of them is done: then the one still to do leads, since the
 * first thing on Home is something to do today. A run that waits on Pro
 * never leads a lift, for the same reason. A lifting day with no
 * workout linked leads with its recovery banner, which is not a hero, and
 * so does nothing here. StackedCTACards sizes its cards by this.
 */
export function heroLead(session: TodaySession): HeroLead {
  const { lift, run } = session;
  if (run && lift?.workout) {
    if (run.locked) return "lift";
    const runOpen = !run.completed;
    const liftOpen = lift.status === "planned";
    if (runOpen !== liftOpen) return runOpen ? "run" : "lift";
    return session.runFirst ? "run" : "lift";
  }
  if (session.runFirst && session.run) return "run";
  if (session.lift?.workout) return "lift";
  if (session.run) return "run";
  if (session.rest?.kind === "first-meal") return "first-meal";
  if (session.rest?.kind === "first-workout") return "lift";
  if (session.rest?.kind === "free-run") return "run";
  if (session.rest) return "rest";
  return null;
}

/**
 * Where the plan stands today, for the kicker beside the date: a training
 * block's week ("Week 9 of 12"), else a race plan's or its recovery's
 * (`racePlanWeek`; the next race's plan counts the weeks it keeps easy
 * after a marathon as the recovery they are), the count Train's lifting
 * week takes during a race plan too (`liftPlanWeek`, read here from its two
 * sources so Home does not carry Train's week labels). Null for a plan with no length to count
 * against: "Week 7" on its own says nothing about where the plan ends.
 */
export function planPosition(
  state: ProgramState | null | undefined,
  /** Local "yyyy-MM-dd". */
  todayKey: string
): string | null {
  const block = state?.trainingBlock;
  const week = block ? blockWeekOf(block, todayKey) : null;
  if (block && week !== null) return `Week ${week} of ${block.durationWeeks}`;
  const runPlan = state?.runPlan;
  const race = racePlanWeek({
    raceGoal: runPlan?.raceGoal ?? null,
    runPlan,
    todayKey,
  });
  if (!race || race.week == null || race.of == null) return null;
  if (race.kind === "plan") {
    const easing = easingWeekPosition(runPlan, todayKey);
    if (easing) return easing;
  }
  return racePlanWeekLabel(race, "long");
}

/** The number `planPosition` shows: which week of the plan the day is in,
 *  or null for a day it says nothing about. */
export function planWeek(
  state: ProgramState | null | undefined,
  /** Local "yyyy-MM-dd". */
  dayKey: string
): number | null {
  const block = state?.trainingBlock;
  const week = block ? blockWeekOf(block, dayKey) : null;
  if (week !== null) return week;
  const runPlan = state?.runPlan;
  const race = racePlanWeek({
    raceGoal: runPlan?.raceGoal ?? null,
    runPlan,
    todayKey: dayKey,
  });
  return race?.of == null ? null : (race.week ?? null);
}

/**
 * The kicker beside the date. A new person's first session is named as
 * the first (the eyebrows the cards carried before DS4: a lift offered on
 * a rest day is "Your first workout", a new runner's run "Your first
 * run"), a free runner's rest day says the run is theirs to place, and
 * any other day gives the plan's position, when the plan has a length.
 *
 * A lifting day's workout is never called the first: Home resolves a lift
 * by weekday and Train by rotation (ADR-0002), so a later calendar session
 * must not claim to be it (`liftCardRegister.test.tsx`).
 */
export function heroKicker(
  session: TodaySession,
  position: string | null
): string | null {
  const lead = heroLead(session);
  if (session.rest?.kind === "first-workout") return "Your first workout";
  // Once today's run is done there is none left to place.
  if (session.rest?.kind === "free-run" && !session.rest.done)
    return "Run when it suits you";
  if (lead === "run" && session.run?.isFirst) return "Your first run";
  return position;
}

/** A programme exercise, as much of one as the hero line reads. */
export type HeroExercise = Partial<
  Pick<
    ProgramExercise,
    | "exerciseId"
    | "instanceId"
    | "sets"
    | "reps"
    | "repUnit"
    | "weight"
    | "preDeloadWeight"
  >
> & { name: string };

/** Last time's counted sets for a lift of the plan, as Train's "Last:"
 *  line lists them: `lastSetsBySlot` over the saved workouts. */
export type LastSetsOf = (lift: {
  exerciseId: string;
  instanceId?: string;
}) => readonly LastSet[] | undefined;

/**
 * The exercise the hero pictures and talks about: the day's main lift, as
 * the drawing is chosen (`sessionLeadIndex`), so the picture and the line
 * are about one lift; the first exercise when none has art.
 */
export function heroLeadExercise<T extends HeroExercise>(
  exercises: readonly T[]
): T | null {
  return exercises[sessionLeadIndex(exercises)] ?? exercises[0] ?? null;
}

/** A session's length as Home's hero and Train's card say it: "about 26
 *  min". One string, so the two places that name the same session use
 *  the same words. */
export function aboutMinutes(minutes: number): string {
  if (minutes >= 120) {
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem > 0 ? `about ${hours} h ${rem} min` : `about ${hours} h`;
  }
  return `about ${minutes} min`;
}

/** What the plan's own weight is on a lift with no last time: an estimate
 *  (Lift4 (5)), and the person's to change. */
export const FIRST_WEIGHT_NOTE =
  "A starting weight. Change it if it feels off.";

/** Why a leg lift is under its usual weight beside Sunday's long run
 *  (`withLegsBesideCarried`), as the workout's own line begins. */
export const LIGHT_FOR_LONG_RUN = "Lighter for today’s long run";

/** The step a lift with no last time and no weight from the plan takes:
 *  the weight is the person's to pick, with reps in reserve (the plan
 *  starts at RIR 3). */
export const FIRST_LIFT_STEP =
  "Pick a weight you could lift 3 more times than the reps ask.";

/** The same step where no lift in the session has a weight to pick (a
 *  no-equipment day, or a bodyweight lift ahead of lifts the plan has
 *  loaded): the reps in reserve. */
export const FIRST_BODYWEIGHT_STEP =
  "Stop each set when you could do 3 more reps.";

/** Whether a session has no weight to load: every lift is the body's own,
 *  with no load added. */
export function nothingToLoad(exercises: readonly HeroExercise[]): boolean {
  return (
    exercises.length > 0 &&
    exercises.every(
      (ex) => isBodyweightExerciseId(ex.exerciseId) && !(ex.weight ?? 0)
    )
  );
}

/** Whether a session has no weight to pick: every lift is the body's own,
 *  or carries a weight the plan has set. */
export function nothingToPick(exercises: readonly HeroExercise[]): boolean {
  return (
    exercises.length > 0 &&
    exercises.every(
      (ex) => isBodyweightExerciseId(ex.exerciseId) || (ex.weight ?? 0) > 0
    )
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** "3 more reps than last time", "5 s shorter than last time". */
function repsAgainst(
  planned: number,
  last: number,
  timed: boolean
): Pick<HeroLine, "detail" | "mark"> {
  const diff = Math.round(planned - last);
  if (diff === 0) return { detail: "Same as last time", mark: "same" };
  const n = Math.abs(diff);
  if (timed)
    return {
      detail: `${n} s ${diff > 0 ? "longer" : "shorter"} than last time`,
      mark: diff > 0 ? "up" : "down",
    };
  return {
    detail: `${plural(n, "rep", "reps")} ${diff > 0 ? "more" : "fewer"} than last time`,
    mark: diff > 0 ? "up" : "down",
  };
}

/**
 * The lift hero's line: the lead lift as the plan asks for it today, and
 * what that is against the last time it was done ("Barbell row 35 kg × 8",
 * "2.5 kg more than last time"). With no last time it is the plan's own
 * starting weight, said to be one ("Barbell Squat 90 kg × 6", "A starting
 * weight. Change it if it feels off."). A lift the plan has not weighted
 * gets the day's size and the step a first session takes ("4 exercises ·
 * 12 sets", "Pick a weight you could lift 3 more times than the reps
 * ask."), which the row beneath must never contradict with a weight. Null
 * with no exercises.
 *
 * Last time is the saved session Train's row lists under the lift
 * (`lastSetsOf`, read in one figure by `lastTimeOf`), so Home's hero,
 * Train's session card and the row beneath it never name two different
 * last times. Not the plan's own record of the slot (`lastPerformance`),
 * which only a session the plan read moves.
 */
export function liftHeroLine(
  exercises: readonly HeroExercise[],
  unit: LiftUnit,
  lastSetsOf: LastSetsOf,
  /** The plan's own setting, as Train's rows take it (`targetLoadIn`). */
  smallPlates = false,
  /** The day's leg lifts are light beside Sunday's long run. */
  lightForLongRun = false
): HeroLine | null {
  const lead = heroLeadExercise(exercises);
  if (!lead) return null;
  const { line } = liftLine(lead, exercises, unit, lastSetsOf, smallPlates);
  return lightForLongRun && (lead.preDeloadWeight ?? 0) > (lead.weight ?? 0)
    ? { ...line, detail: LIGHT_FOR_LONG_RUN, mark: "down" }
    : line;
}

/**
 * What Train's lift card says under the day's name, right above the list of
 * its exercises. The list's first row has the weight and last time, so the
 * card says only what that row does not: a first session's step, and why
 * the weight goes back up after a session the plan had lighter. Null on any
 * other day. It is about the lift of that first row: the hero's, unless the
 * person has moved another to the top.
 */
export function liftCardNote(
  exercises: readonly HeroExercise[],
  unit: LiftUnit,
  lastSetsOf: LastSetsOf,
  smallPlates = false
): string | null {
  if (exercises.length === 0) return null;
  const { line, note } = liftLine(
    exercises[0],
    exercises,
    unit,
    lastSetsOf,
    smallPlates
  );
  return note ? line.detail : null;
}

/**
 * How much heavier the plan's weight is than last time's, in the lifter's
 * unit and from the weights as they read. A kg plan read in lb is put on the
 * lb plates (`targetLoadIn`), so a last time from before the switch
 * ("165.3 lb") goes on them too, or the two differ by the rounding alone.
 * One lifted in lb is already a weight of its own, off the plates or not.
 */
function loadStep(
  weight: number,
  last: number,
  exerciseId: string | undefined,
  unit: LiftUnit,
  smallPlates: boolean
): number {
  if (weight === last) return 0;
  const asLifted = kitLoadIn(last, unit, exerciseId);
  const from = Number.isInteger(asLifted * 2)
    ? asLifted
    : targetLoadIn(last, unit, exerciseId, smallPlates);
  const to = targetLoadIn(weight, unit, exerciseId, smallPlates);
  return Math.round((to - from) * 100) / 100;
}

/** One lift's line, and whether its detail is a step or a reason (`note`)
 *  and not a comparison with last time. */
function liftLine(
  lead: HeroExercise,
  exercises: readonly HeroExercise[],
  unit: LiftUnit,
  lastSetsOf: LastSetsOf,
  smallPlates: boolean
): { line: HeroLine; note: boolean } {
  const last = lead.exerciseId
    ? lastTimeOf(
        lastSetsOf({
          exerciseId: lead.exerciseId,
          ...(lead.instanceId ? { instanceId: lead.instanceId } : {}),
        })
      )
    : null;
  const timed = lead.repUnit === "seconds";
  const reps = finite(lead.reps) && lead.reps > 0 ? lead.reps : null;
  const weight = finite(lead.weight) && lead.weight > 0 ? lead.weight : 0;
  const dose = timed ? `${reps} s` : `× ${reps}`;
  const title =
    weight > 0
      ? `${lead.name} ${formatTargetLoad(weight, unit, lead.exerciseId, smallPlates)} ${dose}`
      : `${lead.name} ${dose}`;
  if (!last || !finite(last.reps) || !(last.reps > 0) || reps === null) {
    if (weight > 0 && reps !== null)
      return {
        line: { title, detail: FIRST_WEIGHT_NOTE, mark: "lift" },
        note: true,
      };
    const sets = exercises.reduce(
      (n, ex) => n + (finite(ex.sets) && ex.sets > 0 ? ex.sets : 0),
      0
    );
    return {
      line: {
        title: [
          plural(exercises.length, "exercise", "exercises"),
          ...(sets > 0 ? [plural(sets, "set", "sets")] : []),
        ].join(" · "),
        detail: nothingToPick(exercises)
          ? FIRST_BODYWEIGHT_STEP
          : FIRST_LIFT_STEP,
        mark: "lift",
      },
      note: true,
    };
  }
  const lastWeight =
    finite(last.weightKg) && last.weightKg > 0 ? last.weightKg : 0;
  const diff = loadStep(weight, lastWeight, lead.exerciseId, unit, smallPlates);
  if (weight > 0 && lastWeight > 0 && diff !== 0) {
    // After a session the plan had lighter, a race's half weight say, the
    // difference is the plan's doing and no gain: "42.5 kg more than last
    // time" led eight days after a marathon. On the way back up each step
    // is the person's own, and says so as any other does.
    const own = last.lighterThan;
    if (own && !own.climbing && diff > 0)
      return {
        line: {
          title,
          ...backTowards(
            weight,
            reps,
            own,
            formatTargetLoad(own.weightKg, unit, lead.exerciseId, smallPlates)
          ),
        },
        note: true,
      };
    // The plan has the lift down on purpose while it keeps the weight to go
    // back to: a lighter week, or the legs before and after a race. "52.5 kg
    // less than last time" three days before a race read as a fault.
    const planned = diff < 0 && (lead.preDeloadWeight ?? 0) > weight;
    return {
      line: {
        title,
        detail: `${Math.abs(diff)} ${liftUnitLabel(unit)} ${diff > 0 ? "more" : "less"} than last time${planned ? ", as planned" : ""}`,
        mark: diff > 0 ? "up" : "down",
      },
      note: false,
    };
  }
  return {
    line: { title, ...repsAgainst(reps, last.reps, timed) },
    note: false,
  };
}

/** Today's heavier weight after a session the plan had lighter, against the
 *  lift's own. At other reps the two weights say nothing of each other, so
 *  it says only what last time was. */
function backTowards(
  weight: number,
  reps: number,
  own: LighterThan,
  /** The lift's own weight as it reads. */
  ownLoad: string
): Pick<HeroLine, "detail" | "mark"> {
  if (weight >= own.weightKg)
    return { detail: "Back at your usual weight", mark: "same" };
  return reps === own.reps
    ? {
        detail: `Climbing back to ${ownLoad}`,
        mark: "up",
      }
    : { detail: "Last time was a lighter session", mark: "same" };
}

/** A span of seconds as the run line says it: "90 s", "2 min", "2½ min". */
function span(sec: number): string {
  if (sec < 120 && sec % 60 !== 0) return `${sec} s`;
  const minutes = Math.floor(sec / 60);
  return sec % 60 === 30 ? `${minutes}½ min` : `${Math.round(sec / 60)} min`;
}

/** A run's shape and how much of it there is, as much of a template as the
 *  run line reads. */
export type HeroRunTemplate = Pick<RunTemplate, "type" | "config">;

/**
 * The run hero's line, in the run's own numbers: its repeats and the rest
 * between them, a tempo's minutes at effort, a run-walk's runs, or the
 * easy pace the person's benchmark gives an easy or long run ("About 6:10
 * /km"). Null for a run with none of those: its name and dose say it all.
 */
export function runHeroLine(
  template: HeroRunTemplate | null | undefined,
  easyPaceSPerKm: HeroEasyPace | undefined,
  unit: DistanceUnit,
  /** F3: the first hard session back from three weeks off, run by feel. */
  firstHard = false
): HeroLine | null {
  if (!template) return null;
  const line = ownNumbers(template, easyPaceSPerKm, unit);
  return firstHard && line ? { ...line, detail: FIRST_HARD_BACK_LINE } : line;
}

function ownNumbers(
  template: HeroRunTemplate,
  easyPaceSPerKm: HeroEasyPace | undefined,
  unit: DistanceUnit
): HeroLine | null {
  const { intervals, tempo, runWalk } = template.config;
  if (intervals && intervals.reps > 0) {
    const rep = intervals.workDistance
      ? intervals.workDistance >= 1000
        ? `${intervals.workDistance / 1000}K`
        : `${intervals.workDistance} m`
      : intervals.workDuration
        ? span(intervals.workDuration)
        : null;
    if (rep)
      return {
        title: `${intervals.reps} × ${rep}`,
        detail: `${span(intervals.restDuration)} easy between`,
        mark: "run",
      };
  }
  if (tempo && tempo.workSecs.length > 0) {
    const work = tempo.workSecs.reduce((a, b) => a + b, 0);
    return {
      title: `${span(work)} comfortably hard`,
      detail: "An easy warm-up and cool-down",
      mark: "run",
    };
  }
  if (runWalk && runWalk.runSecs.length > 0) {
    const alike = runWalk.runSecs.every((s) => s === runWalk.runSecs[0]);
    const runs = runWalk.runSecs.length;
    return {
      title: alike
        ? `${runs} × ${span(runWalk.runSecs[0])} running`
        : `${plural(runs, "run", "runs")}, ${span(runWalk.runSecs.reduce((a, b) => a + b, 0))} in all`,
      detail:
        runWalk.walkSecs.length > 0
          ? "Brisk walks between"
          : "A walk to start and finish",
      mark: "run",
    };
  }
  const isEasy = template.type === "easy" || template.type === "long";
  if (isEasy && easyPaceSPerKm === "by_feel")
    return {
      title: "By feel",
      detail: "You should be able to talk the whole way",
      mark: "run",
    };
  if (isEasy && finite(easyPaceSPerKm) && easyPaceSPerKm > 0) {
    return {
      title: `About ${paceLabel(easyPaceSPerKm, unit)}`,
      detail: "Your confirmed easy pace",
      mark: "run",
    };
  }
  return null;
}

/** A dose inside a run's name: "6×1K", "4×4 min", "8×200m", "10×60s". */
const DOSE_IN_NAME = /\s*\b\d+×[\d.]+\s?(?:K|km|min|mi|m|s)?\b\s*/;

/**
 * An interval run's name on the hero, less the repeats its line states:
 * "6×1K Intervals" over "6 × 1K" said it twice and took two lines, so it is
 * "Intervals", and "4×1K at 10K pace" is "10K pace". Any other run keeps
 * its name: its line does not count the repeats.
 */
export function runHeroTitle(
  template: HeroRunTemplate | null | undefined,
  name: string
): string {
  if (!runHeroRepeats(template)) return name;
  const rest = name.replace(DOSE_IN_NAME, " ").trim().replace(/^at /, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : name;
}

/** An interval run's repeats, for the bars beside its name
 *  (`RunShapeBars`); null for a run that is one effort. */
export function runHeroRepeats(
  template: HeroRunTemplate | null | undefined
): number | null {
  const reps = template?.config.intervals?.reps ?? 0;
  return reps > 0 ? reps : null;
}

/**
 * The hero is a free run: the free runner's rest-day offer, or a run day
 * with no planned run written (the run its card names "Free run"). Its
 * line is the week's distance (`freeRunHeroLine`), since there is no plan
 * to describe. A run drawn under a lift that leads is not the hero.
 */
export function heroIsFreeRun(session: TodaySession): boolean {
  if (session.rest?.kind === "free-run") return true;
  return heroLead(session) === "run" && !!session.run && !session.run.name;
}

/** A saved run, as much of one as the free run line reads. */
/**
 * A free run's line: this week's distance, and last week's beside it
 * ("12.4 km this week", "18.2 km last week"), the one number and what it
 * is compared with. With nothing last week it counts the week's runs
 * instead ("2 runs so far"), so a new account is not compared with a week
 * it did not have. With no run in either week it is a first step, the
 * week drawn at zero ("0 km this week", "Finish your first run and it
 * counts here"). Null while the runs are read, and where today's run is
 * done and neither week has a distance: one on a treadmill with none typed
 * in was told to finish a run beside its own "Completed".
 *
 * Both weeks are counted as every week is (`weekDone`, trainingWeek.ts):
 * the runs that count, on the day each began. A free runner's plan holds
 * no run days, so there is no run marked done by hand to add.
 */
export function freeRunHeroLine(input: {
  /** Saved runs from last week's Monday on; null while read. */
  runs: readonly WeekRun[] | null;
  /** Local "yyyy-MM-dd". */
  todayKey: string;
  unit: DistanceUnit;
  /** A new person who has not run yet. */
  first: boolean;
  /** Today's run is done, and the card says so. */
  doneToday?: boolean;
}): HeroLine | null {
  const { runs, todayKey, unit } = input;
  if (!runs) return null;
  const monday = localWeekKey(parseLocalDate(todayKey));
  const lastMonday = localDateString(addLocalDays(parseLocalDate(monday), -7));
  const thisWeek = weekDone({ weekKey: monday, workouts: [], runs });
  const lastWeek = weekDone({ weekKey: lastMonday, workouts: [], runs });
  const label = distanceUnitLabel(unit);
  const amount = (metres: number) =>
    metres > 0 ? `${distanceValue(metres, unit, 1)} ${label}` : `0 ${label}`;
  const title = `${amount(thisWeek.metres)} this week`;
  if (lastWeek.metres > 0)
    return {
      title,
      detail: `${amount(lastWeek.metres)} last week`,
      mark: "run",
    };
  if (thisWeek.metres > 0)
    return {
      title,
      detail: `${plural(thisWeek.runs, "run", "runs")} so far`,
      mark: "run",
    };
  if (input.doneToday) return null;
  return {
    title,
    detail: input.first
      ? "Finish your first run and it counts here"
      : "Finish a run and it counts here",
    mark: "run",
  };
}

/**
 * A day's muscle groups as words, not a list: "Back · Biceps" is "Back and
 * biceps", three are "Chest, back and shoulders", and a day with more ends
 * "and more". Empty for none.
 */
export function focusPhrase(groups: string): string {
  const more = /\s*\+\s*more$/.test(groups);
  const parts = groups
    .replace(/\s*\+\s*more$/, "")
    .split(" · ")
    .map((g) => g.trim())
    .filter(Boolean)
    .map((g, i) => (i === 0 ? g : g.toLowerCase()));
  if (more) parts.push("more");
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** Sessions done beyond the week's plan, by sport. */
export interface WeekExtras {
  lifts: number;
  runs: number;
}

/** The week's sessions: how many planned sessions are done out of how many
 *  the plan holds (null when it plans none, as a free runner's week), plus
 *  the sessions done beyond the plan, by sport (a run beside a 3-day lifting
 *  plan stays "1 of 3 · +1 run" instead of inflating the plan total to "2 of
 *  4"). A free runner's runs are not among them: `WeekSummary`, under this
 *  line, always lists those (Home4). */
export function weekSessions(
  counts: Pick<WeekSummaryCounts, "lifts" | "runs">,
  runner = false
): {
  done: number;
  of: number | null;
  extra: WeekExtras;
} {
  const { lifts, runs } = counts;
  if (lifts.planned === null && runs.planned === null)
    return {
      done: lifts.done + runs.done,
      of: null,
      extra: { lifts: 0, runs: 0 },
    };
  const of = (lifts.planned ?? 0) + (runs.planned ?? 0);
  const plannedDone =
    (lifts.planned !== null ? Math.min(lifts.done, lifts.planned) : 0) +
    (runs.planned !== null ? Math.min(runs.done, runs.planned) : 0);
  const beyond = (part: { done: number; planned: number | null }) =>
    Math.max(0, part.done - (part.planned ?? 0));
  return {
    done: plannedDone,
    of,
    extra: {
      lifts: beyond(lifts),
      runs: runner && runs.planned === null ? 0 : beyond(runs),
    },
  };
}

/** "Long run tomorrow", "Lower A on Monday". */
function nextSessionWords(next: NextSession): string {
  return next.daysAhead === 1
    ? `${next.label} tomorrow`
    : `${next.label} on ${formatWeekday(parseLocalDate(next.dateKey))}`;
}

/**
 * The next session, beside the week's count: "Long run tomorrow", "Lower A
 * on Monday". Null on a rest day whose hero already names it, with no
 * session in the days ahead, and while the hero offers a new lifter's
 * first workout and the plan's next day is that same workout: "Full Body
 * A tomorrow" under a card that says Start Full Body A reads as two
 * sessions, and lifts follow the rotation, so doing it today moves
 * tomorrow on.
 */
export function nextSessionLine(
  next: NextSession | null | undefined,
  session: Pick<TodaySession, "rest">
): string | null {
  if (!next) return null;
  if (session.rest?.kind === "rest" && session.rest.tomorrow) return null;
  if (
    session.rest?.kind === "first-workout" &&
    next.label === (session.rest.name ?? session.rest.workout.dayName)
  )
    return null;
  return nextSessionWords(next);
}
