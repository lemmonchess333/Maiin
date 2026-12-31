import type { ProgramState } from "@/features/program/programTypes";
import type { SessionVariant } from "@/features/program/expressSession";
import {
  programmeDraftIdentity,
  type SessionDayContext,
} from "@/features/program/sessionDay";
import { programmeDraftPlace } from "@/features/program/programmeDraft";
import {
  draftRoutineId,
  routineDraftIdentity,
  type RoutineLayout,
} from "@/features/program/routineSession";
import { nextIncompleteSet } from "@/features/program/sessionCursor";
import { countedSets, setCounts, setName } from "@/features/program/setLabels";
import type { ProgramExercise } from "@/features/program/programTypes";
import {
  EMPTY_WORKOUT_NAME,
  emptyWorkoutDraftSession,
  emptyWorkoutResumeTarget,
} from "@/features/program/emptyWorkout";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import type { StoredRunSummary } from "@/lib/runResumeStorage";
import type { RunConfig } from "@/components/run/runConfigDefaults";
import { ACTIVITY_TYPES } from "@/components/run/runConfigDefaults";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runSessionName } from "@/lib/runSessionAbout";
import type { RacePaceWork } from "@/lib/racePace";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { RESUME_PARAM } from "@/lib/resumeParam";

/**
 * Sessions under way on this phone, as the screens outside them offer
 * them back: a workout closed with its sets kept (the workout draft) and a
 * run left or dropped before it was saved (the stored run).
 *
 * A workout is offered only when Resume would open the same session from
 * it. A programme day's draft must have the identity Train gives that day
 * today, in one of the ways a day can be started; a saved routine's must
 * have the one its routine builds as it is now (`routineSession.ts`), so a
 * routine deleted since, or renamed, or with an exercise or a set count
 * changed, is not offered. Anything else (last week's draft, a day edited
 * since, a finished day) would make Resume open a fresh session.
 */

/** The set a workout left open goes back to: its exercise, what is on the
 *  row, and where it stands ("Set 3 of 4"). */
export interface NextSet extends Pick<
  ProgramExercise,
  "name" | "exerciseId" | "repUnit"
> {
  weight: number;
  reps: number;
  place: string;
}

/** A session under way, as the In progress strip shows it. */
export interface SessionInProgress {
  sport: "lift" | "run";
  /** As its card names it: "Pull B", "Easy 30", "Free run", or a
   *  routine's own name. */
  name: string;
  /** A workout's working sets ticked so far; null for a run. */
  sets: number | null;
  /** Total working sets planned in the in-progress workout; omitted/null for a run. */
  totalSets?: number | null;
  /** Time spent in the session, in seconds. Time away from it is not
   *  counted, as resuming does not count it. */
  elapsedSeconds: number;
  /** Where Resume goes. */
  resumeTarget: string;
  /** Recording ended on the phone, but review and Save have not happened. */
  reviewPending?: boolean;
  /** The set a workout goes back to; absent for a run, and once every set
   *  is ticked. */
  next?: NextSet;
}

/** A programme workout that can be picked up where it was left. */
export interface ResumableLift {
  dayIndex: number;
  /** How it was started, which decides the session Train rebuilds. */
  variant: SessionVariant;
  /** Set when the session was started under a Switch gym kit override. */
  gymProfileId?: string;
  sets: number;
  totalSets?: number;
  elapsedSeconds: number;
  next?: NextSet;
}

/** A saved routine's workout that can be picked up where it was left. */
export interface ResumableRoutine {
  routineId: string;
  /** The routine's name, as its page names the workout. */
  name: string;
  sets: number;
  totalSets?: number;
  elapsedSeconds: number;
  next?: NextSet;
}

/** An empty workout that can be picked up where it was left (Mob1 call
 *  1): there is one at a time, so its draft is always Resume's. */
export interface ResumableEmptyWorkout {
  /** The session its page names in its address. */
  sessionId: string;
  sets: number;
  totalSets?: number;
  elapsedSeconds: number;
  next?: NextSet;
}

/** The workout under way: a programme day's, a saved routine's or an
 *  empty workout. */
export type ResumableWorkout =
  | ({ kind: "programme" } & ResumableLift)
  | ({ kind: "routine" } & ResumableRoutine)
  | ({ kind: "empty" } & ResumableEmptyWorkout);

/** The workout a draft was kept from, by the page that carries it on. */
export type KeptWorkout =
  | { kind: "programme"; dayIndex: number }
  | { kind: "routine"; routineId: string }
  | { kind: "empty"; sessionId: string };

