/**
 * Whether "Rebuild my plan" would change anything (D3).
 *
 * The plan already eases a week for someone back from a break
 * (`rebuiltOnReturn`), so for most of them the rebuild gave back the same
 * runs, and the sheet that offered it promised a change that never came.
 * This works out the week the button would save (`rebuiltFromToday`, what
 * `realignRacePlan` writes) and compares it with the week on the plan.
 *
 * It loads the engine, so it lives with the sheet and Train, which hold it
 * already; the review reads it through a dynamic import.
 */
import type { UserProfile } from "@/lib/auth";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import type { ProgramState } from "./programTypes";
import { rebuiltFromToday, sameRuns } from "./weekRollover";

/**
 * True when a rebuild from today gives this week other runs. True, too,
 * where it can't be told yet: without a plan or the runs, the button stays.
 */
export function rebuildChangesWeek(input: {
  profile: UserProfile | null | undefined;
  programState: ProgramState | null | undefined;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null | undefined;
  /** Local "YYYY-MM-DD". */
  today: string;
}): boolean {
  const { profile, programState, recentLayoff, recentRuns, today } = input;
  if (!profile || !programState?.runPlan || !recentRuns) return true;
  const rebuilt = rebuiltFromToday(
    programState,
    profile,
    today,
    recentLayoff,
    recentRuns
  );
  return !!rebuilt && !sameRuns(rebuilt.runDays, programState.runDays);
}
