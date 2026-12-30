import PhotoChoiceCards, {
  type PhotoChoice,
} from "@/components/program/PhotoChoiceCards";
import { rollingPlanLine } from "@/features/program/keepFitHold";
import type { RunningBaseline } from "@/features/program/runningBaseline";
import {
  ROLLING_GOALS,
  ROLLING_GOAL_NAMES,
  type RollingGoal,
} from "@/features/program/rollingPlan";
import type { DistanceUnit } from "@/lib/distanceUnits";
import {
  ROLLING_GOAL_PHOTO_FOCUS,
  ROLLING_GOAL_PHOTOS,
} from "@/lib/planPhotos";

const choicesFor = (
  runningBaseline: RunningBaseline | null,
  unit: DistanceUnit
): PhotoChoice<RollingGoal>[] =>
  ROLLING_GOALS.map((goal) => ({
    value: goal,
    label: ROLLING_GOAL_NAMES[goal],
    fact: rollingPlanLine(goal, runningBaseline, unit),
    photo: ROLLING_GOAL_PHOTOS[goal],
    focus: ROLLING_GOAL_PHOTO_FOCUS[goal],
  }));

/**
 * The goals of a plan with no race date (Run24 (3), deep dive D7), one
 * photograph card each with what its weeks hold, as setup and the run plan
 * editor offer them. A plan with no date is free on every account: only
 * half, marathon and ultra race plans are Pro after their first week
 * (`racePlanLocked`).
 */
export default function RollingGoalPicker({
  value,
  runningBaseline,
  unit,
  onChange,
}: {
  value: RollingGoal;
  /** The running the plan would start from: Keep fit says what it does
   *  without any (`rollingPlanLine`). */
  runningBaseline: RunningBaseline | null;
  unit: DistanceUnit;
  onChange: (goal: RollingGoal) => void;
}) {
  return (
    <PhotoChoiceCards<RollingGoal>
      ariaLabel="Plan goal"
      selectionRole="button"
      options={choicesFor(runningBaseline, unit)}
      value={value}
      onChange={onChange}
    />
  );
}