/** Which workout a draft was kept from. Whether Resume would still open it
 *  as it was left is `resumableWorkout`'s question. */
export function keptWorkout(
  draft: Pick<WorkoutDraft, "identity" | "dayIndex">
): KeptWorkout {
  const sessionId = emptyWorkoutDraftSession(draft);
  if (sessionId) return { kind: "empty", sessionId };
  const routineId = draftRoutineId(draft);
  if (routineId) return { kind: "routine", routineId };
  return { kind: "programme", dayIndex: draft.dayIndex };
}

/** Where Resume goes: the workout's own page, which carries on with it
 *  without asking again. */
export function workoutResumeTarget(workout: KeptWorkout): string {
  switch (workout.kind) {
    case "programme":
      return `/program?day=${workout.dayIndex}&${RESUME_PARAM}=1`;
    case "routine":
      return `/routine/${encodeURIComponent(workout.routineId)}?${RESUME_PARAM}=1`;
    case "empty":
      return emptyWorkoutResumeTarget(workout.sessionId);
  }
}

/** The saved routines the drafts were kept from, as they are now, by id
 *  (`useSessionsInFlight`). A routine deleted since is absent. */
export type RoutinesInFlight = ReadonlyMap<string, RoutineLayout>;

const VARIANTS: readonly SessionVariant[] = [
  "full",
  "time_budget",
  "easier_today",
  "express45",
  "express30",
  "express20",
];

function newestFirst(drafts: readonly WorkoutDraft[]): WorkoutDraft[] {
  return [...drafts].sort((a, b) => b.savedAt - a.savedAt);
}

function setsDone(draft: WorkoutDraft): number {
  return countedSets(draft.setLogs.flat()).filter((s) => s.completed).length;
}

function setsTotal(draft: WorkoutDraft): number {
  return countedSets(draft.setLogs.flat()).length;
}

/** Where the workout screen would put the cursor as it resumes this
 *  draft, or null with every set ticked or none there. */
export function draftNextSet(
  draft: Pick<WorkoutDraft, "setLogs" | "currentExIndex" | "prescription">
): NextSet | null {
  const at = nextIncompleteSet(draft.setLogs, draft.currentExIndex);
  const exercise = at && draft.prescription?.exercises[at.exerciseIndex];
  if (!at || !exercise) return null;
  const sets = draft.setLogs[at.exerciseIndex];
  const { weight, reps } = sets[at.setIndex];
  return {
    name: exercise.name,
    exerciseId: exercise.exerciseId,
    repUnit: exercise.repUnit,
    weight,
    reps,
    place: `${setName(sets, at.setIndex)} of ${setCounts(sets, at.setIndex).total}`,
  };
}

/** What every kind of draft says of itself. */
function draftProgress(draft: WorkoutDraft) {
  const next = draftNextSet(draft);
  return {
    sets: setsDone(draft),
    totalSets: setsTotal(draft),
    elapsedSeconds: draft.elapsedSeconds,
    ...(next ? { next } : {}),
  };
}

/** The same, on a session under way: a workout with no sets planned has no
 *  total to be out of. */
function progressOf(lift: {
  sets: number;
  totalSets?: number;
  elapsedSeconds: number;
  next?: NextSet;
}) {
  return {
    sets: lift.sets,
    ...(typeof lift.totalSets === "number" && lift.totalSets > 0
      ? { totalSets: lift.totalSets }
      : {}),
    elapsedSeconds: lift.elapsedSeconds,
    ...(lift.next ? { next: lift.next } : {}),
  };
}

/** A programme day's draft as Train would resume it, or null. A day
 *  already finished or skipped is not offered: Train does not start one. */
function programmeDraftResumable(
  draft: WorkoutDraft,
  programState: Pick<ProgramState, "workouts" | "weekNumber">,
  context: SessionDayContext
): ResumableLift | null {
  const day = programState.workouts?.[draft.dayIndex];
  if (!day || day.completed || day.skipped) return null;

  const place = programmeDraftPlace(draft.identity);
  if (!place) return null;
  if (place.gymProfileId)
    // Named by the gym's own lifts, which only its session builds, so the
    // week and the day are what there is to match.
    return place.weekNumber === programState.weekNumber &&
      place.dayIndex === draft.dayIndex &&
      place.dayName === day.dayName
      ? {
          dayIndex: draft.dayIndex,
          variant: "full",
          gymProfileId: place.gymProfileId,
          ...draftProgress(draft),
        }
      : null;

  const variant = VARIANTS.find(
    (v) =>
      programmeDraftIdentity(
        day,
        draft.dayIndex,
        programState.weekNumber,
        v,
        context
      ) === draft.identity
  );
  if (!variant) return null;
  return {
    dayIndex: draft.dayIndex,
    variant,
    ...draftProgress(draft),
  };
}

