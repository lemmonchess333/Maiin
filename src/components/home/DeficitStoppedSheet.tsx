/**
 * What Home says, once, after a weigh-in under a BMI of 18.5 moved a loss to
 * maintenance (`weighInProfilePatch`). Not the goal-reached question, which
 * a person may have answered at a higher weight: this one has nothing to
 * choose, only what changed, where help is, and that a slip of the finger is
 * put right by the right weight (`weightEntry.ts`).
 */
import { ChoiceSheet } from "@/components/ui/ChoiceSheet";
import { BeatSupportLink } from "@/components/nutrition/DeficitBmiNotice";
import { MIN_DEFICIT_BMI } from "@/lib/goalWeightPlan";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

export default function DeficitStoppedSheet({
  open,
  target,
  manual,
  onClose,
}: {
  open: boolean;
  /** The everyday target in force now. */
  target: number;
  /** Whether the person set that target themselves: it is left alone. */
  manual: boolean;
  onClose: () => void;
}) {
  const kcal = `${formatCalories(target)} ${CALORIE_UNIT}`;
  return (
    <ChoiceSheet
      open={open}
      onClose={onClose}
      title="Your plan is now at maintenance"
      description={`Tropos does not set a calorie deficit below a BMI of ${MIN_DEFICIT_BMI}. ${
        manual
          ? `The ${kcal} target you set yourself stays until you change it in Settings.`
          : `Your daily target is now ${kcal}.`
      } If you typed the wrong weight, correct it and your old plan comes back.`}
      choices={[
        { id: "ok", label: "OK", variant: "primary", onSelect: async () => {} },
      ]}
      logTag="deficitStopped"
    >
      <div className="text-center text-sm">
        <BeatSupportLink />
      </div>
    </ChoiceSheet>
  );
}
