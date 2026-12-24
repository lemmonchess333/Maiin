import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { subscribeProgramState } from "@/lib/programStateStore";
import {
  LIFT_EXAMPLE_DAYS,
  liftExample,
  raceExample,
  targetExample,
  trainingDayMacros,
  type ProExamples,
} from "@/lib/proExamples";
import { SAVED_WORKOUTS, type WorkoutWindow } from "@/lib/savedWorkouts";
import type { ProgramState } from "@/features/program/programTypes";
import { useAdaptiveEvidence } from "./useAdaptiveEvidence";
import { useLocalDateKey } from "./useLocalDateKey";
import { useSavedSessions } from "./useSavedSessions";

/**
 * The person's own numbers for the Pro offer (`proExamples.ts`): three
 * bounded reads the app already makes elsewhere and shares where another
 * screen holds them, the plan, three weeks of meals and weigh-ins, and a
 * year of workouts. It reads and never writes: the adaptive target it works
 * out is the one a free account is told, not one that is applied. With no
 * offer to show (`active` false) it reads nothing.
 */
export function useProExamples(active = true): ProExamples {
  const { user, profile } = useAuth();
  const uid = active ? user?.uid : undefined;
  const today = useLocalDateKey();
  const { intakeByDay, weighIns, loaded } = useAdaptiveEvidence(
    uid && !profile?.customCalorieTarget ? uid : null,
    today
  );
  const [read, setRead] = useState<{
    uid: string;
    program: ProgramState | null;
  } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeProgramState(uid, (snap) =>
      setRead({ uid, program: snap.data })
    );
  }, [uid]);
  const program = read && read.uid === uid ? read.program : null;
  const yearWindow = useMemo<WorkoutWindow>(
    () => ({
      since: localDateString(
        addLocalDays(parseLocalDate(today), -LIFT_EXAMPLE_DAYS)
      ),
    }),
    [today]
  );
  const { items: workouts } = useSavedSessions(SAVED_WORKOUTS, uid, yearWindow);

  return useMemo(() => {
    const now = parseLocalDate(today);
    return {
      target: targetExample({ profile, intakeByDay, weighIns, loaded, now }),
      macros: trainingDayMacros(profile, program, now),
      lift: liftExample(workouts, now),
      race: raceExample(profile, program),
    };
  }, [profile, intakeByDay, weighIns, loaded, program, workouts, today]);
}
