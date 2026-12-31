import { doc, runTransaction, type Firestore } from "firebase/firestore";
import { stripUndefined } from "./firestoreGuards";
import type { SessionProgression } from "@/features/program/sessionCompletion";
import type { ProgramState, WorkoutDay } from "@/features/program/programTypes";
import { sameStoredValue } from "@/features/program/stateTransition";

export interface SavedProgrammeCompletion {
  context: Omit<ProgrammeCompletionContext, "progression"> & {
    progression?: StoredSessionProgression;
  };
  /** A session saved before 31 December 2026 has the calorie goal here too.
   *  It is not compared: nothing the goal decides is in the plan's lifts. */
  policy: Pick<ProgramState, "settings" | "trainingBlock">;
  committedExercises: ProgramState["workouts"][number]["exercises"];
}

type StoredSessionProgression = Omit<SessionProgression, "setLogs"> & {
  // Map wrappers avoid Firestore's forbidden array-of-arrays shape. The
  // array alternative reads pre-release/local fixtures without losing work.
  setLogs: (
    | { sets: SessionProgression["setLogs"][number] }
    | SessionProgression["setLogs"][number]
  )[];
};

export function storeSessionProgression(
  progression: SessionProgression
): StoredSessionProgression {
  return {
    ...progression,
    setLogs: progression.setLogs.map((sets) => ({ sets })),
  };
}

export function restoreSessionProgression(
  progression: StoredSessionProgression
): SessionProgression {
  return {
    ...progression,
    setLogs: progression.setLogs.map((row) =>
      Array.isArray(row) ? row : row.sets
    ),
  };
}

export interface ProgrammeCompletionContext {
  weekNumber: number;
  dayIndex: number;
  dayIdentity: string;
  trainingBlockId?: string;
  /** The calendar week the plan's lifts were in when the session was
   *  opened (`ProgramState.liftWeekKey`). A week the rollover moved on from
   *  untrained keeps its number, block and days, so only this tells it from
   *  the next one. Absent on sessions saved before it was kept. */
  liftWeekKey?: string;
  progression?: SessionProgression;
}

/**
 * Whether a session saved against `context` lands on the plan as it now
 * stands: its week number, block and day, in the calendar week it was saved
 * for, and the day not already done by another session. A lift saved
 * offline on a Sunday and replayed after the week rolled, untrained and so
 * holding its number, marked the new week's lift done with it and stepped
 * its weights there (engine audit, 30 November 2026, C9).
 */
export function completionLandsOn(
  state: ProgramState | undefined,
  context: ProgrammeCompletionContext,
  workoutId: string
): state is ProgramState {
  const day = state?.workouts?.[context.dayIndex];
  return (
    !!state &&
    state.weekNumber === context.weekNumber &&
    state.trainingBlock?.id === context.trainingBlockId &&
    (context.liftWeekKey === undefined ||
      state.liftWeekKey === undefined ||
      state.liftWeekKey === context.liftWeekKey) &&
    workoutCompletionDayIdentity(day) === context.dayIdentity &&
    !(day?.completed && day.completedWorkoutId !== workoutId)
  );
}

/**
 * Whether a session kept on this phone (`kept`, the plan place its draft
 * was saved with) has had its week rolled on from under it untrained: the
 * place Train gives the day now (`current`) is the same week number, block
 * and day, a calendar week later.
 *
 * A session lands on the plan week it is finished in. A week the rollover
 * moved on from untrained keeps its number, block and days, so a lift kept
 * on Sunday is still that day's on Monday and is offered back. Finished
 * against Sunday's calendar week, which has gone, it saved but ticked no
 * day and stepped no weight (audit H14), resumed or started afresh. Opened
 * again, it takes the plan's week as it now is: still the workout it began
 * as, dated by its start (Lift3). Anything else changed (the week's number,
 * the block, the day) means the plan was rebuilt under the session, and
 * the kept place stands, as `completionLandsOn` then refuses it.
 *
 * Only for a session still under way: a finish waiting on the server keeps
 * the week it was finished in (C9).
 */
export function weekRolledOnSinceKept(
  kept: ProgrammeCompletionContext | undefined,
  current: ProgrammeCompletionContext | undefined
): boolean {
  return (
    !!kept &&
    !!current &&
    kept.liftWeekKey !== undefined &&
    current.liftWeekKey !== undefined &&
    // "YYYY-MM-DD" compares in date order.
    kept.liftWeekKey < current.liftWeekKey &&
    kept.weekNumber === current.weekNumber &&
    kept.dayIndex === current.dayIndex &&
    kept.dayIdentity === current.dayIdentity &&
    kept.trainingBlockId === current.trainingBlockId
  );
}

/**
 * Where a saved session's progression still stands in the plan: the plan's
 * policy, week, block and day are the ones it was saved against, the day is
 * still the one it marked done, and `eligible` holds the lifts it stepped
 * that nothing has changed since. Null when the plan has moved on. A
 * correction replays the eligible lifts, and a delete puts them back.
 */
export function sessionStillInPlan(
  state: ProgramState,
  saved: SavedProgrammeCompletion,
  workoutId: string
): {
  day: WorkoutDay;
  original: SessionProgression;
  eligible: ReadonlySet<string | undefined>;
} | null {
  const { context } = saved;
  if (!context.progression) return null;
  const day = state.workouts[context.dayIndex];
  if (
    !sameStoredValue(saved.policy.settings, state.settings) ||
    !sameStoredValue(saved.policy.trainingBlock, state.trainingBlock) ||
    state.weekNumber !== context.weekNumber ||
    state.trainingBlock?.id !== context.trainingBlockId ||
    workoutCompletionDayIdentity(day) !== context.dayIdentity ||
    day.completedWorkoutId !== workoutId
  )
    return null;
  const eligible = new Set(
    saved.committedExercises
      .filter((ex) =>
        sameStoredValue(
          ex,
          day.exercises.find((current) => current.instanceId === ex.instanceId)
        )
      )
      .map((ex) => ex.instanceId)
  );
  return {
    day,
    original: restoreSessionProgression(context.progression),
    eligible,
  };
}

