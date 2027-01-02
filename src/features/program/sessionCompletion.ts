import { sameStoredValue } from "./stateTransition";
import {
  DEFAULT_PROGRAM_SETTINGS,
  type ProgramExercise,
  type ProgramState,
} from "./programTypes";
import type { LoggedSet } from "./workoutSetRecord";
import {
  afterLoweredLine,
  afterStretchedLine,
  applySessionSets,
  backUpTheWay,
  liftedLoad,
  pastOfferedStep,
  withoutAddLoadPrompt,
} from "./programEngine";
import { readSessionSets, recordedReps } from "./sessionSets";
import { afterStepOffer } from "./bodyweightSteps";
import { keptSwap, type SessionSwap } from "./sessionSwap";
import type { SessionSuperset } from "./superset";

import { withCalfRaiseChoice } from "./calfRaise";
import { isLighterForTheDay } from "./fullLoad";
import { legCaution, legWork } from "./painAdjustedLift";
import { loadsTheLegs } from "./easierToday";
import { plannedSupersets } from "./planSupersets";
import { WELCOME_BACK_DAYS } from "./liftLayoff";
import { parseLocalDate } from "@/lib/dateHelpers";

/** The session owns these facts even if the plan changes while it is open. */
export interface SessionPrescription {
  dayName?: string;
  exercises: ProgramExercise[];
  progressionBaseline: ProgramExercise[];
  /** Lift4 (11): exercises swapped in for today, and whether Finish kept
   *  each in the plan (`sessionSwap.ts`). */
  swaps?: SessionSwap[];
  /** Mob1 call 2: the session's supersets, by their exercises' slots
   *  (`superset.ts`). Absent on sessions with none, and on every session
   *  before supersets. */
  supersets?: SessionSuperset[];
  /** The person had no equipment when the session started, so nothing to
   *  add load with: a bodyweight lift climbs its reps to 30 and nothing
   *  asks for load (`applyProgression`). Absent on every other session. */
  bodyweightOnly?: true;
}

export interface SessionProgression {
  completionId: string;
  date: string;
  prescription: SessionPrescription;
  setLogs: LoggedSet[][];
  sessionVariant?: "express45" | "express30" | "easier_today" | "time_budget";
  /** Lift4 (14): a long or hard run fell in the 24 hours before the
   *  session, so a leg miss counts half (Lift4 (7)). */
  afterHardRun?: boolean;
}

export function withoutSessionProgression(
  exercise: ProgramExercise
): ProgramExercise {
  const { sessionProgression: _previous, ...baseline } = exercise;
  return baseline;
}

/** A planned exercise as this session sets it out: at the weight and reps
 *  its progression started from, should an older draft have moved it. */
export function sessionExercise(
  ex: ProgramExercise,
  completionId: string
): ProgramExercise {
  const baseline = withoutSessionProgression(
    ex.sessionProgression?.id === completionId
      ? ex.sessionProgression.baseline
      : ex
  );
  return {
    ...withoutSessionProgression(ex),
    weight: baseline.weight,
    reps: baseline.reps,
  };
}

/** A plan lift as a session's progression is judged against it: with any
 *  older draft's provisional progression undone. */
function progressionStart(
  ex: ProgramExercise,
  completionId: string
): ProgramExercise {
  return withoutSessionProgression(
    ex.sessionProgression?.id === completionId
      ? ex.sessionProgression.baseline
      : ex
  );
}

/**
 * What a session sets out to do, fixed as it starts (the workout screen
 * holds it from there): the day's lifts as `sessionExercise` sets them out,
 * and the baseline its progression is judged against. The baseline is
 * Train's `progressionBaseline` for a lift where Train passes one (matched
 * by instance id), else the lift as planned, with any older draft's
 * provisional progression undone.
 */
export function sessionPrescription(
  day: { dayName: string; exercises: ProgramExercise[] },
  completionId: string,
  progressionBaseline?: ProgramExercise[],
  /** The person's setup as the session starts (`bodyweightOnly`). */
  equipment?: string
): SessionPrescription {
  const baseline = (ex: ProgramExercise) => progressionStart(ex, completionId);
  const supersets = plannedSupersets(day.exercises);
  return structuredClone({
    dayName: day.dayName,
    exercises: day.exercises.map((ex) => sessionExercise(ex, completionId)),
    // The plan's pairs open as the session's supersets (Lift22). Split
    // there, a pair is the session's to change and the plan keeps its own.
    ...(supersets.length > 0 && { supersets }),
    progressionBaseline: day.exercises.map((ex) =>
      baseline(
        progressionBaseline?.find(
          (candidate) => candidate.instanceId === ex.instanceId
        ) ?? ex
      )
    ),
    ...(equipment === "no_equipment" ? { bodyweightOnly: true as const } : {}),
  });
}

