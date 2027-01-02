import { useCallback, useEffect, useMemo, useState } from "react";
import { useUid } from "@/lib/auth";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useSavedSessions } from "@/hooks/useSavedSessions";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { matchMovementCategory } from "@/lib/exerciseMovementCategory";
import { isHardRun } from "@/lib/hybridGuidance";
import { runEvidenceDate } from "@/lib/runExecutionEvidence";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { SAVED_RUNS, type RunWindow } from "@/lib/savedRuns";
import {
  SAVED_WORKOUTS,
  type Workout,
  type WorkoutExercise,
  type WorkoutWindow,
} from "@/lib/savedWorkouts";
import {
  readinessFor,
  type BodySignals,
  type Feel,
  type Readiness,
} from "@/lib/readiness";
import { readFeel, subscribeFeel, writeFeel } from "@/lib/readinessFeel";
import {
  isLowerBodyDay,
  raceHasWeekLighter,
} from "@/features/program/easierToday";
import {
  HARD_RUN_TYPES,
  type WorkoutDay,
} from "@/features/program/programTypes";
import type { RaceLiftWeek } from "@/features/program/weekPrescription";

export interface TodayReadiness {
  readiness: Readiness;
  /** Sport-scoped readiness for today's lift (excludes run-only leg-day-yesterday reason). */
  lift?: Readiness;
  /** Sport-scoped readiness for today's hard run (excludes lift-only hard-run-yesterday reason). */
  run?: Readiness;
  feel: Feel | null;
  /** Keep this morning's answer (null asks again). */
  setFeel: (feel: Feel | null) => void;
}

export interface TodayReadinessOptions {
  /** Today's planned run is a hard one (tempo, intervals, long, race). */
  todayHardRun?: boolean;
  /**
   * Caller-supplied recent workouts (for surfaces like Home that already hold
   * `useWorkouts()`), avoiding a second Firestore listener.
   */
  recentWorkouts?: readonly Pick<Workout, "date" | "exercises">[];
  /** The plan's race week, if any (`ProgramState.raceWeek`). In one that is
   *  light already the lift keeps its word and its fact, and offers no
   *  easier session, as Train doesn't (`raceHasWeekLighter`). */
  raceWeek?: RaceLiftWeek;
  /** Today's leg lifts are light beside Sunday's long run
   *  (`TodayLift.isLightForLongRun`): no hard run is a reason to take them
   *  easier. */
  lightLegs?: boolean;
}

/** How much of its own weight a lift at "about half" can be: a dumbbell and
 *  a stack have no exact half to go to. */
const ABOUT_HALF = 2 / 3;

/** Whether the plan had a saved lift at about half its weight that day,
 *  beside a long run or around a race: it was light so the run could be
 *  done, and is no reason to ease the run. */
const wasHalved = (
  lighterThan: WorkoutExercise["lighterThan"],
  weightKg: number
): boolean =>
  !!lighterThan &&
  !lighterThan.climbing &&
  !lighterThan.easier &&
  weightKg <= lighterThan.weightKg * ABOUT_HALF;

const LOWER_BODY_CATEGORY_RE =
  /^(legs|quads|hamstrings|glutes|calves|lower body)$/i;

/**
 * Whether a completed saved workout meaningfully loaded the legs: at least one
 * logged non-warmup set on a knee-dominant, hip-dominant, or lower-body lift.
 */
export function savedWorkoutLoadsLegs(
  workout: Pick<Workout, "exercises">
): boolean {
  return (workout.exercises ?? []).some((ex) => {
    const workingSets = (ex.sets ?? []).filter(
      (s) => s.type !== "warmup" && ((s.reps ?? 0) > 0 || (s.weightKg ?? 0) > 0)
    );
    if (workingSets.length === 0) return false;
    const heaviest = Math.max(...workingSets.map((s) => s.weightKg ?? 0));
    if (wasHalved(ex.lighterThan, heaviest)) return false;
    const category = matchMovementCategory(ex.exerciseName, ex.exerciseId);
    if (category === "knee_dominant" || category === "hip_dominant") {
      return true;
    }
    return LOWER_BODY_CATEGORY_RE.test((ex.category ?? "").trim());
  });
}

/** Whether a scheduled run day carries a demanding run type. */
export function isScheduledHardRun(
  run: { type?: string | null } | null | undefined
): boolean {
  return typeof run?.type === "string" && HARD_RUN_TYPES.has(run.type);
}

/**
 * Bidirectional readiness for today's training: this morning's feel answer,
 * yesterday's hard run before a leg-loading lift, yesterday's leg-loading lift
 * before a hard run, and (for Pro accounts on iOS) Apple Health sleep/heart
 * signals.
 */
