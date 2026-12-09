/**
 * The week a session was done in, as Home's week card draws it: its seven
 * days (`weekStripDays`) and its lifts and runs done of those planned
 * (`trainingWeek`, through the layout's own count), for the lift's finish
 * screen (`FinishWeek`).
 *
 * It is Home's chain on what a one-off read hands it: the claim map from
 * the plan's run days and the saved runs that count (`claimMapFor`, as
 * `useClaimMapForProgram` builds it), then the week laid out
 * (`layOutWeek`). So the finish screen and Home cannot draw one week two
 * ways. No Firebase and no React here; `useSessionWeek` reads.
 */
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { layOutWeek } from "@/lib/layOutWeek";
import { claimableRuns, claimMapFor } from "@/lib/runClaims";
import type { SavedRun } from "@/lib/savedRuns";
import { trainingKind } from "@/lib/trainingKind";
import type { WeekCount } from "@/lib/trainingWeek";
import { weekStripDays, type WeekStripDay } from "@/lib/weekStripDays";

export interface SessionWeek {
  /** The week's Monday, "yyyy-MM-dd". */
  weekKey: string;
  /** Monday to Sunday, as Home's strip draws them. */
  days: WeekStripDay[];
  lifts: WeekCount;
  runs: WeekCount;
  /** The plan has running in it (`trainingKind`): its runs are counted
   *  even before the week's first, as Home's week card counts them. */
  runner: boolean;
}

export function sessionWeek({
  weekKey,
  today,
  profile,
  programState,
  workouts,
  runs,
}: {
  weekKey: string;
  /** The day it is read on, "yyyy-MM-dd". */
  today: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
  /** The week's saved lift sessions: each one's id and its day. */
  workouts: readonly { id: string; date: string }[];
  /** The saved runs from the claim window's start (`claimWindowStart`),
   *  so a run that filled an earlier planned day fills that one. */
  runs: readonly SavedRun[];
}): SessionWeek {
  const claimMap = claimMapFor(
    programState?.runDays ?? [],
    claimableRuns(runs),
    programState?.manualCompletions ?? {},
    today
  );
  const week = layOutWeek({
    weekKey,
    today,
    profile,
    programState,
    workouts,
    runs,
    claimMap,
  });
  return {
    weekKey,
    days: weekStripDays(week, today),
    lifts: week.count.lifts,
    runs: { done: week.count.runs.done, planned: week.count.runs.planned },
    runner: trainingKind(profile, programState).runs,
  };
}
