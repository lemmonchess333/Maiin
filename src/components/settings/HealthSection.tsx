import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { HeartPulse } from "lucide-react";
import AccordionSection from "@/components/AccordionSection";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import HealthRunsSetting from "@/components/settings/HealthRunsSetting";
import {
  SettingsGroup,
  SettingsItem,
  SettingsRow,
} from "@/components/settings/SettingsList";
import { Toggle } from "@/components/ui/Toggle";
import { Skeleton } from "@/components/LoadingSkeleton";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { useUid } from "@/lib/auth";
import { useSteps } from "@/hooks/useSteps";
import { useConnectedTrainingPrefs } from "@/hooks/useConnectedTrainingPrefs";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";
import {
  isWatchRunLocallyDisabled,
  isWorkoutExportLocallyDisabled,
  setWatchRunLocallyDisabled,
  setWorkoutExportLocallyDisabled,
} from "@/lib/connectedTrainingPrefs";
import {
  getWorkoutWriteAuthorization,
  isWorkoutWriteAvailable,
  openHealthSettings,
  requestWorkoutWritePermission,
} from "@/lib/healthKit";
import {
  getWatchRunStatus,
  setWatchRunEnabled,
  subscribeWatchRunConnection,
  type WatchRunStatus,
} from "@/lib/watchRunBridge";
import { isNativePlatform } from "@/lib/platform";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";

/** Apple Health choices remain independent: steps, runs added from
 *  Health (Run31), Watch HR, and export. A build without connected
 *  training (every standard build) shows steps and runs, plus any Apple
 *  Health cleanup a pilot build left waiting. */
