import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { CompletedSessionData } from "@/features/program/useProgram";
import { completeLift } from "@/lib/liftCompletion";
import { resolveLiftUnit } from "@/lib/liftLoad";
import { auth } from "@/lib/firebase";
import { useProfileSelector, useUid } from "@/lib/auth";
import type { SavedRoutineExercise } from "@/lib/savedRoutines";
import { exerciseFromRoutine } from "@/features/program/routineExercise";
import {
  EMPTY_WORKOUT_DAY_INDEX,
  EMPTY_WORKOUT_DRAFT_EPOCH,
  EMPTY_WORKOUT_SESSION_PARAM,
  emptyWorkoutDraftScope,
  isEmptyWorkoutSessionId,
  emptyWorkoutDay,
  emptyWorkoutName,
} from "@/features/program/emptyWorkout";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { recoveryFoodPath } from "@/lib/recoveryFood";
import { createWorkoutCompletionId } from "@/hooks/useWorkoutDraft";

import WorkoutSession from "@/components/WorkoutSession";
import WorkoutRise from "@/components/workout/WorkoutRise";

export interface RepeatWorkoutState {
  repeatWorkout?: {
    name?: string;
    exercises?: SavedRoutineExercise[];
  };
}

/**
 * An empty workout (Mob1 call 1): the lifting peer of Free run, started
 * from Train. The session opens with no exercises, ready for Add exercise,
 * and saves through the same `completeLift` as a programme day and a
 * routine, with `source: "free"` and no plan to move: no day is marked
 * done and no lift steps. It counts in the week as any saved lift does.
 *
 * When launched from a past workout's "Repeat workout" action, route state
 * seeds the initial exercises and workout title while preserving the free
 * empty-workout draft identity so resuming mid-session stays intact.
 */
export default function EmptyWorkout() {
  const navigate = useNavigate();
  const location = useLocation();
  const uid = useUid();
  const displayName = useProfileSelector((p) => p?.displayName);
  const photoURL = useProfileSelector((p) => p?.photoURL);
  const liftingWeightUnit = useProfileSelector((p) => p?.liftingWeightUnit);
  const weightKg = useProfileSelector((p) => p?.weightKg ?? 0);
  /* Resume on Home's or Train's In progress strip (`?resume=1`) carries on
     without asking "Resume Push A?" again. Read as the page opens; the
     flag then comes off the address, so a reload or a Back here asks. */
  const [searchParams, setSearchParams] = useSearchParams();
  const resumeInAddress = searchParams.get(RESUME_PARAM) === "1";
  const [resumeOnOpen] = useState(resumeInAddress);
  /* The session, named in the address: a Resume carries its id, and a
     new empty workout mints one, written into the address so a reload
     opens this session again rather than a new one. */
  const addressed = searchParams.get(EMPTY_WORKOUT_SESSION_PARAM);
  const [minted] = useState(createWorkoutCompletionId);
  const sessionId = isEmptyWorkoutSessionId(addressed) ? addressed : minted;
  useEffect(() => {
    if (!resumeInAddress && addressed === sessionId) return;
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete(RESUME_PARAM);
        next.set(EMPTY_WORKOUT_SESSION_PARAM, sessionId);
        return next;
      },
      { replace: true }
    );
  }, [resumeInAddress, addressed, sessionId, setSearchParams]);

  const repeatSeed = (location.state as RepeatWorkoutState | null)
    ?.repeatWorkout;
  const initialExercises = useMemo(() => {
    const list = repeatSeed?.exercises;
    return Array.isArray(list) && list.length > 0
      ? list.map(exerciseFromRoutine)
      : undefined;
  }, [repeatSeed]);
  const initialDayName = useMemo(
    () => (repeatSeed?.name ? emptyWorkoutName(repeatSeed.name) : undefined),
    [repeatSeed]
  );

  const day = useMemo(() => emptyWorkoutDay(), []);

  const handleComplete = useCallback(
    async (_dayIndex: number, sessionData: CompletedSessionData) => {
      // Fail closed: returning quietly would let the session clear its
      // draft as if the workout were saved.
      if (!uid || auth.currentUser?.uid !== uid)
        throw new Error("Sign in again to save your workout.");
      // The name it was given on the finish screen, or "Workout".
      const name = emptyWorkoutName(sessionData.prescription?.dayName);
      const { committed: _noPlan, ...receipt } = await completeLift({
        uid,
        author: {
          displayName,
          photoURL,
        },
        liftUnit: resolveLiftUnit(liftingWeightUnit),
        source: "free",
        completionId: sessionData.completionId,
        startedAt: sessionData.startedAt,
        ran: sessionData.prescription?.exercises ?? [],
        setLogs: sessionData.setLogs,
        exerciseNotes: sessionData.exerciseNotes,
        supersets: sessionData.prescription?.supersets,
        durationMinutes: sessionData.durationMinutes,
        bodyweightKg: weightKg,
        title: name,
        notes: name,
        moments: sessionData.moments,
      });
      return receipt;
    },
    [uid, displayName, photoURL, liftingWeightUnit, weightKg]
  );

  return (
    <WorkoutRise>
      <WorkoutSession
        day={day}
        dayIndex={EMPTY_WORKOUT_DAY_INDEX}
        key={sessionId}
        draftScope={emptyWorkoutDraftScope(sessionId)}
        draftEpoch={EMPTY_WORKOUT_DRAFT_EPOCH}
        initialExercises={initialExercises}
        initialDayName={initialDayName}
        onCompleteDay={handleComplete}
        onClose={() => navigate("/program")}
        onViewWorkout={(id) =>
          navigate(`/workout/${encodeURIComponent(id)}`, { replace: true })
        }
        onLogFood={() => navigate(recoveryFoodPath("lift"), { replace: true })}
        resumeDraft={resumeOnOpen}
        onResumeOther={(target) => navigate(target, { replace: true })}
      />
    </WorkoutRise>
  );
}