/**
 * A kept session's prescription, its progression judged against the plan's
 * lifts as they are now (`lifts`, Train's `progressionBaseline`, matched by
 * instance id): for a session opened again after its week rolled on
 * untrained, which lands on the plan's week as it now is
 * (`weekRolledOnSinceKept`). The rollover rewrites the lifts it carries
 * into the new week (each stamped with its own sets), so judged against
 * the copy from before it, every lift read as changed under the session
 * and none stepped (audit H14). What the session runs stays as it was:
 * its sets were done to it.
 */
export function rebasedPrescription(
  prescription: SessionPrescription,
  lifts: readonly ProgramExercise[] | undefined,
  completionId: string
): SessionPrescription {
  if (!lifts) return prescription;
  return {
    ...prescription,
    progressionBaseline: prescription.progressionBaseline.map((kept) => {
      const now =
        kept.instanceId === undefined
          ? undefined
          : lifts.find((lift) => lift.instanceId === kept.instanceId);
      return now ? structuredClone(progressionStart(now, completionId)) : kept;
    }),
  };
}

/**
 * What a finished session hands the plan, from what the workout screen
 * saved: nothing without a prescription (a day marked done with no session
 * behind it moves no lift). `date` is the session's own day
 * (`liftSessionDay` of its start, Lift3).
 */
export function toSessionProgression(session: {
  completionId: string;
  date: string;
  prescription?: SessionPrescription;
  setLogs: LoggedSet[][];
  sessionVariant?: SessionProgression["sessionVariant"];
  afterHardRun?: boolean;
}): SessionProgression | undefined {
  if (!session.prescription) return undefined;
  return {
    completionId: session.completionId,
    date: session.date,
    prescription: session.prescription,
    setLogs: session.setLogs,
    sessionVariant: session.sessionVariant,
    ...(session.afterHardRun ? { afterHardRun: true } : {}),
  };
}

/** The day of the plan's last session before this one, by the dates its
 *  lifts' records carry, or null for a plan with none yet. An old draft's
 *  lift is read from before its provisional progression, which may already
 *  carry this session's record. */
function lastSessionDate(
  state: ProgramState,
  completionId: string
): string | null {
  let last: string | null = null;
  for (const day of state.workouts)
    for (const ex of day.exercises) {
      const before =
        ex.sessionProgression?.id === completionId
          ? ex.sessionProgression.baseline
          : ex;
      // "YYYY-MM-DD" compares in date order. Every record is read, not the
      // last: a late save can append one dated before the one ahead of it.
      for (const record of before.performanceHistory ?? [])
        if (last === null || record.date > last) last = record.date;
    }
  return last;
}

/**
 * Whether this session is a return, after which the miss counts start again
 * (Lift4 (7); "after a return" in the lifting handoff's lighter-week
 * precedence table): two weeks or more after the plan's last session, the
 * Welcome back sheet's two weeks (`WELCOME_BACK_DAYS`). It counts the
 * plan's own sessions, not all lifting, because a miss count is the plan
 * lift's: weeks of other training still come between two misses. "Ease
 * back in" resets the counts as it lowers the plan; "Keep my old weights",
 * or closing the sheet, writes nothing, so the first session back does it.
 */
function isReturn(state: ProgramState, session: SessionProgression): boolean {
  const last = lastSessionDate(state, session.completionId);
  if (last === null) return false;
  const days = Math.round(
    (parseLocalDate(session.date).getTime() - parseLocalDate(last).getTime()) /
      86_400_000
  );
  // A date that doesn't parse gives NaN, which is no return.
  return days >= WELCOME_BACK_DAYS;
}

function withoutMisses<T extends Pick<ProgramExercise, "consecutiveFailures">>(
  ex: T
): T {
  return ex.consecutiveFailures ? { ...ex, consecutiveFailures: 0 } : ex;
}

/** A lift once its session is finished: its line said, whether the plan
 *  lowered it (Lift4), stretched its target (Pgm7 A3) or offered another
 *  step of it (H5). */
function afterItsLine(ex: ProgramExercise): ProgramExercise {
  return afterStepOffer(afterStretchedLine(afterLoweredLine(ex)));
}