/** A routine's draft as its page would resume it, or null: its routine
 *  must still exist and still build the session the draft was kept from. */
export function routineDraftResumable(
  draft: WorkoutDraft,
  routines: RoutinesInFlight
): ResumableRoutine | null {
  const routineId = draftRoutineId(draft);
  if (routineId === null) return null;
  const routine = routines.get(routineId);
  if (!routine || routineDraftIdentity(routine) !== draft.identity) return null;
  return {
    routineId,
    name: routine.name,
    ...draftProgress(draft),
  };
}

/** The newest programme draft Train can resume, or null. */
export function resumableLift(
  drafts: readonly WorkoutDraft[],
  programState: Pick<ProgramState, "workouts" | "weekNumber"> | null,
  context: SessionDayContext
): ResumableLift | null {
  if (!programState) return null;
  for (const draft of newestFirst(drafts)) {
    if (draft.completionPending) continue;
    const lift = programmeDraftResumable(draft, programState, context);
    if (lift) return lift;
  }
  return null;
}

/**
 * The workout under way, or null: the newest draft Resume can open, a
 * programme day's or a saved routine's. One workout is offered at a time,
 * as one is done at a time.
 *
 * `programState` is null with no plan, whose days are passed over, and
 * undefined for a plan that has not been read: a programme day's draft then
 * stands unanswered, and nothing older is offered in its place.
 */
export function resumableWorkout(
  drafts: readonly WorkoutDraft[],
  programState:
    Pick<ProgramState, "workouts" | "weekNumber"> | null | undefined,
  context: SessionDayContext,
  routines: RoutinesInFlight
): ResumableWorkout | null {
  for (const draft of newestFirst(drafts)) {
    if (draft.completionPending) continue;
    if (programState === undefined && programmeDraftPlace(draft.identity))
      return null;
    const lift = programState
      ? programmeDraftResumable(draft, programState, context)
      : null;
    if (lift) return { kind: "programme", ...lift };
    const routine = routineDraftResumable(draft, routines);
    if (routine) return { kind: "routine", ...routine };
    const sessionId = emptyWorkoutDraftSession(draft);
    if (sessionId)
      return {
        kind: "empty",
        sessionId,
        ...draftProgress(draft),
      };
  }
  return null;
}

/** The workout under way, as the strip and the bar show it. `dayName` is
 *  what the plan's week calls a day ("Pull B"). */
export function workoutInProgress(
  workout: ResumableWorkout,
  dayName: (dayIndex: number) => string
): SessionInProgress {
  return {
    sport: "lift",
    name:
      workout.kind === "programme"
        ? dayName(workout.dayIndex)
        : workout.kind === "routine"
          ? workout.name
          : EMPTY_WORKOUT_NAME,
    ...progressOf(workout),
    resumeTarget: workoutResumeTarget(workout),
  };
}

export function runInProgress(
  run: StoredRunSummary,
  name: string
): SessionInProgress {
  const reviewPending = run.phase === "finished";
  return {
    sport: "run",
    name,
    sets: null,
    elapsedSeconds: run.accumulatedSeconds,
    resumeTarget: reviewPending ? "/run-summary" : `/run?${RESUME_PARAM}=1`,
    ...(reviewPending ? { reviewPending: true } : {}),
  };
}

/** The template a stored run was started from, if any. */
export function storedRunTemplate(config: RunConfig) {
  const id = config.planMetadata?.actualTemplateId;
  return id ? RUN_TEMPLATES.find((t) => t.id === id) : undefined;
}

/**
 * A run under way, named as its card names it: its template's name
 * ("Easy 30", "20 Min Tempo at race pace"), else its type ("Free run",
 * "Tempo run").
 */
export function storedRunName(
  config: RunConfig,
  racePace: RacePaceWork | null,
  unit: DistanceUnit
): string {
  const typeName = ACTIVITY_TYPES.find(
    (o) => o.type === config.activityType
  )?.name;
  const fallback = typeName
    ? typeName.charAt(0) + typeName.slice(1).toLowerCase()
    : "Run";
  return runSessionName(storedRunTemplate(config), racePace, unit, fallback);
}
