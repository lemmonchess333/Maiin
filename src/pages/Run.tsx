import { LockOpen } from "lucide-react";
import { hillsOver } from "@/lib/workHills";
import { firstHardBack } from "@/features/program/returnWeek";
import { localDateString } from "@/lib/dateHelpers";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import { runSessionName, WALK_BREAKS_AT_START } from "@/lib/runSessionAbout";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useCallback,
  useReducer,
  type CSSProperties,
} from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { readString, writeString } from "@/lib/localStore";
import { useAuth } from "../lib/auth";
import { auth } from "../lib/firebase";
import { allocateRunId } from "@/lib/runCompletion";
import { warmPrivacyZones } from "../hooks/usePrivacyZones";
import { useGPS } from "../hooks/useGPS";
import { track as trackLifecycleEvent } from "@/lib/lifecycleAnalytics";
import { useRunTimer } from "../hooks/useRunTimer";
import { useWakeLock } from "../hooks/useWakeLock";
import { useRunVisibility } from "../hooks/useRunVisibility";
import {
  calculateSplits,
  movingClockMs,
  rollingPaceSeconds,
  totalDistance,
  totalElevationGain,
  type GPSPoint,
} from "../lib/gps";
import { getDistanceTargetMeters } from "../lib/runConfigUnits";
import {
  prescriptivePaceTableFromFitness,
  easyRunAdvice,
  resolveSessionPaces,
} from "../lib/runPaces";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
  isScheduledRunTerminal,
} from "../lib/scheduledRunStatus";
import RunMap from "../components/run/RunMapLazy";
import RunSetupModal, {
  type RunConfig,
  type ProgramContextStrip,
} from "../components/run/RunSetupModal";
import { deriveStrip } from "../lib/runContextStrip";
import {
  FIRST_HARD_BACK_WHY,
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import RunLaunchCard from "../components/run/RunLaunchCard";
import RunTilePicker from "../components/run/RunTilePicker";
import { useLastRunType } from "../hooks/useLastRunType";
import {
  ACTIVITY_TYPES,
  buildLaunchConfig,
  buildTileConfig,
  configForCoachedRun,
  heatLongSwapConfig,
  heatSwapConfig,
  withoutPaceTargets,
} from "../components/run/runConfigDefaults";
import RunSetupSkeleton from "../components/run/RunSetupSkeleton";
import {
  HUD_DESTRUCTIVE,
  heroFontSize,
} from "../components/run/runHudTypography";
import RunResumePrompt from "../components/run/RunResumePrompt";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import {
  readStoredRun,
  writeStoredRun,
  clearStoredRun,
  RUN_RESUME_SCHEMA_VERSION,
  type StoredRun,
  type StoredRunFinish,
} from "../lib/runResumeStorage";
import {
  createRunSessionIdentity,
  identityStartedAt,
  type RunSessionIdentity,
} from "@/lib/runSessionIdentity";
import { isStartAccuracy } from "@/lib/gpsStart";
import type { ManualDistanceDraft } from "@/lib/manualDistanceDraft";
import { useAudioCues } from "../hooks/useAudioCues";
import { useSessionPlayer } from "../hooks/useSessionPlayer";
import {
  validateSessionPlayerCheckpoint,
  type SessionDistanceMode,
} from "@/lib/sessionPlayerCheckpoint";
import {
  judgesEasyNow,
  speaksSplitsNow,
  judgesPaceNow,
  livePaceTarget,
  pinnedWorkPace,
  segmentsFromGuided,
  segmentsFromIntervals,
} from "../lib/runSegments";
import { sessionCompleteCue, START_CUE } from "../lib/runCueCopy";
import IntervalStepShell from "../components/run/IntervalStepShell";
import TreadmillMode from "../components/run/TreadmillMode";
import CoachVoiceSheet from "../components/run/CoachVoiceSheet";
import RunBottomSheet from "../components/run/RunBottomSheet";
import { RunControlButton } from "@/components/ui/RunControlButton";
import BackToStartChip from "../components/run/BackToStartChip";
import RouteFollowChip from "../components/run/RouteFollowChip";
import GpsSignalChip from "../components/run/GpsSignalChip";
import { useGpsWarmup } from "@/hooks/useGpsWarmup";
import GhostDeltaChip from "../components/run/GhostDeltaChip";
import LiveGhostOffer from "../components/run/LiveGhostOffer";
import RouteSetupSection from "../components/run/RouteSetupSection";
import { useLiveGhostOffer } from "@/hooks/useLiveGhostOffer";
import {
  createLiveGhost,
  liveGhostWatchLabel,
  type LiveGhostSnapshot,
  type LiveGhostTracker,
} from "@/lib/liveGhost";
import {
  createLiveRaceGhost,
  type LiveRaceGhostTracker,
  type RaceGhostRun,
} from "@/lib/raceGhost";
import type { GhostChoice, RouteRun } from "@/lib/runGhost";
import type { SavedRouteSource } from "../lib/savedRoutes";
import { useHeartRate } from "../hooks/useHeartRate";
import { useHeartRateSensor } from "@/hooks/useHeartRateSensor";
import { easyHeartRateCeiling } from "@/lib/hrZones";
import { useConnectedTrainingPrefs } from "@/hooks/useConnectedTrainingPrefs";
import { useWatchRunSwitch } from "@/hooks/useWatchRunSwitch";
import {
  chosenCoachVoice,
  coachVoiceOf,
  type CoachVoice,
} from "@/lib/coachVoice";
import { coachedRunOf, type CoachedRun } from "@/lib/coachedRun";
import { PHONE_VOICE_RATE } from "@/lib/phoneVoice";
import { isWatchRunLocallyDisabled } from "@/lib/connectedTrainingPrefs";
import {
  beginMoving,
  pauseMoving,
  finishMoving,
  clearHeartRateSession,
} from "@/lib/heartRateSession";
import {
  acknowledgeWatchRunCommand,
  clearWatchRunSession,
  getWatchRunStatus,
  publishWatchRunSnapshot,
  subscribeWatchRunCommands,
  validateWatchRunCommand,
  WatchRunCommandLedger,
  type WatchRunCommand,
  type WatchRunCommandAck,
  type WatchRunPhase,
} from "@/lib/watchRunBridge";
import { clearWatchRunSyncStatus } from "@/lib/watchRunSyncStatus";
import { watchRunStep } from "@/lib/watchRunStep";
import { CONNECTED_TRAINING_RELEASED } from "@/lib/connectedTrainingRelease";
import { THEME } from "../lib/theme";
import { gpsSignalBars } from "../lib/gpsSignal";
import {
  AUTO_PAUSE_IDLE,
  motionFrom,
  stepAutoPause,
  type AutoPauseState,
} from "@/lib/runAutoPause";
import {
  movingTimeOf,
  type MovingFix,
  type RecoveryWindow,
} from "@/lib/runMovingTime";
import { useRunMotion } from "@/hooks/useRunMotion";
import { useStartCountdown } from "@/hooks/useStartCountdown";
import StartCountdown from "@/components/run/StartCountdown";
import {
  isRunWalkTemplateId,
  isTimeTrialTemplateId,
  RUN_TEMPLATES,
  runsByEffort,
} from "../lib/workoutTemplates";
import {
  isOutdoorGpsRun,
  isTreadmillRun,
  requiresManualDistance,
  getInvalidRunReason,
} from "../lib/runGuards";
import { computeRouteQuality } from "../lib/routeQuality";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useBackDismiss } from "../lib/backDismiss";
import { useProgram } from "../features/program/useProgram";
import { useRollingSessionContexts } from "@/features/program/useRollingSessionContexts";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useRacePlanLocked } from "@/hooks/useRacePlanLock";
import {
  computePlanMetadata,
  finalisePlanMetadata,
  freeformPlanMetadata,
  runInProgressName,
  runTemplateIdOf,
  type PlanMode,
} from "../lib/runPlanMetadata";
import { racePaceWorkFor, raceTargetFromProfile } from "../lib/racePace";
import { logger } from "../lib/logger";
import { isNativePlatform } from "../lib/platform";
import RunBackgroundGrantNote from "../components/run/RunBackgroundGrantNote";
import {
  openLocationSettings,
  shouldWarnBackgroundPause,
} from "../lib/nativeLocationSettings";
import {
  runSessionReducer,
  initialRunPhase,
} from "../features/run/runSessionReducer";
import {
  FIRST_RUN_CHECK_MS,
  HEAT_CHECK_MS,
  START_ON_ARRIVAL_PARAM,
  startOnArrival,
  type ArrivalHeat,
} from "../features/run/startOnArrival";
import { useHotDay } from "../hooks/useHotDay";
import {
  coolestHourLine,
  easeBand,
  heatAdjustedLine,
  heatAdjustmentFor,
  heatEasedPaceTable,
  heatEasedRaceTarget,
  heatHeartRateCue,
  heatHeartRateCueDue,
  heatLine,
  heatSwapLine,
  isHotDay,
  runStartWeather,
  isQualitySession,
  HEAT_LONG_SWAP,
  HEAT_LONG_SWAP_LINE,
  HEAT_SWAP_START,
} from "../lib/heatAdjustment";
import { getHeartRateSource } from "../lib/heartRateSource";
import { deviceTemperatureUnit } from "../lib/temperature";
import { plannedSessionMinutes } from "../lib/runDose";
import { plannedIntervalPaceSPerKm } from "../lib/intervalRest";
import type {
  HeatPanelAdjust,
  HeatPanelSwap,
} from "../components/run/HeatPanel";
import type { RunSetupHeat } from "../components/run/RunSetupModal";
import {
  isScheduledHardRun,
  useTodayReadiness,
} from "../hooks/useTodayReadiness";
import { useBodySignals } from "../hooks/useBodySignals";
import { useSubscription } from "../lib/subscription";
import { haptic } from "../lib/haptic";
import {
  distanceLabel,
  distanceValue,
  paceBandLabel,
  paceLabel,
  paceMinSec,
} from "../lib/runLabels";
import {
  buildManualLapSplits,
  lapPaceSecondsPerKm,
  type LapAnchor,
} from "@/lib/runLaps";
import {
  startRunActivity,
  updateRunActivity,
  endRunActivity,
} from "../lib/runLiveActivity";
import { toast } from "../lib/toast";
import {
  SPLIT_LAP_IS_METRIC,
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useWatchSnapshotBeat } from "@/hooks/useWatchSnapshotBeat";
import GuideHint from "@/components/guide/GuideHint";
import { useGuideHint } from "@/hooks/useGuideHint";
import { useLifetimeRunStats } from "@/hooks/useLifetimeRunStats";
import { formatClock, formatDuration } from "@/utils/formatters";
import { goBackOr } from "@/lib/backNavigation";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { runModeWithPlan } from "@/features/program/programMaintenance";

function sessionSegmentsFor(
  config: RunConfig | null,
  unit: DistanceUnit,
  seed: number
) {
  if (!config) return null;
  /* A run begun from one of the three fixed guided workouts, before
     Trim1 call 8 took them out of the setup. It carries its own steps, so
     one still in flight when the app updates is finished as it began. */
  if (config.activityType === "guided") {
    return config.guidedWorkout
      ? segmentsFromGuided(config.guidedWorkout)
      : null;
  }
  if (config.segments?.length) return config.segments;
  return config.activityType === "intervals" && config.intervals
    ? segmentsFromIntervals(config.intervals, unit, seed)
    : null;
}

/** What the finish replays auto-pause over when it was off (Run28 call 1,
 *  `runMovingTime.ts`): the fixes, the recoveries, and whether the run was
 *  ever paused by hand. */
interface MovingEvidence {
  fixes: MovingFix[];
  recoveries: RecoveryWindow[];
  pausedByHand: boolean;
}

function noMovingEvidence(): MovingEvidence {
  return { fixes: [], recoveries: [], pausedByHand: false };
}

function discardStoredSession(
  uid: string,
  identity: RunSessionIdentity | null | undefined
) {
  clearStoredRun(uid);
  if (identity) {
    clearHeartRateSession(uid, identity.sessionId);
    void clearWatchRunSession(identity.sessionId);
  }
}

/* haptic moved to the shared `../lib/haptic` implementation in
   W1f, which routes through the Capacitor Haptics plugin on the
   native iOS/Android shell. The old `navigator.vibrate`-only
   inline was a no-op on iOS Safari (the Vibrate API has never
   shipped on iOS), so the iOS path now fires correctly. */

