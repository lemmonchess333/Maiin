import { useEffect, useState } from "react";
import { useUid } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { subscribeProgramState } from "@/lib/programStateStore";
import { normalizeProgramState } from "@/features/program/programTypes";
import { liftsWait, runsAreOff } from "@/lib/runPause";
import type { RunWeekPlan } from "@/lib/plannedRunDays";
import { nextLiftName } from "@/lib/workoutReminderCopy";

/** What the training-day reminder reads of the programme. */
export interface ReminderProgramme {
  /** The next workout as Home's session card names it ("Upper A"). Null
   *  while it loads, with no programme, and for any account but the one
   *  signed in. */
  liftName: string | null;
  /** The plan has taken the runs off (D2): no run day reminds. */
  runsOff: boolean;
  /** The lifts wait on an illness (D2): no day reminds. */
  liftsOff: boolean;
  /** B2: the plan's run weeks: a run day they leave out does not remind. */
  runWeek: RunWeekPlan | null;
}

/**
 * The programme as the training-day reminder reads it. It follows the
 * programme document, so logging a workout or choosing "Make this next"
 * renames the reminders on the next pass, and "It hurts to run" stops the
 * run days' ones.
 */
export function useReminderProgramme(): ReminderProgramme {
  const uid = useUid();
  const [state, setState] = useState<{
    uid: string;
    name: string | null;
    runsOff: boolean;
    liftsOff: boolean;
    runWeek: RunWeekPlan | null;
  } | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeProgramState(
      uid,
      (snap) => {
        const { runDays, runPlan, runWeekHistory } = snap.data ?? {};
        setState({
          uid,
          runWeek: snap.data ? { runDays, runPlan, runWeekHistory } : null,
          name: snap.data
            ? nextLiftName(normalizeProgramState(snap.data))
            : null,
          runsOff: runsAreOff(snap.data?.runPlan?.pause),
          liftsOff: liftsWait(snap.data?.runPlan?.pause),
        });
      },
      (err) => {
        logger.warn("[useReminderProgramme] programme read failed", err);
        setState({
          uid,
          name: null,
          runsOff: false,
          liftsOff: false,
          runWeek: null,
        });
      }
    );
  }, [uid]);
  const own = state && state.uid === uid ? state : null;
  return {
    liftName: own?.name ?? null,
    runsOff: own?.runsOff ?? false,
    liftsOff: own?.liftsOff ?? false,
    runWeek: own?.runWeek ?? null,
  };
}
