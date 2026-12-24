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
import type { ProJob } from "@/components/paywall/proIncludesCopy";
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
  // Someone who set their own target has none for Pro to adapt.
  const adapts = !!profile?.targetCalories && !profile.customCalorieTarget;
  const { intakeByDay, weighIns, loaded, failed } = useAdaptiveEvidence(
    uid && adapts ? uid : null,
    today
  );
  const [read, setRead] = useState<{
    uid: string;
    program: ProgramState | null;
  } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeProgramState(
      uid,
      (snap) => setRead({ uid, program: snap.data }),
      // No plan to draw from: the sample stands in, not a wait.
      () => setRead({ uid, program: null })
    );
  }, [uid]);
  const programRead = !!read && read.uid === uid;
  const program = programRead ? read.program : null;
  const yearWindow = useMemo<WorkoutWindow>(
    () => ({
      since: localDateString(
        addLocalDays(parseLocalDate(today), -LIFT_EXAMPLE_DAYS)
      ),
    }),
    [today]
  );
  const { items: workouts, loading: workoutsLoading } = useSavedSessions(
    SAVED_WORKOUTS,
    uid,
    yearWindow
  );
  const targetReading = !!uid && adapts && !loaded && !failed;
  const planReading = !!uid && !programRead;

  return useMemo(() => {
    const now = parseLocalDate(today);
    return {
      // Before the logs are in, nothing is known of them: "log two weeks" was
      // said for a moment to people who had.
      target: loaded
        ? targetExample({ profile, intakeByDay, weighIns, loaded, now })
        : null,
      macros: trainingDayMacros(profile, program, now),
      lift: liftExample(workouts, now),
      race: raceExample(profile, program),
      reading: new Set<ProJob>([
        ...(targetReading ? (["adaptive_target"] as const) : []),
        ...(planReading ? (["race_plan", "training_macros"] as const) : []),
        ...(workoutsLoading ? (["long_charts"] as const) : []),
      ]),
    };
  }, [
    profile,
    intakeByDay,
    weighIns,
    loaded,
    program,
    workouts,
    today,
    targetReading,
    planReading,
    workoutsLoading,
  ]);
}
