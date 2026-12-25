/**
 * "Build up", on Keep fit's card (B7): the plan built again from the week
 * the runner has held (`keepFitQuestion`), and saved as the lift plan's
 * rebuild is. The goal, the plan's week, the lifts and the history stay, and
 * the week they are in is never made shorter by it: the first week of a
 * starting point is the figure they gave, under the top week they are on.
 */
import type { UserProfile } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import { weekIsOwn } from "./keepFitQuestion";
import { plannedMinutes } from "./sessionDose";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import { liftPlanInput, savedLiftPlan } from "./liftPlanInput";
import { configureLiftPlan } from "./liftPlanRebuild";
import { buildPlan } from "./planBuilder";
import type { ProgramState, ScheduledRunDay } from "./programTypes";
import type { RunningBaseline } from "./runningBaseline";

export async function buildUpKeepFit({
  from,
  runs,
  profile,
  programState,
  recentLayoff,
  today,
}: {
  /** The starting point the question held (`KeepFitQuestion.from`). */
  from: RunningBaseline;
  runs: readonly DatedRun[];
  profile: UserProfile;
  programState: ProgramState;
  recentLayoff: LayoffClass;
  /** Local "YYYY-MM-DD". */
  today: string;
}): Promise<void> {
  // A card left open while the plan was paused asks too late.
  if (!weekIsOwn(programState, today))
    throw new Error("The plan is paused or in a lighter week");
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
    runningBaseline: from,
  });
  const weekKey = localWeekKey(parseLocalDate(today));
  const pace = planningEasyPaceSPerKm(profile.runFitness);
  const thisWeek = (days: readonly ScheduledRunDay[] | undefined) =>
    plannedMinutes(
      (days ?? []).filter((run) => run.weekKey === weekKey),
      pace
    );
  const built = plan.programState;
  if (built && thisWeek(built.runDays) < thisWeek(programState.runDays))
    built.runDays = programState.runDays;
  await configureLiftPlan(plan, profile, programState);
}