/**
 * The plan as it was before a deleted session (Lift4 (14)), when nothing has
 * moved on since: the lifts it stepped go back to the weights and reps they
 * had, and its day is no longer done. Null when the plan has moved on, which
 * leaves the plan as it is.
 */
export function planWithoutSession(
  state: ProgramState,
  saved: SavedProgrammeCompletion,
  workoutId: string
): ProgramState | null {
  const current = sessionStillInPlan(state, saved, workoutId);
  if (!current) return null;
  const baseline = current.original.prescription.progressionBaseline;
  return {
    ...state,
    workouts: state.workouts.map((row, index) => {
      if (index !== saved.context.dayIndex) return row;
      const { completedWorkoutId: _done, ...rest } = row;
      return {
        ...rest,
        completed: false,
        exercises: row.exercises.map((ex) =>
          current.eligible.has(ex.instanceId)
            ? (baseline.find((base) => base.instanceId === ex.instanceId) ?? ex)
            : ex
        ),
      };
    }),
  };
}

/**
 * The plan with a day marked done by the session saved as `workoutId`: done
 * and not skipped, and no longer the session chosen to come next. The save's
 * transaction and the app's copy before the save lands both mark it here,
 * each after the session's progression (`applySessionProgression`), which
 * changes only the day's lifts. Deleting the session undoes the day
 * (`planWithoutSession`).
 */
export function markDayDone(
  state: ProgramState,
  dayIndex: number,
  workoutId: string
): ProgramState {
  const next: ProgramState = {
    ...state,
    workouts: state.workouts.map((row, index) =>
      index === dayIndex
        ? {
            ...row,
            completed: true,
            skipped: false,
            completedWorkoutId: workoutId,
          }
        : row
    ),
  };
  if (next.nextWorkoutOverride === dayIndex) delete next.nextWorkoutOverride;
  return next;
}

export function workoutCompletionDayIdentity(day: unknown): string | null {
  if (!day || typeof day !== "object") return null;
  const value = day as {
    dayName?: unknown;
    dayType?: unknown;
    exercises?: unknown;
  };
  if (
    typeof value.dayName !== "string" ||
    typeof value.dayType !== "string" ||
    !Array.isArray(value.exercises)
  )
    return null;
  const ids = value.exercises.map((exercise) => exercise?.instanceId);
  if (!ids.length || ids.some((id) => typeof id !== "string" || !id))
    return null;
  return JSON.stringify([value.dayName, value.dayType, ids]);
}

/** One transaction for foreground saves and durable replay. Existing sessions
 * are receipts, never replacement writes; another week's plan is left intact.
 * Replay invalidates records in this same commit because the finish screen
 * that would update them may no longer exist. */
export async function commitWorkoutCompletion(
  db: Firestore,
  uid: string,
  workoutId: string,
  data: Record<string, unknown>,
  completion?: ProgrammeCompletionContext,
  options: { invalidateRecords?: boolean } = {}
): Promise<ProgramState | null> {
  // Journeys also import this module's pure plan helpers in Node. Keep
  // services that initialize the browser Firebase app inside the save path.
  const { auth } = await import("./firebase");
  const { invalidateLiftRecords } = await import("./liftRecordsCache");
  const assertOwner = () => {
    if (auth.currentUser?.uid !== uid)
      throw new Error("Sign in again to save your workout.");
  };
  assertOwner();
  const workoutRef = doc(db, "users", uid, "workouts", workoutId);
  const programRef = doc(db, "users", uid, "programState", "current");
  return runTransaction(db, async (transaction) => {
    // Read together: one after the other was a trip to the server each, on
    // the tap that ends a workout.
    const [existing, snapshot] = await Promise.all([
      transaction.get(workoutRef),
      completion ? transaction.get(programRef) : null,
    ]);
    assertOwner();
    if (existing.exists()) {
      if (options.invalidateRecords) invalidateLiftRecords(transaction, uid);
      return null;
    }
    let next: ProgramState | null = null;
    let programmeCompletion: SavedProgrammeCompletion | undefined;
    if (completion && snapshot) {
      const state = snapshot.data() as ProgramState | undefined;
      if (completionLandsOn(state, completion, workoutId)) {
        const progressed = completion.progression
          ? (
              await import("@/features/program/sessionCompletion")
            ).applySessionProgression(
              state,
              completion.dayIndex,
              completion.progression
            )
          : state;
        if (completion.progression)
          programmeCompletion = {
            context: {
              ...completion,
              progression: storeSessionProgression(completion.progression),
            },
            policy: {
              settings: state.settings,
              trainingBlock: state.trainingBlock,
            },
            committedExercises: progressed.workouts[
              completion.dayIndex
            ].exercises.filter(
              (exercise, index) =>
                exercise !==
                state.workouts[completion.dayIndex].exercises[index]
            ),
          };
        next = {
          ...markDayDone(progressed, completion.dayIndex, workoutId),
          updatedAt: Date.now(),
        };
      }
    }
    assertOwner();
    if (next) transaction.set(programRef, stripUndefined(next));
    transaction.set(
      workoutRef,
      stripUndefined({
        ...data,
        ...(programmeCompletion ? { programmeCompletion } : {}),
      })
    );
    if (options.invalidateRecords) invalidateLiftRecords(transaction, uid);
    return next;
  });
}
