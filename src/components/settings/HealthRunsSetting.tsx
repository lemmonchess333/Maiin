import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import { loadHealthRunSteps, useHealthRuns } from "@/hooks/useHealthRuns";
import { useAuth, useUid } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { addedToast, HEALTH_RUNS_COPY as COPY } from "@/lib/healthRunCopy";
import {
  refreshHealthRuns,
  replaySample,
  turnOffHealthRuns,
} from "@/lib/healthRunFlow";
import { isNativePlatform } from "@/lib/platform";
import { track } from "@/lib/settingsAnalytics";
import { toast } from "@/lib/toast";

const ROW =
  "flex flex-wrap items-center gap-x-3 gap-y-2 p-4 rounded-lg bg-muted chip-edge";
const LABEL = "min-w-[min(100%,8em)] flex-1";

/**
 * Settings, Apple Health: the switch for runs added from Apple Health
 * (Run31). Turning it on is the yes, so it asks iOS for the workouts
 * permission, adds the runs of the last month and keeps adding; turning
 * it off stops that and leaves the runs already added. It is also the
 * only way back after "No thanks", which the app never asks about again.
 *
 * On the web there is no Health to read: the switch is off and says where
 * it works, and "See a sample" puts the sample back on Home.
 */
export default function HealthRunsSetting() {
  const uid = useUid();
  const { profile } = useAuth();
  const runs = useHealthRuns();
  const [busy, setBusy] = useState(false);
  const native = isNativePlatform();

  // The answer may have changed on another phone since this one read it.
  useEffect(() => {
    if (uid && native) void refreshHealthRuns(uid);
  }, [uid, native]);

  const on = runs.phase === "watching";
  const working = busy || runs.phase === "looking" || runs.phase === "adding";
  const here = native && runs.phase !== "unavailable";

  const toggle = async () => {
    if (!uid || working || !here) return;
    haptic("light");
    if (on) {
      turnOffHealthRuns(uid);
      track("settings_toggle_changed", { toggle: "health_runs", value: "off" });
      return;
    }
    setBusy(true);
    try {
      const steps = await loadHealthRunSteps();
      const result = await steps.lookForHealthRuns(uid, {
        weightKg: profile?.weightKg,
        viaSwitch: true,
      });
      if (result.outcome === "busy") return;
      track("settings_toggle_changed", {
        toggle: "health_runs",
        value: result.outcome === "unreadable" ? "on:failed" : "on",
      });
      if (result.outcome === "added") toast.success(addedToast(result.count));
      else if (result.outcome === "none") toast(COPY.onNoneYet);
      else if (result.outcome === "unreadable") toast.error(COPY.unreadable);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={ROW}>
      <div className={LABEL}>
        <p className="text-sm text-foreground">{COPY.settingsLabel}</p>
        <p className="text-xs text-muted-foreground">{COPY.settingsBody}</p>
        {!here && (
          <p className="mt-1 text-xs font-medium text-foreground">
            {native ? COPY.settingsNotHere : COPY.settingsWeb}
          </p>
        )}
        {uid && runs.sample && (
          <Button
            variant="ghost"
            className="-ml-3 mt-1"
            onClick={() => {
              haptic("light");
              replaySample(uid);
              toast(COPY.settingsSampleShown);
            }}
          >
            {COPY.settingsSample}
          </Button>
        )}
      </div>
      <Toggle
        className="ml-auto"
        checked={on}
        label={COPY.settingsLabel}
        disabled={!uid || !here || working}
        onChange={() => void toggle()}
      />
    </div>
  );
}
