import { useState } from "react";
import { AccountChangedError } from "@/lib/accountCall";
import { Button } from "@/components/ui/Button";
import type { KeepFitQuestion } from "@/features/program/keepFitQuestion";
import type { DatedRun, LayoffClass } from "@/features/program/layoffDetection";
import type { ProgramState } from "@/features/program/programTypes";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useAuth, type UserProfile } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { scopedKey } from "@/lib/localStore";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";

/**
 * Keep fit's question (B7): a regular runner who has held the plan's top
 * week for a month (`keepFitQuestion`) is asked whether to build from
 * there. Build up starts the plan again from the running they have held;
 * Stay here keeps the plan as it is, and is asked once for each starting
 * point, by this account on this device. Nothing changes until they choose.
 */
export default function KeepFitHeld({
  question: { heldMinutes, from },
  runs,
  profile,
  programState,
  recentLayoff,
  today,
}: {
  question: KeepFitQuestion;
  runs: readonly DatedRun[];
  profile: UserProfile;
  programState: ProgramState;
  recentLayoff: LayoffClass;
  /** Local "YYYY-MM-DD". */
  today: string;
}) {
  const { refreshProfile } = useAuth();
  const { dismissed, dismiss } = useDismissOnce(
    scopedKey(
      `tropos-keep-fit-held:${profile.runningBaseline?.confirmedAt ?? ""}`,
      profile.uid
    )
  );
  const [saving, setSaving] = useState(false);
  if (dismissed) return null;

  async function buildUp() {
    if (saving) return;
    haptic();
    setSaving(true);
    try {
      // The plan builder loads with the tap.
      const { buildUpKeepFit } =
        await import("@/features/program/keepFitBuild");
      await buildUpKeepFit({
        from,
        runs,
        profile,
        programState,
        recentLayoff,
        today,
      });
      await refreshProfile().catch((error) => {
        // Saved on the server already: the next read shows it.
        logger.warn("[KeepFitHeld] built but profile refresh failed", error);
      });
      toast.success("Your plan builds from here");
    } catch (error) {
      if (error instanceof AccountChangedError) return;
      logger.error("[KeepFitHeld] build up failed", error);
      const { planSaveRejection } =
        await import("@/features/program/liftPlanRebuild");
      const rejection = planSaveRejection(
        error,
        "Your plan changed. Check it and try again."
      );
      if (rejection.refresh)
        await refreshProfile().catch((err) =>
          logger.warn("Plan refresh failed", err)
        );
      toast.error(rejection.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">
        You’ve held{" "}
        <span className="whitespace-nowrap">
          <span className="font-mono tabular-nums">{heldMinutes}</span> min
        </span>{" "}
        a week for a month. Build from here?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="flex-1 basis-28"
          loading={saving}
          onClick={() => void buildUp()}
        >
          Build up
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1 basis-28"
          disabled={saving}
          onClick={() => {
            haptic();
            dismiss();
          }}
        >
          Stay here
        </Button>
      </div>
    </div>
  );
}