export function useTodayReadiness(
  day: Pick<WorkoutDay, "exercises"> | undefined,
  body: BodySignals | null = null,
  options: TodayReadinessOptions = {}
): TodayReadiness {
  const uid = useUid() ?? null;
  const today = useLocalDateKey();
  const [feel, setFeelState] = useState<Feel | null>(() =>
    uid ? readFeel(uid, today) : null
  );
  /* A new day, another account, or a change on another tab refreshes the stored answer. */
  useEffect(() => {
    const sync = () => setFeelState(uid ? readFeel(uid, today) : null);
    sync();
    return subscribeFeel(sync);
  }, [uid, today]);

  const yesterday = useMemo(
    () => localDateString(addLocalDays(parseLocalDate(today), -1)),
    [today]
  );

  const todayLoadsLegs = day
    ? isLowerBodyDay(day) && !options.lightLegs
    : false;
  const todayHardRun = options.todayHardRun === true;

  // Only subscribe to yesterday's runs when today's lift loads the legs.
  const runWindow = useMemo<RunWindow>(
    () => ({ since: yesterday, until: today }),
    [yesterday, today]
  );
  const queriedRuns = useSavedSessions(
    SAVED_RUNS,
    todayLoadsLegs ? (uid ?? undefined) : undefined,
    runWindow
  );
  /* Said once the server has confirmed the runs, as Train's advice is
     (`useEasierTodayRecommendation`): a run read from the phone's copy alone
     would have Home advise an easier session while Train said nothing. */
  const hardRunYesterday = useMemo(() => {
    if (!todayLoadsLegs || !queriedRuns.evidenceReady) return false;
    return queriedRuns.items.some(
      (run) =>
        isVolumeEligible(run) &&
        runEvidenceDate(run) === yesterday &&
        isHardRun(run)
    );
  }, [todayLoadsLegs, queriedRuns.evidenceReady, queriedRuns.items, yesterday]);

  const hardRunToday = useMemo(() => {
    if (!todayLoadsLegs || !queriedRuns.evidenceReady) return false;
    return queriedRuns.items.some(
      (run) =>
        isVolumeEligible(run) &&
        runEvidenceDate(run) === today &&
        isHardRun(run)
    );
  }, [todayLoadsLegs, queriedRuns.evidenceReady, queriedRuns.items, today]);

  // Only open a minimal two-day workout listener when today has a hard
  // run AND the caller did not already supply `recentWorkouts`.
  const needsWorkoutQuery =
    todayHardRun && options.recentWorkouts === undefined;
  const workoutWindow = useMemo<WorkoutWindow>(
    () => ({ since: yesterday, until: today, cap: 10 }),
    [yesterday, today]
  );
  const queriedWorkouts = useSavedSessions(
    SAVED_WORKOUTS,
    needsWorkoutQuery ? (uid ?? undefined) : undefined,
    workoutWindow
  );
  const recentWorkouts = options.recentWorkouts ?? queriedWorkouts.items;
  const workoutsReady =
    options.recentWorkouts !== undefined || !queriedWorkouts.loading;

  const legDayYesterday = useMemo(() => {
    if (!todayHardRun || !workoutsReady) return false;
    return recentWorkouts.some(
      (workout) => workout.date === yesterday && savedWorkoutLoadsLegs(workout)
    );
  }, [todayHardRun, workoutsReady, recentWorkouts, yesterday]);

  const legDayToday = useMemo(() => {
    if (!todayHardRun || !workoutsReady) return false;
    return recentWorkouts.some(
      (workout) => workout.date === today && savedWorkoutLoadsLegs(workout)
    );
  }, [todayHardRun, workoutsReady, recentWorkouts, today]);

  const readiness = useMemo(
    () =>
      readinessFor({
        feel,
        hardRunYesterday,
        hardRunToday,
        legDayYesterday,
        legDayToday,
        todayLoadsLegs,
        todayHardRun,
        body,
      }),
    [
      feel,
      hardRunYesterday,
      hardRunToday,
      legDayYesterday,
      legDayToday,
      todayLoadsLegs,
      todayHardRun,
      body,
    ]
  );

  const lightAlready = raceHasWeekLighter(options.raceWeek);
  const lift = useMemo(() => {
    const today = readinessFor({
      feel,
      hardRunYesterday,
      hardRunToday,
      legDayYesterday: false,
      legDayToday: false,
      todayLoadsLegs,
      todayHardRun: false,
      body,
    });
    return lightAlready ? { ...today, offerEasier: false } : today;
  }, [
    feel,
    hardRunYesterday,
    hardRunToday,
    todayLoadsLegs,
    body,
    lightAlready,
  ]);

  const run = useMemo(
    () =>
      readinessFor({
        feel,
        hardRunYesterday: false,
        hardRunToday: false,
        legDayYesterday,
        legDayToday,
        todayLoadsLegs: false,
        todayHardRun,
        body,
      }),
    [feel, legDayYesterday, legDayToday, todayHardRun, body]
  );

  const setFeel = useCallback(
    (next: Feel | null) => {
      if (uid) writeFeel(uid, today, next);
      setFeelState(next);
    },
    [uid, today]
  );

  return { readiness, lift, run, feel, setFeel };
}
