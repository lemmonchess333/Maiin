import { useEffect, useReducer, useState } from "react";
import type { UserProfile } from "@/lib/auth";
import { logger } from "@/lib/logger";
import type { ProgramState } from "@/features/program/programTypes";
import type { PlannedTraining } from "@/lib/trainingActivityLevel";

/** The plan's ordinary week worked out already, by plan, profile and day. */
const known = new WeakMap<
  ProgramState,
  WeakMap<UserProfile, Map<string, PlannedTraining | null>>
>();

function remembered(
  program: ProgramState,
  profile: UserProfile,
  today: string
): PlannedTraining | null | undefined {
  return known.get(program)?.get(profile)?.get(today);
}

function remember(
  program: ProgramState,
  profile: UserProfile,
  today: string,
  planned: PlannedTraining | null
): void {
  const byProfile = known.get(program) ?? new WeakMap();
  known.set(program, byProfile);
  const byDay = byProfile.get(profile) ?? new Map();
  byProfile.set(profile, byDay);
  byDay.set(today, planned);
}

export interface PlannedTrainingView {
  /** Null while it is worked out, and with no plan to read. */
  planned: PlannedTraining | null;
  /** Not known yet: the plan has not been read, or the walk is running. */
  pending: boolean;
}

/**
 * The training the plan holds in an ordinary week (`plannedTraining`), for
 * the food target's screens. The walk behind it costs about 50 ms for a
 * race plan, so it is loaded from its own chunk and run after the first
 * paint, and kept while the plan, the profile and the day are the same.
 */
export function usePlannedTraining(
  profile: UserProfile | null | undefined,
  program: ProgramState | null | undefined,
  today: string
): PlannedTrainingView {
  const [, worked] = useReducer((n: number) => n + 1, 0);
  /** The plan whose week could not be worked out on this screen. */
  const [failedOn, failed] = useState<ProgramState | null>(null);
  const value =
    profile && program ? remembered(program, profile, today) : undefined;
  const waiting =
    !!profile && !!program && value === undefined && failedOn !== program;

  useEffect(() => {
    if (!waiting || !profile || !program) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void import("@/features/program/plannedTraining")
        .then(({ plannedTraining }) => {
          if (cancelled) return;
          if (remembered(program, profile, today) === undefined)
            remember(
              program,
              profile,
              today,
              plannedTraining({ profile, programState: program, today })
            );
          worked();
        })
        .catch((err) => {
          // The chunk did not load, or the walk failed: no plan is read, and
          // the screens say only what is true without one. Asked again on
          // the next visit, as nothing is remembered.
          logger.error("[plannedTraining] read failed", err);
          if (!cancelled) failed(program);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [waiting, profile, program, today]);

  // A profile with training targets has a plan, so none yet is one still
  // being read.
  const unread =
    !program &&
    !!profile &&
    ((profile.weeklyWorkoutsTarget ?? 0) > 0 ||
      (profile.weeklyRunDaysTarget ?? 0) > 0);
  return { planned: value ?? null, pending: waiting || unread };
}
