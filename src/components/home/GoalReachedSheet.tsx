/**
 * Goal-reached prompt — the moment the nutrition engine acknowledges arrival.
 *
 * The gap this closes (probe sweep 2026-08-05, verifier-confirmed): the
 * nutrition direction was re-resolved ONLY inside a Settings edit session, so
 * a cutter who reached their goal kept the full −550 deficit indefinitely —
 * including through the adaptive-TDEE path, which re-applies the stale signed
 * rate to the learned maintenance estimate. MacroFactor and MFP both surface
 * a "goal reached" moment and ASK; neither silently flips, and neither
 * silently keeps cutting. Asking is also this repo's standing rule: never
 * silently rewrite a user decision.
 *
 * Asked ONCE per goal value (uid- and goal-scoped dismissal): the deadband
 * means weight wobbles in and out of "arrived", and a prompt that re-fires on
 * every wobble is a nag, not a coach. Changing the goal in Settings re-arms
 * the ask for the new goal.
 *
 * "Switch to maintenance" is `switchToMaintenance`, which saves what Settings
 * would, so this sheet cannot drift from it.
 */
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import {
  isBelowDeficitBmi,
  MAINTAIN_DEADBAND_KG,
  type GoalReachedOffer,
} from "@/lib/goalWeightPlan";
import { switchToMaintenance } from "@/lib/switchToMaintenance";
import { formatBodyWeight, resolveBodyWeightUnit } from "@/lib/weightUnits";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

interface GoalReachedSheetProps {
  open: boolean;
  offer: GoalReachedOffer;
  profile: UserProfile;
  uid: string;
  updateProfile: (
    patch: Partial<UserProfile>,
    options?: { throwOnError?: boolean }
  ) => Promise<UpdateProfileResult>;
  /** Fires on ANY resolution — both choices and outside-tap. The caller
   *  persists the once-per-goal dismissal here, so the ask never nags. */
  onResolved: () => void;
}

export default function GoalReachedSheet({
  open,
  offer,
  profile,
  uid,
  updateProfile,
  onResolved,
}: GoalReachedSheetProps) {
  const arrivedWord = offer.storedDirection === "lose" ? "down" : "up";
  const weightUnit = resolveBodyWeightUnit(profile.preferredWeightUnit);
  const goalWeightDisplay = formatBodyWeight(offer.goalWeightKg, weightUnit, {
    stripTrailingZero: true,
  });

  // Nothing asks someone to lose more where no lower goal could be set.
  const lowestGoal =
    offer.storedDirection === "lose" &&
    isBelowDeficitBmi({
      currentKg: offer.currentKg,
      targetKg: offer.goalWeightKg - MAINTAIN_DEADBAND_KG,
      heightCm: profile.heightCm,
    });

  const maintain = async () => {
    await switchToMaintenance({ uid, profile, updateProfile });
    onResolved();
  };

  const keepPlan = async () => {
    onResolved();
  };

  const choices: Choice[] = [
    {
      id: "maintain",
      label: "Switch to maintenance",
      pendingLabel: "Switching…",
      variant: "primary",
      onSelect: maintain,
    },
    {
      id: "keep",
      label: "Keep my current plan",
      variant: "secondary",
      onSelect: keepPlan,
    },
  ];

  return (
    <ChoiceSheet
      open={open}
      // Outside-tap / Escape / swipe resolve as "keep" — the ask is once per
      // goal either way, so dismissing is a decision, not a snooze.
      onClose={onResolved}
      title="You’ve reached your goal weight"
      description={
        lowestGoal
          ? `You set ${goalWeightDisplay} and you’re there. Maintenance calories hold you steady.`
          : `You set ${goalWeightDisplay} and you’re there. Keep pushing ${arrivedWord}, or hold steady at maintenance calories?`
      }
      choices={choices}
      logTag="goalReached"
    />
  );
}
