/**
 * What a planned run is and what may be said of it: its name, how it should
 * feel, its size, its pace, its heart rate and why it is in the week, worked
 * out once from the run day, the plan, the person and their unit.
 *
 * Train's card, the day's sheet, Home's day card and the run screen draw
 * these. Each used to gather the same dozen facts for itself, and they came
 * apart: Train said a first hard run back is by feel, the day's sheet and
 * Home's day card did not, and the run screen still set the pace of some
 * repeats. A new fact about a run goes here, and every screen has it.
 *
 * Nothing here decides a run. The plan has done that; this reads it.
 */
import { runModeWithPlan } from "@/features/program/programMaintenance";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import { goesByFeel } from "@/features/program/returnWeek";
import type { RollingSessionContext } from "@/features/program/rollingWeeksAhead";
import type { UserProfile } from "@/lib/auth";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { sessionFuelingLine } from "@/lib/fueling";
import { targetHeartRateItems } from "@/lib/hrZones";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import { profileMaxHr } from "@/lib/maxHeartRate";
import { nameWithOffer } from "@/lib/offeredTrial";
import { templateOfRunDay } from "@/lib/plannedSessionName";
import { racePaceWorkFor, type RacePaceWork } from "@/lib/racePace";
import {
  FIRST_HARD_BACK_LINE,
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import { plannedMinutesAt, runDoseLine } from "@/lib/runDose";
import { sessionPaceDisplay } from "@/lib/runLabels";
import {
  easyRunAdvice,
  prescriptivePaceTableFromFitness,
  raceDistanceKeyFromKm,
  resolveSessionPaces,
  type EasyRunAdvice,
} from "@/lib/runPaces";
import {
  runSessionAbout,
  runSessionName,
  type RunSessionAbout,
} from "@/lib/runSessionAbout";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import {
  isRunWalkTemplateId,
  isTimeTrialTemplateId,
  type RunTemplate,
} from "@/lib/workoutTemplates";

export interface PlannedRunInput {
  /** The plan's run. None for a run started from a link with no plan day. */
  runDay: ScheduledRunDay | null | undefined;
  /** The session it is being started as, on the run screen, where a link can
   *  name another than the day's. Left out, it is the day's own. */
  template?: RunTemplate | null;
  /** Whether it has been run, by the claims and not the plan's own status:
   *  a run that is done offers no trial in its place. */
  done?: boolean;
  profile: UserProfile | null | undefined;
  programState: ProgramState | null | undefined;
  unit: DistanceUnit;
  /** The weeks of a plan with no race date (`useRollingSessionContexts`). */
  rollingContexts:
    ReadonlyMap<string, RollingSessionContext> | null | undefined;
}

export interface PlannedRunFacts {
  template: RunTemplate;
  /** Its name, with the time trial it can be: "Easy 40 or 5K time trial". */
  name: string;
  /** Its one line under the name. */
  feel: string;
  /** "Why this run": what it is, how it feels, what to do if it doesn't. */
  about: RunSessionAbout;
  /** Why it is in the week, or null for a run with no plan's reason. */
  why: string | null;
  /** Its distance and its minutes, each its own fact, so a line can break
   *  between them. */
  dose: string[];
  /** Null with no pace to give: no benchmark, or a run that is by feel. */
  pace: string | null;
  /** Its zone, that zone's name and its range; empty with no max heart rate
   *  known, or a run that is by feel. */
  heartRate: string[];
  /** The same as one item, for a card whose line gives the effort. */
  heartRateShort: string[];
  /** What to eat on a long one. */
  fueling: string | null;
  /** The first hard run back from a long break, with no pace to hit. */
  byFeel: boolean;
  /** Its work at the goal race pace. */
  racePace: RacePaceWork | null;
  /** A long run by time until a saved run gives a pace (C1). */
  timedForNow: boolean;
  /** What easy running asks of this person (F2). */
  easyAdvice: EasyRunAdvice;
}

/** Everything a screen may say of a planned run, or null for a day with no
 *  run the app knows. */
export function plannedRunFacts(
  input: PlannedRunInput
): PlannedRunFacts | null {
  const { runDay, done, profile, programState, unit } = input;
  const own = templateOfRunDay(runDay ?? null);
  const template = input.template ?? own;
  if (!template) return null;

  const runPlan = programState?.runPlan;
  const racePace = racePaceWorkFor(template, profile, runPlan);
  const byFeel =
    template.id === own?.id && goesByFeel(programState, runDay, racePace);
  const timedForNow = isTimedLongRun(runDay);
  const paces = prescriptivePaceTableFromFitness(profile?.runFitness);
  const easyAdvice = easyRunAdvice(paces);
  const intervalPace = plannedIntervalPaceSPerKm(profile?.runFitness);
  const longRunPace = longRunPaceSPerKm(profile, runPlan);
  const about = runSessionAbout(withPlannedRest(template, intervalPace), {
    racePace,
    timedForNow,
    easyAdvice,
  });
  const name = runSessionName(template, racePace, unit);
  const heartRate = (short: boolean) =>
    byFeel
      ? []
      : targetHeartRateItems(template.type, profileMaxHr(profile).maxHr, {
          raceDistanceKm: template.config.targetDistanceKm,
          short,
        });

  return {
    template,
    name: done ? name : nameWithOffer(name, runDay),
    feel: byFeel ? FIRST_HARD_BACK_LINE : about.feel,
    about,
    why: whyOf(input, template, racePace, byFeel),
    dose: runDoseLine(template, longRunPace, intervalPace, unit)
      .split(" · ")
      .filter(Boolean),
    pace: byFeel ? null : paceOf(template, racePace, paces, unit),
    heartRate: heartRate(false),
    heartRateShort: heartRate(true),
    fueling: sessionFuelingLine(plannedMinutesAt(template, longRunPace)),
    byFeel,
    racePace,
    timedForNow,
    easyAdvice,
  };
}

/** The pace the run is held at, as every card shows it: a range where the
 *  person's paces give one. None for a run-walk, which is by feel (Run20
 *  (5)), or for a time trial, whose run is how its pace is found (Run24
 *  (4)). */
function paceOf(
  template: RunTemplate,
  racePace: RacePaceWork | null,
  paces: ReturnType<typeof prescriptivePaceTableFromFitness>,
  unit: DistanceUnit
): string | null {
  if (isRunWalkTemplateId(template.id) || isTimeTrialTemplateId(template.id))
    return null;
  // A2: a tempo at the goal pace shows that pace, the one the run will set,
  // with or without a benchmark.
  if (racePace?.kind === "tempo")
    return sessionPaceDisplay(
      { targetPace: Math.round(racePace.goalPaceS) },
      unit
    );
  if (!paces) return null;
  return sessionPaceDisplay(
    resolveSessionPaces(template.type, paces, {
      raceDistanceKey: raceDistanceKeyFromKm(template.config.targetDistanceKm),
    }),
    unit
  );
}

/** One honest sentence on why the run is in the week (WAVE1-EXPLAIN), from
 *  the plan as well as the profile: a plan with no race date keeps the
 *  profile on free running (Run24 (3)), and free running has no reason to
 *  give. */
function whyOf(
  { runDay, profile, programState, unit, rollingContexts }: PlannedRunInput,
  template: RunTemplate,
  racePace: RacePaceWork | null,
  byFeel: boolean
): string | null {
  if (runModeWithPlan(profile, programState) === "freeform") return null;
  const runPlan = programState?.runPlan;
  const runDays = programState?.runDays;
  return runSessionPresentation({
    type: template.type,
    templateId: template.id,
    currentWeek: runPlan?.currentWeek,
    totalWeeks: runPlan?.totalWeeks,
    shortBase: runPlan?.shortBase,
    distance: runPlan?.raceGoal?.distance ?? profile?.raceGoal?.distance,
    weekHasQuality: weekHoldsQuality(runDays, runDay?.weekKey),
    racePace: racePace?.kind,
    inRecovery: isRecoveryRunDay(runPlan, runDay?.date),
    rolling: runDay?.weekKey ? rollingContexts?.get(runDay.weekKey) : null,
    returning: runDay
      ? returnRunWhy(runDay, runDays, returnSpokenOf(runPlan), unit, byFeel)
      : null,
  }).purpose;
}
