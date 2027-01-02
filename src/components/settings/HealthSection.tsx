import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";
import { HeartPulse, Watch } from "lucide-react";
import AccordionSection from "@/components/AccordionSection";
import { RunIcon, WalkIcon } from "@/components/icons/TroposIcons";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ProPill from "@/components/ui/ProPill";
import HealthRunsSetting from "@/components/settings/HealthRunsSetting";
import HealthWaitingCard, {
  type HealthWriteAccess,
} from "@/components/settings/HealthWaitingCard";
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
import { useBodySignalsAccess } from "@/hooks/useBodySignals";
import { useSteps } from "@/hooks/useSteps";
import { useConnectedTrainingPrefs } from "@/hooks/useConnectedTrainingPrefs";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";
import { HEALTH_WORKOUT_EXPORT_RELEASED } from "@/lib/healthWorkoutExportRelease";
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
import { HEALTH_RUNS_COPY } from "@/lib/healthRunCopy";
import { HEALTH_SETTINGS_PATH } from "@/lib/healthSettingsPath";
import { isNativePlatform } from "@/lib/platform";
import { useSubscription } from "@/lib/subscription";
import { track as trackSettingsEvent } from "@/lib/settingsAnalytics";

/**
 * Settings → Apple Health, in two directions (§14ba). From Apple Health:
 * steps, runs added as they arrive (Run31), and sleep and heart, which are
 * Pro and were asked for on Home alone. To Apple Health: the runs Tropos
 * records, then the Apple Watch. Each is its own choice.
 *
 * A standard build shows the first direction and the export choice. The
 * Watch companion stays off until its own release. Cleanup a later build
 * left waiting is the card at the top (`HealthWaitingCard`).
 *
 * iOS never says whether reading was refused, so a day of no steps is
 * "None yet today" and where to look, never "denied". It does say for
 * writing.
 */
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
  const { isPro } = useSubscription();
  const navigate = useNavigate();
  const body = useBodySignalsAccess(isPro);
  /** What is waiting to reach Apple Health, and, once nothing is, whether
   *  the runs that were waiting got there. */
  const [pendingExports, setPendingExports] = useState<
    Array<{ runId: string; status: "pending" | "pending-delete" | "blocked" }>
  >([]);
  const [added, setAdded] = useState(false);
  const waitingAdds = useRef<string[]>([]);
  const [busy, setBusy] = useState<"watch" | "export" | "permission" | null>(
    null
  );
  const permissionBusyRef = useRef(false);
  const syncAttempted = useRef<string | null>(null);
  const currentUid = useRef(uid);
  useLayoutEffect(() => {
    currentUid.current = uid;
  }, [uid]);

  /** Reads everything again, and answers with what still waits. */
  const refresh = useCallback(async () => {
    const [watchStatus, exportAvailable, authorization] = await Promise.all([
      getWatchRunStatus(),
      isWorkoutWriteAvailable(),
      getWorkoutWriteAuthorization(),
    ]);
    const nothing = { pending: 0, authorization };
    if (currentUid.current !== uid) return nothing;
    setWatch(watchStatus);
    setWriteAvailable(exportAvailable);
    setWriteAuthorization(authorization);
    // Cleanup remains visible if a later release disables new Watch exports.
    if (uid && isNativePlatform()) {
      const { healthWorkoutsExported, pendingHealthWorkoutExports } =
        await import("@/lib/healthWorkoutExport");
      if (currentUid.current !== uid) return nothing;
      const pending = pendingHealthWorkoutExports(uid);
      setAdded(healthWorkoutsExported(uid, waitingAdds.current));
      if (pending.length > 0)
        waitingAdds.current = pending
          .filter((item) => item.status !== "pending-delete")
          .map((item) => item.runId);
      setPendingExports(pending);
      return { pending: pending.length, authorization };
    }
    setPendingExports([]);
    return nothing;
  }, [uid]);

  /** Sends what is waiting, then reads what is left. */
  const sendWaiting = useCallback(async () => {
    if (!uid) return;
    setBusy("export");
    try {
      const { reconcilePendingHealthExports } =
        await import("@/lib/healthWorkoutExport");
      await reconcilePendingHealthExports(uid);
      await refresh();
    } finally {
      setBusy(null);
    }
  }, [refresh, uid]);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void refresh();
    void subscribeWatchRunConnection((next) => {
      if (active) setWatch(next);
    }).then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    });
    /* Coming back from iPhone Settings with access given, what was waiting
       goes by itself: nobody comes back to tap Try again. */
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void refresh().then(({ pending, authorization }) => {
        if (active && pending > 0 && authorization !== "denied")
          void sendWaiting();
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, sendWaiting]);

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
                  : "Ready for your next session";
  const exportOn =
    HEALTH_WORKOUT_EXPORT_RELEASED &&
    writeAvailable === true &&
    prefs.saveWorkoutsToHealth &&
    !!uid &&
    !isWorkoutExportLocallyDisabled(uid);
  const access: HealthWriteAccess =
    writeAuthorization === "authorized"
      ? "ok"
      : writeAuthorization === "denied"
        ? "denied"
        : writeAuthorization === "notDetermined"
          ? "ask"
          : "unknown";
  const accessMissing =
    exportOn && writeAuthorization !== null && access !== "ok";
  const removes = pendingExports.filter(
    (item) => item.status === "pending-delete"
  ).length;
  const adds = pendingExports.length - removes;
  const waiting = pendingExports.length > 0 || accessMissing;
  /* With the choice turned off, runs stop waiting because they will not go,
     which is no news to tick. A removal goes whatever the choice. */
  const [onlyRemovals, setOnlyRemovals] = useState(false);
  const removalsNow = removes > 0 && adds === 0;
  if (waiting && onlyRemovals !== removalsNow) setOnlyRemovals(removalsNow);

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
      !HEALTH_WORKOUT_EXPORT_RELEASED ||
      busy ||
      loading ||
      failed ||
      !writeAvailable
    )
      return;
    const next = !exportOn;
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

  const allowWriting = async () => {
    if (permissionBusyRef.current) return;
    permissionBusyRef.current = true;
    haptic("light");
    setBusy("permission");
    try {
      const granted = await requestWorkoutWritePermission();
      await refresh();
      if (granted && isNativePlatform()) await sendWaiting();
    } catch {
      toast.error("Couldn’t update Apple Health access. Try again.");
    } finally {
      permissionBusyRef.current = false;
      setBusy(null);
    }
  };

  const openSettings = () => {
    haptic("light");
    void openHealthSettings();
  };
  const native = isNativePlatform();

  return (
    <AccordionSection
      inline={inline}
      icon={<HeartPulse className="size-5 text-primary" />}
      title="Apple Health"
      subtitle={
        CONNECTED_TRAINING_RELEASED && HEALTH_WORKOUT_EXPORT_RELEASED
          ? "Steps, runs, Apple Watch, workout export"
          : CONNECTED_TRAINING_RELEASED
            ? "Steps, runs, Apple Watch"
            : HEALTH_WORKOUT_EXPORT_RELEASED
              ? "Steps, runs, workout export"
              : "Steps, and runs from Apple Health"
      }
    >
      <HealthWaitingCard
        adds={adds}
        removes={removes}
        access={access}
        waiting={waiting}
        settled={exportOn || onlyRemovals}
        added={added}
        sending={busy === "export" || busy === "permission"}
        disabled={!!busy}
        onOpenSettings={openSettings}
        onAllow={() => void allowWriting()}
        onRetry={() => {
          if (busy) return;
          haptic("light");
          void sendWaiting();
        }}
      />

      <SettingsGroup
        title="From Apple Health"
        footer={HEALTH_RUNS_COPY.settingsRule}
      >
        {pending ? (
          <SettingsItem className="flex min-h-[68px] items-center gap-3">
            <Skeleton className="size-[40px] shrink-0 rounded-full" />
            <Skeleton className="h-[2.25rem] w-1/2 rounded-lg" />
          </SettingsItem>
        ) : (
          <SettingsRow
            icon={WalkIcon}
            tone="body"
            label="Steps"
            description={
              status === "unavailable"
                ? native
                  ? "Not available here"
                  : "In the Tropos iPhone app"
                : status === "unprompted"
                  ? "To check your activity level"
                  : status === "ambiguous"
                    ? "None yet today"
                    : "So far today"
            }
            value={
              connected ? (
                <span className="font-figure text-h3 font-bold text-foreground tabular-nums">
                  {(steps ?? 0).toLocaleString()}
                </span>
              ) : undefined
            }
            trailing={
              status === "unprompted" ? (
                <Button
                  size="sm"
                  aria-label="Connect steps"
                  onClick={() => {
                    haptic("light");
                    void connect();
                  }}
                >
                  Connect
                </Button>
              ) : undefined
            }
          />
        )}
        <HealthRunsSetting />
        {native && status !== "unavailable" && (
          <SettingsRow
            icon={HeartPulse}
            label={
              <span className="flex flex-wrap items-center gap-x-2">
                Sleep and heart <ProPill />
              </span>
            }
            description={
              isPro && body.asked
                ? "For your readiness. Stays on this phone"
                : "For your readiness"
            }
            onClick={
              isPro ? undefined : () => navigate("/upgrade?from=settings")
            }
            trailing={
              body.canConnect ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label="Connect sleep and heart"
                  onClick={() => {
                    haptic("light");
                    void body.connect();
                  }}
                >
                  Connect
                </Button>
              ) : undefined
            }
          />
        )}
      </SettingsGroup>

      {!pending && status === "ambiguous" && (
        <Card tone="flat">
          <p className="text-base font-bold">Expecting steps here?</p>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            Your iPhone doesn’t tell Tropos whether it may read them, so this is
            worth a look. {HEALTH_SETTINGS_PATH}
          </p>
          <Button
            variant="secondary"
            className="mt-3 w-full"
            onClick={openSettings}
          >
            Open iPhone Settings
          </Button>
        </Card>
      )}

      {HEALTH_WORKOUT_EXPORT_RELEASED && (
        <SettingsGroup title="To Apple Health">
          <SettingsRow
            icon={RunIcon}
            tone="running"
            label="Runs you record"
            description={
              writeAvailable === false
                ? "Not available here"
                : !exportOn
                  ? "Added to Apple Health after they sync"
                  : accessMissing
                    ? "Waiting for permission"
                    : "Added after they sync"
            }
            trailing={
              <Toggle
                checked={exportOn}
                held={accessMissing}
                label="Save workouts to Apple Health"
                disabled={loading || failed || !!busy || !writeAvailable}
                onChange={() => void handleExportToggle()}
              />
            }
          />
        </SettingsGroup>
      )}

      {CONNECTED_TRAINING_RELEASED && (
        <SettingsGroup
          footer={
            <>
              <span className="block">
                During runs your Watch shows pace, distance, heart rate and
                steps. During workouts it logs sets and times rest.
              </span>
              {watch && !watch.available && (
                <span className="mt-2 block">
                  {native
                    ? "It needs a supported Tropos iPhone app and a paired Watch."
                    : "It works in the Tropos iPhone app."}
                </span>
              )}
              {watch?.available && !watch.paired && (
                <span className="mt-2 block">
                  Pair an Apple Watch with this iPhone, then return here.
                </span>
              )}
              {watch?.available && watch.paired && !watch.installed && (
                <span className="mt-2 block">
                  Install Tropos on your Apple Watch using the Watch app on
                  iPhone.
                </span>
              )}
              {watchEnabled && (
                <span className="mt-2 block">
                  No heart rate yet? Your iPhone doesn’t tell Tropos whether it
                  may read it. {HEALTH_SETTINGS_PATH}
                </span>
              )}
            </>
          }
        >
          <SettingsRow
            icon={Watch}
            label="Apple Watch"
            description={watchStatusText}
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
          />
        </SettingsGroup>
      )}

      {(CONNECTED_TRAINING_RELEASED || HEALTH_WORKOUT_EXPORT_RELEASED) &&
        failed && (
          <Banner
            variant="neutral"
            title="Couldn’t load your Apple Health choices."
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
