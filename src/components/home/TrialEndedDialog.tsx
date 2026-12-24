import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import type { RacePlanAfterPro } from "@/lib/racePlanAccess";

/**
 * TrialEndedDialog — the one-time prompt on Home when the 7-day trial
 * lapses.
 *
 * Says what actually changed, in the house register, and what has not. What
 * stops is what this person had of it: meals read with AI, photos, labels
 * and typed ones alike (a typed meal is read on the phone from that day;
 * the dialog said typing worked as before); the calorie target, only once
 * it had started to adapt (`targetAdapted`: it needs 14 days of weigh-ins,
 * so naming it to most of a 7-day trial named a loss they never had, owner,
 * Q67, 13 Nov 2026); the training-day macros, only where theirs moved; and
 * a long race plan, now or when its free first week is over. The dialog
 * shows once, so a plan that locks next Monday is said here or never.
 * Performance insights are NOT on the list: they are free (Sub2), and a
 * popup that names a free feature as the reason to pay is the
 * paywall-honesty failure in one sentence.
 *
 * "Keep Pro" lands on the offer page rather than a price list — the
 * product, then the plans. Home owns the surface-coordinator slot and
 * the `trialExpiryPromptShown` write; this is the presentation only.
 */
interface Props {
  onDismiss: () => void;
  onKeep: () => void;
  /** Whether the adaptive target ever set a number for this person. */
  targetAdapted: boolean;
  /** Whether Pro moved their macros on training days (`trainingDayMacros`). */
  macrosShifted?: boolean;
  /** What the end of Pro does to a half, marathon or ultra plan. */
  racePlan?: RacePlanAfterPro;
}

const RACE_LINE = {
  locked: (race: string) =>
    `Your ${race} plan is paused. Race day and recovery stay free.`,
  first_week: (race: string) =>
    `Your ${race} plan is free until the end of its first week. After that it is part of Pro. Race day and recovery stay free.`,
};

export default function TrialEndedDialog({
  onDismiss,
  onKeep,
  targetAdapted,
  macrosShifted = false,
  racePlan = null,
}: Props) {
  const changed = [
    "Reading meals with AI is paused, for photos, labels and typed meals.",
    targetAdapted && "Your calorie target is back to the formula’s number.",
    macrosShifted && "Your macros are the same every day again.",
    racePlan && RACE_LINE[racePlan.state](racePlan.race),
  ].filter(Boolean);
  const kept = `Typed meals are read on your phone. Search, barcode scanning${
    racePlan ? ", lifting and free runs" : " and your programme"
  } work as before.`;
  /* The shared dialog: focus moves in (to Not now) and stays there,
     Escape and the device's Back mean Not now, and focus goes back where
     it was. Home mounts this only while the prompt is due. */
  return (
    <Dialog
      open
      onClose={onDismiss}
      labelledBy="trial-ended-title"
      size="md"
      className="p-6"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="size-5 text-primary" aria-hidden="true" />
          <p
            id="trial-ended-title"
            className="text-base font-semibold text-foreground"
          >
            Your free trial has ended
          </p>
        </div>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{changed.join(" ")}</p>
          <p>{kept}</p>
        </div>
        <div className="flex gap-3">
          <Button
            variant="ghost"
            className="flex-1 text-muted-foreground"
            onClick={onDismiss}
          >
            Not now
          </Button>
          <Button
            variant="primary"
            className="flex-1 font-bold"
            onClick={onKeep}
          >
            Keep Pro
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
