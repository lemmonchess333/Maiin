/**
 * "Build up", on Keep fit's card (B7): the plan built again from the week
 * the runner has held (`keepFitFromHeld`), and saved as the lift plan's
 * rebuild is. The goal, the plan's week, the lifts and the history stay.
 */
import type { UserProfile } from "@/lib/auth";
import { keepFitFromHeld } from "./keepFitHold";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import { liftPlanInput, savedLiftPlan } from "./liftPlanInput";
import { configureLiftPlan } from "./liftPlanRebuild";
import { buildPlan } from "./planBuilder";
import type { ProgramState } from "./programTypes";

export async function buildUpKeepFit({
  heldMinutes,
  runs,
  profile,
  programState,
  recentLayoff,
  today,
}: {
  heldMinutes: number;
  runs: readonly DatedRun[];
  profile: UserProfile;
  programState: ProgramState;
  recentLayoff: LayoffClass;
  /** Local "YYYY-MM-DD". */
  today: string;
}): Promise<void> {
  const runningBaseline = keepFitFromHeld(profile, heldMinutes, runs, today);
  if (!runningBaseline) return;
  const saved = savedLiftPlan(profile);
  const plan = buildPlan({
    ...liftPlanInput({
      profile,
      programState,
      saved,
      draft: saved,
      recentLayoff,
      recentRuns: runs,
    }),
    runningBaseline,
  });
  await configureLiftPlan(plan, profile, programState);
}