/** A lift down for a rest once a session has lifted its slot: it is on its
 *  way back, and another rest takes it down again (`easedBack`). */
function liftedSinceRest(ex: ProgramExercise): ProgramExercise {
  return ex.lowered?.rested && !ex.lowered.lifted
    ? { ...ex, lowered: { ...ex.lowered, lifted: true } }
    : ex;
}

/** A lift the day had lighter, at the plan's own weight. */
function atPlanWeight(ex: ProgramExercise): ProgramExercise {
  const { preDeloadWeight, ...own } = ex;
  return { ...own, weight: Math.max(ex.weight, preDeloadWeight ?? 0) };
}

/** Called only within the transaction that creates this session's workout. */
export function applySessionProgression(
  before: ProgramState,
  dayIndex: number,
  session: SessionProgression
): ProgramState {
  const returning = isReturn(before, session);
  const state: ProgramState = returning
    ? {
        ...before,
        workouts: before.workouts.map((day) => ({
          ...day,
          exercises: day.exercises.map(withoutMisses),
        })),
      }
    : before;
  // The session's own copy of each lift starts again too, so the check
  // below that the plan hasn't moved since it started compares like with
  // like.
  const fresh = <T extends Pick<ProgramExercise, "consecutiveFailures">>(
    ex: T
  ): T => (returning ? withoutMisses(ex) : ex);
  const settings = state.settings ?? DEFAULT_PROGRAM_SETTINGS;
  // A swap kept in the plan can be the calf raise's.
  return withCalfRaiseChoice(state, {
    ...state,
    workouts: state.workouts.map((day, index) =>
      index !== dayIndex
        ? day
        : {
            ...day,
            exercises: day.exercises.map((stored) => {
              const inputIndex =
                session.prescription.progressionBaseline.findIndex(
                  (ex) => !!ex.instanceId && ex.instanceId === stored.instanceId
                );
              if (inputIndex < 0) return stored;
              // A swapped exercise's sets say nothing about the lift it
              // stood in for (Lift4 (11)): unless Finish kept it, the lift
              // stays as it was. The same holds for temporary gym-profile
              // substitutes that reuse the slot's instanceId without a swap.
              const swap = session.prescription.swaps?.find(
                (entry) => entry.index === inputIndex
              );
              // Only the rest it was down for is over: the slot has been
              // lifted in, so the next session is not its first back.
              if (swap && swap.keep !== true)
                return state.currentPhase !== "deload" &&
                  readSessionSets(
                    session.setLogs[inputIndex] ?? [],
                    stored.sets
                  )
                  ? liftedSinceRest(stored)
                  : stored;
              const sessionEx = session.prescription.exercises[inputIndex];
              if (
                !swap &&
                sessionEx &&
                sessionEx.exerciseId !== stored.exerciseId
              ) {
                return stored;
              }
              // Old drafts may already have applied an incremental progression. Undo
              // that provisional result before evaluating their final completed work.
              const legacy =
                stored.sessionProgression?.id === session.completionId;
              const baseline = legacy
                ? fresh(stored.sessionProgression!.baseline)
                : withoutSessionProgression(stored);
              const expected = fresh(
                withoutSessionProgression(
                  session.prescription.progressionBaseline[inputIndex]
                )
              );
              if (!legacy && !sameStoredValue(baseline, expected))
                return stored;
              // A lowered lift's line is this session's alone (Lift4), and
              // so is a stretched target's (Pgm7 A3). A kept swap takes the
              // lift's place, and today's sets are its first session.
              const isLightToday = isLighterForTheDay(sessionEx, expected);
              const start = swap
                ? keptSwap(
                    baseline,
                    isLightToday ? atPlanWeight(sessionEx) : sessionEx
                  )
                : afterItsLine(baseline);
              // Lift4: every working set counts, and a set not done is just
              // not done, so a session cut short counts like any other.
              const read = readSessionSets(
                session.setLogs[inputIndex] ?? [],
                baseline.sets
              );
              if (!read) return swap ? start : legacy ? baseline : stored;
              // Pain-adjusted work is deliberately below target. Freeze
              // the planned slot, including its failure count and next load.
              const pause = state.runPlan?.pause;
              if (
                pause &&
                pause.since <= session.date &&
                legCaution(pause.kind) &&
                legWork(start)
              )
                return swap ? start : stored;
              // So are leg lifts done beside Sunday's long run: the plan's
              // weight is next time's, unless the person lifted more anyway.
              if (isLightToday) {
                const lifted = liftedLoad(start.exerciseId, read.weight);
                if (lifted !== null && lifted > start.weight)
                  return withoutAddLoadPrompt({
                    ...start,
                    weight: lifted,
                    lastAttemptedWeight: lifted,
                  });
                return swap ? start : legacy ? baseline : stored;
              }
              // An easier session's weights are lighter by design, and a
              // lighter week's sessions are easy by design: either can move
              // a weight up, never down, and says nothing else (Lift4 (8)).
              // A bodyweight lift's load added moves the same way (Pgm8 L6),
              // and the rep climb's prompt to add some goes with it.
              if (
                session.sessionVariant === "easier_today" ||
                state.currentPhase === "deload"
              ) {
                const lifted = liftedLoad(start.exerciseId, read.weight);
                if (lifted !== null && lifted > start.weight)
                  return withoutAddLoadPrompt({
                    ...start,
                    weight: lifted,
                    lastAttemptedWeight: lifted,
                  });
                if (legacy || swap) return start;
                // The one thing an easier session still moves up is a lift on
                // its way back from a rest: that weight is not a new one.
                // Without it, someone who takes every session easier stayed
                // 10% down after a marathon.
                return state.currentPhase === "deload"
                  ? afterItsLine(stored)
                  : backUpTheWay(
                      liftedSinceRest(afterItsLine(stored)),
                      read,
                      settings.smallPlates,
                      settings.loadUnit ?? "kg"
                    );
              }
              const reps = recordedReps(read);

              let next: ProgramExercise;
              if (settings.autoProgression) {
                // A leg miss within a day after a long or hard run counts
                // half (Lift4 (7)): the run explains some of it.
                // A late/offline save belongs to the session's original
                // local date, which the record is stamped with.
                next = applySessionSets(
                  start,
                  read,
                  settings.smallPlates,
                  session.afterHardRun && loadsTheLegs(start) ? 0.5 : 1,
                  session.date,
                  settings.loadUnit ?? "kg",
                  session.prescription.bodyweightOnly === true
                );
                if (!swap) next = pastOfferedStep(next, baseline, read);
              } else {
                // With auto-progression off there is no step and no success
                // or failure accounting, but the plan still carries the load
                // lifted (`liftedLoad`): following the person's own load is
                // not auto-progression. A bodyweight lift's load is the load
                // added to it, none included (Pgm8 L6). (An "Easing back in"
                // block's first two weeks held the prescription here too,
                // until Eng1 call 8 made Welcome back the one way back.)
                const lifted = liftedLoad(start.exerciseId, read.weight);
                // The way back from a rest is no such step: it ends at the
                // weight the lift had, which a plan that never adds load
                // would otherwise leave 10% down for good.
                next = {
                  ...backUpTheWay(
                    {
                      ...liftedSinceRest(start),
                      ...(lifted === null ? {} : { weight: lifted }),
                    },
                    read,
                    settings.smallPlates,
                    settings.loadUnit ?? "kg",
                    lifted === null || lifted > start.weight - 0.01
                  ),
                  lastAttemptedWeight: read.weight,
                  lastPerformance: {
                    sets: start.sets,
                    reps,
                    weight: read.weight,
                    completed: reps >= start.reps,
                  },
                };
              }
              // Load added to a bodyweight lift answers the rep climb's
              // prompt to add some, which goes (Pgm8 L6).
              return withoutAddLoadPrompt(next);
            }),
          }
    ),
  });
}

/**
 * Where each of today's swaps would start in the plan if Finish kept it, by
 * its place in the session: the lift, at the weight and reps the next
 * session opens with. It is the step the save itself takes
 * (`applySessionProgression`), run on the session's own copy of the day, so
 * what the question says is what the plan then holds.
 */
export function keptSwapStarts(
  plan: Pick<ProgramState, "settings" | "currentPhase">,
  session: SessionProgression
): Map<number, ProgramExercise> {
  const { prescription } = session;
  const swaps = prescription.swaps ?? [];
  const day = {
    dayName: prescription.dayName ?? "",
    exercises: prescription.progressionBaseline,
  };
  const after = applySessionProgression(
    { ...plan, workouts: [day] } as unknown as ProgramState,
    0,
    {
      ...session,
      prescription: {
        ...prescription,
        swaps: swaps.map((swap) => ({ ...swap, keep: true })),
      },
    }
  );
  return new Map(
    swaps.flatMap(({ index }) => {
      const kept = after.workouts[0].exercises[index];
      return kept ? [[index, kept] as const] : [];
    })
  );
}