export default function Run() {
  const unit = useDistanceUnit();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  // Back, before a run starts, returns to where the run was opened from
  // (Home's card, Train, a past run's route); opened directly, to Train's
  // Run tab.
  const leaveSetup = () => goBackOr(navigate, "/program?tab=run");
  // Optional route to follow — passed via navigation state from RunDetail's
  // "Re-run this route". Captured once on mount (the polyline of a past run);
  // null for a normal free run. Drives the RunMap ghost line + RouteFollowChip.
  const [targetRoute, setTargetRoute] = useState<GPSPoint[] | null>(
    () =>
      (location.state as { followRoute?: GPSPoint[] } | null)?.followRoute ??
      null
  );
  // Where targetRoute came from (for the "save route" snapshot). A route seeded
  // via RunDetail's "Re-run this route" navigation is a past run.
  const [routeSource, setRouteSource] = useState<SavedRouteSource | null>(() =>
    (location.state as { followRoute?: GPSPoint[] } | null)?.followRoute
      ? "run"
      : null
  );
  // Run32 step 2: when arriving from RunDetail's "Run this route again", keep
  // the past run so useLiveGhostOffer can pull the route's full history and
  // race your best by default.
  const [followRun] = useState<RouteRun | null>(
    () =>
      (location.state as { followRun?: RouteRun | null } | null)?.followRun ??
      null
  );
  const timer = useRunTimer();
  /* The run's whole seconds as its clock stands now. `timer.elapsed` is
     the second last drawn, by an interval the phone holds back with the
     screen locked while the background watcher's GPS points keep coming,
     and auto-pause stops the clock on one of those points. Whatever acts
     on the run's time (the finish, a lap, the cues, the steps, the Watch,
     the End dialog's too-short check) reads the clock (audit H1). */
  const { getAccumulatedSeconds: readClock } = timer;
  const clockSeconds = useCallback(() => Math.floor(readClock()), [readClock]);
  const gps = useGPS(timer.elapsed);
  const wakeLock = useWakeLock();
  const { user, profile, updateProfile } = useAuth();
  const { prefs: connectedPrefs } = useConnectedTrainingPrefs();
  // The account's privacy zones, from the server, before the run starts
  // (usually at home, with a signal). A run is saved only with its zones
  // cut out, and at a finish with no signal the finish screen can't ask
  // the server, so it uses the list confirmed here (usePrivacyZones).
  // Best effort: offline it does nothing, and the save asks at the finish.
  const runnerUid = user?.uid;
  useEffect(() => {
    if (runnerUid) void warmPrivacyZones(runnerUid);
  }, [runnerUid]);
  // Phase B1: programme state drives the Run-setup prefill + context
  // strip + post-save plan reconciliation. The hook is cheap (single
  // getDoc, Firestore caches the warm reads) and runs unconditionally
  // — freeform users still load it to keep the hook order stable.
  // The loading flag is only honoured for non-freeform users; freeform
  // skips the skeleton path entirely.
  // Nothing here completes a planned day: a saved run completes the day it
  // matches through the claims (useClaimMapForProgram). We only read programState +
  // loading here to drive the prefill memo.
  const {
    programState,
    loading: programLoading,
    recentLayoff,
    recentRuns,
  } = useProgram();
  // Q85: past a half, marathon or ultra plan's free first week, a planned
  // training run opens as a free run (the race itself still starts).
  const runPlanLocked = useRacePlanLocked(programState?.runPlan);
  // A plan with no race date is a plan here, though the profile says free
  // running (Run24 (3)).
  const profileRunMode: PlanMode = runModeWithPlan(profile, programState);
  const isFreeformUser = profileRunMode === "freeform";
  const [phase, dispatch] = useReducer(runSessionReducer, initialRunPhase);
  // The guide's first-run hint (FV1). Knowing there are no runs means
  // reading every saved one, so the read happens only while the hint is
  // owed: an account that has met the guide and not seen this hint.
  const [runHelpRequest, setRunHelpRequest] = useState(0);
  const firstRunHint = useGuideHint("first-run");
  const runHistory = useLifetimeRunStats({ enabled: firstRunHint.owed });
  const firstRunMoment =
    firstRunHint.owed &&
    !runHistory.loading &&
    !runHistory.failed &&
    runHistory.runCount === 0;
  const [locked, setLocked] = useState(false);
  /** Bumped by a tap on the map: RunBottomSheet rises to full. */
  const [panelExpandRequest, setPanelExpandRequest] = useState(0);
  /** How much of the map the run panel covers, in px. */
  const [panelCover, setPanelCover] = useState(0);
  const unlockButtonRef = useRef<HTMLButtonElement>(null);
  const lastLockTapRef = useRef(0);
  useEffect(() => {
    if (locked) {
      lastLockTapRef.current = 0;
      unlockButtonRef.current?.focus();
    }
  }, [locked]);
  const [autoPaused, setAutoPaused] = useState(false);
  const [runConfig, setRunConfig] = useState<RunConfig | null>(null);
  const [treadmillDistance, setTreadmillDistance] = useState(0);
  const [manualLapAnchors, setManualLapAnchors] = useState<LapAnchor[]>([]);
  const [manualDistanceDraft, setManualDistanceDraft] =
    useState<ManualDistanceDraft | null>(null);
  const manualDistanceDraftRef = useRef<ManualDistanceDraft | null>(null);
  const replaceManualDistanceDraft = useCallback(
    (draft: ManualDistanceDraft | null) => {
      // The immediate checkpoint writer must see the edit before React commits.
      manualDistanceDraftRef.current = draft;
      setManualDistanceDraft(draft);
    },
    []
  );
  const [acquiringSeconds, setAcquiringSeconds] = useState(0);
  const autoPauseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The background-gap banner's dismissal, cleared if the screen goes first.
  const bgGapBannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (bgGapBannerTimer.current) clearTimeout(bgGapBannerTimer.current);
    },
    []
  );
  // Latest timer, held in a ref so the auto-pause effect can call pause/resume
  // WITHOUT listing the (per-render-changing) timer object as a dep — otherwise
  // the effect re-runs every second and never lets the 5s stationary timer run.
  const timerRef = useRef(timer);
  useLayoutEffect(() => {
    timerRef.current = timer;
  });
  const [bgGapBanner, setBgGapBanner] = useState<string | null>(null);
  // Section 7 (docs/run-background-gps.md): the native "While Using only"
  // note. `showBgGrantNote` drives the non-blocking card in the banner
  // stack; the persisted dismissed flag stops it re-nagging once the user
  // has acknowledged it (the grant itself is unreadable — see
  // nativeLocationSettings — so acknowledgement is the only exit). The key
  // is device-scoped on purpose: the grant is an OS setting for this
  // install, not a fact about an account, so a second account on the phone
  // would only be re-nagged about the same setting.
  const [showBgGrantNote, setShowBgGrantNote] = useState(false);
  const bgGrantNoteDismissedRef = useRef<boolean>(
    readString("tropos.run.bgGrantNoteDismissed") === "1"
  );
  const dismissBgGrantNote = useCallback(() => {
    bgGrantNoteDismissedRef.current = true;
    setShowBgGrantNote(false);
    // Private mode / storage disabled — the ref still suppresses re-show.
    writeString("tropos.run.bgGrantNoteDismissed", "1");
  }, []);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  // Device/browser BACK during an active/paused run opens a "Leave run?"
  // confirm instead of silently exiting (the run is snapshot-recoverable, but
  // an accidental mid-run exit is jarring). Routes through the back-dismiss
  // primitive so native back + web back both land here. See lib/backDismiss.
  // sticky: the handler opens a "Leave run?" confirm and keeps the run open, so
  // the web sentinel must re-arm — otherwise a SECOND back (after cancelling the
  // confirm) would navigate out of the active run without asking (G4).
  useBackDismiss(
    phase === "active" || phase === "paused",
    () => setShowLeaveConfirm(true),
    { sticky: true }
  );
  // PR H (audit P1 #9): accumulator for total time spent backgrounded
  // during the run. Summed in handleVisible from every
  // visibility-hidden window; written to the run doc via RunSummary
  // so routeQuality can compute "patchy" / "poor" labels.
  const backgroundGapMsRef = useRef(0);

  // Phase B3: interrupted-run resume.
  //
  // `resumePrompt` holds the snapshot read from localStorage on mount
  // when one exists and passes the 6h cutoff + schema guards. While
  // non-null the chooser overlays the setup modal; the three branches
  // (Resume / Start new / Discard) flip it back to null and either
  // rehydrate the run or proceed to the normal setup flow.
  const [resumePrompt, setResumePrompt] = useState<StoredRun | null>(null);
  // Legacy/unverifiable work history must never become measured work pace.
  const resumedRef = useRef(false);
  const [snapshotWriteFailed, setSnapshotWriteFailed] = useState(false);
  const [continuedWithoutCoaching, setContinuedWithoutCoaching] =
    useState(false);
  const recoveryNotice = (
    <>
      {snapshotWriteFailed && (
        <Banner
          variant="neutral"
          description="Latest progress couldn’t be saved for recovery. Recording continues; keep this run open."
          className="w-full bg-stage-raised border-stage-muted/20 [&_.text-muted-foreground]:text-stage-muted"
        />
      )}
      {continuedWithoutCoaching && (
        <Banner
          variant="neutral"
          description="Continuing without coaching. Your recorded progress is kept."
          className="w-full bg-stage-raised border-stage-muted/20 [&_.text-muted-foreground]:text-stage-muted"
        />
      )}
    </>
  );
  // Fast-launch arc: `forceModal` is the "Customize" / "More options" escape
  // hatch that drops from the launch card / tile picker into the full config
  // modal. `launchShoeId` is the shoe chosen inline on either fast surface.
  // Both reset naturally on each /run mount.
  const [forceModal, setForceModal] = useState(false);
  const [launchShoeId, setLaunchShoeId] = useState<string | null>(null);
  const [launchPlace, setLaunchPlace] = useState<"outdoor" | "treadmill">(
    "outdoor"
  );
  const [launchCoached, setLaunchCoached] = useState<CoachedRun | null>(null);
  // Run32 steps 2 & 3: discover raceable routes before Start (at the start of
  // a repeated route, from "Run this route again", or past editions of today's
  // catalogue race compared by distance splits), then track live ahead/behind
  // seconds and (for route ghosts) the faded dot during the outdoor run.
  const todayCatalogueRace = useMemo(() => {
    const goal = profile?.raceGoal;
    if (!goal?.eventSpaceId) return null;
    const isRaceDay = goal.targetDate === localDateString();
    const isRaceUrl = searchParams.get("type") === "race";
    return isRaceDay || isRaceUrl ? goal : null;
  }, [profile?.raceGoal, searchParams]);
  const ghostOffer = useLiveGhostOffer({
    uid: runnerUid,
    enabled: phase === "waiting" && launchPlace === "outdoor",
    warmPoint: gps.warmPoint,
    followRun,
    raceEventSpaceId: todayCatalogueRace?.eventSpaceId ?? null,
    raceName: todayCatalogueRace?.eventName ?? null,
  });
  const [activeGhost, setActiveGhost] = useState<
    | { kind: "route"; run: RouteRun; choice: GhostChoice }
    | { kind: "race"; run: RaceGhostRun; choice: GhostChoice }
    | null
  >(null);
  const ghostTrackerRef = useRef<LiveGhostTracker | null>(null);
  const raceGhostTrackerRef = useRef<LiveRaceGhostTracker | null>(null);
  const [liveGhostSnap, setLiveGhostSnap] = useState<LiveGhostSnapshot | null>(
    null
  );
  const liveGhostSnapRef = useRef<LiveGhostSnapshot | null>(null);
  useEffect(() => {
    if (!activeGhost || (phase !== "active" && phase !== "paused")) {
      return;
    }
    const snap =
      activeGhost.kind === "race"
        ? (raceGhostTrackerRef.current?.evaluate(
            gps.distance,
            clockSeconds()
          ) ?? null)
        : (ghostTrackerRef.current?.evaluate(
            gps.currentPoint,
            clockSeconds()
          ) ?? null);
    if (!snap) return;
    liveGhostSnapRef.current = snap;
    setLiveGhostSnap(snap);
  }, [
    activeGhost,
    phase,
    gps.currentPoint,
    gps.distance,
    timer.elapsed,
    clockSeconds,
  ]);
  // Home's run card asks for its run to start as the page opens
  // (`?start=1`, startOnArrival). "deciding" until the page knows enough
  // to start or to show itself, "starting" from the start until the GPS
  // screen takes over, "done" otherwise. The setup surfaces stay hidden
  // until "done", so the run's own card never flashes up on the way in.
  const [easierRequested, setEasierRequested] = useState(
    () => searchParams.get("easier") === "1"
  );
  const [arrival, setArrival] = useState<"deciding" | "starting" | "done">(
    () =>
      searchParams.get(START_ON_ARRIVAL_PARAM) === "1" ||
      searchParams.get("easier") === "1"
        ? "deciding"
        : "done"
  );
  /* Heat (heatAdjustment.ts): the weather where the phone is, read once as
     the page opens. On a hot day the planned run's card offers to adjust
     it for heat (`heatAccepted`, this run only, cleared as easily) and any
     swap, and a run started here on a hot day is never judged slow
     afterwards (`RunConfig.hotDay`, set at the start, or at the finish
     when the weather answered after the start). */
  const heat = useHotDay();
  const hotNow = isHotDay(heat.weather);
  /* Eng3 call 4: the temperature and dew point the run starts in, kept on
     the run when the weather was read. */
  const startWeather = runStartWeather(heat.weather);
  const startedThisVisitRef = useRef(false);
  const [heatAccepted, setHeatAccepted] = useState(false);
  /* The heart-rate ceiling's cue, spoken at most once a minute and a half
     (`heatHeartRateCueDue`). */
  const heatHrSpokeAtRef = useRef<number | null>(null);
  /* Location is watched from the moment the run screen opens, before
     Start and through the countdown, and the setup screen shows the
     signal, so Go usually finds the fix that starts the clock in hand
     (useGpsWarmup, Run25 call 2, Run27 (1)). Never before location is
     allowed: a warm-up must not be the ask. Switching the launch cockpit
     to Treadmill cools the warm watch to save battery. */
  const showSetupSignal = useGpsWarmup({
    active:
      (phase === "waiting" && launchPlace === "outdoor") ||
      phase === "countdown",
    permissionState: gps.permissionState,
    warm: gps.warm,
    cool: gps.cool,
  });
  const setupSignal = showSetupSignal ? (
    <GpsSignalChip
      accuracy={gps.gpsAccuracy}
      isTracking
      pointCount={gps.gpsAccuracy === null ? 0 : 1}
      signalQuality={gps.signalQuality}
      onPage
      ready={gps.gpsAccuracy !== null && isStartAccuracy(gps.gpsAccuracy)}
    />
  ) : null;
  // `startedAtRef` mirrors the timer's original-start epoch for the
  // active run so the periodic write effect can persist it without
  // racing with React state. Set on handleStart and on Resume.
  const startedAtRef = useRef<number | null>(null);
  // The instant the run's clock started (Apple Health's workout start), or
  // null until it has: a GPS run's clock waits for its first good fix.
  const recordingStartedAtRef = useRef<number | null>(null);
  // What the finish replays auto-pause over, with it off (Run28 call 1).
  const movingEvidenceRef = useRef<MovingEvidence>(noMovingEvidence());
  const identityRef = useRef<RunSessionIdentity | null>(null);
  const finishedRef = useRef(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const watchRevisionRef = useRef(0);
  const watchConnectedRef = useRef(false);
  const watchLastStatusCheckRef = useRef(0);
  const watchPhaseRef = useRef<WatchRunPhase>("running");
  const watchCommandLedgerRef = useRef(new WatchRunCommandLedger());
  const watchEligible =
    CONNECTED_TRAINING_RELEASED &&
    connectedPrefs.useWatchForRuns &&
    !isWatchRunLocallyDisabled(user?.uid ?? "") &&
    !snapshotWriteFailed &&
    !!runConfig &&
    isOutdoorGpsRun(runConfig);
  // A paired Bluetooth sensor reads any run, outdoors or on a treadmill,
  // with or without the Watch.
  const sensorPaired = !!useHeartRateSensor().status.paired;
  const heartRateEligible = watchEligible || (sensorPaired && !!runConfig);
  const hr = useHeartRate({
    live: true,
    enabled: heartRateEligible,
    sessionId: activeSessionId,
    uid: user?.uid,
  });
  useWatchRunSwitch(user?.uid, watchEligible);
  const watchEligibleRef = useRef(false);
  useEffect(() => {
    if (!watchEligible && watchEligibleRef.current && activeSessionId)
      void clearWatchRunSession(activeSessionId);
    watchEligibleRef.current = watchEligible;
  }, [watchEligible, activeSessionId]);
  useEffect(() => {
    const identity = identityRef.current;
    if (!identity || identity.uid === (user?.uid ?? profile?.uid)) return;
    if (timer.isRunning) timer.pause();
    gps.stop();
    wakeLock.release();
    identityRef.current = null;
    setActiveSessionId(null);
    navigate("/", { replace: true });
  }, [user?.uid, profile?.uid, timer, gps, wakeLock, navigate]);
  // Suppresses the GPS-loss banner for a short window after a Resume
  // (the cold-start GPS chip won't have a fresh fix yet, and the
  // banner would flash false-positive at "10s ago" or so). Set to
  // `Date.now() + 5000` on Resume; the gap banner gate below skips
  // rendering while now < this value.
  const [gapBannerSuppressUntil, setGapBannerSuppressUntil] = useState(0);

  // Coordinate all subsystems on background/foreground transitions.
  //
  // PLATFORM-GATED (RUN-01, docs/run-background-gps.md Step 2): on NATIVE the
  // location source is the background-geolocation watcher, whose entire point
  // is surviving screen-lock/backgrounding — stopping it on hidden (or
  // counting hidden time as a "gap") would have the app killing its own
  // background tracking and mislabelling healthy native runs as patchy. The
  // stop/restart/gap-accounting policy below is therefore WEB-ONLY, where
  // backgrounding genuinely loses fixes.
  const handleHidden = useCallback(() => {
    if (!isNativePlatform() && isOutdoorGpsRun(runConfig)) {
      gps.stop(); // Stop GPS to save battery while backgrounded (web only)
    }
  }, [gps, runConfig]);

  const handleVisible = useCallback(
    (event: import("../hooks/useRunVisibility").VisibilityEvent) => {
      // Immediately recalculate timer (Date.now() is accurate, but the setInterval was throttled)
      timer.recalcNow();

      // Re-request wake lock (it drops when backgrounded). No-ops on native —
      // the OS foreground service owns background tracking there and pinning
      // the screen would just burn battery (useWakeLock is native-gated).
      wakeLock.request();

      if (!isNativePlatform()) {
        // Restart GPS tracking if we were actively tracking (web only — the
        // native watcher never stopped, and re-creating it would churn the
        // foreground service).
        if (isOutdoorGpsRun(runConfig) && phase === "active") {
          gps.start();
        }

        // PR H: accumulate ALL hidden time into the backgroundGapMs
        // counter (event.hiddenDuration is in seconds). The 5s threshold
        // below is only for the user-facing banner; we record every
        // millisecond so short, frequent gaps still surface in the route-
        // quality score. Web only: on native the watcher records through
        // the hidden window, so hidden time is NOT a gap.
        backgroundGapMsRef.current += Math.max(0, event.hiddenDuration) * 1000;

        // Show a brief banner if the gap was significant (> 5 seconds)
        if (event.hiddenDuration > 5) {
          const duration = formatDuration(Math.floor(event.hiddenDuration), {
            seconds: true,
          });
          setBgGapBanner(
            `App was in the background for ${duration}, so the route may have gaps`
          );
          if (bgGapBannerTimer.current) clearTimeout(bgGapBannerTimer.current);
          bgGapBannerTimer.current = setTimeout(() => {
            bgGapBannerTimer.current = null;
            setBgGapBanner(null);
          }, 6000);
        }
      } else if (
        // Section 7 (docs/run-background-gps.md): with an Always grant the
        // native watcher records through the hidden window, so a resume
        // where NO fresh fix arrived during a real hidden window is the
        // symptom of a "While Using"-only grant (the plugin exposes no API
        // to read the tier directly). Surface the non-blocking note once,
        // pointing at Settings → Always. The run is never blocked.
        isOutdoorGpsRun(runConfig) &&
        phase === "active" &&
        !bgGrantNoteDismissedRef.current &&
        shouldWarnBackgroundPause({
          hiddenDurationSec: event.hiddenDuration,
          msSinceLastFixOnResume:
            gps.lastFixAt === null ? null : Date.now() - gps.lastFixAt,
        })
      ) {
        setShowBgGrantNote(true);
      }
    },
    [timer, gps, wakeLock, runConfig, phase]
  );

  useRunVisibility({
    onHidden: handleHidden,
    onVisible: handleVisible,
    enabled: phase === "active",
  });

  /* Per-run cue-rotation seed. The pools in runCueCopy turn
     deterministically, so without a seed every run opens and closes with
     the same lines. One draw per
     mount — /run mounts fresh per run — varies it across runs while
     staying fixed within one. Plan-prefilled segments carry their own
     date-derived seed from runPlanMetadata; this one covers the cues
     built or spoken on this page. */
  const [cueSeed] = useState(() => Math.floor(Date.now() / 1000) % 9973);

  /* Who calls the run. Not chosen yet: the first run with voice cues on asks
     before it starts (`coachAsk`, the run waiting on the answer), and the
     answer is used from then on, whatever its write does. */
  const [coachPicked, setCoachPicked] = useState<CoachVoice | null>(null);
  const [coachAsk, setCoachAsk] = useState<RunConfig | null>(null);
  const coachVoice = coachPicked ?? chosenCoachVoice(profile?.coachVoice);
  // A guided run: the coach talks the whole run through.
  const coachedRun = coachedRunOf(runConfig?.coachedRun);
  const audioCues = useAudioCues(
    runConfig?.audioCues ?? true,
    runConfig?.audioCueFrequency ?? "every_km",
    {
      paceAlerts: runConfig?.paceAlerts ?? true,
      voiceRate: runConfig?.voiceRate ?? PHONE_VOICE_RATE,
      voice: coachVoiceOf(coachVoice),
      variantSeed: cueSeed,
      coached: coachedRun !== null,
    }
  );
  // STRUCT-SESS-02: ONE structure source for the in-run player — the
  // canonical segments from the plan prefill, or derived on the spot for a
  // hand-built interval session. A stored guided run's own steps come
  // through here too, and are drawn by the same step shell.
  const sessionSegments = useMemo(
    () => sessionSegmentsFor(runConfig, unit, cueSeed),
    [runConfig, unit, cueSeed]
  );
  const player = useSessionPlayer(
    sessionSegments,
    requiresManualDistance(runConfig) ? "manual" : "gps"
  );
  const resumeCoaching = useMemo(() => {
    if (!resumePrompt) return null;
    const segments = sessionSegmentsFor(resumePrompt.config, unit, cueSeed);
    const mode: SessionDistanceMode = requiresManualDistance(
      resumePrompt.config
    )
      ? "manual"
      : "gps";
    const distance = mode === "manual" ? 0 : totalDistance(resumePrompt.points);
    const checkpoint = segments
      ? validateSessionPlayerCheckpoint(
          resumePrompt.playerCheckpoint,
          segments,
          resumePrompt.accumulatedSeconds,
          distance,
          mode
        )
      : null;
    return {
      segments,
      mode,
      distance,
      checkpoint,
      fallback: !!segments?.length && !checkpoint,
    };
  }, [resumePrompt, unit, cueSeed]);
  const { start: startSessionPlayer, tick: tickSessionPlayer } = player;
  // The pace bar and the pace alerts judge a tempo or an interval session
  // in its work segments only (`judgesPaceNow`).
  const judgingPace = judgesPaceNow(
    runConfig?.activityType,
    player.segments,
    player.current
  );
  // Run24 (12): an easy or a long run in its easy running (`judgesEasyNow`),
  // unless it is held by effort (Run26 (2), `runsByEffort`).
  const judgingEasy =
    judgesEasyNow(runConfig?.activityType, player.segments, player.current) &&
    !runsByEffort(runTemplateIdOf(runConfig?.planMetadata));
  // Repeats are counted by their reps, not by kilometres.
  const speakingSplits = speaksSplitsNow(
    runConfig?.activityType,
    player.segments,
    player.state.index
  );
  // The bar's pace: none until the run has one to judge (Run20).
  const barPace = runConfig ? livePaceTarget(runConfig) : null;
  // A run-walk session (Run20 (5)) is running its steps. A run type picked
  // on a run-walk day leaves the steps playing, so this reads the template
  // as the saved run will, the plan's when none was started from.
  const runWalkSession =
    !!runConfig?.segments?.length &&
    isRunWalkTemplateId(runTemplateIdOf(runConfig.planMetadata));
  const segmentIndexRef = useRef(-1);
  // Adaptive Paces: the work BAND for the step shell's headline — #18's
  // band-first display rule, now for intervals AND tempo. undefined (no
  // benchmark) → the shell falls back to the segment's built label.
  const intervalBand = useMemo(() => {
    // Union of STRUCT-SESS-02 (band for intervals AND tempo) and RUN-EV-08
    // (prescription sites read the consent-gated table).
    // A run adjusted for heat shows its eased band (heatAdjustment.ts).
    const type = runConfig?.activityType;
    if (type !== "intervals" && type !== "tempo") return undefined;
    // F3: the first hard session back goes by feel.
    if (runConfig?.byFeel) return undefined;
    // Run24 (4): no pace on a time trial, an interval-type session. Its
    // step refuses the band itself (`noPace`); this holds for a trial
    // started before its steps said so, resumed.
    if (isTimeTrialTemplateId(runTemplateIdOf(runConfig?.planMetadata)))
      return undefined;
    const fitness = prescriptivePaceTableFromFitness(
      profile?.runFitness ?? null
    );
    const adjustment = runConfig?.heatAdjustment;
    const table = adjustment
      ? heatEasedPaceTable(fitness, adjustment)
      : fitness;
    return table ? resolveSessionPaces(type, table).band : undefined;
  }, [
    runConfig?.activityType,
    runConfig?.byFeel,
    runConfig?.heatAdjustment,
    runConfig?.planMetadata,
    profile?.runFitness,
  ]);

  // ─── Phase B1: programme prefill + context strip ─────────────────
  //
  // Compute the prefill decision once per (programState, URL) tuple.
  // The memo returns metadata + a prefill payload + the strip data —
  // any change to either input recomputes (rare). The result feeds
  // savedPreferences (so RunSetupModal's init-from-props captures
  // the right starting state) AND programContext (the strip).
  //
  // Note: we explicitly DON'T watch `searchParams` for changes
  // post-mount — the URL is read once when Run.tsx mounts, matching
  // pre-B1 behaviour (useSearchParams is stable across renders for
  // the lifetime of the route).
  const urlTemplateId = searchParams.get("template");
  const urlType = searchParams.get("type");
  // P0-6: explicit scheduled-run pin from RunCTACard / Week tab /
  // missed-day flow. Resolved by computePlanMetadata into the
  // planned context regardless of today's date.
  const urlScheduledRunId = searchParams.get("scheduledRunId");
  const runFitness = profile?.runFitness;
  const raceGoal = profile?.raceGoal;
  const planDecision = useMemo(() => {
    // Freeform users skip the programme branches entirely — the
    // memo still runs (hook order) but returns trivially. This keeps
    // freeform users decoupled from useProgram's loading state.
    if (isFreeformUser && !urlTemplateId && !urlType && !urlScheduledRunId) {
      return {
        metadata: freeformPlanMetadata("freeform"),
        prefill: {} as Partial<RunConfig>,
        strip: null as ProgramContextStrip | null,
      };
    }
    const result = computePlanMetadata({
      displayUnit: unit,
      profileRunMode,
      todayDayIndex: new Date().getDay(),
      todayDate: localDateString(),
      runPlan: programState?.runPlan,
      runDays: programState?.runDays,
      urlTemplateId,
      urlType,
      urlScheduledRunId,
      // Adaptive Paces: personalize the prescribed pace from the user's
      // fitness benchmark. null (no benchmark) → template defaults.
      paceTable: prescriptivePaceTableFromFitness(runFitness ?? null),
      // A2: the user's own goal time turns into training (race-pace long
      // run blocks, goal-pace tempo) — gating lives in the pure helper.
      // The plan's surfaces read the same target, so a run they name for
      // its race-pace finish has one here.
      raceTarget: raceTargetFromProfile({ raceGoal, runFitness }),
    });
    // Missing URL template — surface the developer signal here,
    // not in the pure helper. The helper falls back to freeform
    // metadata silently; we log so a deploy with a bad URL becomes
    // visible in the console without spamming users with toasts.
    if (urlTemplateId && !RUN_TEMPLATES.some((t) => t.id === urlTemplateId)) {
      logger.warn(
        `[Run] URL ?template=${urlTemplateId} not in RUN_TEMPLATES; no prefill applied`
      );
    }
    // Missing programme templateId (today's plan has an unknown ID).
    // Same signal — fall back happened in the helper; we log.
    // PR-0b-iii: status-aware "today's pickable run" lookup.
    // Pre-PR-0b-iii `!d.completed` surfaced skipped runs as
    // startable. Helper restricts to `planned` only.
    const todayDay = programState?.runDays?.find(
      (d) =>
        (d.date
          ? d.date === localDateString()
          : d.dayIndex === new Date().getDay()) &&
        isScheduledRunStartable(getScheduledRunStatus(d))
    );
    if (
      todayDay &&
      !RUN_TEMPLATES.some(
        (t) => t.id === (todayDay.userOverride ?? todayDay.templateId)
      )
    ) {
      logger.warn(
        `[Run] Programme runDay templateId "${todayDay.userOverride ?? todayDay.templateId}" not in RUN_TEMPLATES; no prefill applied`
      );
    }
    if (
      runPlanLocked &&
      result.metadata.plannedTemplateType &&
      result.metadata.plannedTemplateType !== "race"
    ) {
      return {
        metadata: freeformPlanMetadata(result.metadata.planMode),
        prefill: {} as Partial<RunConfig>,
        strip: null as ProgramContextStrip | null,
      };
    }
    // F3: the first hard session back from three weeks off has no pace to
    // hit, unless it is a tempo at the runner's own goal pace.
    const prefill = result.prefill as Partial<RunConfig>;
    const pinnedDay = result.metadata.matchedPlanExact
      ? programState?.runDays?.find(
          (d) => d.id === result.metadata.scheduledRunId
        )
      : undefined;
    const byFeel =
      pinnedWorkPace(prefill.segments) === null &&
      firstHardBack(
        {
          runPlan: programState?.runPlan,
          runDays: programState?.runDays,
          runWeekHistory: programState?.runWeekHistory,
        },
        pinnedDay
      );
    return {
      metadata: result.metadata,
      prefill: byFeel ? { ...withoutPaceTargets(prefill), byFeel } : prefill,
      strip: deriveStrip(result.metadata, programState?.runPlan, unit),
    };
  }, [
    runPlanLocked,
    isFreeformUser,
    profileRunMode,
    programState?.runPlan,
    programState?.runDays,
    programState?.runWeekHistory,
    urlTemplateId,
    urlType,
    urlScheduledRunId,
    runFitness,
    raceGoal,
    unit,
  ]);

  // Phase B3: restore-on-mount. Reads the persisted snapshot exactly
  // once on first render and (if anything survives the cutoff +
  // schema guards) renders the chooser. Pure read — no rehydration
  // happens until the user picks "Resume" in the chooser.
  //
  // Guarded by `phase === 'waiting'` so a re-mount mid-run (which
  // shouldn't happen with the fixed inset-0 layout but stays
  // defensive) doesn't blow away in-flight state.
  useEffect(() => {
    if (phase !== "waiting") return;
    const uid = profile?.uid;
    if (!uid) return;
    const stored = readStoredRun(uid);
    if (stored?.phase === "finished") {
      navigate("/run-summary", { replace: true });
      return;
    }
    // The stored run lives in localStorage, outside React; this reads it
    // once the uid is known.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    if (stored) setResumePrompt(stored);
    // Runs once the uid is available. The 6h cutoff is enforced inside
    // readStoredRun, and we want a snapshot of "what was there when
    // /run opened", not a reactive view of localStorage — so phase is
    // intentionally excluded from the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.uid, navigate]);

  // 100ms threshold for the skeleton — programme reads usually return
  // from cache faster than this, so the skeleton only shows on cold
  // loads. Freeform users skip the threshold entirely.
  const [skeletonThresholdElapsed, setSkeletonThresholdElapsed] =
    useState(false);
  useEffect(() => {
    if (isFreeformUser || !programLoading) return;
    const t = setTimeout(() => setSkeletonThresholdElapsed(true), 100);
    return () => clearTimeout(t);
  }, [isFreeformUser, programLoading]);
  const showSkeleton =
    !isFreeformUser && programLoading && skeletonThresholdElapsed;

  // ─── Fast-launch surfaces (run fast-launch arc) ──────────────────
  // A confident, NAMED planned run (a real RUN_TEMPLATE resolved →
  // metadata.actualTemplateId !== null, i.e. computePlanMetadata branch 1
  // valid ?template= or branch 3b today_plan) skips the full config form for a
  // one-tap launch card. Everything else (freeform, rest/completed day, bad
  // template, ?type=) gets the tile picker. Route import, interrupted-run
  // resume, and Customize / More options fall back to the full modal.
  const paceTable = useMemo(
    () => prescriptivePaceTableFromFitness(profile?.runFitness ?? null),
    [profile?.runFitness]
  );
  /** What easy running asks of this runner (F2). */
  const easyAdvice = easyRunAdvice(paceTable);
  // RUN-04: the tile picker's "Repeat <type>" recognition row — non-null when
  // the user's two most recent volume-eligible runs share a direct-launch type.
  const repeatType = useLastRunType();
  const launchWorkout = useMemo(
    () =>
      planDecision.metadata.actualTemplateId
        ? (RUN_TEMPLATES.find(
            (t) => t.id === planDecision.metadata.actualTemplateId
          ) ?? null)
        : null,
    [planDecision.metadata.actualTemplateId]
  );
  // Run21 (2): the launch card names a race-pace finish, by the gate that
  // gave the prefill its block, on the same inputs.
  const launchRacePace = useMemo(
    () =>
      racePaceWorkFor(
        launchWorkout,
        { runMode: profileRunMode, raceGoal, runFitness },
        programState?.runPlan
      ),
    [launchWorkout, profileRunMode, raceGoal, runFitness, programState?.runPlan]
  );
  const canFastLaunch =
    !forceModal &&
    (isFreeformUser || !programLoading) &&
    launchWorkout !== null &&
    targetRoute == null &&
    resumePrompt == null;
  // "Extra run" eyebrow — the pinned scheduled slot is already terminal (a
  // bonus run of a completed / skipped day, reached because ?template= wins
  // over the completed-day branch). Detected via the runDay the metadata pins.
  const isExtraLaunch = useMemo(() => {
    const id = planDecision.metadata.scheduledRunId;
    if (!id) return false;
    const day = programState?.runDays?.find((d) => d.id === id);
    return day ? isScheduledRunTerminal(getScheduledRunStatus(day)) : false;
  }, [planDecision.metadata.scheduledRunId, programState?.runDays]);
  // Whether the pinned run's week holds a tempo or intervals session, for
  // "Why this run" (an easy day's reason names them only then).
  const launchWeekHasQuality = useMemo(() => {
    const id = planDecision.metadata.scheduledRunId;
    const day = id ? programState?.runDays?.find((d) => d.id === id) : null;
    return weekHoldsQuality(programState?.runDays, day?.weekKey);
  }, [planDecision.metadata.scheduledRunId, programState?.runDays]);
  // C1: whether the pinned run is a long run by time, and the line a return
  // or that gives it (`returnRunWhy`), as Home and Train say it.
  const { launchTimedLongRun, launchReturning } = useMemo(() => {
    const id = planDecision.metadata.scheduledRunId;
    const day = id ? programState?.runDays?.find((d) => d.id === id) : null;
    return {
      launchTimedLongRun: isTimedLongRun(day),
      launchReturning: day
        ? returnRunWhy(
            day,
            programState?.runDays,
            returnSpokenOf(programState?.runPlan),
            unit
          )
        : null,
    };
  }, [
    planDecision.metadata.scheduledRunId,
    programState?.runDays,
    programState?.runPlan,
    unit,
  ]);
  // Run24 (3): a plan with no race date's weeks, for the pinned run's
  // reason in the plan's terms.
  const launchToday = useLocalDateKey();
  const rollingContexts = useRollingSessionContexts({
    profile,
    programState,
    recentLayoff,
    recentRuns,
    today: launchToday,
  });
  const launchRolling = useMemo(() => {
    const id = planDecision.metadata.scheduledRunId;
    const day = id ? programState?.runDays?.find((d) => d.id === id) : null;
    return day?.weekKey ? (rollingContexts?.get(day.weekKey) ?? null) : null;
  }, [
    planDecision.metadata.scheduledRunId,
    programState?.runDays,
    rollingContexts,
  ]);
  // Whether the pinned run is one of the recovery's, after race day.
  const launchInRecovery = useMemo(() => {
    const id = planDecision.metadata.scheduledRunId;
    const day = id ? programState?.runDays?.find((d) => d.id === id) : null;
    return isRecoveryRunDay(programState?.runPlan, day?.date);
  }, [
    planDecision.metadata.scheduledRunId,
    programState?.runDays,
    programState?.runPlan,
  ]);

  /* The planned tempo or interval session's minutes, as its cards state
     them, which a hot day offers as an easy run. Null for any other run. */
  const heatSwapMinutes = useMemo(
    () =>
      launchWorkout && isQualitySession(launchWorkout.type)
        ? plannedSessionMinutes(
            launchWorkout,
            plannedIntervalPaceSPerKm(profile?.runFitness)
          )
        : null,
    [launchWorkout, profile?.runFitness]
  );

  /* ─── Heat: the planned run's offer (heatAdjustment.ts) ─────────────
     What a hot day offers the run the page names: an adjustment (eased
     paces from the T+DP rule of thumb, or a heart-rate ceiling where a
     source is live and the max is measured), and a swap. The eased run is
     the plan's own prefill built from the eased table, so its steps,
     labels and cues all carry the eased paces; nothing is stored. */
  // A sensor paired after the page opened counts too (`sensorPaired`).
  const hrSourceAtOpen = useMemo(() => getHeartRateSource().available, []);
  const hrLive = hrSourceAtOpen || sensorPaired;
  const measuredMaxHr = profile?.maxHeartRate ?? null;
  const heatOffer = useMemo(
    () =>
      launchWorkout
        ? heatAdjustmentFor({
            weather: heat.weather,
            sessionType: launchWorkout.type,
            measuredMaxHr,
            hrLive,
          })
        : null,
    [launchWorkout, heat.weather, measuredMaxHr, hrLive]
  );
  const plannedByFeel = planDecision.prefill.byFeel === true;
  const heatPrefill = useMemo(() => {
    if (!heatOffer || !launchWorkout) return null;
    const result = computePlanMetadata({
      displayUnit: unit,
      profileRunMode,
      todayDayIndex: new Date().getDay(),
      todayDate: localDateString(),
      runPlan: programState?.runPlan,
      runDays: programState?.runDays,
      urlTemplateId,
      urlType,
      urlScheduledRunId,
      paceTable: heatEasedPaceTable(paceTable, heatOffer),
      raceTarget: heatEasedRaceTarget(
        raceTargetFromProfile({ raceGoal, runFitness }),
        heatOffer
      ),
    });
    // The same session as the plan's, or nothing to adjust.
    if (result.metadata.actualTemplateId !== launchWorkout.id) return null;
    const prefill = result.prefill as Partial<RunConfig>;
    if (plannedByFeel) return { ...withoutPaceTargets(prefill), byFeel: true };
    return heatOffer.effortOnly ? withoutPaceTargets(prefill) : prefill;
  }, [
    heatOffer,
    plannedByFeel,
    launchWorkout,
    unit,
    profileRunMode,
    programState?.runPlan,
    programState?.runDays,
    urlTemplateId,
    urlType,
    urlScheduledRunId,
    paceTable,
    raceGoal,
    runFitness,
  ]);
  /* What the adjustment sets, for its line: a quality session's work pace
     as a range, an easy or long run's easy limit, or, on an extreme day,
     no pace at all. Null when the run has none of them to ease (no
     confirmed benchmark, no goal pace), and then there is nothing to
     offer unless a heart-rate ceiling is. */
  const heatTarget = useMemo(() => {
    if (!heatOffer || !launchWorkout) return null;
    const workPace =
      livePaceTarget(planDecision.prefill) ??
      pinnedWorkPace(planDecision.prefill.segments);
    if (isQualitySession(launchWorkout.type)) {
      if (!workPace) return null;
      return heatOffer.effortOnly
        ? ({ kind: "none" } as const)
        : ({
            kind: "range",
            pace: paceBandLabel(
              easeBand([workPace, workPace], heatOffer),
              unit
            ),
          } as const);
    }
    // F2: a run that goes by feel has no easy pace to ease.
    if (!paceTable || easyRunAdvice(paceTable) === "by_feel") return null;
    const eased = heatEasedPaceTable(paceTable, heatOffer);
    return eased && easyRunAdvice(eased) !== "by_feel"
      ? ({ kind: "easyLimit", pace: paceLabel(eased.easy[0], unit) } as const)
      : ({ kind: "none" } as const);
  }, [heatOffer, launchWorkout, planDecision.prefill, paceTable, unit]);
  const heatCanAdjust =
    heatOffer !== null &&
    heatPrefill !== null &&
    (heatOffer.hrCeiling !== undefined || heatTarget !== null);
  const heatAdjusted = heatAccepted && heatCanAdjust;
  /* The swaps beside it: a tempo or interval session for an easy run of
     its minutes, and a structured long run (a race-pace finish or race-pace
     blocks, by pace or by effort) for easy running all the way. */
  const structuredLongRun =
    launchWorkout?.type === "long" &&
    (planDecision.prefill.segments ?? []).some((step) => step.type !== "easy");
  const heatSwapKind: "easy" | "longEasy" | null =
    !hotNow || !launchWorkout
      ? null
      : heatSwapMinutes !== null
        ? "easy"
        : structuredLongRun
          ? "longEasy"
          : null;
  /* The planned run as its Start begins it: adjusted for heat when the
     runner said so, and marked indoor when Treadmill is chosen on the launch
     cockpit. */
  const plannedLaunchConfig = (): RunConfig => {
    const base = buildLaunchConfig(
      heatAdjusted && heatPrefill
        ? { prefill: heatPrefill, metadata: planDecision.metadata }
        : planDecision,
      profile?.audioCues !== false,
      launchShoeId
    );
    const withHeat =
      heatAdjusted && heatOffer ? { ...base, heatAdjustment: heatOffer } : base;
    return launchPlace === "treadmill"
      ? { ...withHeat, place: "treadmill" as const }
      : withHeat;
  };
  /* A swap starts the easy run at once, adjusted for heat as an easy run
     of its own when the runner had adjusted the session. */
  const startHeatSwap = (kind: "easy" | "longEasy") => {
    const base = buildLaunchConfig(
      planDecision,
      profile?.audioCues !== false,
      launchShoeId
    );
    const swapped =
      kind === "easy" && heatSwapMinutes !== null
        ? heatSwapConfig(base, heatSwapMinutes)
        : heatLongSwapConfig(base);
    const easyAdjustment = heatAdjusted
      ? heatAdjustmentFor({
          weather: heat.weather,
          sessionType: swapped.activityType,
          measuredMaxHr,
          hrLive,
        })
      : null;
    handleStart(
      easyAdjustment ? { ...swapped, heatAdjustment: easyAdjustment } : swapped
    );
  };
  const heatLineNow = heatLine(heat.weather);
  /* Today's coolest hour still ahead, where one is meaningfully cooler
     (Run26 (5)): on every surface the heat line shows on. */
  const coolestNow =
    heat.coolest && heat.weather
      ? coolestHourLine(
          heat.coolest,
          heat.weather.temperature,
          deviceTemperatureUnit()
        )
      : null;
  const heatAdjust: HeatPanelAdjust | null =
    heatCanAdjust && heatOffer
      ? {
          accepted: heatAdjusted,
          adjustedLine: heatAdjustedLine(
            heatOffer,
            heatTarget ?? { kind: "none" }
          ),
          onAccept: () => setHeatAccepted(true),
          onClear: () => setHeatAccepted(false),
        }
      : null;
  const heatSwap: HeatPanelSwap | null =
    heatSwapKind === "easy" && heatSwapMinutes !== null
      ? {
          line: heatSwapLine(heatSwapMinutes),
          label: HEAT_SWAP_START,
          onSwap: () => startHeatSwap("easy"),
        }
      : heatSwapKind === "longEasy"
        ? {
            line: HEAT_LONG_SWAP_LINE,
            label: HEAT_LONG_SWAP,
            onSwap: () => startHeatSwap("longEasy"),
          }
        : null;
  /* The full setup's share of it: the same offer, which there changes the
     run being set up rather than starting it. */
  const setupHeat: RunSetupHeat | null =
    hotNow && heatLineNow && heat.level !== "none"
      ? {
          level: heat.level,
          line: heatLineNow,
          coolest: coolestNow,
          adjustment: heatCanAdjust ? heatOffer : null,
          prefill: heatCanAdjust ? heatPrefill : null,
          adjustedLine:
            heatCanAdjust && heatOffer
              ? heatAdjustedLine(heatOffer, heatTarget ?? { kind: "none" })
              : "",
          swapMinutes: heatSwapKind === "easy" ? heatSwapMinutes : null,
          longSwap: heatSwapKind === "longEasy",
        }
      : null;

  const { isPro } = useSubscription();
  const launchIsHardRun = isScheduledHardRun(launchWorkout);
  const checkLaunchReadiness =
    phase === "waiting" && canFastLaunch && launchIsHardRun;
  const bodySignals = useBodySignals(isPro && checkLaunchReadiness);
  const runReadiness = useTodayReadiness(undefined, bodySignals.signals, {
    todayHardRun: checkLaunchReadiness,
  });
  const buildReadinessEasySwapConfig = () => {
    const base = buildLaunchConfig(
      planDecision,
      profile?.audioCues !== false,
      launchShoeId
    );
    if (heatSwapMinutes !== null) return heatSwapConfig(base, heatSwapMinutes);
    if (structuredLongRun) return heatLongSwapConfig(base);
    const easyMinutes = Math.max(
      25,
      Math.round(((launchWorkout?.estimatedDuration ?? 45) * 0.65) / 5) * 5
    );
    return heatSwapConfig(base, easyMinutes);
  };
  const startReadinessEasySwap = () => {
    handleStart(buildReadinessEasySwapConfig());
  };
  const launchReadiness =
    launchIsHardRun &&
    runReadiness.readiness.offerEasier &&
    runReadiness.readiness.word !== null
      ? {
          word: runReadiness.readiness.word,
          line: runReadiness.readiness.line,
          swapLabel: "Run easy instead",
          swapSummary:
            heatSwapMinutes !== null
              ? `Easy ${heatSwapMinutes} min instead of today’s harder effort`
              : structuredLongRun
                ? "Keep today’s long run easy all the way"
                : "Shorter easy run to absorb recent leg load",
          onSwap: startReadinessEasySwap,
        }
      : null;

  /* Run25 call 2: the run's clock starts at one instant, and every reader
     of the run's start is given it: the timer, Apple Health's start
     (`recordingStartedAt`), and the saved run's start and day (its
     identity, made at the tap of Start, before the clock waited for GPS)
     and the stored run's. The trace's first point carries it (useGPS), and
     the session player, the cues, the Live Activity and the Watch begin as
     the phase turns active with it. */
  const stampRunStart = useCallback((at: number) => {
    recordingStartedAtRef.current = at;
    startedAtRef.current = at;
    if (identityRef.current)
      identityRef.current = identityStartedAt(identityRef.current, at);
  }, []);
  /** A GPS run's clock starts, once: on its first good fix, at the tap of
   *  Start with that fix in hand, or on Start anyway. */
  const startGpsClock = (at: number) => {
    if (recordingStartedAtRef.current !== null) return;
    stampRunStart(at);
    timer.start(at);
    audioCues.speak(START_CUE);
    haptic("go");
  };

  /* Go, when the countdown is done or skipped (Run27 (1)). A run with no
     GPS starts its clock now. A GPS run's clock starts on a fix within
     GPS_START_ACCURACY_M (gpsStart.ts, Run25 call 2): one in hand from the
     run screen's watch starts it now; without one the run waits on
     "Finding GPS" for it, or for Start anyway. */
  const handleGo = (at: number) => {
    if (!runConfig) return;
    if (requiresManualDistance(runConfig)) {
      dispatch({ type: "START_MANUAL" });
      stampRunStart(at);
      timer.start(at);
      audioCues.speak(START_CUE);
      haptic("go");
      return;
    }
    const fixInHand = gps.startAwaitingFix(at);
    dispatch({ type: "START_GPS", fixInHand });
    if (fixInHand) startGpsClock(at);
  };
  const countdown = useStartCountdown(handleGo);

  const startingRef = useRef(false);
  const handleStart = async (
    config: RunConfig,
    coach: CoachVoice | null = coachVoice
  ) => {
    if (startingRef.current) return;
    if (config.audioCues && coach === null) {
      setCoachAsk(config);
      // A start from Home has drawn nothing yet: the page shows itself
      // behind the question, and is what is left if it is closed.
      setArrival("done");
      return;
    }
    const uid = user?.uid ?? profile?.uid;
    if (!uid || (user && auth.currentUser?.uid !== uid)) return;
    startingRef.current = true;
    try {
      replaceManualDistanceDraft(null);
      setManualLapAnchors([]);
      audioCues.prime();
      await wakeLock.request();
      if (user && auth.currentUser?.uid !== uid) return;
      // Phase B1: finalise plan metadata against the user's actual
      // activityType (chooser may have diverged from the prefill).
      // RunSetupModal carries the prefill snapshot on config.planMetadata;
      // here we recompute the four user-dependent fields and persist.
      // The type alone decides: the treadmill is where the run is done
      // (`config.place`, Pgm8), so a planned run on one is still the planned
      // run and the summary has nothing to ask about it.
      const finalisedMetadata = finalisePlanMetadata(
        config.planMetadata,
        config.activityType
      );
      const finalConfig: RunConfig = {
        ...config,
        planMetadata: finalisedMetadata,
        // A run started on a hot day is never judged slow afterwards.
        ...(hotNow ? { hotDay: true } : {}),
        ...(startWeather ? { startWeather } : {}),
      };
      startedThisVisitRef.current = true;
      setRunConfig(finalConfig);
      if (isOutdoorGpsRun(finalConfig) && ghostOffer.chosenRaceGhost) {
        raceGhostTrackerRef.current = createLiveRaceGhost(
          ghostOffer.chosenRaceGhost
        );
        ghostTrackerRef.current = null;
        liveGhostSnapRef.current = null;
        setLiveGhostSnap(null);
        setActiveGhost({
          kind: "race",
          run: ghostOffer.chosenRaceGhost,
          choice: ghostOffer.choice,
        });
      } else if (isOutdoorGpsRun(finalConfig) && ghostOffer.chosenGhost) {
        ghostTrackerRef.current = createLiveGhost(ghostOffer.chosenGhost);
        raceGhostTrackerRef.current = null;
        liveGhostSnapRef.current = null;
        setLiveGhostSnap(null);
        setActiveGhost({
          kind: "route",
          run: ghostOffer.chosenGhost,
          choice: ghostOffer.choice,
        });
        if (!targetRoute) {
          setTargetRoute([...ghostOffer.chosenGhost.points]);
          setRouteSource("run");
        }
      } else {
        ghostTrackerRef.current = null;
        raceGhostTrackerRef.current = null;
        liveGhostSnapRef.current = null;
        setLiveGhostSnap(null);
        setActiveGhost(null);
      }
      // Phase B3: capture the original-start epoch so the periodic
      // write effect persists it in every snapshot. Resume re-uses
      // the stored value (see handleResumeFromPrompt below).
      const startedAt = Date.now();
      const runId = allocateRunId(uid);
      const identity = createRunSessionIdentity(
        uid,
        runId,
        finalConfig,
        startedAt
      );
      clearWatchRunSyncStatus(uid);
      identityRef.current = identity;
      finishedRef.current = false;
      startedAtRef.current = startedAt;
      recordingStartedAtRef.current = null;
      movingEvidenceRef.current = noMovingEvidence();
      setActiveSessionId(identity.sessionId);
      watchRevisionRef.current = 0;
      watchConnectedRef.current = false;
      watchLastStatusCheckRef.current = 0;
      watchPhaseRef.current = "running";
      watchCommandLedgerRef.current.clear();
      // Persist the identity before the countdown and GPS. A crash while the
      // run waits for either can safely resume as a paused, zero-second run.
      setSnapshotWriteFailed(
        !writeStoredRun(uid, {
          v: RUN_RESUME_SCHEMA_VERSION,
          config: finalConfig,
          identity,
          watchRevision: 0,
          startedAt,
          accumulatedSeconds: 0,
          isRunning: false,
          points: [],
          lastWriteAt: startedAt,
          phase: "paused",
        })
      );
      // B0: runs ARE date-pinned (ADR-0002), so `offPlan` is meaningful here
      // and is already decided by computePlanMetadata — read, not re-derived.
      trackLifecycleEvent("session_started", {
        kind: "run",
        offPlan: planDecision.metadata.offPlan,
      });
      // Run27 (1): 3-2-1, then Go (handleGo).
      dispatch({ type: "COUNTDOWN" });
      countdown.begin();
    } finally {
      startingRef.current = false;
    }
  };

  const handleCoachChosen = (voice: CoachVoice) => {
    if (!coachAsk) return;
    setCoachPicked(voice);
    setCoachAsk(null);
    void updateProfile({ coachVoice: voice });
    handleStart(coachAsk, voice).catch((err) =>
      logger.error("[Run] Start after choosing a coach failed", err)
    );
  };

  /* Start anyway, on "Finding GPS": the clock starts at the tap, and the
     trace takes the first fix the reading gate passes, so distance counts
     from there. Not offered while location is refused, where no fix will
     come and the run would record none. */
  const handleStartAnyway = () => {
    gps.startAnyway();
    dispatch({ type: "START_ANYWAY" });
    startGpsClock(Date.now());
  };

  // ─── Start on arrival (Home's run card) ──────────────────────────
  // Home's Start goes straight into the run: the planned run as its card's
  // Start would begin it, or a free run as the Free tile would. The page
  // shows itself instead when there is something to see first
  // (startOnArrival). The flag comes off the address as soon as the page
  // acts on it, so going Back to this page from the summary, or a reload,
  // never starts another run.
  const [firstRunCheckOver, setFirstRunCheckOver] = useState(false);
  useEffect(() => {
    if (arrival !== "deciding" || !firstRunHint.owed) return;
    const t = setTimeout(() => setFirstRunCheckOver(true), FIRST_RUN_CHECK_MS);
    return () => clearTimeout(t);
  }, [arrival, firstRunHint.owed]);
  const startArrivalRun = useEffectEvent((kind: "planned" | "free") => {
    const audioCuesOn = profile?.audioCues !== false;
    const config =
      kind === "planned"
        ? easierRequested
          ? buildReadinessEasySwapConfig()
          : buildLaunchConfig(planDecision, audioCuesOn, launchShoeId)
        : buildTileConfig(
            "freerun",
            paceTable,
            planDecision.metadata,
            audioCuesOn,
            launchShoeId
          );
    if (easierRequested) setEasierRequested(false);
    handleStart(config).catch((err) => {
      logger.error("[Run] Start from Home failed", err);
      setArrival("done");
    });
  });
  const arrivalUid = profile?.uid;
  const arrivalPlanReady = isFreeformUser || !programLoading;
  const arrivalFirstRunHint = !firstRunHint.owed
    ? "not-due"
    : firstRunMoment
      ? "due"
      : runHistory.loading && !firstRunCheckOver
        ? "checking"
        : "not-due";
  const arrivalPlannedRun = launchWorkout !== null;
  /* Heat: a planned run started from Home waits a moment for the weather
     (Home reads it ahead, so it is usually known already). A hot day with
     an adjustment or a swap to offer shows the run's card, whose offer is
     a choice to make, and so does an extreme day, whose card says running
     outside isn't advised; a free run waits for nothing, and shows the
     picker only on an extreme day already known. */
  const arrivalWaitsForHeat = launchWorkout !== null;
  const [heatCheckOver, setHeatCheckOver] = useState(false);
  useEffect(() => {
    if (arrival !== "deciding" || !arrivalWaitsForHeat) return;
    const t = setTimeout(() => setHeatCheckOver(true), HEAT_CHECK_MS);
    return () => clearTimeout(t);
  }, [arrival, arrivalWaitsForHeat]);
  const heatFirst =
    heat.level === "extreme" ||
    (!easierRequested &&
      heat.level === "hot" &&
      (heatCanAdjust || heatSwapKind !== null));
  const arrivalHeat: ArrivalHeat =
    heat.status === "read"
      ? heatFirst
        ? "show"
        : "none"
      : arrivalWaitsForHeat && !heatCheckOver
        ? "checking"
        : "none";
  const arrivalRouteToFollow = targetRoute != null;
  const arrivalState = location.state;
  useEffect(() => {
    if (arrival !== "deciding" || phase !== "waiting" || !arrivalUid) return;
    const decision = startOnArrival({
      planReady: arrivalPlanReady,
      // Read here rather than from `resumePrompt`, which the restore
      // effect sets in this same pass.
      interruptedRun: readStoredRun(arrivalUid) !== null,
      routeToFollow: arrivalRouteToFollow,
      firstRunHint: arrivalFirstRunHint,
      plannedRun: arrivalPlannedRun,
      heat: arrivalHeat,
    });
    if (decision === "wait") return;
    setSearchParams(
      (params) => {
        params.delete(START_ON_ARRIVAL_PARAM);
        params.delete("easier");
        return params;
      },
      { replace: true, state: arrivalState }
    );
    // The decision reads localStorage and the router, outside React.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    setArrival(decision === "show" ? "done" : "starting");
    if (decision !== "show") startArrivalRun(decision);
    else if (easierRequested) setEasierRequested(false);
  }, [
    arrival,
    phase,
    arrivalUid,
    arrivalPlanReady,
    arrivalRouteToFollow,
    arrivalFirstRunHint,
    arrivalPlannedRun,
    arrivalHeat,
    arrivalState,
    easierRequested,
    setSearchParams,
  ]);

  // ─── Phase B3: persistence write + restore handlers ─────────────
  //
  // `writeSnapshot` is called from three places:
  //   1. The periodic-write interval (every 5s while active/paused).
  //   2. The visibilitychange→hidden handler (immediate write before
  //      the OS suspends the page).
  //   3. Manual-distance edits (synchronous, including while paused).
  //
  // It's a no-op when there's no run in flight (runConfig null, or
  // phase is waiting/acquiring/finished). The write itself
  // is best-effort — writeStoredRun returns false on quota / private
  // mode but never throws.
  const writeSnapshot = useCallback(
    (
      phaseOverride?: "active" | "paused",
      timerOverride?: { accumulatedSeconds: number; isRunning: boolean }
    ) => {
      if (finishedRef.current) return false;
      if (!runConfig) return false;
      if (phase !== "active" && phase !== "paused") return false;
      if (startedAtRef.current === null) return false;
      const uid = profile?.uid;
      if (!uid) return false;
      const snapshot: StoredRun = {
        v: RUN_RESUME_SCHEMA_VERSION,
        config: runConfig,
        ...(identityRef.current ? { identity: identityRef.current } : {}),
        watchRevision: watchRevisionRef.current,
        startedAt: startedAtRef.current,
        ...(recordingStartedAtRef.current !== null
          ? { recordingStartedAt: recordingStartedAtRef.current }
          : {}),
        accumulatedSeconds:
          timerOverride?.accumulatedSeconds ?? timer.getAccumulatedSeconds(),
        isRunning: timerOverride?.isRunning ?? timer.isRunning,
        points: gps.getPoints(),
        lastWriteAt: Date.now(),
        phase: phaseOverride ?? (phase === "paused" ? "paused" : "active"),
        ...(player.checkpoint ? { playerCheckpoint: player.checkpoint } : {}),
        ...(requiresManualDistance(runConfig) && manualDistanceDraftRef.current
          ? { manualDistanceDraft: manualDistanceDraftRef.current }
          : {}),
        ...(manualLapAnchors.length > 0 ? { manualLapAnchors } : {}),
      };
      const saved = writeStoredRun(uid, snapshot);
      // A boolean state bails out on repeated failures/successes. Updating a
      // timestamp here would itself re-render and schedule another write.
      setSnapshotWriteFailed(!saved);
      return saved;
    },
    [
      runConfig,
      phase,
      timer,
      gps,
      profile?.uid,
      player.checkpoint,
      manualLapAnchors,
    ]
  );

  /* The run's config as it finishes. A run started on this visit before
     the weather answered takes the hot day now, when the read the page
     opened with says hot, and the weather it started in (Eng3 call 4): the
     config is not changed mid-run, where its steps are being played. */
  const configAtFinish = (config: RunConfig): RunConfig => {
    if (!startedThisVisitRef.current) return config;
    const takesHot = !config.hotDay && hotNow;
    const takesWeather = !config.startWeather && startWeather !== null;
    if (!takesHot && !takesWeather) return config;
    return {
      ...config,
      ...(takesHot ? { hotDay: true } : {}),
      ...(takesWeather && startWeather ? { startWeather } : {}),
    };
  };

  const keepFinishedRun = (finish: StoredRunFinish, points: GPSPoint[]) => {
    const uid = profile?.uid;
    if (!uid || !runConfig || startedAtRef.current === null) return false;
    if (phase !== "active" && phase !== "paused") return false;
    const saved = writeStoredRun(uid, {
      v: RUN_RESUME_SCHEMA_VERSION,
      config: configAtFinish(runConfig),
      ...(identityRef.current ? { identity: identityRef.current } : {}),
      watchRevision: watchRevisionRef.current,
      startedAt: startedAtRef.current,
      ...(recordingStartedAtRef.current !== null
        ? { recordingStartedAt: recordingStartedAtRef.current }
        : {}),
      accumulatedSeconds: timer.getAccumulatedSeconds(),
      isRunning: false,
      // The trace the review reads, its moving time's holds in it.
      points,
      lastWriteAt: Date.now(),
      phase: "finished",
      finish,
      ...(player.checkpoint ? { playerCheckpoint: player.checkpoint } : {}),
      ...(requiresManualDistance(runConfig) && manualDistanceDraftRef.current
        ? { manualDistanceDraft: manualDistanceDraftRef.current }
        : {}),
    });
    setSnapshotWriteFailed(!saved);
    return saved;
  };

  const handleManualDistanceDraftChange = useCallback(
    (draft: ManualDistanceDraft) => {
      replaceManualDistanceDraft(draft.raw === "" ? null : draft);
      // Persist the latest keystroke synchronously, including while paused.
      writeSnapshot();
    },
    [replaceManualDistanceDraft, writeSnapshot]
  );

  // Periodic write: every 5s while a run is in flight, plus one immediate
  // write on phase/config/uid entry so a quick background before the first
  // tick still has a snapshot. Wrapping writeSnapshot in useEffectEvent keeps
  // the 5s interval stable across 1 Hz timer ticks and GPS updates instead of
  // tearing down and synchronously writing localStorage every second.
  const latestWriteSnapshot = useEffectEvent(writeSnapshot);
  useEffect(() => {
    if (phase !== "active" && phase !== "paused") return;
    const id = setInterval(() => {
      latestWriteSnapshot();
    }, 5000);
    latestWriteSnapshot();
    return () => clearInterval(id);
  }, [phase, timer.isRunning, player.checkpoint, runConfig, profile?.uid]);

  // visibilitychange→hidden: write immediately so a backgrounded tab
  // that the OS may suspend at any moment has the freshest possible
  // snapshot persisted. Distinct from useRunVisibility's onHidden
  // (which manages GPS/wake-lock); this one is purely persistence.
  useEffect(() => {
    if (phase !== "active" && phase !== "paused") return;
    const handler = () => {
      if (document.visibilityState === "hidden") latestWriteSnapshot();
    };
    document.addEventListener("visibilitychange", handler);
    return () => document.removeEventListener("visibilitychange", handler);
  }, [phase]);

  // Chooser branches:
  //   - Resume: rehydrate timer + GPS, set start/suppress refs, jump
  //     to the stored phase, restart wake-lock + GPS if appropriate.
  //   - Start new: clear storage, dismiss the prompt → setup modal.
  //   - Discard: clear storage, dismiss → navigate home.
  const resumingPromptRef = useRef(false);
  const handleResumeFromPrompt = useCallback(async () => {
    if (!resumePrompt || resumingPromptRef.current) return;
    const uid = profile?.uid;
    if (!uid || (user && auth.currentUser?.uid !== uid)) return;
    resumingPromptRef.current = true;
    try {
      audioCues.prime();
      await wakeLock.request();
      if (user && auth.currentUser?.uid !== uid) return;
      replaceManualDistanceDraft(
        requiresManualDistance(resumePrompt.config)
          ? (resumePrompt.manualDistanceDraft ?? null)
          : null
      );
      setManualLapAnchors(resumePrompt.manualLapAnchors ?? []);
      const coachingRestored = !!(
        resumeCoaching?.checkpoint &&
        resumeCoaching.segments &&
        player.restore(
          resumeCoaching.checkpoint,
          resumeCoaching.segments,
          resumePrompt.accumulatedSeconds,
          resumeCoaching.distance,
          resumeCoaching.mode
        )
      );
      resumedRef.current = !coachingRestored;
      const fallback = !!resumeCoaching?.segments?.length && !coachingRestored;
      setContinuedWithoutCoaching(fallback);
      if (coachingRestored) {
        // Restored state arrives on mount; it must not replay its step cue or
        // completion announcement. A subsequent real transition still speaks.
        segmentIndexRef.current = resumeCoaching!.checkpoint!.index;
      }
      if (fallback) {
        const activityType =
          requiresManualDistance(resumePrompt.config) &&
          !isTreadmillRun(resumePrompt.config)
            ? "manual"
            : "freerun";
        setRunConfig({
          ...resumePrompt.config,
          activityType,
          ...(isTreadmillRun(resumePrompt.config)
            ? { place: "treadmill" as const }
            : {}),
          segments: undefined,
          intervals: undefined,
          guidedWorkout: undefined,
          target: { type: "none" },
          paceAlerts: false,
          // Preserve the planned slot; the existing boundary records an
          // uncoached continuation as modified rather than an exact session.
          planMetadata: finalisePlanMetadata(
            resumePrompt.config.planMetadata,
            activityType
          ),
        });
      } else {
        setRunConfig(resumePrompt.config);
      }
      startedAtRef.current = resumePrompt.startedAt;
      recordingStartedAtRef.current = resumePrompt.recordingStartedAt ?? null;
      // Nothing before the app closed was kept: the restored trace's hold
      // keeps its timer (`runMovingTime.ts`).
      movingEvidenceRef.current = noMovingEvidence();
      const identity =
        resumePrompt.identity ??
        createRunSessionIdentity(
          uid,
          allocateRunId(uid),
          resumePrompt.config,
          resumePrompt.startedAt
        );
      identityRef.current = identity;
      finishedRef.current = false;
      setActiveSessionId(identity.sessionId);
      watchRevisionRef.current = resumePrompt.watchRevision ?? 0;
      watchConnectedRef.current = false;
      watchLastStatusCheckRef.current = 0;
      watchPhaseRef.current =
        resumePrompt.phase === "paused" || !resumePrompt.isRunning
          ? "paused"
          : "running";
      watchCommandLedgerRef.current.clear();
      // Auto-pause snapshots kept the active screen phase with a stopped
      // timer. Restore them as explicitly paused so GPS cannot run alone.
      const restoredPhase =
        resumePrompt.phase === "paused" || !resumePrompt.isRunning
          ? "paused"
          : "active";
      timer.rehydrate({
        accumulatedSeconds: resumePrompt.accumulatedSeconds,
        isRunning: restoredPhase === "active",
      });
      if (resumePrompt.points.length > 0) {
        gps.appendPoints(resumePrompt.points);
        /* Nothing was recorded between the app going away and now, and the
           timer leaves that gap out (rehydrate restarts it from the saved
           seconds). Hold the trace from the same moment, so the line from
           the last restored point to the first new fix is not timed as one
           long slow stretch: from the last write for a run that was moving,
           from its last point for one that was paused (the pause began then
           or just after, and the snapshot does not keep when). The phase
           effect below releases the hold once the run is moving. */
        const last = resumePrompt.points[resumePrompt.points.length - 1];
        gps.pause(
          restoredPhase === "active" ? resumePrompt.lastWriteAt : last.timestamp
        );
      }
      // 5s suppression window: the cold-start GPS chip won't fire its
      // first fix for a few seconds, and the existing gap-banner gate
      // would otherwise display "GPS recovering · last fix Xs ago"
      // using the stale lastFixAt from the restored trail.
      setGapBannerSuppressUntil(Date.now() + 5000);
      dispatch({ type: "RESUME_SNAPSHOT", phase: restoredPhase });
      setResumePrompt(null);
      // Restart GPS for outdoor runs that were active. Paused runs
      // get GPS back on user-driven Resume (handleResume below); we
      // only re-arm here when the snapshot itself was active.
      // A run stored before Pgm8 as `activityType: "treadmill"` reads as
      // a treadmill run too (`isTreadmillRun`), so it resumes without GPS.
      if (isOutdoorGpsRun(resumePrompt.config) && restoredPhase === "active") {
        gps.start();
      }
      haptic("medium");
    } finally {
      resumingPromptRef.current = false;
    }
  }, [
    resumePrompt,
    resumeCoaching,
    player,
    timer,
    gps,
    audioCues,
    wakeLock,
    replaceManualDistanceDraft,
    profile?.uid,
    user,
  ]);

  const profileUid = profile?.uid;
  const handleStartNewFromPrompt = useCallback(() => {
    if (profileUid) discardStoredSession(profileUid, resumePrompt?.identity);
    replaceManualDistanceDraft(null);
    setResumePrompt(null);
  }, [profileUid, replaceManualDistanceDraft, resumePrompt?.identity]);

  const handleDiscardFromPrompt = useCallback(() => {
    if (profileUid) discardStoredSession(profileUid, resumePrompt?.identity);
    replaceManualDistanceDraft(null);
    setResumePrompt(null);
    navigate("/");
  }, [
    navigate,
    profileUid,
    replaceManualDistanceDraft,
    resumePrompt?.identity,
  ]);

  /* Resume on Home's or Train's In progress strip (`?resume=1`) carries on
     with the stored run as soon as it is read, rather than asking again
     here. A run whose coaching could not be restored keeps the chooser,
     which says what is lost. The flag comes off the address once read, so
     Back to this page never resumes twice. */
  const resumeRequested = searchParams.get(RESUME_PARAM) === "1";
  const resumeFromStrip = useEffectEvent(() => {
    handleResumeFromPrompt().catch((err) =>
      logger.error("[Run] Resume from the In progress strip failed", err)
    );
  });
  const resumeState = location.state;
  useEffect(() => {
    if (!resumeRequested || phase !== "waiting" || !profileUid) return;
    // The restore effect reads the stored run in this same pass; wait for
    // its prompt rather than read the address as "nothing to resume".
    if (!resumePrompt && readStoredRun(profileUid) !== null) return;
    setSearchParams(
      (params) => {
        params.delete(RESUME_PARAM);
        return params;
      },
      { replace: true, state: resumeState }
    );
    // A one-shot reaction to the address, consumed above so it cannot
    // repeat; the stored run is read outside React.
    if (resumePrompt && !resumeCoaching?.fallback) resumeFromStrip();
  }, [
    resumeRequested,
    phase,
    profileUid,
    resumePrompt,
    resumeCoaching,
    resumeState,
    setSearchParams,
  ]);

  // Count seconds spent in acquiring phase
  useEffect(() => {
    if (phase !== "acquiring") {
      const reset = () => {
        setAcquiringSeconds(0);
      };
      reset();
      return;
    }
    const t = setInterval(() => setAcquiringSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  /* The first good fix starts the clock (Run25 call 2). While the run
     waits, useGPS takes only a fix within GPS_START_ACCURACY_M as the
     trace's first point, stamped when it was taken, so the clock starts on
     that point's time and the trace, its splits and the clock agree. */
  const startClockOnFix = useEffectEvent((at: number) => {
    dispatch({ type: "GPS_ACQUIRED" });
    startGpsClock(at);
  });
  const firstPointAt = gps.points[0]?.timestamp ?? null;
  useEffect(() => {
    if (phase === "acquiring" && firstPointAt !== null)
      startClockOnFix(firstPointAt);
  }, [phase, firstPointAt]);

  const gpsTrailKey = gps.pointsVersion ?? gps.points.length;
  const currentRollingPaceSec = useMemo(
    () => rollingPaceSeconds(gps.points, 30),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gpsTrailKey tracks in-place trail pushes alongside array replacement
    [gps.points, gpsTrailKey]
  );

  useEffect(() => {
    if (phase !== "active") return;
    const seconds = clockSeconds();
    /* Cumulative distance + elapsed, NOT a pace: the hook measures each
       split between markers itself. It used to be handed
       `calculatePace(gps.distance, timer.elapsed)` — the whole-run average
       — and then announced it as that kilometre's pace. Same mistake the
       pace alert below already documents, on the other cue. */
    // Run20 (5): not on a run-walk, whose pace is an average over its runs
    // and its walks, and whose every step speaks its own line; nor among
    // repeats, for the same reason (`speaksSplitsNow`).
    const snap = liveGhostSnapRef.current;
    const ghostCue =
      activeGhost && snap?.onRoute && snap.gapSec !== null
        ? { gapSec: snap.gapSec, choice: activeGhost.choice }
        : null;
    if (!runWalkSession && speakingSplits) {
      if (ghostCue) {
        audioCues.checkDistanceCue(gps.distance, seconds, ghostCue);
        audioCues.checkGhostKmCue?.(gps.distance, ghostCue);
      } else {
        audioCues.checkDistanceCue(gps.distance, seconds);
      }
      audioCues.checkTimeCue(seconds, gps.distance);
    }

    // Pace zone alerts for tempo/interval runs.
    //
    // Reads the ROLLING pace, not `(elapsed / distance)`. The whole-run
    // average is dragged permanently slow by a warm-up, so it sits past
    // the ±15s/km threshold for the rest of the session and the alert
    // repeats every 30 seconds from a small pool while the runner is
    // actually on pace — the loudest version of the "same sentence over
    // and over" report. gps.ts has said the average "lags badly mid-run"
    // since rollingPace was written; only the live display used it.
    //
    // `null` means the window has too little data to judge, and we say
    // nothing rather than falling back to the average.
    // Heat: a heart-rate ceiling, while beats arrive, governs in place of
    // the paces (heatAdjustment.ts).
    const heatCeiling = runConfig?.heatAdjustment?.hrCeiling ?? null;
    const hrGoverns = heatCeiling !== null && hr.bpm !== null;
    if (
      hrGoverns &&
      heatHeartRateCueDue({
        bpm: hr.bpm,
        ceiling: heatCeiling,
        now: Date.now(),
        lastSpokeAt: heatHrSpokeAtRef.current,
      })
    ) {
      audioCues.speak(heatHeartRateCue(heatCeiling));
      heatHrSpokeAtRef.current = Date.now();
    }
    if (
      !hrGoverns &&
      judgingPace &&
      runConfig?.target?.type === "pace" &&
      runConfig.target.value
    ) {
      if (currentRollingPaceSec !== null) {
        audioCues.checkPaceAlert(
          currentRollingPaceSec,
          runConfig.target.value,
          seconds
        );
      }
    }

    // Run24 (12), deep dive D17: an easy or a long run going faster than
    // easy, in its easy running only (`judgesEasyNow`), never on a run-walk.
    // With a live heart rate and a max the runner measured, heart rate
    // judges it (`easyHeartRateCeiling`, F1). Otherwise, a max guessed from
    // age included, pace does, for a runner with a confirmed benchmark
    // (`paceTable`, RUN-EV-08), and nobody without one. A run adjusted for heat is heat's to judge: its heart-rate
    // ceiling while beats arrive (`hrGoverns`, the same ceiling on
    // an easy run, from a measured max only), else the eased easy pace, and
    // none when adjusted to effort only. So the heat line and the easy
    // heart-rate cue never both speak on one run.
    const adjustedForHeat = !!runConfig?.heatAdjustment;
    const easyTable = runConfig?.heatAdjustment
      ? heatEasedPaceTable(paceTable, runConfig.heatAdjustment)
      : paceTable;
    const easyFastEdge = easyTable?.easy[0];
    const easyHrCeiling =
      hr.bpm != null && !adjustedForHeat
        ? easyHeartRateCeiling(hr.maxHr, hr.maxHrSource === "measured")
        : 0;
    // F2: nor on a run whose easy band could only be walked. It goes by
    // feel, heart rate included, with talking as its target.
    const easyByFeel = easyRunAdvice(easyTable) === "by_feel";
    if (!hrGoverns && !runWalkSession && judgingEasy && !easyByFeel) {
      if (hr.bpm != null && easyHrCeiling > 0) {
        audioCues.checkEasyHeartRate(hr.bpm, easyHrCeiling, seconds);
      } else if (easyFastEdge) {
        if (currentRollingPaceSec !== null) {
          audioCues.checkEasyCeiling(
            currentRollingPaceSec,
            easyFastEdge,
            seconds
          );
        }
      }
    }

    // Halfway and final 500m for distance targets.
    // target.value is metres per the RunConfig contract (see the
    // type definition in RunSetupModal). Read through the helper
    // so the prior `* 1000` regression class can't reappear via
    // copy-paste — both sides of the pipeline now agree on metres
    // because templateToPrefill converts km→m at the bridge.
    const targetMeters = getDistanceTargetMeters(runConfig?.target);
    if (targetMeters > 0) {
      audioCues.checkHalfway(gps.distance, targetMeters, !!ghostCue);
      audioCues.checkFinal500(gps.distance, targetMeters);
    }
  }, [
    gps.distance,
    currentRollingPaceSec,
    timer.elapsed,
    clockSeconds,
    phase,
    audioCues,
    runConfig,
    judgingPace,
    runWalkSession,
    speakingSplits,
    paceTable,
    judgingEasy,
    hr.bpm,
    hr.maxHr,
    hr.maxHrSource,
    activeGhost,
  ]);

  // A guided run's lines, on the run's clock: after the cues above, which
  // they give way to, and still while the run is paused.
  useEffect(() => {
    if (phase !== "active" || !coachedRun) return;
    audioCues.checkCoachedRun(coachedRun, clockSeconds(), gps.distance);
  }, [phase, coachedRun, audioCues, clockSeconds, timer.elapsed, gps.distance]);

  // Live Activity (lock screen / Dynamic Island) — mirrors the HUD stats
  // for outdoor GPS runs. Same rolling-pace source as RunBottomSheet, so
  // the lock screen can never disagree with the in-app display. The seam
  // module is inert on web / without the plugin, start is idempotent, and
  // updates are throttled + deduped internally — this effect just feeds
  // it the current truth every tick.
  useEffect(() => {
    if (!isOutdoorGpsRun(runConfig)) return;
    if (phase !== "active" && phase !== "paused") return;
    const paceS = currentRollingPaceSec;
    // The card names the session the run was started as, or its type.
    const name =
      coachedRun?.name ??
      runInProgressName({
        metadata: runConfig?.planMetadata,
        launch: { templateId: launchWorkout?.id, racePace: launchRacePace },
        unit,
        typeName: ACTIVITY_TYPES.find((a) => a.type === runConfig?.activityType)
          ?.name,
      });
    const isPaused = phase === "paused" || autoPaused;
    const data = {
      distance: distanceLabel(gps.distance, unit),
      pace: paceS !== null ? paceLabel(paceS, unit) : "—",
      elapsed: timer.formatTime(clockSeconds()),
      label: isPaused ? "Paused" : name,
      paused: isPaused,
    };
    void startRunActivity(data);
    void updateRunActivity(data);
  }, [
    phase,
    autoPaused,
    timer,
    timer.elapsed,
    clockSeconds,
    gps.distance,
    currentRollingPaceSec,
    unit,
    runConfig,
    coachedRun,
    launchWorkout,
    launchRacePace,
  ]);

  // Dismiss the Live Activity the moment the run leaves the live states
  // (finish → summary, discard, GPS-fail exit) and on unmount — a card
  // that outlives its run is stale UI on the lock screen. Both calls are
  // no-ops when nothing is live.
  useEffect(() => {
    if (phase === "active" || phase === "paused") return;
    void endRunActivity();
  }, [phase]);
  useEffect(
    () => () => {
      void endRunActivity();
    },
    []
  );

  /* Auto-pause (runAutoPause.ts): GPS and, on iOS, the phone's motion
     sensors decide when the clock stops by itself and starts again. The
     sensors run from Start to the finish of an outdoor run with
     auto-pause on, so Motion & Fitness is asked for beside location,
     through the countdown and while GPS is still being found. Auto-pause
     itself comes into play only with the clock (phase active, Run25 call
     2), and reads only what the sensors saw from the clock's start
     (`motionFrom`), so nothing they saw while GPS was found pauses the run
     or holds it running. */
  const motionSessionId =
    activeSessionId &&
    runConfig?.autoPause &&
    isOutdoorGpsRun(runConfig) &&
    (phase === "countdown" ||
      phase === "acquiring" ||
      phase === "active" ||
      phase === "paused")
      ? activeSessionId
      : null;
  const runMotion = useRunMotion(motionSessionId);
  const inRecovery = phase === "active" && player.current?.type === "recovery";
  // The truth for the next step, read synchronously; `autoPaused` is its
  // copy for rendering.
  const autoPauseRef = useRef<AutoPauseState>(AUTO_PAUSE_IDLE);
  // Bumped when a pending window is due, to step again with nothing new.
  const [autoPauseRecheck, setAutoPauseRecheck] = useState(0);

  const evaluateAutoPause = useEffectEvent(() => {
    if (autoPauseTimer.current) {
      clearTimeout(autoPauseTimer.current);
      autoPauseTimer.current = null;
    }
    const eligible =
      phase === "active" &&
      !!runConfig?.autoPause &&
      !requiresManualDistance(runConfig);
    if (!eligible) {
      /* Out of play (paused by hand, finished, auto-pause off): no window
         stays open, and the next Go or Resume arms it afresh. An
         auto-pause in force is Resume's to end. */
      autoPauseRef.current = {
        ...AUTO_PAUSE_IDLE,
        paused: autoPauseRef.current.paused,
      };
      return;
    }
    const step = stepAutoPause(autoPauseRef.current, {
      now: Date.now(),
      gps: gps.currentPoint,
      // The run's evidence starts with its clock (Run25 call 2).
      motion: motionFrom(runMotion, recordingStartedAtRef.current),
      inRecovery,
    });
    autoPauseRef.current = step.state;
    if (step.change === "pause") {
      timerRef.current.pause();
      setAutoPaused(true);
      haptic("medium");
    } else if (step.change === "resume") {
      timerRef.current.resume();
      setAutoPaused(false);
      haptic("light");
    }
    /* A window closes on time even when nothing new arrives: the
       evidence is read again then, so a fix that went stale meanwhile
       (a low speed, then GPS lost) stops nothing. Re-armed on every
       step, as each one measures from when the evidence began, not from
       when the timer was set. */
    if (step.recheckAt !== null) {
      autoPauseTimer.current = setTimeout(
        () => setAutoPauseRecheck((n) => n + 1),
        Math.max(0, step.recheckAt - Date.now())
      );
    }
  });

  useEffect(() => {
    evaluateAutoPause();
  }, [
    gps.currentPoint,
    runMotion,
    phase,
    autoPaused,
    runConfig,
    inRecovery,
    autoPauseRecheck,
  ]);

  // Unmount-only teardown for the auto-pause recheck.
  useEffect(() => {
    return () => {
      if (autoPauseTimer.current) clearTimeout(autoPauseTimer.current);
    };
  }, []);

  /* Run28 call 1: with auto-pause off, the finish replays the GPS-only
     auto-pause rule over the run (`runMovingTime.ts`), so it keeps what
     that rule reads: every fix the screen saw while the clock ran, as
     auto-pause would have read it (`gps.currentPoint`), when the plan was
     in a recovery, which is never stopped, and whether the run was ever
     paused by hand, which keeps its timer. In memory only. */
  const movingFix = gps.currentPoint;
  const keepsMovingFixes =
    phase === "active" && !runConfig?.autoPause && isOutdoorGpsRun(runConfig);
  useEffect(() => {
    if (!keepsMovingFixes || !movingFix) return;
    const fixes = movingEvidenceRef.current.fixes;
    const last = fixes.at(-1);
    if (last && movingFix.timestamp <= last.timestamp) return;
    fixes.push({
      timestamp: movingFix.timestamp,
      speed: movingFix.speed,
      accuracy: movingFix.accuracy,
    });
  }, [keepsMovingFixes, movingFix]);
  useEffect(() => {
    const windows = movingEvidenceRef.current.recoveries;
    const open = windows.at(-1);
    if (inRecovery && (!open || open.to !== null))
      windows.push({ from: Date.now(), to: null });
    else if (!inRecovery && open && open.to === null) open.to = Date.now();
  }, [inRecovery]);
  useEffect(() => {
    if (phase === "paused") movingEvidenceRef.current.pausedByHand = true;
  }, [phase]);

  /* The trace's clock follows the run's. While the run's clock is stopped
     — a pause, an auto-pause — useGPS records nothing
     and stamps the next point with the time held, so splits, best efforts
     and the live pace count moving time only, as `duration` always has
     (gps.ts `pausedMs`). Derived from the phase and `autoPaused`, the state
     that stands for the timer being stopped, rather than called beside
     each timer.pause(): a path added later cannot stop one clock and not
     the other. */
  const clockHeld = phase === "paused" || (phase === "active" && autoPaused);
  const clockRunning = phase === "active" && !autoPaused;
  const heartClockRef = useRef<{
    uid: string;
    sessionId: string;
    running: boolean;
  } | null>(null);
  useEffect(() => {
    const previous = heartClockRef.current;
    if (!heartRateEligible || !activeSessionId || !user?.uid) {
      if (previous?.running)
        pauseMoving(previous.uid, previous.sessionId, Date.now());
      heartClockRef.current = null;
      return;
    }
    if (
      previous?.uid === user.uid &&
      previous.sessionId === activeSessionId &&
      previous.running === clockRunning
    )
      return;
    if (previous?.running)
      pauseMoving(previous.uid, previous.sessionId, Date.now());
    if (clockRunning) beginMoving(user.uid, activeSessionId, Date.now());
    heartClockRef.current = {
      uid: user.uid,
      sessionId: activeSessionId,
      running: clockRunning,
    };
  }, [heartRateEligible, activeSessionId, user?.uid, clockRunning]);
  const watchPhase: WatchRunPhase | null =
    phase === "active"
      ? autoPaused
        ? "paused"
        : "running"
      : phase === "paused"
        ? "paused"
        : null;
  // The structured run's live step, in the Run screen's own words, for the
  // Watch to draw and buzz on (`watchRunStep`). Null on a run without steps.
  const watchStep = () =>
    watchRunStep({
      segments: player.segments,
      index: player.state.index,
      phaseElapsed: player.state.phaseElapsed,
      phaseDistanceCovered: player.state.phaseDistanceCovered,
      unit,
      band: intervalBand,
    });
  const publishWatchBeat = (sessionId: string, phase: WatchRunPhase) => {
    const snap = liveGhostSnapRef.current;
    const watchGhost =
      activeGhost && snap?.onRoute && snap.gapSec !== null
        ? liveGhostWatchLabel(snap.gapSec)
        : null;
    void publishWatchRunSnapshot({
      sessionId,
      revision: watchRevisionRef.current,
      phase,
      elapsedSeconds: timer.elapsed,
      distanceMeters: gps.distance,
      paceSecondsPerKm: currentRollingPaceSec,
      recordedAtMs: Date.now(),
      unit,
      step: watchStep(),
      ghostLabel: watchGhost?.label ?? null,
      ghostAhead: watchGhost?.ahead ?? null,
    }).then(async (accepted) => {
      if (!accepted || watchConnectedRef.current) return;
      const now = Date.now();
      if (now - watchLastStatusCheckRef.current < 10_000) return;
      watchLastStatusCheckRef.current = now;
      const status = await getWatchRunStatus();
      if (
        identityRef.current?.sessionId === sessionId &&
        status.available &&
        status.paired &&
        status.installed &&
        status.reachable &&
        status.enabled &&
        (!status.activeSessionId || status.activeSessionId === sessionId)
      )
        watchConnectedRef.current = true;
    });
  };
  // The Watch's snapshot goes out on a beat (useWatchSnapshotBeat): every
  // second while running, every five while paused. Publishing from a render
  // effect sent two or three a second, each one a native state-file write,
  // and none at all while paused, which left the Watch's controls greyed.
  const publishWatchNow = () => {
    const identity = identityRef.current;
    if (
      !watchEligible ||
      !identity ||
      identity.sessionId !== activeSessionId ||
      identity.uid !== user?.uid ||
      !watchPhase
    )
      return;
    if (watchPhaseRef.current !== watchPhase) {
      watchPhaseRef.current = watchPhase;
      watchRevisionRef.current += 1;
      writeSnapshot(watchPhase === "paused" ? "paused" : "active");
    }
    publishWatchBeat(identity.sessionId, watchPhase);
  };
  useWatchSnapshotBeat(
    watchEligible && user?.uid ? watchPhase : null,
    activeSessionId ?? null,
    publishWatchNow
  );
  // A new step reaches the Watch at once rather than on the next beat (five
  // seconds apart while paused, where Skip step can still move it), so the
  // wrist's haptic lands with the phone's cue.
  const publishWatchStepChange = useEffectEvent(publishWatchNow);
  const watchStepIndex = player.state.index;
  useEffect(() => {
    if (watchStepIndex >= 0) publishWatchStepChange();
  }, [watchStepIndex]);
  const { pause: holdTrace, resume: releaseTrace } = gps;
  useEffect(() => {
    if (clockHeld) holdTrace();
    else if (clockRunning) releaseTrace();
  }, [clockHeld, clockRunning, holdTrace, releaseTrace]);

  // The player object changes on every render; its callbacks stay stable.
  // A state update from tick must not trigger another tick on the same totals.
  useEffect(() => {
    if (phase === "active" && sessionSegments) startSessionPlayer();
  }, [phase, sessionSegments, startSessionPlayer]);

  useEffect(() => {
    if (phase === "active" && sessionSegments)
      tickSessionPlayer(
        clockSeconds(),
        requiresManualDistance(runConfig) ? 0 : gps.distance
      );
  }, [
    timer.elapsed,
    clockSeconds,
    gps.distance,
    phase,
    sessionSegments,
    tickSessionPlayer,
    runConfig,
  ]);

  // STRUCT-SESS-02: the segment announces itself — cue copy is authored by
  // the builders alongside the labels, so tempo blocks and strides speak
  // without any player-side vocabulary switch. Haptic on effort changes.
  useEffect(() => {
    if (!sessionSegments) return;
    if (player.state.index === segmentIndexRef.current) return;
    segmentIndexRef.current = player.state.index;
    if (player.isComplete) {
      audioCues.speak(sessionCompleteCue(cueSeed));
      haptic("success");
      return;
    }
    const seg = player.current;
    if (!seg) return;
    if (seg.cue) audioCues.speak(seg.cue);
    if (seg.type === "hard") haptic("intervalHard");
    else if (seg.type === "recovery") haptic("intervalEasy");
  }, [player.state.index, player, sessionSegments, audioCues, cueSeed]);

  const finishRun = (distanceOverride?: number, requireDurable = false) => {
    if (finishedRef.current) return false;
    // Persist the finished review before navigating. A relaunch can reopen
    // RunSummary with its original run ID and stopped clock.
    const finishedAt = Date.now();
    const clockAtFinish = clockSeconds();
    const finalDistance = distanceOverride ?? gps.distance;
    /* The run's moving time (Run28 call 1): with auto-pause off, read from
       its trace, whose points then carry the stops it would have paused
       for; otherwise its timer. The summary, the save and the post all
       read these points and seconds. */
    const evidence = movingEvidenceRef.current;
    const moving = movingTimeOf({
      points: requiresManualDistance(runConfig) ? [] : gps.getPoints(),
      fixes: evidence.fixes,
      recoveries: evidence.recoveries,
      startedAt: recordingStartedAtRef.current,
      finishedAt,
      elapsedSeconds: clockAtFinish,
      autoPause: !!runConfig?.autoPause,
      outdoorGps: isOutdoorGpsRun(runConfig),
      pausedByHand: evidence.pausedByHand,
    });
    const points = moving.points;

    // PR H (audit P1 #9): compute route-quality metrics at finish.
    // Only meaningful for outdoor GPS runs — treadmill / manual
    // have no points and would always score "poor" by the
    // <-5-fixes rule. We skip the computation entirely for those
    // and let RunSummary persist null on the run doc.
    const routeQuality = isOutdoorGpsRun(runConfig)
      ? computeRouteQuality({
          acceptedAccuracies: points
            .map((p) => p.accuracy)
            .filter((a): a is number => typeof a === "number"),
          rejectedFixCount: gps.getRejectedFixCount(),
          backgroundGapMs: backgroundGapMsRef.current,
          /* On the moving clock: a pause records nothing, and a wait at a
             crossing is not a gap in reception. Read on the wall clock,
             two stops on a run would mark its route "patchy". */
          fixTimestamps: points.map(movingClockMs),
        })
      : null;

    const structuredLapSplits = resumedRef.current
      ? []
      : player.lapSplits(clockAtFinish, gps.distance);
    const manualLapSplits = buildManualLapSplits(
      manualLapAnchors,
      clockAtFinish,
      finalDistance
    );
    const lapSplits =
      manualLapSplits.length > 0 ? manualLapSplits : structuredLapSplits;

    const finish: StoredRunFinish = {
      finishedAt,
      watchCompanionUsed: watchConnectedRef.current,
      distance: finalDistance,
      elapsed: moving.seconds,
      splits: calculateSplits(points, SPLIT_LAP_IS_METRIC),
      elevationGain: totalElevationGain(points),
      intervalData:
        runConfig?.activityType === "intervals"
          ? runConfig.intervals
          : undefined,
      routeQuality,
      workPortion:
        resumedRef.current || requiresManualDistance(runConfig)
          ? null
          : player.workPortion(clockAtFinish, gps.distance),
      // F3: the hills in that work, which the summary judges a tempo by.
      workHills:
        resumedRef.current || requiresManualDistance(runConfig)
          ? null
          : hillsOver(points, player.workRanges(gps.distance)),
      ...(lapSplits.length > 0 ? { lapSplits } : {}),
    };
    const previousRevision = watchRevisionRef.current;
    if (watchEligible && identityRef.current) watchRevisionRef.current += 1;
    const persisted = keepFinishedRun(finish, points);
    if (requireDurable && !persisted) {
      watchRevisionRef.current = previousRevision;
      return false;
    }
    // A queued periodic or visibility write from the previous render must
    // never replace the persisted finished review with an active snapshot.
    finishedRef.current = true;
    // An outdoor run that never got a usable GPS lock records ≤1 point.
    if (
      distanceOverride === undefined &&
      isOutdoorGpsRun(runConfig) &&
      points.length < 2
    ) {
      toast(
        "GPS never locked on. Your time is saved, with no route or distance."
      );
    }
    if (heartRateEligible && identityRef.current && user?.uid)
      finishMoving(user.uid, identityRef.current.sessionId, finishedAt);
    timer.pause();
    gps.stop();
    wakeLock.release();
    dispatch({ type: "FINISH" });
    if (watchEligible && identityRef.current) {
      watchPhaseRef.current = "review";
      void publishWatchRunSnapshot({
        sessionId: identityRef.current.sessionId,
        revision: watchRevisionRef.current,
        phase: "review",
        elapsedSeconds: finish.elapsed,
        distanceMeters: finish.distance,
        paceSecondsPerKm: rollingPaceSeconds(points, 30),
        recordedAtMs: finishedAt,
        unit,
      });
    }

    navigate("/run-summary", {
      state: {
        identity: identityRef.current,
        recordingStartedAt: recordingStartedAtRef.current,
        finishedAt,
        watchRevision: watchRevisionRef.current,
        watchCompanionUsed: finish.watchCompanionUsed,
        points,
        distance: finish.distance,
        elapsed: finish.elapsed,
        /* The stored record stays metric like every other saved quantity —
           an imperial reader's mile laps are recomputed from the trace at
           display (splitsForDisplay), so flipping the preference never
           rewrites a run. */
        splits: finish.splits,
        elevationGain: finish.elevationGain,
        runConfig: runConfig ? configAtFinish(runConfig) : runConfig,
        intervalData: finish.intervalData,
        routeQuality: finish.routeQuality,
        // What the session's work segments covered, which the summary
        // judges the session by. On the distance the player was ticked
        // with, the run's own, not a hand-entered total; none after a
        // unverifiable resume (`resumedRef`) or when only the final whole-run distance
        // is known. Manual step completion is not a measured work distance.
        workPortion: finish.workPortion,
        workHills: finish.workHills,
        lapSplits: finish.lapSplits,
      },
    });
    return true;
  };

  const handleManualLap = () => {
    const distanceNow = requiresManualDistance(runConfig)
      ? treadmillDistance
      : gps.distance;
    const elapsedNow = clockSeconds();
    const prev = manualLapAnchors[manualLapAnchors.length - 1] ?? {
      elapsed: 0,
      distance: 0,
    };
    const lapSec = Math.max(0, Math.round(elapsedNow - prev.elapsed));
    const lapDist = Math.max(0, Math.round(distanceNow - prev.distance));
    if (lapSec <= 0 && lapDist <= 0) return;
    const lapNum = manualLapAnchors.length + 1;
    setManualLapAnchors((anchors) => [
      ...anchors,
      { elapsed: elapsedNow, distance: distanceNow },
    ]);
    haptic("medium");
    const pace = lapPaceSecondsPerKm(lapDist, lapSec);
    toast(
      pace !== null
        ? `Lap ${lapNum} · ${paceMinSec(pace, unit)} ${paceUnitLabel(unit)}`
        : `Lap ${lapNum} · ${formatClock(lapSec)}`
    );
  };

  const handlePause = () => {
    haptic("medium");
    /* Not when auto-pause already stopped it. `timer.pause()` banks the
       time since the last start into the run's seconds and is not
       idempotent, so a second call banked it AGAIN: tapping Pause while
       auto-paused at a crossing added everything since the last resume to
       the run's duration a second time. */
    if (timer.isRunning) timer.pause();
    if (isOutdoorGpsRun(runConfig)) gps.stop();
    dispatch({ type: "PAUSE" });
  };

  const handleResume = () => {
    haptic("medium");
    if (isOutdoorGpsRun(runConfig)) gps.start();
    recordingStartedAtRef.current ??= Date.now();
    timer.resume();
    /* Resuming by hand ends an auto-pause too. Left set, the timer would
       run under an "Auto-paused" banner with the trace still held, until
       the runner moved; cleared, auto-pause re-arms as normal if they are
       still standing. */
    autoPauseRef.current = AUTO_PAUSE_IDLE;
    setAutoPaused(false);
    dispatch({ type: "RESUME" });
  };

  const applyWatchCommand = useEffectEvent((command: WatchRunCommand) => {
    const previous = watchCommandLedgerRef.current.get(command);
    if (previous) {
      void acknowledgeWatchRunCommand(previous);
      trackLifecycleEvent("watch_command_answered", {
        watchAction: command.action,
        accepted: previous.accepted,
        repeated: true,
        ...(previous.reason ? { rejection: previous.reason } : {}),
      });
      return;
    }
    const identity = identityRef.current;
    const context =
      watchEligible && identity && (phase === "active" || phase === "paused")
        ? {
            uid: identity.uid,
            sessionId: identity.sessionId,
            revision: watchRevisionRef.current,
            phase: watchPhaseRef.current,
          }
        : null;
    const reason = validateWatchRunCommand(
      command,
      context,
      auth.currentUser?.uid ?? null
    );
    let accepted = false;
    if (!reason && identity) {
      watchConnectedRef.current = true;
      if (command.action === "end") {
        accepted = finishRun(undefined, true);
      } else {
        const wasPaused = command.action === "resume";
        const accumulatedSeconds = timer.getAccumulatedSeconds();
        if (wasPaused) handleResume();
        else handlePause();
        const oldRevision = watchRevisionRef.current;
        const nextPhase: WatchRunPhase = wasPaused ? "running" : "paused";
        watchRevisionRef.current = oldRevision + 1;
        watchPhaseRef.current = nextPhase;
        accepted = writeSnapshot(wasPaused ? "active" : "paused", {
          accumulatedSeconds,
          isRunning: wasPaused,
        });
        if (!accepted) {
          // No durable phone state means no accepted Watch command. Put the
          // running state back before reporting the failed control.
          if (wasPaused) {
            timer.pause();
            if (isOutdoorGpsRun(runConfig)) gps.stop();
            dispatch({ type: "PAUSE" });
          } else {
            if (isOutdoorGpsRun(runConfig)) gps.start();
            timer.resume();
            dispatch({ type: "RESUME" });
          }
          watchRevisionRef.current = oldRevision;
          watchPhaseRef.current = wasPaused ? "paused" : "running";
        } else {
          void publishWatchRunSnapshot({
            sessionId: identity.sessionId,
            revision: watchRevisionRef.current,
            phase: nextPhase,
            elapsedSeconds: clockSeconds(),
            distanceMeters: gps.distance,
            paceSecondsPerKm: currentRollingPaceSec,
            recordedAtMs: Date.now(),
            unit,
            step: watchStep(),
          });
        }
      }
    }
    const ack: WatchRunCommandAck = {
      sessionId: command.sessionId,
      commandId: command.commandId,
      revision: watchRevisionRef.current,
      phase: watchPhaseRef.current,
      accepted,
      ...(!accepted ? { reason: reason ?? "command-failed" } : {}),
    };
    watchCommandLedgerRef.current.remember(ack);
    void acknowledgeWatchRunCommand(ack);
    // Aggregate only: the action and its answer, never the run or session.
    trackLifecycleEvent("watch_command_answered", {
      watchAction: command.action,
      accepted,
      ...(ack.reason ? { rejection: ack.reason } : {}),
    });
  });
  useEffect(() => {
    if (!watchEligible || !activeSessionId) return;
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    void subscribeWatchRunCommands((command) =>
      applyWatchCommand(command)
    ).then((stop) => {
      if (disposed) stop();
      else unsubscribe = stop;
    });
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [watchEligible, activeSessionId]);

  const handleSwitchToManual = useCallback(() => {
    /* GPS failed, or the user waited 15s+ for a lock that never came. Rather than
       start an outdoor run with zero fixes (the canonical 0km bug),
       transition to manual distance entry: stop the geolocation
       watcher, flip the activity type so TreadmillMode mounts on the
       next render, jump straight to 'active' (NOT 'waiting' — that
       would re-prompt the setup modal) and start the timer.

       Writes activityType='manual' (not the treadmill place) so
       History, RunDetail, etc. can label the run honestly: the user
       was outdoors and intended a real run, GPS just didn't lock.
       requiresManualDistance() and isOutdoorGpsRun() both treat
       'manual' identically to a treadmill run — this difference is
       cosmetic / labelling only.

       audioCues.prime() / wakeLock.request() were called when the run
       originally entered the acquiring phase and don't need to fire
       again. The clock starts now, and the run's start with it: the
       seconds spent finding GPS are not the run's (Run25 call 2). */
    gps.stop();
    replaceManualDistanceDraft(null);
    setRunConfig((prev) =>
      prev
        ? {
            ...prev,
            activityType: "manual",
            // Preserve the displayed ad-hoc/guided structure when its original
            // activity type no longer selects the segment builder.
            ...(sessionSegments ? { segments: sessionSegments } : {}),
          }
        : prev
    );
    dispatch({ type: "MANUAL_FALLBACK" });
    const at = Date.now();
    if (recordingStartedAtRef.current === null) stampRunStart(at);
    timer.start(at);
    haptic("go");
  }, [gps, timer, sessionSegments, replaceManualDistanceDraft, stampRunStart]);

  const handleMoveToTreadmill = useCallback(() => {
    /* On a treadmill after all. A run from Home's Start never passes the
       setup's "On a treadmill" switch (Pgm8), so the GPS screen offers
       it. Only the place changes, as with the switch: the type, the
       session and the plan's link stay, and the distance is typed in from
       the treadmill at the end. */
    gps.stop();
    replaceManualDistanceDraft(null);
    setRunConfig((prev) => (prev ? { ...prev, place: "treadmill" } : prev));
    dispatch({ type: "MANUAL_FALLBACK" });
    const at = Date.now();
    if (recordingStartedAtRef.current === null) stampRunStart(at);
    timer.start(at);
    haptic("go");
  }, [gps, timer, replaceManualDistanceDraft, stampRunStart]);

  const handleCancelAcquiring = useCallback(() => {
    gps.stop();
    if (profile?.uid) discardStoredSession(profile.uid, identityRef.current);
    // Back to the run's own card, where Customise is.
    setArrival("done");
    dispatch({ type: "CANCEL_ACQUIRING" });
  }, [gps, profile]);

  if (locked && (phase === "active" || phase === "paused")) {
    const unlockScreen = () => {
      lastLockTapRef.current = 0;
      setLocked(false);
      haptic("medium");
    };
    const handleLockSurfaceClick = (
      event: React.MouseEvent<HTMLDivElement>
    ) => {
      // Keyboard / assistive activation is handled on the unlock button below.
      if (event.detail === 0) return;
      const now = Date.now();
      if (now - lastLockTapRef.current <= 380) {
        unlockScreen();
      } else {
        lastLockTapRef.current = now;
        haptic("light");
      }
    };
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- keyboard and assistive technology unlock through the focused Unlock run controls button inside
      <div
        className="fixed inset-0 z-50 flex flex-col items-center touch-manipulation select-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
        style={{ backgroundColor: THEME.bg }}
        onClick={handleLockSurfaceClick}
        onDoubleClick={unlockScreen}
      >
        {(snapshotWriteFailed || continuedWithoutCoaching) && (
          <div className="absolute left-[var(--safe-left)] right-[var(--safe-right)] top-[calc(var(--safe-top)+0.75rem)] space-y-2 px-4">
            {recoveryNotice}
          </div>
        )}
        {/* The run's own figures, dimmed, where they were: the time big, the
            distance under it. The way out is where Pause was. */}
        <div className="flex flex-1 flex-col items-center justify-center">
          <p
            className="font-figure font-bold tabular-nums tracking-tight text-white/75"
            style={{
              fontSize: heroFontSize(timer.formatTime(timer.elapsed)),
              lineHeight: 0.9,
            }}
          >
            {timer.formatTime(timer.elapsed)}
          </p>
          <p
            className="mt-4 font-figure font-bold tabular-nums text-white/65"
            style={{ fontSize: "clamp(24px, 7.6vw, 32px)" }}
          >
            {/* In the reader's unit, as the sheet under it reads: this said
              "km" over a kilometre figure to a runner who reads miles. */}
            {distanceValue(
              requiresManualDistance(runConfig)
                ? treadmillDistance
                : gps.distance,
              unit,
              2
            )}{" "}
            <span className="font-sans text-sm font-medium">
              {distanceUnitLabel(unit)}
            </span>
          </p>
        </div>
        <div className="w-full px-[20px] pb-[calc(16px+var(--safe-bottom))]">
          <RunControlButton
            ref={unlockButtonRef}
            aria-label="Double-tap to unlock run controls"
            label="Double-tap to unlock"
            onClick={(event) => {
              // Keyboard and assistive technology activate a button with
              // detail zero. Pointer taps bubble to the surface double-tap
              // check above so accidental single pocket taps still cannot unlock.
              if (event.detail === 0) {
                unlockScreen();
              }
            }}
            icon={<LockOpen className="size-5" />}
          />
        </div>
      </div>
    );
  }

  const currentDistance = requiresManualDistance(runConfig)
    ? treadmillDistance
    : gps.distance;

  /* Single derivation reused by RunBottomSheet's End-dialog (which
     swaps Discard to primary for sub-threshold runs to default the
     misclick path toward not-saving) and the dialog's discard branch
     (which skips ConfirmDialog when the run is already invalid, asking
     again at the tap). `currentDistance` is metres throughout the active
     run; the helper wants km. The seconds are the clock's: a run that
     auto-paused with the screen locked drew a second minutes old, under
     the 30 s floor, and Discard then lost it on one tap (audit H1). */
  const invalidReasonNow = () =>
    runConfig
      ? getInvalidRunReason({
          activityType: runConfig.activityType,
          place: runConfig.place,
          distanceKm: (currentDistance ?? 0) / 1000,
          elapsedSeconds: clockSeconds(),
        })
      : null;
  const liveInvalidReason = invalidReasonNow();
  const isInvalid = liveInvalidReason !== null;

  const previewRoute =
    targetRoute ??
    (ghostOffer.racing && ghostOffer.chosenGhost
      ? [...ghostOffer.chosenGhost.points]
      : null);
  const ghostOfferCard =
    ghostOffer.raceOffer || ghostOffer.activeRoute ? (
      <LiveGhostOffer
        routes={ghostOffer.routes}
        selectedIndex={ghostOffer.selectedIndex}
        onSelectRoute={ghostOffer.selectRoute}
        activeRoute={ghostOffer.activeRoute}
        raceOffer={ghostOffer.raceOffer}
        racing={ghostOffer.racing}
        onRacingChange={ghostOffer.setRacing}
        choice={ghostOffer.choice}
        onChoiceChange={ghostOffer.setChoice}
        canChoose={ghostOffer.canChoose}
      />
    ) : null;

  return (
    /* Not inside Layout, so nothing else pads it: every phase starts under
       the iPhone's status bar, and the band takes the colour of the phase
       beneath it (the setup screens follow the theme, the run is always
       dark). fullScreenSafeArea.test.ts holds the padding. */
    <div
      className={`fixed inset-0 z-50 flex flex-col pt-[var(--safe-top)] pl-[var(--safe-left)] pr-[var(--safe-right)]${phase === "waiting" ? " bg-background" : ""}`}
      style={phase === "waiting" ? undefined : { backgroundColor: THEME.bg }}
    >
      <div className="flex-1 flex flex-col min-h-0 max-w-lg mx-auto w-full">
        <GuideHint
          key={runHelpRequest}
          requested={runHelpRequest > 0}
          id="first-run"
          layer="session"
          placement="top"
          when={
            phase === "waiting" &&
            arrival === "done" &&
            (firstRunMoment || runHelpRequest > 0)
          }
        />
        {phase === "waiting" && (
          <>
            {/* Phase B1: delayed-mount gate for structured/race_prep
              users so RunSetupModal's init-from-props captures the
              real programme prefill on its first render. Freeform
              users skip the wait. Skeleton appears only after a
              100ms threshold (cached useProgram reads return faster
              than this, so the skeleton flash is rare). A start from
              Home waits the same way, with nothing to show until the
              run starts or the page shows itself. */}
            {arrival !== "done" || (!isFreeformUser && programLoading) ? (
              showSkeleton ? (
                <RunSetupSkeleton />
              ) : null
            ) : canFastLaunch && launchWorkout ? (
              // Confident named planned run → one-tap launch cockpit (preserves
              // the gesture so audio primes). Customise drops to the full modal.
              <RunLaunchCard
                workout={launchWorkout}
                racePace={launchRacePace}
                timedForNow={launchTimedLongRun}
                easyAdvice={easyAdvice}
                purpose={
                  runSessionPresentation({
                    type: launchWorkout.type,
                    templateId: launchWorkout.id,
                    currentWeek: programState?.runPlan?.currentWeek,
                    totalWeeks: programState?.runPlan?.totalWeeks,
                    shortBase: programState?.runPlan?.shortBase,
                    distance:
                      programState?.runPlan?.raceGoal?.distance ??
                      profile?.raceGoal?.distance,
                    weekHasQuality: launchWeekHasQuality,
                    racePace: launchRacePace?.kind,
                    inRecovery: launchInRecovery,
                    rolling: launchRolling,
                    returning: plannedByFeel
                      ? FIRST_HARD_BACK_WHY
                      : launchReturning,
                  }).purpose
                }
                prefill={planDecision.prefill}
                strip={planDecision.strip}
                isExtra={isExtraLaunch}
                selectedShoeId={launchShoeId}
                onSelectShoe={setLaunchShoeId}
                onStart={() => handleStart(plannedLaunchConfig())}
                onCustomize={() => setForceModal(true)}
                onHelp={() => setRunHelpRequest((request) => request + 1)}
                onBack={leaveSetup}
                gpsSignal={setupSignal}
                place={launchPlace}
                onPlaceChange={setLaunchPlace}
                warmPoint={gps.warmPoint}
                gpsPermission={gps.permissionState}
                targetRoute={previewRoute}
                ghostOffer={ghostOfferCard}
                heat={
                  hotNow && heatLineNow && heat.level !== "none"
                    ? {
                        level: heat.level,
                        line: heatLineNow,
                        coolest: coolestNow,
                        adjust: heatAdjust,
                        swap: heatSwap,
                      }
                    : null
                }
                paceRange={
                  heatAdjusted && heatTarget?.kind === "range"
                    ? heatTarget.pace
                    : null
                }
                readiness={launchReadiness}
              />
            ) : forceModal || targetRoute != null ? (
              <div className="flex-1 flex flex-col min-h-0 bg-background text-foreground">
                <RunSetupModal
                  /* Follow-a-route entry: import a GPX or pick a saved route,
                   or (when a route is loaded — incl. arriving via
                   RunDetail's "Re-run this route") show Following +
                   Save/Clear. The route overlays the normal run config —
                   start as usual. */
                  routeSection={
                    <div className="space-y-3">
                      <RouteSetupSection
                        targetRoute={targetRoute}
                        routeSource={routeSource}
                        currentPosition={gps.currentPoint}
                        onLoadRoute={(points, source) => {
                          setTargetRoute(points);
                          setRouteSource(source);
                        }}
                        onClearRoute={() => {
                          setTargetRoute(null);
                          setRouteSource(null);
                          ghostOffer.setRacing(false);
                        }}
                      />
                      {ghostOfferCard}
                    </div>
                  }
                  onStart={handleStart}
                  /* Back goes back ONE step. This branch is reached two
                   ways: `forceModal`, set by "More options" on the tile
                   picker or "Customize" on the launch card, and a
                   `targetRoute` arriving from RunDetail's "Re-run this
                   route". Only the first has a surface behind it inside
                   /run, and leaving to Train from there threw away a
                   deliberate step the user had just taken. Clearing the
                   flag re-renders whichever fast surface opened this one;
                   `launchShoeId` lives on this page rather than in the
                   modal, so a shoe picked before the detour survives it. */
                  coached={launchCoached}
                  onCancel={(coached) => {
                    setLaunchCoached(coached);
                    if (forceModal) setForceModal(false);
                    else leaveSetup();
                  }}
                  programContext={planDecision.strip}
                  sessionName={
                    launchWorkout
                      ? runSessionName(launchWorkout, launchRacePace, unit)
                      : undefined
                  }
                  heat={setupHeat}
                  onShoeChange={setLaunchShoeId}
                  coachVoice={coachVoice}
                  savedPreferences={{
                    autoPause: true,
                    audioCues: profile?.audioCues !== false,
                    shoeId: launchShoeId ?? undefined,
                    ...(launchPlace === "treadmill"
                      ? { place: "treadmill" as const }
                      : {}),
                    // Plan-derived prefill: activityType, target, intervals.
                    // Empty object on freeform / rest_day / completed_day /
                    // elapsed-plan / missing-template paths.
                    ...planDecision.prefill,
                    // Plan-adherence snapshot — Run.tsx owns the truth, the
                    // modal just carries it through to handleStart where
                    // finalisePlanMetadata recomputes against the user's
                    // final activityType.
                    planMetadata: planDecision.metadata,
                  }}
                />
              </div>
            ) : (
              // Freeform / rest / completed / ad-hoc → map-backed launch cockpit.
              // Structured sessions (intervals/race/route) live behind
              // "More options" → the full modal.
              <RunTilePicker
                paceTable={paceTable}
                selectedShoeId={launchShoeId}
                onSelectShoe={setLaunchShoeId}
                repeatType={repeatType}
                place={launchPlace}
                onPlaceChange={setLaunchPlace}
                warmPoint={gps.warmPoint}
                gpsPermission={gps.permissionState}
                targetRoute={previewRoute}
                ghostOffer={ghostOfferCard}
                coached={launchCoached}
                onCoachedChange={setLaunchCoached}
                coachVoice={coachVoice}
                onPickType={(type, pickedPlace) => {
                  const tile = buildTileConfig(
                    type,
                    paceTable,
                    planDecision.metadata,
                    profile?.audioCues !== false,
                    launchShoeId
                  );
                  const base = launchCoached
                    ? configForCoachedRun(tile, launchCoached)
                    : tile;
                  const place =
                    pickedPlace ??
                    (launchPlace === "treadmill" ? "treadmill" : undefined);
                  handleStart(place ? { ...base, place } : base);
                }}
                onMoreOptions={() => setForceModal(true)}
                onHelp={() => setRunHelpRequest((request) => request + 1)}
                onBack={leaveSetup}
                gpsSignal={setupSignal}
                heat={
                  hotNow && heatLineNow && heat.level !== "none"
                    ? {
                        level: heat.level,
                        line: heatLineNow,
                        coolest: coolestNow,
                      }
                    : null
                }
              />
            )}
          </>
        )}

        {phase === "countdown" && (
          <StartCountdown
            seconds={countdown.seconds ?? 1}
            note={
              easyAdvice !== "run" &&
              (runConfig?.activityType === "easy" ||
                runConfig?.activityType === "long") &&
              !runWalkSession
                ? WALK_BREAKS_AT_START
                : null
            }
            onSkip={countdown.skip}
          />
        )}

        {phase === "acquiring" &&
          (() => {
            const acc = gps.gpsAccuracy;
            const quality = gps.signalQuality;
            const locationDenied = gps.permissionState === "denied";
            const { lit: bars, colour: barColor } = gpsSignalBars(quality);
            return (
              <div
                className="flex-1 min-h-0 overflow-y-auto px-[24px] py-6"
                style={{ background: THEME.bg }}
              >
                <div className="min-h-full flex flex-col items-center justify-center">
                  {/* Signal rings */}
                  <div className="relative size-28 flex items-center justify-center mb-8">
                    <div
                      className="absolute inset-0 rounded-full border-2 motion-safe:animate-ping"
                      style={{
                        borderColor: `${THEME.running}30`,
                        animationDuration: "2s",
                      }}
                    />
                    <div
                      className="absolute inset-3 rounded-full border-2 motion-safe:animate-ping"
                      style={{
                        borderColor: `${THEME.running}40`,
                        animationDuration: "2s",
                        animationDelay: "0.4s",
                      }}
                    />
                    <div
                      className="absolute inset-6 rounded-full border-2 motion-safe:animate-ping"
                      style={{
                        borderColor: `${THEME.running}50`,
                        animationDuration: "2s",
                        animationDelay: "0.8s",
                      }}
                    />
                    <div
                      className="size-14 rounded-full flex items-center justify-center"
                      style={{
                        background: `${THEME.running}1F`,
                        border: `2px solid ${THEME.running}`,
                      }}
                    >
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={THEME.running}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="12" cy="12" r="3" />
                        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                      </svg>
                    </div>
                  </div>

                  {/* Signal bars + accuracy */}
                  <div className="flex items-end gap-1 mb-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        style={{
                          width: 8,
                          height: 6 + i * 5,
                          borderRadius: 3,
                          background:
                            i <= bars ? barColor : "rgba(255,255,255,0.1)",
                          transition: "background 0.3s",
                        }}
                      />
                    ))}
                    <p className="text-micro ml-2 font-mono text-stage-muted">
                      {acc ? `\u00B1${Math.round(acc)} m` : "---"}
                    </p>
                  </div>

                  {/* A refusal is not a search: no signal will arrive until
                  location is turned back on, so it gets its own words.
                  Otherwise the run is waiting for the fix its clock starts
                  on (Run25 call 2). */}
                  <p className="text-white text-h3 font-semibold mb-1">
                    {locationDenied
                      ? "Location is off for Tropos"
                      : "Finding GPS"}
                  </p>
                  <p className="text-sm text-center max-w-[260px] text-stage-muted">
                    {locationDenied
                      ? isNativePlatform()
                        ? "Turn it on in Settings to track this run with GPS, or track it without GPS."
                        : "Allow location for this site in your browser’s settings to track this run with GPS, or track it without GPS."
                      : quality === "weak" || quality === "searching"
                        ? "Move to an open area away from buildings"
                        : "Getting an accurate signal…"}
                  </p>
                  {locationDenied ? (
                    isNativePlatform() && (
                      <div className="mt-4 w-full">
                        <Button
                          variant="ghost"
                          fullWidth
                          onClick={() => void openLocationSettings()}
                          className="rounded-2xl bg-stage-raised text-white hover:bg-white/10"
                        >
                          Open settings
                        </Button>
                      </div>
                    )
                  ) : gps.error ? (
                    <p
                      className="text-xs mt-2 text-center max-w-[280px]"
                      style={{ color: HUD_DESTRUCTIVE }}
                    >
                      Can’t get a GPS signal right now. Move outside, or track
                      without GPS below.
                    </p>
                  ) : null}

                  <div className="mt-8 flex flex-col items-center gap-3 w-full">
                    {!locationDenied && (
                      /* Run25 call 2: the clock starts now rather than on a
                     good fix; the run still records GPS, and its distance
                     counts from the first fix the reading gate passes.
                     Not while location is refused, where none will come:
                     that run is Track without GPS's, which records a time
                     and asks for the distance. A run started anyway that
                     never finds a fix finishes as any unlocked GPS run
                     does, with the finish's "GPS never locked on" and the
                     validity rule's verdict on its distance. */
                      <div className="w-full">
                        <Button
                          variant="sport"
                          size="lg"
                          fullWidth
                          onClick={handleStartAnyway}
                          className="rounded-2xl"
                        >
                          Start anyway
                        </Button>
                        <p className="text-xs text-center mt-2 text-stage-muted">
                          Your run starts by itself when GPS finds you.
                        </p>
                      </div>
                    )}
                    {(acquiringSeconds >= 15 ||
                      !!gps.error ||
                      locationDenied) && (
                      /* Manual distance entry (TreadmillMode): a real time now,
                     the distance typed in after. With location refused it
                     is the way to run and the one filled button; beside
                     Start anyway it is the quieter choice. */
                      <div className="w-full">
                        {locationDenied ? (
                          <Button
                            variant="sport"
                            size="lg"
                            fullWidth
                            onClick={handleSwitchToManual}
                            className="rounded-2xl"
                          >
                            Track without GPS
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            fullWidth
                            onClick={handleSwitchToManual}
                            className="rounded-2xl bg-stage-raised text-white hover:bg-white/10"
                          >
                            Track without GPS
                          </Button>
                        )}
                        <p className="text-xs text-center mt-2 text-stage-muted">
                          Record time now and enter distance after.
                        </p>
                      </div>
                    )}
                    <Button
                      variant="ghost"
                      fullWidth
                      onClick={handleMoveToTreadmill}
                      className="rounded-2xl bg-stage-raised text-white hover:bg-white/10"
                    >
                      On a treadmill
                    </Button>
                    <Button
                      variant="ghost"
                      fullWidth
                      onClick={handleCancelAcquiring}
                      className="min-h-11 text-sm text-white/70 hover:bg-white/10 hover:text-white"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            );
          })()}

        {(phase === "active" || phase === "paused") &&
          requiresManualDistance(runConfig) && (
            <div
              className="flex-1 min-h-0 overflow-y-auto text-white"
              style={{ backgroundColor: THEME.bg }}
            >
              {(snapshotWriteFailed || continuedWithoutCoaching) && (
                <div className="px-4 pt-3 space-y-2">{recoveryNotice}</div>
              )}
              <TreadmillMode
                mode={isTreadmillRun(runConfig) ? "treadmill" : "manual"}
                name={coachedRun?.name}
                elapsed={timer.elapsed}
                formatTime={timer.formatTime}
                isPaused={phase === "paused"}
                onPause={handlePause}
                onResume={handleResume}
                distanceDraft={manualDistanceDraft}
                onDistanceDraftChange={handleManualDistanceDraftChange}
                sessionGuidance={
                  sessionSegments ? (
                    <IntervalStepShell
                      player={player}
                      band={intervalBand}
                      manualDistance
                      paused={phase === "paused"}
                      onSkip={() => {
                        haptic();
                        player.skip(clockSeconds(), 0);
                      }}
                    />
                  ) : undefined
                }
                onSave={(distance) => {
                  setTreadmillDistance(distance);
                  haptic("finish");
                  finishRun(distance);
                }}
                onDiscard={() => {
                  // A draft reset can render before navigation unmounts Run.
                  // Retire the writer before clearing the discarded checkpoint.
                  startedAtRef.current = null;
                  if (profile?.uid)
                    discardStoredSession(profile.uid, identityRef.current);
                  replaceManualDistanceDraft(null);
                  navigate("/");
                }}
              />
            </div>
          )}

        {(phase === "active" || phase === "paused") &&
          isOutdoorGpsRun(runConfig) && (
            <div
              className="fixed inset-0 z-50 text-white"
              style={
                {
                  backgroundColor: THEME.bg,
                  // The map runs under the status bar; the controls, the
                  // banners and RunMap's own note start below it, and keep
                  // clear of the iPhone Duo's side column (0 on a portrait
                  // iPhone), which the map runs under too.
                  "--map-overlay-top": "calc(var(--safe-top) + 0.5rem)",
                  "--map-overlay-right": "var(--safe-right)",
                  // MapLibre handles its own pan/pinch via pointer events (it
                  // works fine under touch-action:none), and the sheet owns its
                  // own drag. Locking touch-action + overscroll here stops iOS
                  // from rubber-banding / scrolling the page out from under a
                  // sheet drag or a map gesture.
                  touchAction: "none",
                  overscrollBehavior: "none",
                } as CSSProperties
              }
            >
              <div className="absolute top-[calc(var(--safe-top)+0.75rem)] left-[calc(var(--safe-left)+1rem)] z-30">
                <GpsSignalChip
                  accuracy={gps.gpsAccuracy}
                  isTracking={gps.isTracking}
                  pointCount={gps.points.length}
                  signalQuality={gps.signalQuality}
                />
              </div>

              <RunMap
                points={gps.points}
                pointsVersion={gps.pointsVersion}
                currentPoint={gps.currentPoint}
                ghostPoint={liveGhostSnap?.ghostPoint ?? null}
                onMapTap={() => setPanelExpandRequest((n) => n + 1)}
                interactive={true}
                liveControls={true}
                coveredBottom={panelCover}
                distanceMarkers={true}
                markerUnit={unit}
                targetRoute={targetRoute ?? undefined}
                height="h-full"
                className="absolute inset-0"
              />

              {/* Top-centre nav aid + run status banners, in ONE flow stack.
                Each of these used to be its own absolutely-positioned element
                at a hand-picked `top-*`, which collided in two ways on a real
                device: `autoPaused` and `bgGapBanner` shared `top-20`, so any
                overlap of the two rendered them on top of each other; and the
                GPS-recovering pill sat at `top-32`, far enough down that it
                landed over the bottom sheet's elapsed-time readout and made
                the primary number of the whole screen unreadable (device QA,
                2026-08-12).

                Stacking them removes both classes of bug rather than moving
                one magic offset to another: the group grows downward from a
                single anchor, stays inside the map strip above the sheet, and
                a new banner added later inherits the same behaviour instead
                of needing its own free vertical slot.

                WIDTH, added 2026-08-13. This was `left-1/2` with a
                `-translate-x-1/2`, which centres the box visually but does
                NOT give it room: with `left: 50%` and no `right`, the
                available LAYOUT width is half the container, so at 375px a
                pill could not exceed ~187px. "GPS recovering · last fix 47s
                ago" needs more than that, so it wrapped to two lines — and
                two lines is tall enough for the expanded bottom sheet to
                clip the stack, which read as a second, separate bug. One
                cause, both symptoms. `inset-x-0` + `items-center` centres
                the same way while letting each pill size to its content.

                Clear of the left GPS indicator + the tempo/interval
                PaceZoneBar at top-10. When following a route the route
                guidance supersedes the generic back-to-start aid. */}
              <div className="pointer-events-none absolute left-[var(--safe-left)] right-[var(--safe-right)] top-[calc(var(--safe-top)+0.75rem)] z-30 flex flex-col items-center gap-1.5 px-4 [&>*]:pointer-events-auto">
                {recoveryNotice}
                {targetRoute ? (
                  <RouteFollowChip
                    targetRoute={targetRoute}
                    currentPoint={gps.currentPoint}
                  />
                ) : (
                  <BackToStartChip
                    points={gps.points}
                    currentPoint={gps.currentPoint}
                  />
                )}
                {(targetRoute || activeGhost) && (
                  <GhostDeltaChip
                    targetRoute={targetRoute ?? []}
                    currentPoint={gps.currentPoint}
                    elapsedSec={timer.elapsed}
                    liveGhost={
                      activeGhost && liveGhostSnap
                        ? {
                            onRoute: liveGhostSnap.onRoute,
                            gapSec: liveGhostSnap.gapSec,
                            choice: activeGhost.choice,
                          }
                        : ghostOffer.fromFollowRun
                          ? { onRoute: false, gapSec: null, choice: "best" }
                          : null
                    }
                  />
                )}

                {autoPaused && (
                  <div
                    className="max-w-full rounded-2xl border border-white/15 bg-stage-raised/90 px-3 py-2 text-center backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage-raised"
                    role="status"
                    aria-live="polite"
                  >
                    <p className="text-xs font-medium text-balance text-stage-foreground">
                      Auto-paused · start moving to resume
                    </p>
                  </div>
                )}

                {bgGapBanner && (
                  <div
                    className="max-w-full rounded-2xl border border-white/15 bg-stage-raised/90 px-4 py-2 text-center backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage-raised"
                    role="status"
                    aria-live="polite"
                  >
                    <p className="text-xs font-medium text-balance text-stage-foreground">
                      {bgGapBanner}
                    </p>
                  </div>
                )}

                {showBgGrantNote && (
                  <RunBackgroundGrantNote
                    onOpenSettings={openLocationSettings}
                    onDismiss={dismissBgGrantNote}
                  />
                )}

                {(() => {
                  /* GPS-loss banner: no fix has ARRIVED for 8s during an
               active run.
               
               It reads `lastFixAt`, which until 2026-08-13 meant "the
               last fix we recorded into the trail" — a different
               question. `isValidReading` rejects fixes within 1m of the
               previous one, so standing still froze the field and this
               banner latched on and stayed for the rest of the run,
               beside an accuracy chip reading ±6m. `lastFixAt` is now
               stamped on arrival, so this asks about reception and the
               1m jitter filter goes on doing its own job.
               timer.elapsed re-renders this component every second
               so the comparison stays current without a separate
               interval. The treadmill case is already excluded by
               the parent JSX block at the start of this section. */
                  if (phase !== "active") return null;
                  if (gps.lastFixAt === null) return null; // pre-first-fix; covered by 'Acquiring GPS'
                  /* Reading the wall clock during render is flagged as
               impure by react-hooks/purity. The render is bounded by
               the per-second timer.elapsed re-render, so staleness is
               at most ~1s — the banner will appear / refresh on the
               next tick. The dependency on Date.now() is intentional. */
                  // eslint-disable-next-line react-hooks/purity -- see above
                  const now = Date.now();
                  // Phase B3: suppress for 5s after a Resume so the cold-
                  // start GPS window doesn't render a false-positive banner
                  // against the stale lastFixAt of the restored trail.
                  if (now < gapBannerSuppressUntil) return null;
                  const gapSeconds = (now - gps.lastFixAt) / 1000;
                  if (gapSeconds < 8) return null;
                  return (
                    <div
                      className="max-w-full rounded-2xl border border-white/15 bg-stage-raised/90 px-4 py-2 text-center backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage-raised"
                      role="status"
                      aria-live="polite"
                    >
                      <p className="text-xs font-medium text-balance text-stage-foreground">
                        GPS recovering · last fix{" "}
                        <span className="font-mono tabular-nums">
                          {Math.round(gapSeconds)}s
                        </span>{" "}
                        ago
                      </p>
                    </div>
                  );
                })()}
              </div>

              <RunBottomSheet
                onCoverChange={setPanelCover}
                expandRequest={panelExpandRequest}
                elapsed={timer.elapsed}
                distance={currentDistance}
                points={gps.points}
                pointsVersion={gps.pointsVersion}
                formatTime={timer.formatTime}
                onPause={handlePause}
                onLock={() => setLocked(true)}
                isPaused={phase === "paused"}
                paceHeld={clockHeld}
                onResume={handleResume}
                onStop={() => {
                  haptic("finish");
                  finishRun();
                }}
                onLap={!sessionSegments ? handleManualLap : undefined}
                manualLapCount={manualLapAnchors.length}
                /* Sub-threshold runs route home immediately — there's
               nothing meaningful to lose. Valid runs hit the
               ConfirmDialog "Discard this run?" gate before tearing
               down GPS / timer / wake-lock. */
                onDiscard={() => {
                  if (invalidReasonNow() !== null) {
                    haptic("medium");
                    timer.pause();
                    gps.stop();
                    wakeLock.release();
                    // Phase B3: clear the persisted snapshot so a
                    // discarded sub-threshold run doesn't reappear in
                    // the chooser on next /run open.
                    if (profile?.uid)
                      discardStoredSession(profile.uid, identityRef.current);
                    navigate("/");
                  } else {
                    haptic("warning");
                    setShowDiscardConfirm(true);
                  }
                }}
                isInvalid={isInvalid}
                intervalDisplay={
                  sessionSegments ? (
                    <IntervalStepShell
                      player={player}
                      band={intervalBand}
                      onSkip={() => {
                        haptic();
                        player.skip(clockSeconds(), gps.distance);
                      }}
                    />
                  ) : undefined
                }
                name={coachedRun?.name}
                weightKg={profile?.weightKg || 70}
                uid={user?.uid}
                bpm={hr.bpm}
                hrZone={hr.zone}
                paceZone={
                  (runConfig?.activityType === "tempo" ||
                    runConfig?.activityType === "intervals") &&
                  judgingPace &&
                  barPace !== null
                    ? {
                        currentPace: clockHeld
                          ? 0
                          : (currentRollingPaceSec ?? 0),
                        targetPace: barPace,
                        tolerance: 15,
                      }
                    : null
                }
              />
            </div>
          )}
        {/* Phase B3: chooser overlays everything while we have a
          recoverable snapshot. Mounted last so it z-orders above the
          setup modal and any other waiting-state UI.
          Distance is rebuilt from the persisted point buffer here
          rather than persisted on the snapshot — keeps the storage
          shape minimal and counts by the rule the GPS hook rebuilds the
          live distance with on Resume (`totalDistance`), so the prompt
          and the run it resumes show the same figure. */}
        {resumePrompt && (
          <RunResumePrompt
            accumulatedSeconds={resumePrompt.accumulatedSeconds}
            distanceMeters={totalDistance(resumePrompt.points)}
            startedAt={resumePrompt.startedAt}
            onResume={handleResumeFromPrompt}
            recoveryNote={
              resumeCoaching?.fallback
                ? "Your recorded progress is kept. Session guidance couldn’t be restored. Continue without coaching."
                : undefined
            }
            resumeLabel={
              resumeCoaching?.fallback ? "Continue without coaching" : undefined
            }
            onStartNew={handleStartNewFromPrompt}
            onDiscard={handleDiscardFromPrompt}
            onBack={leaveSetup}
          />
        )}

        <CoachVoiceSheet
          open={coachAsk !== null}
          onStart={handleCoachChosen}
          onDismiss={() => setCoachAsk(null)}
        />

        <ConfirmDialog
          open={showDiscardConfirm}
          title="Discard this run?"
          description="This can’t be undone."
          confirmLabel="Discard"
          destructive
          tone="dark"
          onConfirm={() => {
            haptic("heavy");
            setShowDiscardConfirm(false);
            timer.pause();
            gps.stop();
            wakeLock.release();
            // Phase B3: clear so the discarded run doesn't get
            // resurrected by the chooser on next mount.
            if (profile?.uid)
              discardStoredSession(profile.uid, identityRef.current);
            navigate("/");
          }}
          onCancel={() => setShowDiscardConfirm(false)}
        />

        <ConfirmDialog
          open={showLeaveConfirm}
          title="Leave this run?"
          description="Your progress is saved. You can resume where you left off."
          confirmLabel="Leave"
          tone="dark"
          onConfirm={() => {
            setShowLeaveConfirm(false);
            if (timer.isRunning) timer.pause();
            if (isOutdoorGpsRun(runConfig)) gps.stop();
            writeSnapshot("paused", {
              accumulatedSeconds: timer.getAccumulatedSeconds(),
              isRunning: false,
            });
            navigate("/");
          }}
          onCancel={() => setShowLeaveConfirm(false)}
        />
      </div>
    </div>
  );
}