export default function HealthSection({
  inline = false,
}: {
  inline?: boolean;
}) {
  const uid = useUid();
  const { status, steps, connect, pending } = useSteps();
  const connected = status === "connected" || status === "ambiguous";
  const { prefs, loading, failed, update, retry } = useConnectedTrainingPrefs();
  const watchLocallyDisabled = isWatchRunLocallyDisabled(uid ?? "");
  const [watch, setWatch] = useState<WatchRunStatus | null>(null);
  const [writeAvailable, setWriteAvailable] = useState<boolean | null>(null);
  const [writeAuthorization, setWriteAuthorization] = useState<
    "authorized" | "denied" | "notDetermined" | "unavailable" | null
  >(null);
  const [pendingExports, setPendingExports] = useState(0);
  const [busy, setBusy] = useState<"watch" | "export" | "permission" | null>(
    null
  );
  const permissionBusyRef = useRef(false);
  const syncAttempted = useRef<string | null>(null);
  const currentUid = useRef(uid);
  useLayoutEffect(() => {
    currentUid.current = uid;
  }, [uid]);

  const refresh = useCallback(async () => {
    const [watchStatus, exportAvailable, authorization] = await Promise.all([
      getWatchRunStatus(),
      isWorkoutWriteAvailable(),
      getWorkoutWriteAuthorization(),
    ]);
    if (currentUid.current !== uid) return;
    setWatch(watchStatus);
    setWriteAvailable(exportAvailable);
    setWriteAuthorization(authorization);
    // Cleanup remains visible if a later release disables new Watch exports.
    if (uid && isNativePlatform()) {
      const { pendingHealthWorkoutExports } =
        await import("@/lib/healthWorkoutExport");
      if (currentUid.current !== uid) return;
      setPendingExports(pendingHealthWorkoutExports(uid).length);
    } else {
      setPendingExports(0);
    }
  }, [uid]);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh reads native capability asynchronously
    void refresh();
    void subscribeWatchRunConnection((next) => {
      if (active) setWatch(next);
    }).then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // The account's consent and this phone's native switch must agree. A failed
  // account read fails closed, and each account/choice is applied only once.
  useEffect(() => {
    if (loading || !watch?.available || busy) return;
    const shouldEnable =
      CONNECTED_TRAINING_RELEASED &&
      !!uid &&
      !failed &&
      prefs.useWatchForRuns &&
      !watchLocallyDisabled;
    const key = `${uid ?? "signed-out"}:${shouldEnable}`;
    if (watch.enabled === shouldEnable || syncAttempted.current === key) return;
    syncAttempted.current = key;
    void setWatchRunEnabled(shouldEnable).then(() => refresh());
  }, [
    busy,
    failed,
    loading,
    prefs.useWatchForRuns,
    refresh,
    uid,
    watch,
    watchLocallyDisabled,
  ]);

  const watchReady = Boolean(
    CONNECTED_TRAINING_RELEASED &&
    watch?.available &&
    watch.paired &&
    watch.installed
  );
  const watchEnabled = Boolean(
    CONNECTED_TRAINING_RELEASED &&
    prefs.useWatchForRuns &&
    watch?.enabled &&
    !watchLocallyDisabled
  );
  const watchStatusText = !watch
    ? "Connecting"
    : !watch.available
      ? "Not available here"
      : !watch.paired
        ? "No paired Apple Watch"
        : !watch.installed
          ? "Watch app not installed"
          : !watchEnabled
            ? "Off"
            : !watch.reachable
              ? "Connection lost"
              : watch.activeSessionId
                ? "Active run"
                : watch.activeLiftSessionId
                  ? "Active workout"
                  : "Ready";
  const showPendingExports = isNativePlatform() && pendingExports > 0;

  const handleWatchToggle = async () => {
    if (
      !CONNECTED_TRAINING_RELEASED ||
      !uid ||
      busy ||
      loading ||
      failed ||
      !watch
    )
      return;
    const next = !watchEnabled;
    if (next && !watchReady) return;
    haptic("light");
    setBusy("watch");
    try {
      if (next) {
        // Keep the old off choice through a failed or interrupted enable.
        // Only a fully saved, native-enabled explicit tap retires the veto.
        if (!setWatchRunLocallyDisabled(uid, true)) {
          toast.error(
            "Couldn’t remember your Watch choice. Free device storage and try again."
          );
          return;
        }
        if (!(await update("useWatchForRuns", true))) {
          toast.error("Couldn’t save your Watch setting. Try again.");
          return;
        }
        if (!(await setWatchRunEnabled(true))) {
          syncAttempted.current = `${uid}:true`;
          await update("useWatchForRuns", false);
          trackSettingsEvent("settings_toggle_changed", {
            toggle: "watch_runs",
            value: "on:failed",
          });
          toast.error("Couldn’t connect your Watch. Try again.");
          return;
        }
        if (!setWatchRunLocallyDisabled(uid, false)) {
          await setWatchRunEnabled(false);
          toast.error("Couldn’t remember your Watch choice. Try again.");
          return;
        }
        trackSettingsEvent("settings_toggle_changed", {
          toggle: "watch_runs",
          value: "on",
        });
      } else {
        // Persist the device-level veto before changing native state. A
        // failed account write must never silently turn this Watch back on.
        if (!setWatchRunLocallyDisabled(uid, true)) {
          toast.error(
            "Couldn’t remember your Watch choice. Free device storage and try again."
          );
          return;
        }
        if (!(await setWatchRunEnabled(false))) {
          toast.error("Couldn’t turn off Apple Watch. Try again.");
          return;
        }
        trackSettingsEvent("settings_toggle_changed", {
          toggle: "watch_runs",
          value: "off",
        });
        if (!(await update("useWatchForRuns", false))) {
          toast.error(
            "Apple Watch is off here, but the setting could not sync."
          );
        }
      }
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const handleExportToggle = async () => {
    if (
      !CONNECTED_TRAINING_RELEASED ||
      busy ||
      loading ||
      failed ||
      !writeAvailable
    )
      return;
    const exportEnabled =
      prefs.saveWorkoutsToHealth &&
      !!uid &&
      !isWorkoutExportLocallyDisabled(uid);
    const next = !exportEnabled;
    haptic("light");
    setBusy("export");
    try {
      if (next && !(await requestWorkoutWritePermission())) {
        await refresh();
        toast.error("Allow Tropos to add workouts in Apple Health settings.");
        return;
      }
      if (!next && uid) setWorkoutExportLocallyDisabled(uid, true);
      if (!(await update("saveWorkoutsToHealth", next))) {
        toast.error("Couldn’t save your Apple Health choice. Try again.");
        return;
      }
      if (next && uid && !setWorkoutExportLocallyDisabled(uid, false)) {
        toast.error(
          "Your choice saved, but workout export needs a retry here."
        );
      }
      if (uid && isNativePlatform()) {
        const { reconcilePendingHealthExports } =
          await import("@/lib/healthWorkoutExport");
        await reconcilePendingHealthExports(uid);
      }
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const retryExports = async () => {
    if (!uid || busy) return;
    haptic("light");
    setBusy("export");
    try {
      const { reconcilePendingHealthExports } =
        await import("@/lib/healthWorkoutExport");
      await reconcilePendingHealthExports(uid);
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <AccordionSection
      inline={inline}
      icon={<HeartPulse className="size-5 text-primary" />}
      title="Apple Health"
      subtitle={
        CONNECTED_TRAINING_RELEASED
          ? "Steps, runs, Apple Watch, workout export"
          : "Steps, and runs from Apple Health"
      }
    >
      <SettingsGroup title="Steps">
        {pending && (
          <SettingsItem>
            <Skeleton className="h-[2.625rem] w-full rounded-lg" />
          </SettingsItem>
        )}
        {!pending && status === "unavailable" && (
          <SettingsRow
            label="Not available here"
            description="Step tracking uses Apple Health, available in the Tropos iOS app."
          />
        )}
        {!pending && status === "unprompted" && (
          <SettingsRow
            label="Connect Apple Health"
            description="With Pro, Food checks your activity level against a week of your steps."
            trailing={
              <Button
                variant="primary"
                onClick={() => {
                  haptic("light");
                  void connect();
                }}
              >
                Connect
              </Button>
            }
          />
        )}
        {!pending && connected && (
          <SettingsRow
            label="Apple Health connected"
            description="Steps refresh when you open Tropos."
            value={
              <span className="font-semibold text-foreground">
                {(steps ?? 0).toLocaleString()}
              </span>
            }
          />
        )}
      </SettingsGroup>
      {!pending && status === "ambiguous" && (
        <Banner
          variant="warning"
          title="No steps yet"
          description="If your steps stay at zero, allow Tropos to read steps in Settings → Health → Data Access & Devices → Tropos."
          action={
            <Button
              variant="secondary"
              onClick={() => void openHealthSettings()}
            >
              Open Settings
            </Button>
          }
        />
      )}

      <SettingsGroup title="Runs">
        <HealthRunsSetting />
      </SettingsGroup>

      {CONNECTED_TRAINING_RELEASED && (
        <SettingsGroup
          title="Apple Watch"
          footer={
            <>
              {watch && !watch.available && (
                <span className="block">
                  {isNativePlatform()
                    ? "Apple Watch companion needs a supported Tropos iPhone app and a paired Watch."
                    : "Apple Watch companion is available in the Tropos iPhone app."}
                </span>
              )}
              {watch?.available && !watch.paired && (
                <span className="block">
                  Pair an Apple Watch with this iPhone, then return here.
                </span>
              )}
              {watch?.available && watch.paired && !watch.installed && (
                <span className="block">
                  Install Tropos on your Apple Watch using the Watch app on
                  iPhone.
                </span>
              )}
              {watchEnabled && (
                <span className="block">
                  No heart rate yet? Check Settings → Health → Data Access &amp;
                  Devices → Tropos. Apple does not disclose whether a heart rate
                  read was denied.
                </span>
              )}
            </>
          }
        >
          <SettingsRow
            label="Use Apple Watch"
            description="The iPhone owns your session. During runs the Watch shows pace, distance, heart rate and steps; during workouts it logs sets and times rest."
            trailing={
              <Toggle
                checked={watchEnabled}
                label="Use Apple Watch"
                disabled={
                  loading ||
                  failed ||
                  !!busy ||
                  !uid ||
                  !watch ||
                  (!watchEnabled && !watchReady)
                }
                onChange={() => void handleWatchToggle()}
              />
            }
          >
            <span className="mt-1 block text-xs font-medium text-foreground">
              {watchStatusText}
            </span>
          </SettingsRow>
        </SettingsGroup>
      )}

      {(CONNECTED_TRAINING_RELEASED || showPendingExports) && (
        <div className="space-y-2">
          {CONNECTED_TRAINING_RELEASED && (
            <>
              <SettingsGroup title="Save workouts">
                <SettingsRow
                  label="Save workouts to Apple Health"
                  description="Add a completed Tropos run to Apple Health after it syncs. This choice is separate from Watch heart rate."
                  trailing={
                    <Toggle
                      checked={
                        writeAvailable === true &&
                        prefs.saveWorkoutsToHealth &&
                        !!uid &&
                        !isWorkoutExportLocallyDisabled(uid)
                      }
                      label="Save workouts to Apple Health"
                      disabled={loading || failed || !!busy || !writeAvailable}
                      onChange={() => void handleExportToggle()}
                    />
                  }
                >
                  {writeAvailable === false && (
                    <span className="mt-1 block text-xs font-medium text-foreground">
                      Not available here
                    </span>
                  )}
                  {writeAvailable === true &&
                    prefs.saveWorkoutsToHealth &&
                    !!uid &&
                    !isWorkoutExportLocallyDisabled(uid) && (
                      <span className="mt-1 block text-xs font-medium text-foreground">
                        {writeAuthorization === "authorized"
                          ? "Ready to save synced runs"
                          : "Apple Health access needs attention"}
                      </span>
                    )}
                </SettingsRow>
              </SettingsGroup>
              {writeAvailable === true &&
                prefs.saveWorkoutsToHealth &&
                !!uid &&
                !isWorkoutExportLocallyDisabled(uid) &&
                writeAuthorization !== "authorized" &&
                writeAuthorization !== null && (
                  <Banner
                    variant={
                      writeAuthorization === "denied" ? "warning" : "neutral"
                    }
                    title="Workout access needs attention"
                    description={
                      writeAuthorization === "denied"
                        ? "Allow Tropos to add workouts in Settings → Health → Data Access & Devices → Tropos. Runs remain saved in Tropos."
                        : "This iPhone has not confirmed permission to add workouts to Apple Health. Runs remain saved in Tropos."
                    }
                    action={
                      <Button
                        variant="secondary"
                        loading={busy === "permission"}
                        disabled={busy !== null}
                        onClick={async () => {
                          if (permissionBusyRef.current) return;
                          permissionBusyRef.current = true;
                          haptic("light");
                          setBusy("permission");
                          try {
                            if (writeAuthorization === "notDetermined") {
                              const granted =
                                await requestWorkoutWritePermission();
                              if (granted && uid && isNativePlatform()) {
                                const { reconcilePendingHealthExports } =
                                  await import("@/lib/healthWorkoutExport");
                                await reconcilePendingHealthExports(uid);
                              }
                              await refresh();
                            } else {
                              await openHealthSettings();
                            }
                          } catch {
                            toast.error(
                              "Couldn’t update Apple Health access. Try again."
                            );
                          } finally {
                            permissionBusyRef.current = false;
                            setBusy(null);
                          }
                        }}
                      >
                        {writeAuthorization === "notDetermined"
                          ? "Allow access"
                          : "Open Settings"}
                      </Button>
                    }
                  />
                )}
            </>
          )}
          {showPendingExports && (
            <SettingsGroup>
              <SettingsItem className="space-y-3">
                <div>
                  <p className="text-base font-medium text-foreground">
                    {pendingExports} Apple Health{" "}
                    {pendingExports === 1 ? "update" : "updates"} pending
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Check your connection and Apple Health access, then retry. A
                    run already saved in Tropos stays saved while this waits.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={!!busy}
                    onClick={() => void retryExports()}
                  >
                    Try again
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => void openHealthSettings()}
                  >
                    Open Settings
                  </Button>
                </div>
              </SettingsItem>
            </SettingsGroup>
          )}
        </div>
      )}

      {CONNECTED_TRAINING_RELEASED && failed && (
        <Banner
          variant="neutral"
          title="Couldn’t load your connected training choices."
          action={
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          }
        />
      )}
    </AccordionSection>
  );
}
